import type { Logger } from '@application/ports/logger';
import type { ScreenplayBridge } from '@shared/bridge';
import { LOG_BATCH_MAX } from '@shared/constants';
import type { LogEventInput, LogRecord } from '@shared/types';

const FLUSH_DELAY_MS = 50;

/**
 * IPC 日志适配器：事件先入队，按 microtask / 50ms 定时器批量上报，单批不超过 LOG_BATCH_MAX。
 * IPC 不可用或 reject 时只 `console.warn` 一次并丢弃，不阻塞输入、不抛异常。
 * 记录内容只含结构化字段，绝不携带正文 / 标题 / 作者 / 绝对路径。
 */
export class IpcLogger implements Logger {
  private readonly queue: LogRecord[] = [];
  private timer: unknown = null;
  private unavailableWarned = false;

  constructor(
    private readonly bridge: ScreenplayBridge | null,
    private appVersion: string,
    private readonly clock: { nowIso: () => string },
  ) {}

  /** 启动早期 appInfo 尚未返回时先用占位版本；拿到主进程版本号后统一回填。 */
  setAppVersion(version: string): void {
    this.appVersion = version;
  }

  log(event: LogEventInput): void {
    const record: LogRecord = {
      ts: this.clock.nowIso(),
      level: event.level,
      event: event.event,
      appVersion: this.appVersion,
      traceId: event.traceId,
      ...(event.projectId !== undefined ? { projectId: event.projectId } : {}),
      ...(event.scriptId !== undefined ? { scriptId: event.scriptId } : {}),
      ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
      ...(event.errorCode !== undefined ? { errorCode: event.errorCode } : {}),
      ...(event.err !== undefined ? { err: event.err } : {}),
    };
    this.queue.push(record);
    this.schedule();
  }

  /** 立即把队列中剩余记录上报（可选，供关闭前调用）。 */
  flush(): void {
    this.flushQueue();
  }

  private schedule(): void {
    if (this.timer !== null) return;
    const flush = () => {
      this.timer = null;
      this.flushQueue();
    };
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(() => {
        if (this.timer === null) return;
        flush();
      });
    }
    this.timer = setTimeout(flush, FLUSH_DELAY_MS);
  }

  private flushQueue(): void {
    const records = this.queue.splice(0, LOG_BATCH_MAX);
    if (records.length === 0) return;
    if (this.bridge === null) {
      this.warnOnce();
      return;
    }
    this.bridge.log
      .append(records)
      .catch(() => this.warnOnce());
  }

  private warnOnce(): void {
    if (this.unavailableWarned) return;
    this.unavailableWarned = true;
    console.warn('log append unavailable; diagnostics records dropped');
  }
}

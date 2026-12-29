import type { Logger } from '@application/ports/logger';
import type { LogEventInput, LogLevel, LogRecord, RecentErrorEntry } from '@shared/types';
import { createRotatingSink } from './rotating-sink';

/**
 * 主进程文件日志适配器：补齐 `ts` / `appVersion`，debug 级别受开关控制。
 * `log:append` 上来的完整记录直接落盘（仍校验级别与 debug 开关）。
 */

export interface FileLoggerOptions {
  readonly dir: string;
  readonly appVersion: string;
  readonly isDebugEnabled?: () => boolean;
  readonly maxBytes?: number;
  readonly retentionDays?: number;
  readonly now?: () => Date;
}

export interface FileLogger extends Logger {
  readonly readRecentErrors: (limit: number) => RecentErrorEntry[];
  readonly appendRecords: (records: readonly LogRecord[]) => void;
  readonly readAllLogs: () => readonly { readonly name: string; readonly content: string }[];
}

const LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error'];

function buildRecord(event: LogEventInput, appVersion: string, now: () => Date): LogRecord {
  return {
    ts: now().toISOString(),
    level: event.level,
    event: event.event,
    appVersion,
    traceId: event.traceId,
    ...(event.projectId !== undefined ? { projectId: event.projectId } : {}),
    ...(event.scriptId !== undefined ? { scriptId: event.scriptId } : {}),
    ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
    ...(event.errorCode !== undefined ? { errorCode: event.errorCode } : {}),
    ...(event.err !== undefined ? { err: event.err } : {}),
    ...(event.runId !== undefined ? { runId: event.runId } : {}),
    ...(event.sessionId !== undefined ? { sessionId: event.sessionId } : {}),
    ...(event.provider !== undefined ? { provider: event.provider } : {}),
    ...(event.model !== undefined ? { model: event.model } : {}),
    ...(event.promptVersion !== undefined ? { promptVersion: event.promptVersion } : {}),
    ...(event.toolName !== undefined ? { toolName: event.toolName } : {}),
    ...(event.risk !== undefined ? { risk: event.risk } : {}),
    ...(event.exposure !== undefined ? { exposure: event.exposure } : {}),
    ...(event.steps !== undefined ? { steps: event.steps } : {}),
    ...(event.inputTokens !== undefined ? { inputTokens: event.inputTokens } : {}),
    ...(event.outputTokens !== undefined ? { outputTokens: event.outputTokens } : {}),
    ...(event.pluginId !== undefined ? { pluginId: event.pluginId } : {}),
    ...(event.pluginVersion !== undefined ? { pluginVersion: event.pluginVersion } : {}),
    ...(event.contributionType !== undefined ? { contributionType: event.contributionType } : {}),
    ...(event.contributionId !== undefined ? { contributionId: event.contributionId } : {}),
  };
}

export function createFileLogger(options: FileLoggerOptions): FileLogger {
  const sink = createRotatingSink({
    dir: options.dir,
    maxBytes: options.maxBytes,
    retentionDays: options.retentionDays,
    now: options.now,
  });
  const isDebugEnabled = options.isDebugEnabled ?? (() => false);
  const now = options.now ?? (() => new Date());

  function shouldWrite(level: LogLevel): boolean {
    return level !== 'debug' || isDebugEnabled();
  }

  return {
    log(event) {
      if (!shouldWrite(event.level)) return;
      sink.append(buildRecord(event, options.appVersion, now));
    },
    appendRecords(records) {
      for (const record of records) {
        if (!LEVELS.includes(record.level)) continue;
        if (!shouldWrite(record.level)) continue;
        sink.append(record);
      }
    },
    readRecentErrors: (limit) => sink.readRecentErrors(limit),
    readAllLogs: () => sink.readAllLogs(),
  };
}

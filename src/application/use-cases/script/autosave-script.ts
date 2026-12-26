import type { AppError } from '@shared/errors';
import { err, type Result, type SaveScriptPayload } from '@shared/types';
import type { Screenplay } from '@core/model/screenplay';

/** 保存状态机的显式状态（状态栏必须始终显示其中之一）。 */
export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

export interface AutosaveOptions {
  /** 最后一次编辑后的防抖延迟（毫秒）。 */
  readonly delayMs: number;
  /** 实际执行保存；由调用方（store）负责拼装用例输入并维护最新 stamp。 */
  readonly save: (screenplay: Screenplay) => Promise<Result<SaveScriptPayload>>;
  readonly onStatusChange?: (status: SaveStatus, error?: AppError) => void;
  /** 可注入的计时器（默认使用全局 setTimeout / clearTimeout），便于假时钟测试。 */
  readonly setTimer?: (callback: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

/**
 * 自动保存控制器（单飞队列）：
 * - `markDirty(snapshot)`：记录最新快照，状态 → dirty，重置防抖计时器；
 * - 计时器到点或 `flushNow()`：进入 saving，同一时刻只允许一个保存进行；
 *   保存进行中再次 markDirty，则在当前保存结束后立刻再保存最新快照一次；
 * - 保存成功 → saved（若期间又变脏则回到 dirty 并继续保存）；调用方在 save 回调里更新最新 stamp；
 * - 返回 SAVE_CONFLICT → conflict（保留脏快照、停止自动保存，等待用户解决冲突）；
 * - 其他失败 → error（保留脏快照，不自动重试；下一次 markDirty 或 retry() 才再次尝试）；
 * - `retry()`：在 error 状态下立即重试最新快照；
 * - `reset()`：丢弃脏快照与计时器，状态 → saved（加载/切换文档/冲突解决后调用）；
 * - `getStatus()` / `getLastError()` / `hasPendingChanges()`；
 * - `dispose()`：清除计时器并忽略后续结果，不再回调。
 * 连续输入（防抖）只应触发一次保存；保存进行中不阻塞后续输入（markDirty 同步返回）。
 */
export interface AutosaveController {
  markDirty(screenplay: Screenplay): void;
  flushNow(): Promise<void>;
  retry(): Promise<void>;
  reset(): void;
  setDelayMs(ms: number): void;
  getStatus(): SaveStatus;
  getLastError(): AppError | null;
  hasPendingChanges(): boolean;
  dispose(): void;
}

/** 保存 promise 意外拒绝时收敛为不透明的 SYSTEM_UNEXPECTED，traceId 不取自业务上下文。 */
function unexpectedError(thrown: unknown): AppError {
  const message = thrown instanceof Error ? thrown.message : String(thrown);
  return { code: 'SYSTEM_UNEXPECTED', message, traceId: 'autosave', retryable: true };
}

export function createAutosaveController(options: AutosaveOptions): AutosaveController {
  let delayMs = options.delayMs;
  let status: SaveStatus = 'saved';
  let pending: Screenplay | null = null;
  let lastError: AppError | null = null;
  let timer: unknown | null = null;
  let saving = false;
  let dirtyWhileSaving = false;
  let generation = 0;
  let disposed = false;
  const waiters: Array<() => void> = [];

  const setTimer =
    options.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms));
  const clearTimer =
    options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  function emit(error?: AppError): void {
    if (disposed) return;
    options.onStatusChange?.(status, error);
  }

  function clearTimerHandle(): void {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function scheduleDebounce(): void {
    clearTimerHandle();
    timer = setTimer(() => {
      timer = null;
      void beginSave();
    }, delayMs);
  }

  function notifyWaiters(): void {
    const queued = waiters.splice(0, waiters.length);
    queued.forEach((resolve) => resolve());
  }

  function beginSave(): Promise<void> {
    if (disposed || saving) return Promise.resolve();
    const snapshot = pending;
    if (snapshot === null) return Promise.resolve();

    saving = true;
    dirtyWhileSaving = false;
    status = 'saving';
    lastError = null;
    emit();

    const gen = generation;
    return options.save(snapshot).then(
      (result) => finish(gen, result, snapshot),
      (thrown: unknown) => finish(gen, err(unexpectedError(thrown)), snapshot),
    );
  }

  function finish(
    gen: number,
    result: Result<SaveScriptPayload, AppError>,
    failedSnapshot: Screenplay,
  ): void {
    if (disposed || gen !== generation) {
      notifyWaiters();
      return;
    }
    saving = false;

    if (result.ok) {
      if (dirtyWhileSaving) {
        dirtyWhileSaving = false;
        status = 'dirty';
        emit();
        // 保存期间又有编辑：不再等防抖，立即补存最新快照一次
        void beginSave();
      } else {
        pending = null;
        status = 'saved';
        lastError = null;
        emit();
        notifyWaiters();
      }
      return;
    }

    // 失败保留脏快照：保存期间有更新则保留最新快照，否则回退本次快照
    if (pending === null) pending = failedSnapshot;
    dirtyWhileSaving = false;
    lastError = result.error;
    status = result.error.code === 'SAVE_CONFLICT' ? 'conflict' : 'error';
    emit(result.error);
    notifyWaiters();
  }

  function markDirty(screenplay: Screenplay): void {
    if (disposed) return;
    pending = screenplay;
    if (saving) {
      dirtyWhileSaving = true;
      return;
    }
    // conflict 粘滞：只更新 pending，等待 reset 后再重新标脏，不自动恢复保存
    if (status === 'conflict') return;
    if (status === 'error') lastError = null;
    status = 'dirty';
    scheduleDebounce();
    emit();
  }

  function flushNow(): Promise<void> {
    if (disposed) return Promise.resolve();
    clearTimerHandle();
    if (saving) return new Promise<void>((resolve) => waiters.push(resolve));
    if (pending === null) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waiters.push(resolve);
      void beginSave();
    });
  }

  function retry(): Promise<void> {
    if (disposed) return Promise.resolve();
    if (status !== 'error' || pending === null) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waiters.push(resolve);
      void beginSave();
    });
  }

  function reset(): void {
    if (disposed) return;
    clearTimerHandle();
    generation += 1;
    pending = null;
    lastError = null;
    dirtyWhileSaving = false;
    notifyWaiters();
    if (status !== 'saved') {
      status = 'saved';
      emit();
    }
  }

  function setDelayMs(ms: number): void {
    delayMs = ms;
    if (status === 'dirty' && timer !== null) scheduleDebounce();
  }

  function dispose(): void {
    disposed = true;
    clearTimerHandle();
    waiters.splice(0, waiters.length);
    generation += 1;
    // 内部状态复位为干净态，但不触发 onStatusChange（dispose 后不再回调）。
    status = 'saved';
    pending = null;
    lastError = null;
  }

  return {
    markDirty,
    flushNow,
    retry,
    reset,
    setDelayMs,
    getStatus: () => status,
    getLastError: () => lastError,
    hasPendingChanges: () => pending !== null,
    dispose,
  };
}

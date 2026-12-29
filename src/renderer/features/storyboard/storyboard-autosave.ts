import type { Storyboard } from '@core/storyboard';
import type { AppError } from '@shared/errors';
import type { Result, StoryboardSavePayload } from '@shared/types';

/** 分镜保存状态机的显式状态（与稿纸自动保存一致：saved / dirty / saving / error / conflict）。 */
export type StoryboardSaveStatus = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

export interface StoryboardAutosaveOptions {
  /** 最后一次编辑后的防抖延迟（毫秒）。 */
  readonly delayMs: number;
  /** 实际执行保存；由组合根维护最新 stamp，返回保存结果。 */
  readonly save: (storyboard: Storyboard) => Promise<Result<StoryboardSavePayload>>;
  readonly onStatusChange?: (status: StoryboardSaveStatus, error?: AppError) => void;
  /** 可注入计时器，便于假时钟测试。 */
  readonly setTimer?: (callback: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

/**
 * 分镜自动保存控制器（单飞队列，语义对齐稿纸自动保存）：
 * - `markDirty(snapshot)`：记录最新分镜快照，状态 → dirty，重置防抖计时器；
 * - 计时器到点或 `flushNow()`：进入 saving，同一时刻只允许一个保存进行；保存进行中再改，结束后立刻补存最新快照一次；
 * - 保存成功 → saved（期间又变脏则回到 dirty 继续保存）；返回 SAVE_CONFLICT → conflict（粘滞，等待用户处理）；
 * - 其他失败 → error（保留脏快照，不自动重试；下一次 markDirty 或 retry() 再尝试）；
 * - `reset()`：丢弃脏快照与计时器，状态 → saved（加载完成 / 冲突解决后调用）；
 * - `flushNow()`：等待当前保存结束；`getStatus()` / `getLastError()` / `hasPendingChanges()`。
 */
export interface StoryboardAutosaveController {
  markDirty(storyboard: Storyboard): void;
  flushNow(): Promise<void>;
  retry(): Promise<void>;
  reset(): void;
  getStatus(): StoryboardSaveStatus;
  getLastError(): AppError | null;
  hasPendingChanges(): boolean;
  dispose(): void;
}

function unexpectedError(thrown: unknown): AppError {
  const message = thrown instanceof Error ? thrown.message : String(thrown);
  return { code: 'SYSTEM_UNEXPECTED', message, traceId: 'storyboard-autosave', retryable: true };
}

export function createStoryboardAutosaveController(
  options: StoryboardAutosaveOptions,
): StoryboardAutosaveController {
  const delayMs = options.delayMs;
  let status: StoryboardSaveStatus = 'saved';
  let pending: Storyboard | null = null;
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
      (thrown: unknown) => finish(gen, { ok: false, error: unexpectedError(thrown) }, snapshot),
    );
  }

  function finish(
    gen: number,
    result: Result<StoryboardSavePayload, AppError>,
    failedSnapshot: Storyboard,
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

    if (pending === null) pending = failedSnapshot;
    dirtyWhileSaving = false;
    lastError = result.error;
    status = result.error.code === 'SAVE_CONFLICT' ? 'conflict' : 'error';
    emit(result.error);
    notifyWaiters();
  }

  function markDirty(storyboard: Storyboard): void {
    if (disposed) return;
    pending = storyboard;
    if (saving) {
      dirtyWhileSaving = true;
      return;
    }
    // conflict 粘滞：只更新 pending，等待 reset 后再重新标脏。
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

  function dispose(): void {
    disposed = true;
    clearTimerHandle();
    waiters.splice(0, waiters.length);
    generation += 1;
    status = 'saved';
    pending = null;
    lastError = null;
  }

  return {
    markDirty,
    flushNow,
    retry,
    reset,
    getStatus: () => status,
    getLastError: () => lastError,
    hasPendingChanges: () => pending !== null,
    dispose,
  };
}

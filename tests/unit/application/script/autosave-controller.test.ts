import { describe, expect, it } from 'vitest';
import { createAutosaveController } from '@application/use-cases/script/autosave-script';
import type { AutosaveController, SaveStatus } from '@application/use-cases/script/autosave-script';
import type { AppError } from '@shared/errors';
import type { Result, SaveScriptPayload } from '@shared/types';
import { ok } from '@shared/types';
import type { Screenplay } from '@core/model/screenplay';
import { makeRepoError, makeStamp, makeValidScreenplay } from '../../../fixtures/application-fakes';

const SAVED_PAYLOAD: SaveScriptPayload = {
  fileName: 'episode-01.screenplay',
  stamp: makeStamp(100, 42),
  backupFileName: null,
  savedAtMs: 0,
};

/** 可控的保存 fake：保存 promise 在 resolveNext / rejectNext 之前保持在途。 */
class ControllableSave {
  readonly calls: Screenplay[] = [];
  private inflight: Array<{
    resolve: (result: Result<SaveScriptPayload>) => void;
    reject: (error: unknown) => void;
  }> = [];

  async save(screenplay: Screenplay): Promise<Result<SaveScriptPayload>> {
    this.calls.push(screenplay);
    return new Promise((resolve, reject) => {
      this.inflight.push({ resolve, reject });
    });
  }

  resolveNext(result: Result<SaveScriptPayload>): void {
    this.inflight.shift()?.resolve(result);
  }

  rejectNext(error: unknown): void {
    this.inflight.shift()?.reject(error);
  }

  get pending(): number {
    return this.inflight.length;
  }
}

interface FakeTimer {
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  fireNext: () => void;
  scheduledDelays: () => number[];
  get size(): number;
}

function createFakeTimer(): FakeTimer {
  let nextHandle = 1;
  const timers = new Map<number, { callback: () => void; delay: number }>();
  return {
    setTimer: (callback, ms) => {
      const handle = nextHandle;
      nextHandle += 1;
      timers.set(handle, { callback, delay: ms });
      return handle;
    },
    clearTimer: (handle) => {
      if (typeof handle === 'number') timers.delete(handle);
    },
    fireNext: () => {
      const first = timers.values().next().value;
      if (first === undefined) return;
      timers.clear();
      first.callback();
    },
    scheduledDelays: () => [...timers.values()].map((t) => t.delay),
    get size() {
      return timers.size;
    },
  };
}

interface ControllerHarness {
  controller: AutosaveController;
  save: ControllableSave;
  events: Array<{ status: SaveStatus; error?: AppError }>;
  timer: FakeTimer;
}

function makeController(delayMs = 1200): ControllerHarness {
  const save = new ControllableSave();
  const timer = createFakeTimer();
  const events: Array<{ status: SaveStatus; error?: AppError }> = [];
  const controller = createAutosaveController({
    delayMs,
    save: (screenplay) => save.save(screenplay),
    onStatusChange: (status, error) =>
      events.push(error === undefined ? { status } : { status, error }),
    setTimer: timer.setTimer,
    clearTimer: timer.clearTimer,
  });
  return { controller, save, events, timer };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function screenplay(label: string, id: string): Screenplay {
  return makeValidScreenplay(label, id);
}

describe('createAutosaveController — 防抖与成功路径', () => {
  it('连续 5 次 markDirty：防抖合并为 1 次保存，保存的是最后快照', async () => {
    const { controller, save, timer } = makeController();
    for (let i = 1; i <= 5; i += 1) {
      controller.markDirty(screenplay(`v${i}`, `sp_${i}`));
    }
    expect(save.calls).toHaveLength(0);
    expect(timer.size).toBe(1);

    timer.fireNext();
    expect(save.calls).toHaveLength(1);
    expect(save.calls[0]?.meta.title).toBe('v5');

    save.resolveNext(ok(SAVED_PAYLOAD));
    await controller.flushNow();
    expect(controller.getStatus()).toBe('saved');
    expect(controller.hasPendingChanges()).toBe(false);
  });

  it('flushNow 立即触发保存并等待完成，不等防抖', async () => {
    const { controller, save } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));

    const done = controller.flushNow();
    expect(save.calls).toHaveLength(1);
    save.resolveNext(ok(SAVED_PAYLOAD));
    await done;

    expect(controller.getStatus()).toBe('saved');
  });

  it('保存中再编辑：串行两次保存，第二次保存最新快照', async () => {
    const { controller, save } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    const first = controller.flushNow();

    controller.markDirty(screenplay('v2', 'sp_2'));
    expect(controller.getStatus()).toBe('saving');
    expect(save.calls).toHaveLength(1);

    save.resolveNext(ok(SAVED_PAYLOAD));
    await tick();
    expect(save.calls).toHaveLength(2);
    expect(save.calls[1]?.meta.title).toBe('v2');

    save.resolveNext(ok(SAVED_PAYLOAD));
    await first;
    expect(controller.getStatus()).toBe('saved');
  });

  it('保存期间多次编辑：只补存一次最新快照', async () => {
    const { controller, save } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    const first = controller.flushNow();

    controller.markDirty(screenplay('v2', 'sp_2'));
    controller.markDirty(screenplay('v3', 'sp_3'));
    controller.markDirty(screenplay('v4', 'sp_4'));

    save.resolveNext(ok(SAVED_PAYLOAD));
    await tick();
    expect(save.calls).toHaveLength(2);
    expect(save.calls[1]?.meta.title).toBe('v4');

    save.resolveNext(ok(SAVED_PAYLOAD));
    await first;
    expect(controller.getStatus()).toBe('saved');
  });

  it('防抖期间新编辑：旧计时器被清除，只挂一个新计时器', () => {
    const { controller, timer } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    expect(timer.scheduledDelays()).toEqual([1200]);
    controller.markDirty(screenplay('v2', 'sp_2'));
    expect(timer.size).toBe(1);
    expect(timer.scheduledDelays()).toEqual([1200]);
  });

  it('成功路径状态流转序列：dirty → saving → saved', async () => {
    const { controller, save, events } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    const done = controller.flushNow();
    save.resolveNext(ok(SAVED_PAYLOAD));
    await done;

    expect(events.map((e) => e.status)).toEqual(['dirty', 'saving', 'saved']);
  });

  it('idle（无 pending）时 flushNow / retry 立即 resolve', async () => {
    const { controller, save } = makeController();
    await controller.flushNow();
    await controller.retry();
    expect(save.calls).toHaveLength(0);
    expect(controller.getStatus()).toBe('saved');
  });
});

describe('createAutosaveController — 失败与重试', () => {
  it('普通失败：status=error，保留 pending，不自动重试', async () => {
    const { controller, save, timer, events } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    const done = controller.flushNow();

    save.resolveNext(errResult(makeRepoError('SAVE_FAILED', '保存失败')));
    await done;

    expect(controller.getStatus()).toBe('error');
    expect(controller.hasPendingChanges()).toBe(true);
    expect(controller.getLastError()?.code).toBe('SAVE_FAILED');
    expect(timer.size).toBe(0);
    expect(save.calls).toHaveLength(1);
    expect(events.at(-1)?.status).toBe('error');
  });

  it('error 后 markDirty：清除错误并回到 dirty，重新进入防抖自动保存', async () => {
    const { controller, save, timer } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    const failed = controller.flushNow();
    save.resolveNext(errResult(makeRepoError('SAVE_FAILED', '保存失败')));
    await failed;

    controller.markDirty(screenplay('v2', 'sp_2'));
    expect(controller.getStatus()).toBe('dirty');
    expect(controller.getLastError()).toBe(null);
    expect(timer.size).toBe(1);

    timer.fireNext();
    const done = controller.flushNow();
    save.resolveNext(ok(SAVED_PAYLOAD));
    await done;
    expect(controller.getStatus()).toBe('saved');
  });

  it('retry：仅 error 状态下立即重存最新快照；成功后回到 saved', async () => {
    const { controller, save } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    const failed = controller.flushNow();
    save.resolveNext(errResult(makeRepoError('SAVE_FAILED', '保存失败')));
    await failed;

    const retryDone = controller.retry();
    expect(save.calls).toHaveLength(2);
    save.resolveNext(ok(SAVED_PAYLOAD));
    await retryDone;

    expect(controller.getStatus()).toBe('saved');
    expect(controller.getLastError()).toBe(null);
  });

  it('非 error 状态调用 retry：直接 resolve，不触发保存', async () => {
    const { controller, save } = makeController();
    await controller.retry();
    controller.markDirty(screenplay('v1', 'sp_1'));
    await controller.retry();
    expect(save.calls).toHaveLength(0);
  });

  it('conflict 粘滞：markDirty 只更新 pending，保持 conflict 且不自动保存；reset 后再 markDirty 可保存', async () => {
    const { controller, save, timer } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    const conflicted = controller.flushNow();
    save.resolveNext(errResult(makeRepoError('SAVE_CONFLICT', '外部已修改')));
    await conflicted;
    expect(controller.getStatus()).toBe('conflict');

    controller.markDirty(screenplay('v2', 'sp_2'));
    expect(controller.getStatus()).toBe('conflict');
    expect(controller.hasPendingChanges()).toBe(true);
    expect(timer.size).toBe(0);
    expect(save.calls).toHaveLength(1);

    controller.reset();
    expect(controller.getStatus()).toBe('saved');
    expect(controller.hasPendingChanges()).toBe(false);

    controller.markDirty(screenplay('v3', 'sp_3'));
    timer.fireNext();
    const done = controller.flushNow();
    save.resolveNext(ok(SAVED_PAYLOAD));
    await done;
    expect(controller.getStatus()).toBe('saved');
  });

  it('reset：丢弃 pending 并忽略在途保存的旧结果', async () => {
    const { controller, save } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    controller.flushNow();

    controller.reset();
    expect(controller.getStatus()).toBe('saved');
    expect(controller.hasPendingChanges()).toBe(false);

    save.resolveNext(ok(SAVED_PAYLOAD));
    await tick();
    expect(controller.getStatus()).toBe('saved');
    expect(save.calls).toHaveLength(1);
  });

  it('save promise reject：收敛为 SYSTEM_UNEXPECTED，不产生未处理 rejection', async () => {
    const { controller, save } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    const done = controller.flushNow();
    save.rejectNext(new Error('boom'));
    await done;

    expect(controller.getStatus()).toBe('error');
    expect(controller.hasPendingChanges()).toBe(true);
    const lastError = controller.getLastError();
    expect(lastError?.code).toBe('SYSTEM_UNEXPECTED');
    expect(lastError?.message).toBe('boom');
    expect(lastError?.traceId).toBe('autosave');
  });
});

describe('createAutosaveController — 计时器与生命周期', () => {
  it('setDelayMs：dirty 状态下用新延迟重设计时器', () => {
    const { controller, timer } = makeController(1200);
    controller.markDirty(screenplay('v1', 'sp_1'));
    expect(timer.scheduledDelays()).toEqual([1200]);

    controller.setDelayMs(500);
    expect(timer.scheduledDelays()).toEqual([500]);
  });

  it('dispose：清除计时器，后续 markDirty / flushNow / retry / reset 均无回调与保存', async () => {
    const { controller, save, events, timer } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    controller.dispose();

    controller.markDirty(screenplay('v2', 'sp_2'));
    await controller.flushNow();
    await controller.retry();
    controller.reset();

    expect(save.calls).toHaveLength(0);
    expect(timer.size).toBe(0);
    expect(events.every((e) => e.status !== 'saving')).toBe(true);
  });

  it('dispose 后在途结果不改变状态', async () => {
    const { controller, save } = makeController();
    controller.markDirty(screenplay('v1', 'sp_1'));
    controller.flushNow();
    controller.dispose();

    save.resolveNext(ok(SAVED_PAYLOAD));
    await tick();
    expect(controller.getStatus()).toBe('saved');
  });
});

function errResult(error: AppError): Result<SaveScriptPayload, AppError> {
  return { ok: false, error };
}

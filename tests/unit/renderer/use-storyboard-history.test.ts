import { describe, expect, it, vi } from 'vitest';
import type { Storyboard } from '@core/storyboard';
import { createStoryboardHistoryState } from '@renderer/features/storyboard/use-storyboard-history';

function makeStoryboard(label: string): Storyboard {
  return {
    format: 'storyboard',
    version: 1,
    id: `sb-${label}`,
    scriptId: 'sp_1',
    scriptTitle: '剧本',
    title: label,
    updatedAtMs: 0,
    shots: [],
  };
}

describe('storyboard 历史状态机', () => {
  it('初始不可撤销 / 重做；记录后可撤销并可重做', () => {
    const history = createStoryboardHistoryState();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);

    const a = makeStoryboard('A');
    const b = makeStoryboard('B');
    const c = makeStoryboard('C');

    history.record(a, b);
    history.record(b, c);

    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);

    expect(history.undo()).toBe(b);
    expect(history.canRedo).toBe(true);
    expect(history.undo()).toBe(a);
    expect(history.redo()).toBe(b);
  });

  it('新记录清空重做栈', () => {
    const history = createStoryboardHistoryState();
    const a = makeStoryboard('A');
    const b = makeStoryboard('B');
    const c = makeStoryboard('C');
    const d = makeStoryboard('D');

    history.record(a, b);
    history.undo();
    expect(history.canRedo).toBe(true);
    history.record(b, c);
    expect(history.canRedo).toBe(false);

    history.record(c, d);
    expect(history.undo()).toBe(c);
  });

  it('同一合并键在窗口内连续修改合并为一条历史', () => {
    const history = createStoryboardHistoryState();
    const a = makeStoryboard('A');
    const b = makeStoryboard('B');
    const c = makeStoryboard('C');

    history.record(a, b, 'sh_1:title');
    history.record(b, c, 'sh_1:title');

    // 合并后撤销一次应回到最早的 A，而不是中间态 B。
    expect(history.undo()).toBe(a);
    expect(history.canRedo).toBe(true);
  });

  it('不同合并键不合并', () => {
    const history = createStoryboardHistoryState();
    const a = makeStoryboard('A');
    const b = makeStoryboard('B');
    const c = makeStoryboard('C');

    history.record(a, b, 'sh_1:title');
    history.record(b, c, 'sh_1:note');

    expect(history.undo()).toBe(b);
  });

  it('历史深度上限 50，超出丢弃最旧记录', () => {
    const history = createStoryboardHistoryState();
    const snapshots = Array.from({ length: 52 }, (_, i) => makeStoryboard(`s${i}`));
    for (let i = 1; i < snapshots.length; i += 1) {
      history.record(snapshots[i - 1]!, snapshots[i]!);
    }
    for (let i = 0; i < 50; i += 1) {
      expect(history.undo()).not.toBeNull();
    }
    expect(history.undo()).toBeNull();
  });

  it('reset 清空撤销与重做栈', () => {
    const history = createStoryboardHistoryState();
    history.record(makeStoryboard('A'), makeStoryboard('B'));
    history.undo();
    history.reset();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });

  it('时间窗口外的同键记录不合并', () => {
    const realNow = Date.now;
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const history = createStoryboardHistoryState();
    const a = makeStoryboard('A');
    const b = makeStoryboard('B');
    const c = makeStoryboard('C');

    history.record(a, b, 'sh_1:title');
    now += 1000;
    history.record(b, c, 'sh_1:title');

    expect(history.undo()).toBe(b);
    vi.spyOn(Date, 'now').mockRestore();
    expect(Date.now).toBe(realNow);
  });
});

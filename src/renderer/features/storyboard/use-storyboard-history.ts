import { useCallback, useMemo, useRef, useState } from 'react';
import type { Storyboard } from '@core/storyboard';

/** 最大历史深度：超出后丢弃最旧的一条。 */
const MAX_DEPTH = 50;
/** 同一镜头同一文本字段连续修改的合并窗口（毫秒）。 */
const MERGE_WINDOW_MS = 800;

interface HistoryEntry {
  readonly prev: Storyboard;
  readonly next: Storyboard;
  /** 合并键：同一镜头同一文本字段在窗口内合并；`null` 表示不合并。 */
  readonly mergeKey: string | null;
  readonly timeMs: number;
}

/** 不依赖 React 的历史状态机：可独立单测，也供 hook 包装使用。 */
export interface StoryboardHistoryState {
  readonly record: (prev: Storyboard, next: Storyboard, mergeKey?: string | null) => void;
  readonly undo: () => Storyboard | null;
  readonly redo: () => Storyboard | null;
  readonly reset: () => void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export function createStoryboardHistoryState(): StoryboardHistoryState {
  const past: HistoryEntry[] = [];
  const future: HistoryEntry[] = [];

  const record = (prev: Storyboard, next: Storyboard, mergeKey?: string | null): void => {
    const now = Date.now();
    const last = past[past.length - 1];
    const key = mergeKey ?? null;
    if (
      key !== null &&
      last !== undefined &&
      last.mergeKey === key &&
      now - last.timeMs <= MERGE_WINDOW_MS
    ) {
      past[past.length - 1] = { prev: last.prev, next, mergeKey: key, timeMs: now };
    } else {
      past.push({ prev, next, mergeKey: key, timeMs: now });
      if (past.length > MAX_DEPTH) past.shift();
    }
    future.length = 0;
  };

  const undo = (): Storyboard | null => {
    const entry = past[past.length - 1];
    if (entry === undefined) return null;
    past.pop();
    future.push(entry);
    return entry.prev;
  };

  const redo = (): Storyboard | null => {
    const entry = future[future.length - 1];
    if (entry === undefined) return null;
    future.pop();
    past.push(entry);
    return entry.next;
  };

  const reset = (): void => {
    past.length = 0;
    future.length = 0;
  };

  return {
    record,
    undo,
    redo,
    reset,
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
  };
}

/**
 * 分镜撤销 / 重做 hook：维护 past / future 双栈，新变更清空 future。
 * 快照由调用方经 `storyboardRef` 提供，hook 只持有引用，不做深拷贝。
 */
export function useStoryboardHistory(): StoryboardHistoryState {
  const stateRef = useRef<StoryboardHistoryState | null>(null);
  if (stateRef.current === null) stateRef.current = createStoryboardHistoryState();
  const [, setTick] = useState(0);

  const refresh = useCallback(() => setTick((value) => value + 1), []);

  return useMemo(
    () => ({
      record: (prev, next, mergeKey) => {
        stateRef.current?.record(prev, next, mergeKey);
        refresh();
      },
      undo: () => {
        const result = stateRef.current?.undo() ?? null;
        refresh();
        return result;
      },
      redo: () => {
        const result = stateRef.current?.redo() ?? null;
        refresh();
        return result;
      },
      reset: () => {
        stateRef.current?.reset();
        refresh();
      },
      get canUndo() {
        return stateRef.current?.canUndo ?? false;
      },
      get canRedo() {
        return stateRef.current?.canRedo ?? false;
      },
    }),
    [refresh],
  );
}

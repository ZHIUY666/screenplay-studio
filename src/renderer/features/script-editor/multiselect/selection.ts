/**
 * 多选块集合读取（Round 9）：显式集合（Shift+点击保存的元素 id）优先，
 * 否则由当前选区派生跨块范围。纯读取，不修改状态。
 */
import { PluginKey } from 'prosemirror-state';
import type { EditorState } from 'prosemirror-state';
import { locateBlock } from '../editor/mapping';

/** 多选插件状态：显式保存的元素 id 集合；`null` 表示无显式多选（用选区派生）。 */
export const blockMultiSelectPluginKey = new PluginKey<readonly string[] | null>(
  'blockMultiSelect',
);

/** 位置所在顶层块索引；空文档 / 越界返回 -1。 */
export function blockIndexAtPos(state: EditorState, pos: number): number {
  const loc = locateBlock(state.doc, pos);
  return loc === null ? -1 : loc.index;
}

/**
 * 由选区派生覆盖的顶层块索引（不写显式集合）：
 * 选区落在同一块 → 空；跨块 → 从 `$from` 所在块到 `$to` 所在块闭区间；
 * `$to` 恰在下一块起点（偏移 0）时边界归属上一块。
 */
export function selectedBlockIndicesFromSelection(state: EditorState): readonly number[] {
  const { doc, selection } = state;
  if (doc.childCount === 0) return [];
  const fromIdx = blockIndexAtPos(state, selection.from);
  const toIdx = blockIndexAtPos(state, selection.to);
  if (fromIdx < 0 || toIdx < 0) return [];
  if (fromIdx === toIdx) return [];

  let end = toIdx;
  const toLoc = locateBlock(doc, selection.to);
  if (toLoc !== null && selection.to === toLoc.start) end = toIdx - 1;
  if (end < fromIdx) return [];

  const range: number[] = [];
  for (let i = fromIdx; i <= end; i += 1) range.push(i);
  return range;
}

/**
 * 读取当前已选顶层块索引（升序、去重）。
 * 显式集合非空时按元素 id 映射到当前文档索引并过滤已不存在的；否则用选区派生范围。
 */
export function getSelectedBlockIndices(state: EditorState): readonly number[] {
  const explicit = blockMultiSelectPluginKey.getState(state) as readonly string[] | null;
  if (explicit !== null && explicit.length > 0) {
    const explicitSet = new Set(explicit);
    const indices: number[] = [];
    state.doc.forEach((node, _offset, index) => {
      const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
      if (explicitSet.has(id)) indices.push(index);
    });
    return indices.sort((a, b) => a - b);
  }
  return selectedBlockIndicesFromSelection(state);
}

/** 取给定索引集合对应的元素 id（保持文档顺序）。 */
export function elementIdsAtIndices(state: EditorState, indices: readonly number[]): string[] {
  const result: string[] = [];
  for (const index of indices) {
    if (index < 0 || index >= state.doc.childCount) continue;
    const id = state.doc.child(index).attrs.id;
    if (typeof id === 'string' && id !== '') result.push(id);
  }
  return result;
}

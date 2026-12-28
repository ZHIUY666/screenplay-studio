/**
 * 批量操作事务构造（Round 9）：上移 / 下移 / 删除 / 批量转换选中块。
 * 全部单事务 + `closeHistory` 独立成步，一步撤销；基于 `operations/block-ops.ts`，不改它。
 */
import type { ElementKind } from '@core/model/element';
import { closeHistory } from 'prosemirror-history';
import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import {
  blockStartPos,
  buildTextSelectionInBlock,
  reorderTopLevelBlocks,
} from '../operations/block-ops';
import { blockNodeType } from '../editor/schema';
import {
  blockMultiSelectPluginKey,
  elementIdsAtIndices,
  getSelectedBlockIndices,
} from './selection';
import { MULTI_SELECT_KEEP_META } from './plugin';

export type BatchDirection = 'up' | 'down';

/**
 * 把选中块作为整体与紧邻的未选中块交换一位。
 * 首块上移 / 末块下移返回 null（无事务）；id / 文本 / number 与相对顺序保持不变，
 * 操作后仍保持原 id 被选中，焦点回到首个选中块。
 */
export function moveSelectedBlocks(
  state: EditorState,
  direction: BatchDirection,
): Transaction | null {
  const indices = getSelectedBlockIndices(state);
  if (indices.length === 0) return null;
  const first = indices[0]!;
  const last = indices[indices.length - 1]!;
  const childCount = state.doc.childCount;
  const selectedSet = new Set(indices);
  const unselected: number[] = [];
  for (let i = 0; i < childCount; i += 1) {
    if (!selectedSet.has(i)) unselected.push(i);
  }

  const order: number[] = [];
  if (direction === 'up') {
    if (first === 0) return null;
    const other = first - 1;
    const uPos = unselected.indexOf(other);
    order.push(...unselected.slice(0, uPos), ...indices, ...unselected.slice(uPos));
  } else {
    if (last === childCount - 1) return null;
    const other = last + 1;
    const uPos = unselected.indexOf(other);
    order.push(...unselected.slice(0, uPos + 1), ...indices, ...unselected.slice(uPos + 1));
  }

  const tr = reorderTopLevelBlocks(state, order);
  if (tr === null) return null;
  const ids = elementIdsAtIndices(state, indices);
  tr.setMeta(MULTI_SELECT_KEEP_META, true);
  // 跨块文本选区派生的多选没有显式集合；上移/下移后写回元素 id，
  // 否则选区被折叠成单块，工具条消失，后续上移/下移只剩一个元素。
  if (ids.length > 0) {
    tr.setMeta(blockMultiSelectPluginKey, { type: 'set', ids });
  }
  const idSet = new Set(ids);
  let focusIndex = -1;
  tr.doc.forEach((node, _offset, index) => {
    if (focusIndex < 0 && idSet.has(node.attrs.id as string)) focusIndex = index;
  });
  if (focusIndex < 0) focusIndex = direction === 'up' ? first - 1 : first;
  buildTextSelectionInBlock(tr, blockStartPos(tr.doc, focusIndex));
  tr.scrollIntoView();
  return tr;
}

/**
 * 删除选中块；允许删到空文档。剩余元素 id 不变；清除多选，
 * 光标落到删除位置附近（下一块开头，无则上一块末尾 / 空文档）。
 */
export function deleteSelectedBlocks(state: EditorState): Transaction | null {
  const indices = [...getSelectedBlockIndices(state)].sort((a, b) => a - b);
  if (indices.length === 0) return null;
  const first = indices[0]!;
  const childCount = state.doc.childCount;

  const tr = state.tr;
  // 从后往前删除，原始块位置在删除前面的块前仍然有效。
  for (let k = indices.length - 1; k >= 0; k -= 1) {
    const index = indices[k]!;
    const from = blockStartPos(state.doc, index);
    const to =
      index + 1 >= childCount ? state.doc.content.size : blockStartPos(state.doc, index + 1);
    tr.delete(from, to);
  }
  closeHistory(tr);

  if (tr.doc.childCount === 0) {
    tr.setSelection(TextSelection.atEnd(tr.doc));
  } else {
    const target = Math.min(first, tr.doc.childCount - 1);
    buildTextSelectionInBlock(tr, blockStartPos(tr.doc, target));
  }
  tr.scrollIntoView();
  return tr;
}

/**
 * 批量转换：每个选中块转为目标类型，已是目标类型的跳过。
 * 保留 id 与文本；number 一律置空（转场景标题由自动补号插件填充，转出则清除编号）。
 * 全部转换在一个事务内；无块需要变化时返回 null（不标脏）。
 */
export function convertSelectedBlocks(state: EditorState, kind: ElementKind): Transaction | null {
  const indices = getSelectedBlockIndices(state);
  if (indices.length === 0) return null;

  const changes: Array<{ readonly offset: number; readonly node: PMNode }> = [];
  let offset = 0;
  for (let i = 0; i < state.doc.childCount; i += 1) {
    const node = state.doc.child(i);
    if (indices.includes(i) && node.type.name !== kind) {
      changes.push({ offset, node });
    }
    offset += node.nodeSize;
  }
  if (changes.length === 0) return null;

  const tr = state.tr;
  for (const change of changes) {
    tr.setNodeMarkup(change.offset, blockNodeType(kind), {
      id: change.node.attrs.id,
      number: null,
    });
  }
  closeHistory(tr);
  const ids = elementIdsAtIndices(state, indices);
  if (ids.length > 0) {
    tr.setMeta(blockMultiSelectPluginKey, { type: 'set', ids });
  }
  tr.setMeta(MULTI_SELECT_KEEP_META, true);
  return tr;
}

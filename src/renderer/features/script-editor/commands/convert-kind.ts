import { ELEMENT_KINDS, type ElementKind } from '@core/model/element';
import { closeHistory } from 'prosemirror-history';
import type { EditorState, Transaction } from 'prosemirror-state';
import { findBlockAt, locateBlock } from '../editor/mapping';
import { blockNodeType } from '../editor/schema';

/**
 * 把文档中位置 `pos` 所在的顶层块转换为目标类型：保留 id 与文本/选区；结构操作独立成步，
 * 可一步撤销。转换时 `number` 重置为 null（编号属于场景标题的新属性，不在类型转换间沿用）。
 * 已是目标类型时返回 true 且不产生事务；空文档返回 false。
 */
export function convertBlockAt(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  pos: number,
  kind: ElementKind,
): boolean {
  const loc = locateBlock(state.doc, pos);
  if (!loc) return false;
  if (loc.node.type.name === kind) return true;
  const tr = state.tr;
  tr.setNodeMarkup(loc.start, blockNodeType(kind), { id: loc.node.attrs.id, number: null });
  closeHistory(tr);
  if (dispatch) dispatch(tr);
  return true;
}

/**
 * 按元素 id 转换目标块；找不到该 id 时返回 false。
 * 其余语义与 `convertBlockAt` 一致：保留 id/文本、清空 number、一步撤销。
 */
export function convertBlockById(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  elementId: string,
  kind: ElementKind,
): boolean {
  const { doc } = state;
  let offset = 0;
  for (let i = 0; i < doc.childCount; i += 1) {
    const node = doc.child(i);
    if (node.attrs.id === elementId) {
      return convertBlockAt(state, dispatch, offset, kind);
    }
    offset += node.nodeSize;
  }
  return false;
}

/**
 * 把选区所在顶层块转换为目标类型：保留 id 与文本/选区；结构操作独立成步，可一步撤销。
 * 转换时 `number` 重置为 null（编号属于场景标题的新属性，不在类型转换间沿用）。
 */
export function convertBlockKind(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  kind: ElementKind,
): boolean {
  const loc = findBlockAt(state);
  if (!loc) return false;
  return convertBlockAt(state, dispatch, loc.start, kind);
}

/** 按方向循环转换当前块；`delta` 为 +1 正向、-1 反向，在六类之间回绕。 */
export function cycleBlockKind(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  delta: 1 | -1,
): boolean {
  const loc = findBlockAt(state);
  if (!loc) return false;
  const current = loc.node.type.name as ElementKind;
  const index = ELEMENT_KINDS.indexOf(current);
  const next =
    ELEMENT_KINDS[(index + delta + ELEMENT_KINDS.length) % ELEMENT_KINDS.length]!;
  return convertBlockKind(state, dispatch, next);
}

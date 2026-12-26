import type { ElementKind } from '@core/model/element';
import { closeHistory } from 'prosemirror-history';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { locateBlock } from '../editor/mapping';
import { createElementId } from '../editor/ids';
import { blockNodeType } from '../editor/schema';
import { computeNextKind } from '../shortcuts/next-kind';

/**
 * Enter 智能新建：
 * - 光标在块尾（含空块开头即末尾）：按下一类型表在块后新建空块；
 * - 光标在文本中间：按当前类型拆分，原块保留 id 与前段，新块新 id 承载后段。
 * 有选区时先删除选区再按删除处判断。结构操作独立成步，可一步撤销。
 */
export function smartNew(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
): boolean {
  const tr = state.tr;
  if (!state.selection.empty) {
    tr.delete(state.selection.from, state.selection.to);
  }
  const selection = tr.selection;
  const loc = locateBlock(tr.doc, selection.from);

  if (!loc) {
    // 空文档：首个 action 块，光标放入。
    const node = blockNodeType('action').create({ id: createElementId('action'), number: null }, []);
    tr.insert(0, node);
    closeHistory(tr);
    tr.setSelection(TextSelection.near(tr.doc.resolve(1)));
    tr.scrollIntoView();
    if (dispatch) dispatch(tr);
    return true;
  }

  const atEnd = selection.empty && selection.from === loc.start + 1 + loc.node.content.size;
  if (atEnd) {
    const nextKind = computeNextKind(loc.node.type.name as ElementKind);
    const node = blockNodeType(nextKind).create({ id: createElementId(nextKind), number: null }, []);
    tr.insert(loc.end, node);
    closeHistory(tr);
    tr.setSelection(TextSelection.near(tr.doc.resolve(loc.end + 1)));
    tr.scrollIntoView();
  } else {
    const offset = selection.from - (loc.start + 1);
    const prefix = loc.node.cut(0, offset);
    const suffix = loc.node.cut(offset);
    const suffixKind = loc.node.type.name as ElementKind;
    const suffixNode = suffix.type.create(
      { id: createElementId(suffixKind), number: null },
      suffix.content,
    );
    tr.replaceWith(loc.start, loc.end, [prefix, suffixNode]);
    closeHistory(tr);
    const suffixStart = loc.start + prefix.nodeSize + 1;
    tr.setSelection(TextSelection.near(tr.doc.resolve(suffixStart)));
    tr.scrollIntoView();
  }

  if (dispatch) dispatch(tr);
  return true;
}

/** Shift+Enter：在块内插入软换行（hard_break），不新建元素。 */
export function softBreak(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
): boolean {
  const loc = locateBlock(state.doc, state.selection.from);
  if (!loc) return false;
  const tr = state.tr;
  if (!state.selection.empty) {
    tr.delete(state.selection.from, state.selection.to);
  }
  tr.insert(tr.selection.from, state.schema.nodes.hard_break!.create());
  if (dispatch) dispatch(tr);
  return true;
}

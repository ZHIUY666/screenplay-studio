import { closeHistory } from 'prosemirror-history';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { findBlockAt, locateBlock } from '../editor/mapping';

/**
 * 块首 Backspace 自定义行为；不在块首（或有选区）时返回 false，交还 PM 默认删字符。
 * - 空块：非首块删除该块，光标落到前一块末尾；首块且唯一块允许删除得到空文档；
 * - 非空块：非首块把文本合并到前一块末尾（保留前一块 kind/id/attrs），首块不跨块合并。
 * 结构操作独立成步，可一步撤销。
 */
export function deleteBackward(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
): boolean {
  const loc = findBlockAt(state);
  if (!loc) return false;
  if (!state.selection.empty) return false;

  const atStart = state.selection.from === loc.start + 1;
  if (!atStart) return false;

  const tr = state.tr;
  const isEmpty = loc.node.content.size === 0;

  if (isEmpty) {
    if (loc.index === 0) {
      if (state.doc.childCount === 1) {
        tr.delete(loc.start, loc.end);
        closeHistory(tr);
        if (dispatch) dispatch(tr);
        return true;
      }
      return true;
    }
    tr.delete(loc.start, loc.end);
    closeHistory(tr);
    tr.setSelection(TextSelection.near(tr.doc.resolve(loc.start)));
    if (dispatch) dispatch(tr);
    return true;
  }

  if (loc.index === 0) return true;

  const prev = state.doc.child(loc.index - 1);
  const prevLoc = locateBlock(state.doc, loc.start - 1);
  if (!prevLoc) return false;
  const merged = prev.copy(prev.content.append(loc.node.content));
  tr.replaceWith(prevLoc.start, loc.end, [merged]);
  closeHistory(tr);
  const mergePos = prevLoc.start + 1 + prev.content.size;
  tr.setSelection(TextSelection.near(tr.doc.resolve(mergePos)));
  if (dispatch) dispatch(tr);
  return true;
}

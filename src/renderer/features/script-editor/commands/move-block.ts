import { closeHistory } from 'prosemirror-history';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { findBlockAt } from '../editor/mapping';

/**
 * 与相邻顶层块交换位置；越界（首块上移 / 末块下移）返回 false 且无变化。
 * 交换后 id、文本与 attrs 完整保留，选区跟随到移动后的块内相同偏移；一步撤销。
 */
export function moveBlock(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  delta: -1 | 1,
): boolean {
  const loc = findBlockAt(state);
  if (!loc) return false;
  const target = loc.index + delta;
  if (target < 0 || target >= state.doc.childCount) return false;

  const first = Math.min(loc.index, target);
  const second = Math.max(loc.index, target);
  const firstNode = state.doc.child(first);
  const secondNode = state.doc.child(second);

  let spanStart = 0;
  for (let i = 0; i < first; i += 1) {
    spanStart += state.doc.child(i).nodeSize;
  }
  const spanEnd = spanStart + firstNode.nodeSize + secondNode.nodeSize;
  // 两种方向交换后，原来排在第二位的节点都在前一位：上移 loc 在前，下移 other 在前。
  const ordered = [secondNode, firstNode];

  const tr = state.tr;
  tr.replaceWith(spanStart, spanEnd, ordered);
  closeHistory(tr);

  const offset = state.selection.from - (loc.start + 1);
  const locIsOrderedFirst = delta === -1;
  const movedStart = spanStart + (locIsOrderedFirst ? 0 : ordered[0]!.nodeSize) + 1;
  tr.setSelection(TextSelection.near(tr.doc.resolve(movedStart + offset)));
  tr.scrollIntoView();

  if (dispatch) dispatch(tr);
  return true;
}

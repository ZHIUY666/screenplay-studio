import type { ElementKind } from '@core/model/element';
import { closeHistory } from 'prosemirror-history';
import type { Node } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { findBlockAt } from '../editor/mapping';
import { createElementId } from '../editor/ids';
import { blockNodeType } from '../editor/schema';

/** 第 `gapIndex` 个间隙在文档中的位置（0..childCount；gap 0 在首块之前）。 */
function positionOfGap(doc: Node, gapIndex: number): number {
  let pos = 0;
  for (let i = 0; i < gapIndex; i += 1) {
    pos += doc.child(i).nodeSize;
  }
  return pos;
}

/** 当前块下方的间隙索引；空文档返回 0。 */
export function computeGapBelowCurrent(state: EditorState): number {
  const loc = findBlockAt(state);
  return loc ? loc.index + 1 : 0;
}

/**
 * 在指定间隙插入空块并把光标放入；`gapIndex` 越界时钳制到合法范围。
 * 结构操作独立成步，可一步撤销；`createId` 可注入便于测试固定 id。
 */
export function insertElementAt(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  gapIndex: number,
  kind: ElementKind,
  createId: (k: ElementKind) => string = createElementId,
): boolean {
  const { doc } = state;
  const index = Math.min(Math.max(gapIndex, 0), doc.childCount);
  const node = blockNodeType(kind).create({ id: createId(kind), number: null }, []);
  const tr = state.tr;
  const pos = positionOfGap(doc, index);
  tr.insert(pos, node);
  closeHistory(tr);
  tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
  tr.scrollIntoView();
  if (dispatch) dispatch(tr);
  return true;
}

/** Mod+Enter：在当前块下方插入空 `action`；空文档时插入首个 action。 */
export function insertActionBelow(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
): boolean {
  return insertElementAt(state, dispatch, computeGapBelowCurrent(state), 'action');
}

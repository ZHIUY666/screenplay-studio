import type { ElementKind } from '@core/model/element';
import { closeHistory } from 'prosemirror-history';
import type { EditorState, Transaction } from 'prosemirror-state';
import {
  blockStartPos,
  buildTextSelectionInBlock,
  cloneBlockWithFreshIds,
  createUniqueElementIdFactory,
  reorderTopLevelBlocks,
} from '../operations/block-ops';

export type SceneDirection = 'up' | 'down';
export type SceneDropPosition = 'before' | 'after';

interface SceneRange {
  readonly headingIndex: number;
  readonly endIndex: number;
}

/** 取某顶层块所在场景范围；起始块不是 sceneHeading 或越界 → null。 */
function headingRange(doc: EditorState['doc'], index: number): SceneRange | null {
  if (index < 0 || index >= doc.childCount) return null;
  if (doc.child(index).type.name !== 'sceneHeading') return null;
  let endIndex = doc.childCount;
  for (let i = index + 1; i < doc.childCount; i += 1) {
    if (doc.child(i).type.name === 'sceneHeading') {
      endIndex = i;
      break;
    }
  }
  return { headingIndex: index, endIndex };
}

/** 沿方向找相邻场景标题块索引；无 → null。 */
function adjacentHeading(
  doc: EditorState['doc'],
  index: number,
  direction: SceneDirection,
): number | null {
  const step = direction === 'up' ? -1 : 1;
  for (let i = index + step; i >= 0 && i < doc.childCount; i += step) {
    if (doc.child(i).type.name === 'sceneHeading') return i;
  }
  return null;
}

function groupIndices(start: number, end: number): number[] {
  const group: number[] = [];
  for (let i = start; i < end; i += 1) group.push(i);
  return group;
}

/**
 * 上移 / 下移整场：与相邻场景整场交换位置；保持各块 id / 文本 / 手写 number 不变。
 * 边界（第一场上移 / 最后场下移）或起始块不是场景标题 → null，无事务。
 */
export function moveScene(
  state: EditorState,
  startIndex: number,
  direction: SceneDirection,
): Transaction | null {
  const { doc } = state;
  const a = headingRange(doc, startIndex);
  if (a === null) return null;
  const other = adjacentHeading(doc, a.headingIndex, direction);
  if (other === null) return null;
  const b = headingRange(doc, other);
  if (b === null) return null;

  const order: number[] = [];
  for (let i = 0; i < doc.childCount; i += 1) {
    if (i >= a.headingIndex && i < a.endIndex) {
      order.push(b.headingIndex + (i - a.headingIndex));
    } else if (i >= b.headingIndex && i < b.endIndex) {
      order.push(a.headingIndex + (i - b.headingIndex));
    } else {
      order.push(i);
    }
  }

  const tr = reorderTopLevelBlocks(state, order);
  if (tr === null) return null;
  const aLen = a.endIndex - a.headingIndex;
  const aNewIndex = direction === 'up' ? b.headingIndex : b.endIndex - aLen;
  buildTextSelectionInBlock(tr, blockStartPos(tr.doc, aNewIndex));
  tr.scrollIntoView();
  return tr;
}

/**
 * 复制整场：在源场景之后插入全部块副本，副本使用全新唯一 id，标题 number 置空
 * （由自动补号按新顺序填充）；正文 / 类型 / 软换行原样保留。一步撤销。
 */
export function duplicateScene(
  state: EditorState,
  startIndex: number,
  createId?: (kind: ElementKind) => string,
): Transaction | null {
  const { doc } = state;
  const a = headingRange(doc, startIndex);
  if (a === null) return null;

  const factory = createUniqueElementIdFactory(doc, createId);
  const clones = groupIndices(a.headingIndex, a.endIndex).map((index) => {
    const node = doc.child(index);
    const override =
      node.type.name === 'sceneHeading' ? { number: null as string | null } : undefined;
    return cloneBlockWithFreshIds(node, factory, override);
  });

  const tr = state.tr;
  const insertPos = blockStartPos(doc, a.endIndex);
  tr.insert(insertPos, clones);
  closeHistory(tr);
  buildTextSelectionInBlock(tr, insertPos);
  tr.scrollIntoView();
  return tr;
}

/**
 * 删除整场（标题 + 内容）；光标落到删除位置后的相邻块，无相邻块则落到块首 / 空文档。
 * 一步撤销。
 */
export function deleteScene(state: EditorState, startIndex: number): Transaction | null {
  const { doc } = state;
  const a = headingRange(doc, startIndex);
  if (a === null) return null;

  const from = blockStartPos(doc, a.headingIndex);
  const to = blockStartPos(doc, a.endIndex);
  const tr = state.tr;
  tr.delete(from, to);
  closeHistory(tr);

  const fallbackPos = Math.min(from, tr.doc.content.size);
  buildTextSelectionInBlock(tr, Math.max(0, fallbackPos - 1));
  tr.scrollIntoView();
  return tr;
}

/**
 * 拖拽重排整场：把源场景块组移动到目标场景之前 / 之后；单事务、一步撤销。
 * 源与目标相同、越界或起始块不是场景标题 → null。前言块不参与场序。
 */
export function moveSceneTo(
  state: EditorState,
  fromStartIndex: number,
  targetStartIndex: number,
  position: SceneDropPosition,
): Transaction | null {
  const { doc } = state;
  const src = headingRange(doc, fromStartIndex);
  const tgt = headingRange(doc, targetStartIndex);
  if (src === null || tgt === null) return null;
  if (src.headingIndex === tgt.headingIndex) return null;

  const srcLen = src.endIndex - src.headingIndex;
  let insertAt = position === 'before' ? tgt.headingIndex : tgt.endIndex;
  if (src.headingIndex < tgt.headingIndex) insertAt -= srcLen;

  const rest: number[] = [];
  for (let i = 0; i < doc.childCount; i += 1) {
    if (i < src.headingIndex || i >= src.endIndex) rest.push(i);
  }
  const srcGroup = groupIndices(src.headingIndex, src.endIndex);
  const finalOrder = [...rest.slice(0, insertAt), ...srcGroup, ...rest.slice(insertAt)];

  const tr = reorderTopLevelBlocks(state, finalOrder);
  if (tr === null) return null;
  const newHeadingIndex = Math.min(insertAt, tr.doc.childCount - 1);
  buildTextSelectionInBlock(tr, blockStartPos(tr.doc, newHeadingIndex));
  tr.scrollIntoView();
  return tr;
}

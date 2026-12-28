/**
 * 结构化粘贴事务构造（Round 9）：识别为多元素文本时，按选区上下文替换 / 插入块，
 * 单事务 `closeHistory` 一步撤销；选区落到最后新块末尾。
 */
import { closeHistory } from 'prosemirror-history';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { recognizePastedText } from '@core/import/paste-recognition';
import type { ElementKind } from '@core/model/element';
import { blockNodeType } from '../editor/schema';
import { locateBlock } from '../editor/mapping';
import {
  blockStartPos,
  buildTextSelectionInBlock,
  createUniqueElementIdFactory,
} from '../operations/block-ops';
import { selectedBlockIndicesFromSelection } from '../multiselect/selection';

/** 结构化粘贴结果；`null` 表示应走默认内联粘贴（单行 / 空文本 / 只读）。 */
export interface SmartPasteResult {
  readonly tr: Transaction;
  readonly count: number;
  readonly fallback: boolean;
}

/** 文本按软换行拆为行内节点序列。 */
function inlineNodes(state: EditorState, text: string): PMNode[] {
  const parts = text.split('\n');
  const nodes: PMNode[] = [];
  parts.forEach((part, index) => {
    if (part.length > 0) nodes.push(state.schema.text(part));
    if (index < parts.length - 1) nodes.push(state.schema.nodes.hard_break!.create());
  });
  return nodes;
}

function makeNode(state: EditorState, kind: ElementKind, text: string, id: string): PMNode {
  const type = blockNodeType(kind);
  return type.create({ id, number: null }, inlineNodes(state, text));
}

/** 块内是否为空（去空白后无文本）。 */
function isEmptyBlock(node: PMNode): boolean {
  return node.textContent.trim() === '';
}

/**
 * 构造粘贴事务。
 * - 空文档：全部新块插到文档开头；
 * - 选区跨 ≥2 块：替换派生范围内的块；
 * - 选区完全覆盖整块：替换该块；当前块为空：替换该空块；
 * - 其余情况：插入当前块之后。
 * 只读 / 空文本 / 识别为内联 → 返回 null。
 */
export function buildPasteTransaction(
  state: EditorState,
  text: string,
  createId?: (kind: ElementKind) => string,
): SmartPasteResult | null {
  if (typeof text !== 'string' || text.trim() === '') return null;
  const recognition = recognizePastedText(text);
  if (recognition.mode !== 'structured' || recognition.elements.length === 0) return null;

  const doc = state.doc;
  const nextId = createUniqueElementIdFactory(doc, createId);
  const nodes = recognition.elements.map((element) =>
    makeNode(state, element.kind, element.text, nextId(element.kind)),
  );
  const newIds = nodes.map((node) => node.attrs.id as string);

  const tr = state.tr;

  if (doc.childCount === 0) {
    tr.insert(0, nodes);
  } else {
    const indices = selectedBlockIndicesFromSelection(state);
    const current = locateBlock(doc, state.selection.from);

    if (indices.length >= 2) {
      const from = blockStartPos(doc, indices[0]!);
      const to = blockStartPos(doc, indices[indices.length - 1]! + 1);
      tr.replaceWith(from, to, nodes);
    } else if (indices.length === 1 && current !== null) {
      const node = doc.child(current.index);
      const fullyCovered =
        state.selection.from === current.start && state.selection.to === current.end;
      if (fullyCovered || isEmptyBlock(node)) {
        tr.replaceWith(current.start, current.end, nodes);
      } else {
        tr.insert(blockStartPos(doc, current.index + 1), nodes);
      }
    } else if (current !== null) {
      const node = doc.child(current.index);
      if (isEmptyBlock(node)) {
        tr.replaceWith(current.start, current.end, nodes);
      } else {
        tr.insert(blockStartPos(doc, current.index + 1), nodes);
      }
    } else {
      tr.insert(doc.content.size, nodes);
    }
  }

  // 光标落到最后一个新块末尾。
  let lastPos = 0;
  let lastContentSize = 0;
  let walk = 0;
  tr.doc.forEach((node) => {
    if (newIds.includes(node.attrs.id as string)) {
      lastContentSize = node.content.size;
      lastPos = walk;
    }
    walk += node.nodeSize;
  });
  buildTextSelectionInBlock(tr, lastPos, lastContentSize);
  closeHistory(tr);
  return { tr, count: nodes.length, fallback: recognition.fallback };
}

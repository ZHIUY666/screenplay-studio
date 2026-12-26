import {
  ELEMENT_KINDS,
  type ElementKind,
  type ScriptElement,
} from '@core/model/element';
import type { SCREENPLAY_SCHEMA_VERSION } from '@core/model/screenplay';
import type { ScriptMeta, Screenplay } from '@core/model/screenplay';
import type { Node, Schema } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';
import { editorSchema } from './schema';

/** 回写领域模型时需要保留的文档级元数据（正文始终来自 PM 文档）。 */
export interface DocBase {
  readonly id: string;
  readonly meta: ScriptMeta;
  readonly schemaVersion: typeof SCREENPLAY_SCHEMA_VERSION;
}

/** 顶层块在文档中的位置信息。 */
export interface BlockLocation {
  readonly index: number;
  readonly node: Node;
  /** 节点前的位置（0 起算）。 */
  readonly start: number;
  /** 节点结束位置。 */
  readonly end: number;
}

/** 顶层块的扁平快照。 */
export interface TopLevelBlock {
  readonly index: number;
  readonly node: Node;
}

function inlineNodes(schema: Schema, text: string): Node[] {
  const parts = text.split('\n');
  const nodes: Node[] = [];
  parts.forEach((part, i) => {
    if (part.length > 0) {
      nodes.push(schema.text(part));
    }
    if (i < parts.length - 1) {
      nodes.push(schema.nodes.hard_break!.create());
    }
  });
  return nodes;
}

/** 领域模型 → PM 文档；空字符串元素映射为空内容块，软换行映射为 hard_break。 */
export function screenplayToDoc(screenplay: Screenplay, schema: Schema = editorSchema): Node {
  const children = screenplay.elements.map((element) => {
    const type = schema.nodes[element.kind]!;
    const number =
      element.kind === 'sceneHeading' && element.number !== undefined ? element.number : null;
    return type.create({ id: element.id, number }, inlineNodes(schema, element.text));
  });
  return schema.nodes.doc!.create(null, children);
}

function extractBlockText(node: Node): string {
  return node.textBetween(0, node.content.size, '\n', (leaf) =>
    leaf.type.name === 'hard_break' ? '\n' : '',
  );
}

/** PM 文档 → 领域模型；不修改传入的 `base`。 */
export function docToScreenplay(doc: Node, base: DocBase): Screenplay {
  const elements: ScriptElement[] = [];
  doc.forEach((node) => {
    const kind = node.type.name as ElementKind;
    const text = extractBlockText(node);
    const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
    const number =
      kind === 'sceneHeading' &&
      typeof node.attrs.number === 'string' &&
      node.attrs.number.length > 0
        ? node.attrs.number
        : undefined;
    const element: ScriptElement =
      number === undefined
        ? { kind, id, text }
        : { kind, id, text, number };
    elements.push(element);
  });
  return {
    schemaVersion: base.schemaVersion,
    id: base.id,
    meta: base.meta,
    elements,
  };
}

/** 顶层块顺序快照。 */
export function getTopLevelBlocks(doc: Node): TopLevelBlock[] {
  const blocks: TopLevelBlock[] = [];
  doc.forEach((node, offset) => {
    blocks.push({ index: offset, node });
  });
  return blocks;
}

/** 定位文档内某位置所在的顶层块；空文档返回 null。块边界位置归属于下一块。 */
export function locateBlock(doc: Node, pos: number): BlockLocation | null {
  if (doc.childCount === 0) return null;
  let walk = 0;
  for (let index = 0; index < doc.childCount; index++) {
    const node = doc.child(index);
    const size = node.nodeSize;
    const end = walk + size;
    if (pos < end || index === doc.childCount - 1) {
      return { index, node, start: walk, end };
    }
    walk = end;
  }
  const last = doc.child(doc.childCount - 1);
  return { index: doc.childCount - 1, node: last, start: walk - last.nodeSize, end: walk };
}

/**
 * 定位选区所在的顶层块；空文档返回 null。
 * 选区跨块时只取 `$from` 所在块（与转换/移动命令语义一致）。
 */
export function findBlockAt(state: EditorState): BlockLocation | null {
  return locateBlock(state.doc, state.selection.from);
}

/** 校验节点名属于六类元素之一（schema 之外的节点不参与元素流）。 */
export function isElementNodeName(name: string): name is ElementKind {
  return (ELEMENT_KINDS as readonly string[]).includes(name);
}

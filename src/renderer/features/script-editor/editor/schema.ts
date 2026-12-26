import { ELEMENT_KINDS, type ElementKind } from '@core/model/element';
import { Schema, type Node as PMNode, type NodeSpec } from 'prosemirror-model';

/**
 * 编辑器 ProseMirror schema：一条扁平块流，六类块节点名直接复用 `ElementKind` 字符串。
 * 行内仅允许文本与 `hard_break` 软换行；不启用行内 mark（一期无行内富文本）。
 */

function blockSpec(kind: ElementKind): NodeSpec {
  return {
    group: 'block',
    content: 'inline*',
    attrs: {
      id: { default: null as string | null },
      number: { default: null as string | null },
    },
    parseDOM: [
      {
        tag: `div.sp-block.sp-kind-${kind}`,
        getAttrs: (dom: HTMLElement) => ({
          id: dom.getAttribute('data-element-id'),
          number: null,
        }),
      },
    ],
    toDOM: (node: PMNode) => [
      'div',
      {
        class: `sp-block sp-kind-${kind}`,
        'data-element-id': node.attrs.id ?? '',
      },
      0,
    ],
  };
}

/**
 * 顶层块顺序：`action` 放在最前。ProseMirror 解析裸行内文本（如空文档被直接写入
 * DOM 文本）时会用 schema 中第一个块类型包裹；首块语义应是默认动作，不能是场景标题。
 */
const SCHEMA_BLOCK_KINDS: readonly ElementKind[] = [
  'action',
  ...ELEMENT_KINDS.filter((kind) => kind !== 'action'),
];

const blockNodes = Object.fromEntries(
  SCHEMA_BLOCK_KINDS.map((kind) => [kind, blockSpec(kind)]),
) as Record<ElementKind, NodeSpec>;

/** 编辑器共享 schema 实例（schema 不可变，可安全复用）。 */
export const editorSchema = new Schema({
  nodes: {
    doc: { content: 'block*' },
    ...blockNodes,
    hard_break: {
      inline: true,
      group: 'inline',
      selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM: () => ['br'],
    },
    text: { group: 'inline' },
  },
});

/** 取某类块的 PM 节点类型；调用方保证 kind 合法。 */
export function blockNodeType(kind: ElementKind) {
  return editorSchema.nodes[kind]!;
}

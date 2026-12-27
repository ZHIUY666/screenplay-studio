import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

/** 顶层块位置与显示编号快照。 */
export interface SceneNumberEntry {
  readonly pos: number;
  readonly node: PMNode;
  /** 在全部 sceneHeading 中的 1 起顺序号。 */
  readonly ordinal: number;
  /** 优先持久 `number`；为空时回落顺序号字符串。 */
  readonly displayNumber: string;
}

/** 取持久 number：trim 后非空返回原值，否则 null。 */
function persistedNumber(node: PMNode): string | null {
  const raw: unknown = node.attrs.number;
  return typeof raw === 'string' && raw.trim() !== '' ? raw : null;
}

/** 遍历顶层块，按出现顺序为每个 sceneHeading 计算序号与显示编号。 */
export function sceneNumberEntries(doc: PMNode): SceneNumberEntry[] {
  const entries: SceneNumberEntry[] = [];
  let pos = 0;
  let ordinal = 0;
  for (let i = 0; i < doc.childCount; i += 1) {
    const node = doc.child(i);
    if (node.type.name === 'sceneHeading') {
      ordinal += 1;
      entries.push({
        pos,
        node,
        ordinal,
        displayNumber: persistedNumber(node) ?? String(ordinal),
      });
    }
    pos += node.nodeSize;
  }
  return entries;
}

/**
 * 场景标题场号自动补齐：仅当本批事务存在 `docChanged` 时，在新文档上扫描，
 * 把 `number` 为空/null 的 sceneHeading 按出现顺序补为 `String(ordinal)`；
 * 已有非空手写编号（含 `12A`、跳号、重复值）原样保留。
 * 补号事务 `addToHistory: false`，不进入撤销历史；首次打开文档不是事务，不产生事务。
 * 插件在 `elementIntegrityPlugin` 之后注册，取到的已是合法性修正后的文档。
 */
export const sceneNumberAutoFillPlugin = new Plugin({
  appendTransaction(transactions, _oldState, newState) {
    const hasDocChange = transactions.some((tr) => tr.docChanged);
    if (!hasDocChange) return null;

    const { doc } = newState;
    const fixes: Array<{ pos: number; node: PMNode; number: string }> = [];
    let pos = 0;
    let ordinal = 0;
    for (let i = 0; i < doc.childCount; i += 1) {
      const node = doc.child(i);
      if (node.type.name === 'sceneHeading') {
        ordinal += 1;
        if (persistedNumber(node) === null) {
          fixes.push({ pos, node, number: String(ordinal) });
        }
      }
      pos += node.nodeSize;
    }

    if (fixes.length === 0) return null;
    const tr = newState.tr;
    for (const fix of fixes) {
      tr.setNodeMarkup(fix.pos, fix.node.type, { ...fix.node.attrs, number: fix.number });
    }
    tr.setMeta('addToHistory', false);
    return tr;
  },
});

/**
 * 场号悬挂装饰：为每个 sceneHeading 写 `data-scene-number`。
 * 值优先持久 number，为空回落顺序号；非 sceneHeading 不写属性。
 * 纯派生自 state，随文档/选区/只读/重建自动更新。
 */
export const sceneNumberDecorationsPlugin = new Plugin({
  props: {
    decorations(state: EditorState): DecorationSet {
      const entries = sceneNumberEntries(state.doc);
      if (entries.length === 0) return DecorationSet.empty;
      const decos = entries.map((entry) =>
        Decoration.node(entry.pos, entry.pos + entry.node.nodeSize, {
          'data-scene-number': entry.displayNumber,
        }),
      );
      return DecorationSet.create(state.doc, decos);
    },
  },
});

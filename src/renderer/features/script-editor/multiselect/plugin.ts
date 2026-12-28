/**
 * 多选插件（Round 9）：维护显式元素 id 集合、渲染选中装饰、处理 Shift+点击扩展选区。
 * 显式集合仅存于插件状态，不进模型、不进复制文本。
 */
import { Plugin } from 'prosemirror-state';
import type { EditorState, Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { locateBlock } from '../editor/mapping';
import { blockMultiSelectPluginKey, getSelectedBlockIndices } from './selection';

type MultiSelectMeta =
  | { readonly type: 'set'; readonly ids: readonly string[] }
  | { readonly type: 'clear' }
  | { readonly type: 'reset' };

/** 批量操作 / 结构化粘贴等自身事务携带该 meta，避免事务后清除显式多选。 */
export const MULTI_SELECT_KEEP_META = 'blockMultiSelectKeep';

function reduceMeta(prev: readonly string[] | null, meta: MultiSelectMeta | undefined) {
  if (meta === undefined) return prev;
  switch (meta.type) {
    case 'set':
      return [...meta.ids];
    case 'clear':
    case 'reset':
      return null;
  }
}

/** 当前选区所在顶层块索引；无选区返回 -1。 */
function anchorIndex(state: EditorState): number {
  const loc = locateBlock(state.doc, state.selection.from);
  return loc === null ? -1 : loc.index;
}

/** 按锚点..目标闭区间收集元素 id。 */
function rangeIds(state: EditorState, from: number, to: number): string[] {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const ids: string[] = [];
  for (let i = low; i <= high; i += 1) {
    const id = state.doc.child(i).attrs.id;
    if (typeof id === 'string' && id !== '') ids.push(id);
  }
  return ids;
}

function buildDecorations(state: EditorState): DecorationSet {
  const indices = getSelectedBlockIndices(state);
  if (indices.length === 0) return DecorationSet.empty;
  const idxSet = new Set(indices);
  const decos: Decoration[] = [];
  let pos = 0;
  for (let i = 0; i < state.doc.childCount; i += 1) {
    const node = state.doc.child(i);
    if (idxSet.has(i)) {
      decos.push(
        Decoration.node(pos, pos + node.nodeSize, {
          class: 'sp-block-multi-selected',
          'data-multi-selected': 'true',
        }),
      );
    }
    pos += node.nodeSize;
  }
  return DecorationSet.create(state.doc, decos);
}

export const blockMultiSelectPlugin = new Plugin<readonly string[] | null>({
  key: blockMultiSelectPluginKey,
  state: {
    init: () => null,
    apply(tr: Transaction, prev: readonly string[] | null): readonly string[] | null {
      const meta = tr.getMeta(blockMultiSelectPluginKey) as MultiSelectMeta | undefined;
      if (meta !== undefined) return reduceMeta(prev, meta);
      // 普通文档变化（非批量自身事务）清除显式多选；纯选区/状态变化保留。
      if (tr.docChanged && tr.getMeta(MULTI_SELECT_KEEP_META) === true) return prev;
      if (tr.docChanged) {
        // 自动补号等 appendTransaction 紧跟批量事务后修改 attrs（不改 id），
        // 应沿用上一步仍有效的显式多选集合，不能把它清空。
        if (tr.getMeta('appendedTransaction') && prev !== null && prev.length > 0) {
          const present = new Set<string>();
          tr.doc.forEach((node) => {
            const id = node.attrs.id;
            if (typeof id === 'string' && id !== '') present.add(id);
          });
          const kept = prev.filter((id) => present.has(id));
          return kept.length > 0 ? kept : null;
        }
        return null;
      }
      return prev;
    },
  },
  props: {
    decorations: (state) => buildDecorations(state),
    handleDOMEvents: {
      mousedown(view, event) {
        if (!view.editable) return false;
        if (event.button !== 0) return false;
        const target = event.target as HTMLElement | null;
        const blockEl = target?.closest?.('.sp-block');
        if (!blockEl) return false;

        const state = view.state;
        if (state.doc.childCount === 0) return false;

        let targetIndex = -1;
        const domId = blockEl.getAttribute('data-element-id');
        if (domId !== null) {
          for (let i = 0; i < state.doc.childCount; i += 1) {
            if (state.doc.child(i).attrs.id === domId) {
              targetIndex = i;
              break;
            }
          }
        }
        if (targetIndex < 0) {
          try {
            const pos = view.posAtDOM(target as Node, 0);
            const loc = locateBlock(state.doc, pos);
            targetIndex = loc === null ? -1 : loc.index;
          } catch {
            return false;
          }
        }
        if (targetIndex < 0) return false;

        if (event.shiftKey) {
          const explicit = blockMultiSelectPluginKey.getState(state) as readonly string[] | null;
          let anchor: number;
          if (explicit !== null && explicit.length > 0) {
            anchor = -1;
            for (let i = 0; i < state.doc.childCount; i += 1) {
              if (explicit.includes(state.doc.child(i).attrs.id as string)) {
                anchor = i;
                break;
              }
            }
          } else {
            anchor = anchorIndex(state);
          }
          if (anchor < 0) return false;
          const ids = rangeIds(state, anchor, targetIndex);
          const tr = state.tr;
          tr.setMeta(blockMultiSelectPluginKey, { type: 'set', ids } satisfies MultiSelectMeta);
          event.preventDefault();
          view.dispatch(tr);
          return true;
        }

        // 普通点击：清除显式多选，交由 PM 处理选区。
        if (blockMultiSelectPluginKey.getState(state) !== null) {
          const tr = state.tr;
          tr.setMeta(blockMultiSelectPluginKey, { type: 'clear' } satisfies MultiSelectMeta);
          view.dispatch(tr);
        }
        return false;
      },
    },
  },
});

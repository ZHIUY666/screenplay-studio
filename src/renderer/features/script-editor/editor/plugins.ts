import type { ElementKind } from '@core/model/element';
import { Fragment, Slice, type Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { locateBlock } from './mapping';
import { createElementId } from './ids';

/** 右键间隙菜单的打开状态（目标间隙与视口坐标）。 */
export interface InsertMenuState {
  readonly gapIndex: number;
  readonly x: number;
  readonly y: number;
}

export const insertMenuPluginKey = new PluginKey<InsertMenuState | null>('insertMenu');

/** 菜单状态存于 PM 插件，命令与 React 层共享；失焦不清除，重开文档时由重建覆盖。 */
export const insertMenuPlugin = new Plugin<InsertMenuState | null>({
  key: insertMenuPluginKey,
  state: {
    init: () => null,
    apply(tr: Transaction, prev: InsertMenuState | null): InsertMenuState | null {
      const meta = tr.getMeta(insertMenuPluginKey) as InsertMenuState | null | undefined;
      return meta === undefined ? prev : meta;
    },
  },
});

/** 右键块转换菜单状态：目标元素 id、目标块序号（0 起）、当前类型与视口坐标。 */
export interface BlockConvertMenuState {
  readonly elementId: string;
  readonly blockIndex: number;
  readonly currentKind: ElementKind;
  readonly x: number;
  readonly y: number;
}

export const blockConvertMenuPluginKey = new PluginKey<BlockConvertMenuState | null>(
  'blockConvertMenu',
);

/**
 * 右键块转换菜单状态存于 PM 插件；与插入菜单互斥：任一菜单打开时清空另一菜单状态。
 * 只读视图不拦截右键、不打开任何菜单。
 */
export const blockConvertMenuPlugin = new Plugin<BlockConvertMenuState | null>({
  key: blockConvertMenuPluginKey,
  state: {
    init: () => null,
    apply(tr: Transaction, prev: BlockConvertMenuState | null): BlockConvertMenuState | null {
      const meta = tr.getMeta(blockConvertMenuPluginKey) as BlockConvertMenuState | null | undefined;
      return meta === undefined ? prev : meta;
    },
  },
  props: {
    handleDOMEvents: {
      contextmenu(view, event) {
        if (!view.editable) return false;
        const target = event.target as HTMLElement | null;
        const blockEl = target?.closest?.('.sp-block');
        if (!blockEl) return false;
        const { doc } = view.state;
        if (doc.childCount === 0) return false;

        const domId = blockEl.getAttribute('data-element-id');
        let index = -1;
        if (domId !== null) {
          for (let i = 0; i < doc.childCount; i += 1) {
            if (doc.child(i).attrs.id === domId) {
              index = i;
              break;
            }
          }
        }
        // 兜底：按 DOM 位置定位顶层块（jsdom 下 posAtCoords 不可用，不依赖坐标）。
        if (index < 0) {
          let pos: number;
          try {
            pos = view.posAtDOM(target as Node, 0);
          } catch {
            return false;
          }
          if (Number.isNaN(pos) || pos < 0) return false;
          const loc = locateBlock(doc, pos);
          if (!loc) return false;
          index = loc.index;
        }

        const node = doc.child(index);
        const elementId = typeof node.attrs.id === 'string' ? node.attrs.id : '';
        const tr = view.state.tr;
        tr.setMeta(blockConvertMenuPluginKey, {
          elementId,
          blockIndex: index,
          currentKind: node.type.name as ElementKind,
          x: event.clientX,
          y: event.clientY,
        } satisfies BlockConvertMenuState);
        tr.setMeta(insertMenuPluginKey, null);
        event.preventDefault();
        event.stopPropagation();
        view.dispatch(tr);
        return true;
      },
    },
  },
});

function makeGapDom(index: number, nextKind: ElementKind | null): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-gap';
  el.setAttribute('data-testid', 'insert-gap');
  el.setAttribute('data-gap-index', String(index));
  if (nextKind !== null) el.setAttribute('data-next-kind', nextKind);
  el.setAttribute('contenteditable', 'false');
  el.setAttribute('aria-hidden', 'true');
  const handle = document.createElement('span');
  handle.className = 'sp-gap-handle';
  handle.setAttribute('aria-hidden', 'true');
  el.appendChild(handle);
  return el;
}

/**
 * 间隙挂件：首块前、相邻块之间、末块后各一个；空文档在 pos 0 放一个。
 * 挂件自身是流内热区；悬停显示朱砂横线与左端手柄。`data-next-kind` 记录紧随其后的块类型，
 * 挂件 key 随 nextKind 变化，类型转换后 DOM 立即刷新、不会复用旧属性。
 */
export const gapDecorationPlugin = new Plugin({
  props: {
    decorations(state: EditorState): DecorationSet {
      const blockCount = state.doc.childCount;
      const widgets: Decoration[] = [];
      let pos = 0;
      for (let i = 0; i <= blockCount; i += 1) {
        const gapPos = i === blockCount ? state.doc.content.size : pos;
        const nextKind =
          i < blockCount ? (state.doc.child(i).type.name as ElementKind) : null;
        widgets.push(
          Decoration.widget(gapPos, () => makeGapDom(i, nextKind), {
            key: `gap-${i}-${nextKind ?? 'end'}`,
            side: -1,
          }),
        );
        if (i < blockCount) pos += state.doc.child(i).nodeSize;
      }
      return DecorationSet.create(state.doc, widgets);
    },
    handleDOMEvents: {
      contextmenu(view, event) {
        if (!view.editable) return false;
        const target = event.target as HTMLElement | null;
        const gapEl = target?.closest?.('.sp-gap');
        if (!gapEl) return false;
        event.preventDefault();
        event.stopPropagation();
        const gapIndex = Number(gapEl.getAttribute('data-gap-index') ?? '0');
        const tr = view.state.tr;
        tr.setMeta(insertMenuPluginKey, {
          gapIndex,
          x: event.clientX,
          y: event.clientY,
        } satisfies InsertMenuState);
        tr.setMeta(blockConvertMenuPluginKey, null);
        view.dispatch(tr);
        return true;
      },
    },
  },
});

/** 粘贴纯文本：换行转成 hard_break，多行文本不丢换行；跨块粘贴退化为块内软换行。 */
export const clipboardPlugin = new Plugin({
  props: {
    clipboardTextParser(text: string, $context): Slice {
      const schema = $context.doc.type.schema;
      const parts = text.split('\n');
      const nodes: PMNode[] = [];
      parts.forEach((part, i) => {
        if (part.length > 0) nodes.push(schema.text(part));
        if (i < parts.length - 1) nodes.push(schema.nodes.hard_break!.create());
      });
      return new Slice(Fragment.from(nodes), 1, 1);
    },
  },
});

function createUniqueId(kind: ElementKind, taken: ReadonlySet<string>): string {
  let id = createElementId(kind);
  let suffix = 0;
  while (taken.has(id)) {
    suffix += 1;
    id = `${createElementId(kind)}_${suffix}`;
  }
  return id;
}

/**
 * 元素完整性兜底：任何事务后确保每个顶层块都有非空且唯一的 id，
 * 且仅 sceneHeading 可携带非空 number。
 * 用于空文档 DOM 文本输入等绕过命令层的路径（ProseMirror 会用块类型默认 attrs 合成节点）。
 */
export const elementIntegrityPlugin = new Plugin({
  appendTransaction(_transactions, _oldState, newState) {
    const { doc } = newState;
    if (doc.childCount === 0) return null;

    const taken = new Set<string>();
    for (let i = 0; i < doc.childCount; i += 1) {
      const id: unknown = doc.child(i).attrs.id;
      if (typeof id === 'string' && id.length > 0) taken.add(id);
    }

    const seen = new Set<string>();
    const fixes: Array<{
      readonly offset: number;
      readonly node: PMNode;
      readonly attrs: Readonly<Record<string, unknown>>;
    }> = [];
    let offset = 0;

    for (let i = 0; i < doc.childCount; i += 1) {
      const node = doc.child(i);
      const kind = node.type.name as ElementKind;
      const rawId: unknown = node.attrs.id;
      const rawNumber: unknown = node.attrs.number;

      let nextId: string;
      if (typeof rawId === 'string' && rawId.length > 0 && !seen.has(rawId)) {
        nextId = rawId;
      } else {
        nextId = createUniqueId(kind, taken);
        taken.add(nextId);
      }
      seen.add(nextId);

      const nextNumber =
        kind === 'sceneHeading' && typeof rawNumber === 'string' && rawNumber.length > 0
          ? rawNumber
          : null;

      if (nextId !== rawId || nextNumber !== rawNumber) {
        fixes.push({ offset, node, attrs: { ...node.attrs, id: nextId, number: nextNumber } });
      }
      offset += node.nodeSize;
    }

    if (fixes.length === 0) return null;
    const tr = newState.tr;
    for (const fix of fixes) {
      tr.setNodeMarkup(fix.offset, fix.node.type, fix.attrs);
    }
    tr.setMeta('addToHistory', false);
    return tr;
  },
});

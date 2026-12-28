import { closeHistory } from 'prosemirror-history';
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Command } from 'prosemirror-state';
import { collectEditorMatches, type EditorMatch } from './matches';

/** 查找替换插件状态；全部存于插件，不进模型、不进复制文本。 */
export interface FindReplaceState {
  readonly open: boolean;
  readonly query: string;
  readonly replacement: string;
  readonly caseSensitive: boolean;
  /** 当前活动匹配序号（归一化在 [0, total-1]；total 为 0 时为 0）。 */
  readonly activeIndex: number;
}

const initialState: FindReplaceState = {
  open: false,
  query: '',
  replacement: '',
  caseSensitive: false,
  activeIndex: 0,
};

type FindMeta =
  | { readonly type: 'open'; readonly query?: string | undefined }
  | { readonly type: 'close' }
  | { readonly type: 'setQuery'; readonly query: string }
  | { readonly type: 'setReplacement'; readonly replacement: string }
  | { readonly type: 'toggleCase' }
  | { readonly type: 'setActiveIndex'; readonly index: number }
  | { readonly type: 'reset' };

function reduceMeta(prev: FindReplaceState, meta: FindMeta): FindReplaceState {
  switch (meta.type) {
    case 'open':
      return { ...prev, open: true, query: meta.query ?? prev.query, activeIndex: 0 };
    case 'close':
      return { ...prev, open: false };
    case 'setQuery':
      return { ...prev, query: meta.query, activeIndex: 0 };
    case 'setReplacement':
      return { ...prev, replacement: meta.replacement };
    case 'toggleCase':
      return { ...prev, caseSensitive: !prev.caseSensitive, activeIndex: 0 };
    case 'setActiveIndex':
      return { ...prev, activeIndex: meta.index };
    case 'reset':
      return initialState;
  }
}

export const findReplacePluginKey = new PluginKey<FindReplaceState>('findReplace');

/** 读取当前插件状态；插件未挂载时回退初始态。 */
export function getFindState(state: EditorState): FindReplaceState {
  return findReplacePluginKey.getState(state) ?? initialState;
}

/** 当前文档在当前查询下的全部匹配（块内、不跨块）。 */
export function collectMatches(state: EditorState): readonly EditorMatch[] {
  const s = getFindState(state);
  return collectEditorMatches(state.doc, s.query, { caseSensitive: s.caseSensitive });
}

function blockTextAt(state: EditorState, from: number, to: number): string {
  return state.doc.textBetween(from, to, '\n', (leaf) =>
    leaf.type.name === 'hard_break' ? '\n' : '',
  );
}

// ---- 纯事务构造（返回 null 表示无事务 / 无变化）----

/** 打开浮层；`prefill` 为当前选区文本（单行非空时预填）。 */
export function openFindBarTr(state: EditorState, prefill?: string): Transaction | null {
  const tr = state.tr;
  tr.setMeta(findReplacePluginKey, { type: 'open', query: prefill } satisfies FindMeta);
  return tr;
}

export function closeFindBarTr(state: EditorState): Transaction | null {
  const tr = state.tr;
  tr.setMeta(findReplacePluginKey, { type: 'close' } satisfies FindMeta);
  return tr;
}

export function setFindQueryTr(state: EditorState, query: string): Transaction | null {
  const tr = state.tr;
  tr.setMeta(findReplacePluginKey, { type: 'setQuery', query } satisfies FindMeta);
  return tr;
}

export function setFindReplacementTr(state: EditorState, replacement: string): Transaction | null {
  const tr = state.tr;
  tr.setMeta(findReplacePluginKey, { type: 'setReplacement', replacement } satisfies FindMeta);
  return tr;
}

export function toggleCaseSensitiveTr(state: EditorState): Transaction | null {
  const tr = state.tr;
  tr.setMeta(findReplacePluginKey, { type: 'toggleCase' } satisfies FindMeta);
  return tr;
}

export function moveMatchTr(state: EditorState, direction: 1 | -1): Transaction | null {
  const matches = collectMatches(state);
  if (matches.length === 0) return null;
  const s = getFindState(state);
  const next = (s.activeIndex + direction + matches.length) % matches.length;
  const active = matches[next]!;
  const tr = state.tr;
  tr.setMeta(findReplacePluginKey, { type: 'setActiveIndex', index: next } satisfies FindMeta);
  tr.setSelection(TextSelection.create(state.doc, active.from, active.to));
  tr.scrollIntoView();
  return tr;
}

/**
 * 替换当前活动匹配；替换内容与原文相同 → 不产生事务、不标脏。
 * 替换后活动索引指向原位置之后的下一个匹配（无则回落 0）。
 */
export function replaceCurrentMatchTr(state: EditorState): Transaction | null {
  const s = getFindState(state);
  const matches = collectMatches(state);
  if (matches.length === 0) return null;
  const active = matches[Math.min(s.activeIndex, matches.length - 1)]!;
  if (blockTextAt(state, active.from, active.to) === s.replacement) return null;

  const tr = state.tr;
  tr.insertText(s.replacement, active.from, active.to);
  closeHistory(tr);

  // 在替换后的新文档上重算匹配，活动索引落到原位置之后的下一个匹配。
  const nextState = state.apply(tr);
  const nextMatches = collectMatches(nextState);
  if (nextMatches.length > 0) {
    let nextIndex = nextMatches.findIndex((m) => m.from >= active.from);
    if (nextIndex < 0) nextIndex = 0;
    tr.setMeta(findReplacePluginKey, {
      type: 'setActiveIndex',
      index: nextIndex,
    } satisfies FindMeta);
  }
  return tr;
}

/** 全部替换：单事务内从后往前替换避免位置漂移；0 匹配或全部相同 → null。 */
export function replaceAllMatchesTr(state: EditorState): Transaction | null {
  const s = getFindState(state);
  const matches = collectMatches(state);
  if (matches.length === 0) return null;

  const tr = state.tr;
  const reversed = [...matches].reverse();
  let changed = false;
  for (const match of reversed) {
    if (blockTextAt(state, match.from, match.to) === s.replacement) continue;
    tr.insertText(s.replacement, match.from, match.to);
    changed = true;
  }
  if (!changed || !tr.docChanged) return null;
  closeHistory(tr);
  return tr;
}

// ---- ProseMirror Command 包装 ----

export const openFindBarCommand: Command = (state, dispatch) => {
  const sel = state.selection;
  let prefill = '';
  if (!sel.empty) {
    const selected = blockTextAt(state, sel.from, sel.to);
    if (!selected.includes('\n')) prefill = selected;
  }
  const tr = openFindBarTr(state, prefill);
  if (tr) dispatch?.(tr);
  return true;
};

export const closeFindBarCommand: Command = (state, dispatch) => {
  const tr = closeFindBarTr(state);
  if (tr) dispatch?.(tr);
  return true;
};

export const nextMatch: Command = (state, dispatch) => {
  const tr = moveMatchTr(state, 1);
  if (tr) dispatch?.(tr);
  return true;
};

export const prevMatch: Command = (state, dispatch) => {
  const tr = moveMatchTr(state, -1);
  if (tr) dispatch?.(tr);
  return true;
};

export const replaceCurrentMatch: Command = (state, dispatch) => {
  const tr = replaceCurrentMatchTr(state);
  if (tr) dispatch?.(tr);
  return tr !== null;
};

export const replaceAllMatches: Command = (state, dispatch) => {
  const tr = replaceAllMatchesTr(state);
  if (tr) dispatch?.(tr);
  return tr !== null;
};

function buildDecorations(state: EditorState): DecorationSet {
  const s = getFindState(state);
  if (!s.open || s.query === '') return DecorationSet.empty;
  const matches = collectMatches(state);
  if (matches.length === 0) return DecorationSet.empty;
  const active = Math.min(s.activeIndex, matches.length - 1);
  const decos = matches.map((match, index) =>
    Decoration.inline(match.from, match.to, {
      class: index === active ? 'sp-find-match-current' : 'sp-find-match',
    }),
  );
  return DecorationSet.create(state.doc, decos);
}

/** 查找替换插件：状态 + 高亮装饰派生。 */
export const findReplacePlugin = new Plugin<FindReplaceState>({
  key: findReplacePluginKey,
  state: {
    init: () => initialState,
    apply(tr, prev) {
      const meta = tr.getMeta(findReplacePluginKey) as FindMeta | undefined;
      return meta === undefined ? prev : reduceMeta(prev, meta);
    },
  },
  props: {
    decorations: (state) => buildDecorations(state),
  },
});

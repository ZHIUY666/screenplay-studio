import type { ElementKind, ScriptElement } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';
import { history } from 'prosemirror-history';
import { EditorState, TextSelection, type Plugin, type Transaction } from 'prosemirror-state';
import { screenplayToDoc } from '@renderer/features/script-editor/editor/mapping';
import { editorSchema } from '@renderer/features/script-editor/editor/schema';

export function makeElement(
  id: string,
  kind: ElementKind,
  text: string,
  number?: string,
): ScriptElement {
  return number === undefined
    ? { kind, id, text }
    : { kind, id, text, number };
}

export function makeScreenplay(elements: ScriptElement[]): Screenplay {
  return { schemaVersion: 1, id: 'doc-1', meta: { title: '测试剧本' }, elements };
}

/** 选区位置：`start`/`end` 或文档内绝对位置。 */
export function stateFrom(
  elements: ScriptElement[],
  selection: 'start' | 'end' | number = 'start',
): EditorState {
  const doc = screenplayToDoc(makeScreenplay(elements), editorSchema);
  const sel =
    selection === 'end'
      ? TextSelection.atEnd(doc)
      : selection === 'start'
        ? TextSelection.atStart(doc)
        : new TextSelection(doc.resolve(selection), doc.resolve(selection));
  return EditorState.create({ doc, selection: sel, plugins: [history()] });
}

/** 按给定插件构造状态（含 appendTransaction 插件链路，便于模拟真实视图）。 */
export function stateWithPlugins(
  elements: ScriptElement[],
  plugins: readonly Plugin[],
  selection: 'start' | 'end' | number = 'start',
): EditorState {
  const doc = screenplayToDoc(makeScreenplay(elements), editorSchema);
  const sel =
    selection === 'end'
      ? TextSelection.atEnd(doc)
      : selection === 'start'
        ? TextSelection.atStart(doc)
        : new TextSelection(doc.resolve(selection), doc.resolve(selection));
  return EditorState.create({ doc, selection: sel, plugins: [...plugins] });
}

export interface AppliedCommand {
  readonly ok: boolean;
  readonly next: EditorState;
}

/** 执行命令并把事务应用到新状态，便于无头断言。 */
export function applyCommand(
  state: EditorState,
  command: (s: EditorState, d?: (tr: Transaction) => void) => boolean,
): AppliedCommand {
  let next = state;
  const dispatch = (tr: Transaction) => {
    next = next.apply(tr);
  };
  const ok = command(state, dispatch);
  return { ok, next };
}

export function childCount(state: EditorState): number {
  return state.doc.childCount;
}

export function kindAt(state: EditorState, index: number): ElementKind {
  return state.doc.child(index).type.name as ElementKind;
}

export function textAt(state: EditorState, index: number): string {
  const node = state.doc.child(index);
  return node.textBetween(0, node.content.size, '\n', (leaf) =>
    leaf.type.name === 'hard_break' ? '\n' : '',
  );
}

export function idAt(state: EditorState, index: number): string {
  return state.doc.child(index).attrs.id as string;
}

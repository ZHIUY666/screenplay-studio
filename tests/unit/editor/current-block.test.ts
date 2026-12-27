import { describe, expect, it } from 'vitest';
import { history } from 'prosemirror-history';
import type { EditorState, Plugin } from 'prosemirror-state';
import { DecorationSet, type Decoration } from 'prosemirror-view';
import { currentBlockPlugin } from '@renderer/features/script-editor/editor/current-block';
import { stateWithPlugins, makeElement } from './helpers';

const plugins = [history(), currentBlockPlugin];

function decoSet(state: EditorState, plugin: Plugin): DecorationSet {
  const props = plugin.props as { decorations?: (state: EditorState) => DecorationSet };
  return props.decorations?.(state) ?? DecorationSet.empty;
}

function currentDeco(state: EditorState): Decoration[] {
  return decoSet(state, currentBlockPlugin).find(0, state.doc.content.size);
}

function decoAttrs(deco: Decoration): Record<string, unknown> {
  return (deco as unknown as { type: { attrs?: Record<string, unknown> } }).type.attrs ?? {};
}

function currentBlockId(state: EditorState): string | null {
  const decos = currentDeco(state);
  expect(decos).toHaveLength(1);
  const deco = decos[0]!;
  const node = state.doc.nodeAt(deco.from);
  return (node?.attrs.id as string) ?? null;
}

describe('currentBlockPlugin 当前块指示', () => {
  it('空文档无装饰', () => {
    const state = stateWithPlugins([], plugins);
    expect(currentDeco(state)).toHaveLength(0);
  });

  it('选区在首块：只标首块，class 为 sp-block-current', () => {
    const state = stateWithPlugins(
      [makeElement('e1', 'action', '一'), makeElement('e2', 'character', '二')],
      plugins,
      'start',
    );
    expect(currentBlockId(state)).toBe('e1');
    const deco = currentDeco(state)[0]!;
    expect(decoAttrs(deco).class).toBe('sp-block-current');
  });

  it('选区移动到第二块后指示跟随', () => {
    const elements = [makeElement('e1', 'action', '一'), makeElement('e2', 'character', '二')];
    const seed = stateWithPlugins(elements, plugins, 'start');
    const secondStart = seed.doc.child(0).nodeSize;
    const state = stateWithPlugins(elements, plugins, secondStart + 1);
    expect(currentBlockId(state)).toBe('e2');
  });

  it('跨块选区只标 $from 所在块', () => {
    const state = stateWithPlugins(
      [
        makeElement('e1', 'action', '一'),
        makeElement('e2', 'character', '二'),
        makeElement('e3', 'dialogue', '三'),
      ],
      plugins,
      1,
    );
    expect(currentBlockId(state)).toBe('e1');
  });
});

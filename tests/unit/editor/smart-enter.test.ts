import type { ElementKind } from '@core/model/element';
import { describe, expect, it } from 'vitest';
import { history } from 'prosemirror-history';
import { EditorState, TextSelection } from 'prosemirror-state';
import { insertActionBelow } from '@renderer/features/script-editor/commands/insert-between';
import { smartNew, softBreak } from '@renderer/features/script-editor/commands/smart-enter';
import {
  applyCommand,
  childCount,
  idAt,
  kindAt,
  makeElement,
  stateFrom,
  textAt,
} from './helpers';

describe('Enter 智能新建（下一类型表）', () => {
  const table: ReadonlyArray<readonly [ElementKind, ElementKind]> = [
    ['sceneHeading', 'action'],
    ['action', 'action'],
    ['character', 'dialogue'],
    ['parenthetical', 'dialogue'],
    ['dialogue', 'character'],
    ['transition', 'sceneHeading'],
  ];

  it.each(table)('光标在 %s 块尾 Enter 新建 %s', (kind, nextKind) => {
    const state = stateFrom([makeElement('e1', kind, 'text')], 'end');
    const res = applyCommand(state, (s, d) => smartNew(s, d));
    expect(res.ok).toBe(true);
    expect(childCount(res.next)).toBe(2);
    expect(kindAt(res.next, 1)).toBe(nextKind);
    expect(textAt(res.next, 1)).toBe('');
  });

  it('空块开头即末尾：Enter 仍按下一类型新建', () => {
    const state = stateFrom([makeElement('e1', 'character', '')], 'end');
    const res = applyCommand(state, (s, d) => smartNew(s, d));
    expect(childCount(res.next)).toBe(2);
    expect(kindAt(res.next, 1)).toBe('dialogue');
  });

  it('空文档 Enter 插入首个 action', () => {
    const state = stateFrom([]);
    const res = applyCommand(state, (s, d) => smartNew(s, d));
    expect(childCount(res.next)).toBe(1);
    expect(kindAt(res.next, 0)).toBe('action');
  });
});

describe('Enter 文本中间拆分', () => {
  it('原块保留 id 与前段，新块新 id 承载后段，id 唯一', () => {
    const state = stateFrom([makeElement('e1', 'action', 'abcdef')], 'start');
    const pos = 1 + 3;
    const sel = new TextSelection(state.doc.resolve(pos), state.doc.resolve(pos));
    const mid = EditorState.create({ doc: state.doc, selection: sel, plugins: [history()] });
    const res = applyCommand(mid, (s, d) => smartNew(s, d));
    expect(childCount(res.next)).toBe(2);
    expect(textAt(res.next, 0)).toBe('abc');
    expect(idAt(res.next, 0)).toBe('e1');
    expect(textAt(res.next, 1)).toBe('def');
    expect(idAt(res.next, 1)).not.toBe('e1');
    expect(idAt(res.next, 1)).toMatch(/^action_/);
  });

  it('有选区 Enter 先删除选区，再按删除处拆分', () => {
    const state = stateFrom([makeElement('e1', 'action', 'abcdef')], 'start');
    const $from = state.doc.resolve(1 + 1);
    const $to = state.doc.resolve(1 + 3);
    const sel = new TextSelection($from, $to);
    const mid = EditorState.create({ doc: state.doc, selection: sel, plugins: [history()] });
    const res = applyCommand(mid, (s, d) => smartNew(s, d));
    expect(childCount(res.next)).toBe(2);
    expect(textAt(res.next, 0)).toBe('a');
    expect(textAt(res.next, 1)).toBe('def');
  });
});

describe('Shift+Enter 软换行', () => {
  it('块内插入 hard_break，元素数不变', () => {
    const state = stateFrom([makeElement('e1', 'action', 'ab')], 'end');
    const res = applyCommand(state, (s, d) => softBreak(s, d));
    expect(res.ok).toBe(true);
    expect(childCount(res.next)).toBe(1);
    expect(textAt(res.next, 0)).toBe('ab\n');
  });
});

describe('Mod+Enter 插入动作', () => {
  it('在当前块下方插入空 action（含末块场景）', () => {
    const state = stateFrom([
      makeElement('e1', 'action', 'one'),
      makeElement('e2', 'dialogue', 'two'),
    ]);
    const res = applyCommand(state, (s, d) => insertActionBelow(s, d));
    expect(childCount(res.next)).toBe(3);
    expect(kindAt(res.next, 1)).toBe('action');
    expect(textAt(res.next, 1)).toBe('');
  });

  it('空文档插入首个 action', () => {
    const state = stateFrom([]);
    const res = applyCommand(state, (s, d) => insertActionBelow(s, d));
    expect(childCount(res.next)).toBe(1);
    expect(kindAt(res.next, 0)).toBe('action');
  });
});

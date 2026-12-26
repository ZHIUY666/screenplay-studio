import { describe, expect, it } from 'vitest';
import { undo } from 'prosemirror-history';
import {
  convertBlockAt,
  convertBlockById,
  convertBlockKind,
  cycleBlockKind,
} from '@renderer/features/script-editor/commands/convert-kind';
import { applyCommand, childCount, idAt, kindAt, makeElement, stateFrom, textAt } from './helpers';

describe('类型转换', () => {
  it('转换保留 id/文本，一步撤销恢复原 kind 与 id', () => {
    const state = stateFrom([makeElement('e1', 'action', 'hello')]);
    const res = applyCommand(state, (s, d) => convertBlockKind(s, d, 'character'));
    expect(res.ok).toBe(true);
    expect(kindAt(res.next, 0)).toBe('character');
    expect(textAt(res.next, 0)).toBe('hello');
    expect(idAt(res.next, 0)).toBe('e1');

    const undone = applyCommand(res.next, (s, d) => undo(s, d));
    expect(kindAt(undone.next, 0)).toBe('action');
    expect(idAt(undone.next, 0)).toBe('e1');
  });

  it('已是目标类型时返回 true 且不产生撤销步', () => {
    const state = stateFrom([makeElement('e1', 'action', 'x')]);
    const res = applyCommand(state, (s, d) => convertBlockKind(s, d, 'action'));
    expect(res.ok).toBe(true);
    expect(childCount(res.next)).toBe(1);
    expect(idAt(res.next, 0)).toBe('e1');
  });
});

describe('convertBlockAt（按位置）', () => {
  it('转换指定位置所在块，与选区无关；保留 id/文本，清空 number', () => {
    const state = stateFrom(
      [
        makeElement('e1', 'action', 'one'),
        makeElement('e2', 'sceneHeading', 'TWO', '1'),
      ],
      'start',
    );
    const secondStart = state.doc.child(0).nodeSize;
    const res = applyCommand(state, (s, d) => convertBlockAt(s, d, secondStart, 'dialogue'));
    expect(res.ok).toBe(true);
    expect(kindAt(res.next, 1)).toBe('dialogue');
    expect(textAt(res.next, 1)).toBe('TWO');
    expect(idAt(res.next, 1)).toBe('e2');
    expect(kindAt(res.next, 0)).toBe('action');
    expect(res.next.doc.child(1).attrs.number).toBeNull();
  });

  it('同类返回 true 且不 dispatch 事务；空文档返回 false', () => {
    const state = stateFrom([makeElement('e1', 'action', 'x')]);
    let dispatched = false;
    const ok = convertBlockAt(
      state,
      () => {
        dispatched = true;
      },
      state.selection.from,
      'action',
    );
    expect(ok).toBe(true);
    expect(dispatched).toBe(false);

    const empty = stateFrom([]);
    expect(convertBlockAt(empty, undefined, 0, 'action')).toBe(false);
  });

  it('一步撤销恢复原类型 / id / 文本', () => {
    const state = stateFrom([
      makeElement('e1', 'action', 'one'),
      makeElement('e2', 'character', 'two'),
    ]);
    const secondStart = state.doc.child(0).nodeSize;
    const res = applyCommand(state, (s, d) => convertBlockAt(s, d, secondStart, 'transition'));
    const undone = applyCommand(res.next, (s, d) => undo(s, d));
    expect(kindAt(undone.next, 1)).toBe('character');
    expect(idAt(undone.next, 1)).toBe('e2');
    expect(textAt(undone.next, 1)).toBe('two');
  });
});

describe('convertBlockById（按元素 id）', () => {
  it('命中目标块并转换；未命中返回 false 且不改文档', () => {
    const state = stateFrom([
      makeElement('e1', 'action', 'one'),
      makeElement('e2', 'character', 'two'),
    ]);
    const res = applyCommand(state, (s, d) => convertBlockById(s, d, 'e2', 'dialogue'));
    expect(res.ok).toBe(true);
    expect(kindAt(res.next, 1)).toBe('dialogue');
    expect(idAt(res.next, 1)).toBe('e2');
    expect(textAt(res.next, 1)).toBe('two');

    const miss = applyCommand(state, (s, d) => convertBlockById(s, d, 'nope', 'dialogue'));
    expect(miss.ok).toBe(false);
    expect(childCount(miss.next)).toBe(2);
    expect(kindAt(miss.next, 1)).toBe('character');
  });
});

describe('循环切换', () => {
  it('Tab 正向循环，Shift+Tab 反向，六类之间回绕', () => {
    const state = stateFrom([makeElement('e1', 'action', 'x')]);
    const fwd = applyCommand(state, (s, d) => cycleBlockKind(s, d, 1));
    expect(kindAt(fwd.next, 0)).toBe('character');

    const back = applyCommand(fwd.next, (s, d) => cycleBlockKind(s, d, -1));
    expect(kindAt(back.next, 0)).toBe('action');

    const wrap = applyCommand(
      stateFrom([makeElement('e2', 'transition', 'x')]),
      (s, d) => cycleBlockKind(s, d, 1),
    );
    expect(kindAt(wrap.next, 0)).toBe('sceneHeading');
  });
});

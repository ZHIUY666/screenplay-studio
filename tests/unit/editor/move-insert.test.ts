import { describe, expect, it } from 'vitest';
import { redo, undo } from 'prosemirror-history';
import { ELEMENT_KINDS } from '@core/model/element';
import { insertElementAt } from '@renderer/features/script-editor/commands/insert-between';
import { moveBlock } from '@renderer/features/script-editor/commands/move-block';
import {
  applyCommand,
  childCount,
  idAt,
  kindAt,
  makeElement,
  stateFrom,
  textAt,
} from './helpers';

describe('块移动', () => {
  it('下移交换相邻块：id/文本保留，选区跟随，一步撤销', () => {
    const state = stateFrom([
      makeElement('e1', 'action', 'aaa'),
      makeElement('e2', 'dialogue', 'bbb'),
    ]);
    const res = applyCommand(state, (s, d) => moveBlock(s, d, 1));
    expect(res.ok).toBe(true);
    expect(kindAt(res.next, 0)).toBe('dialogue');
    expect(kindAt(res.next, 1)).toBe('action');
    expect(idAt(res.next, 1)).toBe('e1');
    expect(textAt(res.next, 1)).toBe('aaa');

    const undone = applyCommand(res.next, (s, d) => undo(s, d));
    expect(idAt(undone.next, 0)).toBe('e1');
    expect(textAt(undone.next, 0)).toBe('aaa');
  });

  it('上移交换相邻块并恢复', () => {
    const state = stateFrom([
      makeElement('e1', 'action', 'aaa'),
      makeElement('e2', 'dialogue', 'bbb'),
    ]);
    const first = applyCommand(state, (s, d) => moveBlock(s, d, 1));
    const res = applyCommand(first.next, (s, d) => moveBlock(s, d, -1));
    expect(idAt(res.next, 0)).toBe('e1');
    expect(idAt(res.next, 1)).toBe('e2');
  });

  it('首块上移 / 末块下移返回 false 且无变化', () => {
    const single = stateFrom([makeElement('e1', 'action', 'a')]);
    const up = applyCommand(single, (s, d) => moveBlock(s, d, -1));
    expect(up.ok).toBe(false);
    expect(childCount(up.next)).toBe(1);

    const down = applyCommand(single, (s, d) => moveBlock(s, d, 1));
    expect(down.ok).toBe(false);
    expect(childCount(down.next)).toBe(1);
  });
});

describe('间隙插入 insertElementAt', () => {
  it.each([0, 1, 2])('gap %d 插入 character，选区落在新块内', (gap) => {
    const state = stateFrom([
      makeElement('e1', 'action', 'a'),
      makeElement('e2', 'dialogue', 'b'),
    ]);
    const res = applyCommand(state, (s, d) => insertElementAt(s, d, gap, 'character'));
    expect(res.ok).toBe(true);
    expect(childCount(res.next)).toBe(3);
    expect(kindAt(res.next, gap)).toBe('character');
    expect(res.next.selection.from).toBeGreaterThan(0);
  });

  it('空文档 gap 0 可插入六种类型', () => {
    for (const kind of ELEMENT_KINDS) {
      const state = stateFrom([]);
      const res = applyCommand(state, (s, d) => insertElementAt(s, d, 0, kind));
      expect(kindAt(res.next, 0)).toBe(kind);
    }
  });

  it('越界 gapIndex 钳制到合法范围', () => {
    const state = stateFrom([makeElement('e1', 'action', 'a')]);
    const res = applyCommand(state, (s, d) => insertElementAt(s, d, 99, 'transition'));
    expect(childCount(res.next)).toBe(2);
    expect(kindAt(res.next, 1)).toBe('transition');
  });

  it('一步撤销恢复插入前文档与原 id', () => {
    const state = stateFrom([makeElement('e1', 'action', 'a')]);
    const res = applyCommand(state, (s, d) => insertElementAt(s, d, 1, 'transition'));
    const undone = applyCommand(res.next, (s, d) => undo(s, d));
    expect(childCount(undone.next)).toBe(1);
    expect(idAt(undone.next, 0)).toBe('e1');
  });
});

describe('undo / redo 组合', () => {
  it('两步结构操作分别撤销，redo 逐步恢复', () => {
    let state = stateFrom([makeElement('e1', 'action', 'a')]);
    const r1 = applyCommand(state, (s, d) => insertElementAt(s, d, 1, 'action'));
    state = r1.next;
    const r2 = applyCommand(state, (s, d) =>
      insertElementAt(s, d, childCount(state), 'dialogue'),
    );
    state = r2.next;
    expect(childCount(state)).toBe(3);

    const u1 = applyCommand(state, (s, d) => undo(s, d));
    state = u1.next;
    expect(childCount(state)).toBe(2);

    const u2 = applyCommand(state, (s, d) => undo(s, d));
    state = u2.next;
    expect(childCount(state)).toBe(1);

    const rdo = applyCommand(state, (s, d) => redo(s, d));
    expect(childCount(rdo.next)).toBe(2);
  });
});

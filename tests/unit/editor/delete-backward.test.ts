import { describe, expect, it } from 'vitest';
import { history } from 'prosemirror-history';
import { EditorState, TextSelection } from 'prosemirror-state';
import { undo } from 'prosemirror-history';
import { deleteBackward } from '@renderer/features/script-editor/commands/delete-backward';
import {
  applyCommand,
  childCount,
  idAt,
  makeElement,
  stateFrom,
  textAt,
} from './helpers';

function stateAtBlockStart(
  elements: ReturnType<typeof makeElement>[],
  index: number,
): EditorState {
  const state = stateFrom(elements, 'start');
  let pos = 0;
  for (let i = 0; i < index; i += 1) pos += state.doc.child(i).nodeSize;
  const sel = new TextSelection(state.doc.resolve(pos + 1), state.doc.resolve(pos + 1));
  return EditorState.create({ doc: state.doc, selection: sel, plugins: [history()] });
}

describe('Backspace 块首行为', () => {
  it('非空块合并到前一块：保留前一块 kind/id/attrs，光标在合并点', () => {
    const state = stateAtBlockStart(
      [makeElement('e1', 'action', 'aaa'), makeElement('e2', 'dialogue', 'bbb')],
      1,
    );
    const res = applyCommand(state, (s, d) => deleteBackward(s, d));
    expect(res.ok).toBe(true);
    expect(childCount(res.next)).toBe(1);
    expect(textAt(res.next, 0)).toBe('aaabbb');
    expect(idAt(res.next, 0)).toBe('e1');
  });

  it('空块删除：前一块保留，光标落到前一块末尾', () => {
    const state = stateAtBlockStart(
      [makeElement('e1', 'action', 'aaa'), makeElement('e2', 'dialogue', '')],
      1,
    );
    const res = applyCommand(state, (s, d) => deleteBackward(s, d));
    expect(childCount(res.next)).toBe(1);
    expect(textAt(res.next, 0)).toBe('aaa');
    expect(idAt(res.next, 0)).toBe('e1');
  });

  it('首块非空：块首退格不做跨块合并', () => {
    const state = stateAtBlockStart([makeElement('e1', 'action', 'aaa')], 0);
    const res = applyCommand(state, (s, d) => deleteBackward(s, d));
    expect(res.ok).toBe(true);
    expect(childCount(res.next)).toBe(1);
    expect(textAt(res.next, 0)).toBe('aaa');
  });

  it('首块且唯一空块：允许删除得到空文档', () => {
    const state = stateAtBlockStart([makeElement('e1', 'action', '')], 0);
    const res = applyCommand(state, (s, d) => deleteBackward(s, d));
    expect(res.ok).toBe(true);
    expect(childCount(res.next)).toBe(0);
  });

  it('不在块首时返回 false，交还 PM 默认删字符', () => {
    const state = stateFrom([makeElement('e1', 'action', 'abc')], 'end');
    const res = applyCommand(state, (s, d) => deleteBackward(s, d));
    expect(res.ok).toBe(false);
    expect(childCount(res.next)).toBe(1);
  });

  it('合并一步撤销恢复两块', () => {
    const state = stateAtBlockStart(
      [makeElement('e1', 'action', 'aaa'), makeElement('e2', 'dialogue', 'bbb')],
      1,
    );
    const merged = applyCommand(state, (s, d) => deleteBackward(s, d));
    const undone = applyCommand(merged.next, (s, d) => undo(s, d));
    expect(childCount(undone.next)).toBe(2);
    expect(idAt(undone.next, 1)).toBe('e2');
  });
});

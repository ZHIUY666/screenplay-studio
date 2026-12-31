import { describe, expect, it } from 'vitest';
import { TextSelection, type EditorState } from 'prosemirror-state';
import { idAt, makeElement, makeScreenplay, stateWithPlugins } from './helpers';
import { screenplayToDoc } from '@renderer/features/script-editor/editor/mapping';
import { editorSchema } from '@renderer/features/script-editor/editor/schema';
import { blockStartPos } from '@renderer/features/script-editor/operations/block-ops';
import { blockMultiSelectPlugin } from '@renderer/features/script-editor/multiselect/plugin';
import { sceneNumberAutoFillPlugin } from '@renderer/features/script-editor/editor/scene-number';
import { blockMultiSelectPluginKey } from '@renderer/features/script-editor/multiselect/selection';
import {
  getSelectedBlockIndices,
  selectedBlockIndicesFromSelection,
} from '@renderer/features/script-editor/multiselect/selection';
import {
  convertSelectedBlocks,
  deleteSelectedBlocks,
  moveSelectedBlocks,
} from '@renderer/features/script-editor/multiselect/batch-ops';
import {
  hasDeleteShortcutModifier,
  hasExplicitBlockSelection,
} from '@renderer/features/script-editor/multiselect/shortcut-guard';

const elements = [
  makeElement('b1', 'action', '第一段'),
  makeElement('b2', 'action', '第二段'),
  makeElement('b3', 'action', '第三段'),
];

function selectExplicit(state: EditorState, ids: readonly string[]): EditorState {
  const tr = state.tr;
  tr.setMeta(blockMultiSelectPluginKey, { type: 'set', ids });
  return state.apply(tr);
}

function stateWithSelection(from: number, to: number): EditorState {
  const base = stateWithPlugins(elements, [blockMultiSelectPlugin]);
  const tr = base.tr;
  tr.setSelection(new TextSelection(base.doc.resolve(from), base.doc.resolve(to)));
  return base.apply(tr);
}

describe('选区派生多选', () => {
  it('同一块内不派生多选', () => {
    const doc = screenplayToDoc(makeScreenplay(elements), editorSchema);
    const start = blockStartPos(doc, 0) + 1;
    const state = stateWithPlugins(elements, [blockMultiSelectPlugin], start);
    expect(selectedBlockIndicesFromSelection(state)).toEqual([]);
  });

  it('跨两块的选区派生为闭区间索引', () => {
    const doc = screenplayToDoc(makeScreenplay(elements), editorSchema);
    const from = blockStartPos(doc, 0) + 1;
    const to = blockStartPos(doc, 2);
    const state = stateWithSelection(from, to);
    expect(selectedBlockIndicesFromSelection(state)).toEqual([0, 1]);
  });
});

describe('显式多选集合', () => {
  it('set 元数据保存元素 id，getSelectedBlockIndices 映射到当前索引', () => {
    const state = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), [
      'b2',
      'b3',
    ]);
    expect(getSelectedBlockIndices(state)).toEqual([1, 2]);
  });

  it('clear 元数据清除显式集合', () => {
    const afterSet = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), ['b2']);
    expect(getSelectedBlockIndices(afterSet)).toEqual([1]);
    const clearTr = afterSet.tr;
    clearTr.setMeta(blockMultiSelectPluginKey, { type: 'clear' });
    const afterClear = afterSet.apply(clearTr);
    expect(getSelectedBlockIndices(afterClear)).toEqual([]);
  });
});

describe('批量上移 / 下移', () => {
  it('选中块整体与上一块交换一位，保留 id 与相对顺序', () => {
    const next = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), ['b2', 'b3']);
    const tr = moveSelectedBlocks(next, 'up');
    expect(tr).not.toBeNull();
    const applied = next.apply(tr!);
    expect(applied.doc.child(0).attrs.id).toBe('b2');
    expect(applied.doc.child(1).attrs.id).toBe('b3');
    expect(applied.doc.child(2).attrs.id).toBe('b1');
  });

  it('首块不可上移，返回 null', () => {
    const next = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), ['b1']);
    expect(moveSelectedBlocks(next, 'up')).toBeNull();
  });

  it('末块不可下移，返回 null', () => {
    const next = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), ['b3']);
    expect(moveSelectedBlocks(next, 'down')).toBeNull();
  });

  it('跨块选区派生的多选上移后写回显式集合，全部选中块保持选中', () => {
    const doc = screenplayToDoc(makeScreenplay(elements), editorSchema);
    const state = stateWithSelection(blockStartPos(doc, 1) + 1, blockStartPos(doc, 3));
    expect(getSelectedBlockIndices(state)).toEqual([1, 2]);
    const tr = moveSelectedBlocks(state, 'up');
    expect(tr).not.toBeNull();
    const applied = state.apply(tr!);
    expect([idAt(applied, 0), idAt(applied, 1), idAt(applied, 2)]).toEqual(['b2', 'b3', 'b1']);
    expect(blockMultiSelectPluginKey.getState(applied)).toEqual(['b2', 'b3']);
    expect(getSelectedBlockIndices(applied)).toEqual([0, 1]);
  });

  it('连续上移/下移后仍保持整组选中', () => {
    const next = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), [
      'b2',
      'b3',
    ]);
    const up = next.apply(moveSelectedBlocks(next, 'up')!);
    expect(getSelectedBlockIndices(up)).toEqual([0, 1]);
    const downTr = moveSelectedBlocks(up, 'down');
    expect(downTr).not.toBeNull();
    const down = up.apply(downTr!);
    expect([idAt(down, 0), idAt(down, 1), idAt(down, 2)]).toEqual(['b1', 'b2', 'b3']);
    expect(getSelectedBlockIndices(down)).toEqual([1, 2]);
  });

  it('批量转换为场景标题触发自动补号后仍保持整组选中', () => {
    const state = stateWithPlugins(
      elements,
      [sceneNumberAutoFillPlugin, blockMultiSelectPlugin],
    );
    const selected = selectExplicit(state, ['b1', 'b2', 'b3']);
    const tr = convertSelectedBlocks(selected, 'sceneHeading');
    expect(tr).not.toBeNull();
    const applied = selected.apply(tr!);
    expect(applied.doc.child(0).attrs.number).toBe('1');
    expect(applied.doc.child(1).attrs.number).toBe('2');
    expect(applied.doc.child(2).attrs.number).toBe('3');
    expect(blockMultiSelectPluginKey.getState(applied)).toEqual(['b1', 'b2', 'b3']);
    expect(getSelectedBlockIndices(applied)).toEqual([0, 1, 2]);
  });
});

describe('批量删除', () => {
  it('删除选中块，保留其余块 id', () => {
    const next = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), ['b1', 'b3']);
    const tr = deleteSelectedBlocks(next);
    expect(tr).not.toBeNull();
    const applied = next.apply(tr!);
    expect(applied.doc.childCount).toBe(1);
    expect(applied.doc.child(0).attrs.id).toBe('b2');
  });
});

describe('批量转换', () => {
  it('把选中块转为对白，保留 id 与文本，清除 number', () => {
    const numbered = [
      makeElement('b1', 'action', '第一段', '1'),
      makeElement('b2', 'action', '第二段'),
    ];
    const next = selectExplicit(stateWithPlugins(numbered, [blockMultiSelectPlugin]), ['b1', 'b2']);
    const tr = convertSelectedBlocks(next, 'dialogue');
    expect(tr).not.toBeNull();
    const applied = next.apply(tr!);
    expect(applied.doc.child(0).type.name).toBe('dialogue');
    expect(applied.doc.child(0).attrs.id).toBe('b1');
    expect(applied.doc.child(0).attrs.number).toBeNull();
    expect(applied.doc.child(1).type.name).toBe('dialogue');
  });

  it('全部已是目标类型时返回 null（无事务）', () => {
    const dialogue = [makeElement('b1', 'dialogue', '台词')];
    const next = selectExplicit(stateWithPlugins(dialogue, [blockMultiSelectPlugin]), ['b1']);
    expect(convertSelectedBlocks(next, 'dialogue')).toBeNull();
  });
});

describe('Delete 快捷键显式选择判定', () => {
  it('显式集合非空（含仅 1 块）才判定为显式块选择', () => {
    const one = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), ['b2']);
    expect(hasExplicitBlockSelection(one)).toBe(true);
    const many = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), ['b1', 'b3']);
    expect(hasExplicitBlockSelection(many)).toBe(true);
  });

  it('跨块文本选区派生的多选不算显式块选择', () => {
    const doc = screenplayToDoc(makeScreenplay(elements), editorSchema);
    const derived = stateWithSelection(blockStartPos(doc, 0) + 1, blockStartPos(doc, 2));
    expect(hasExplicitBlockSelection(derived)).toBe(false);
  });

  it('清除显式集合后判定为 false', () => {
    const afterSet = selectExplicit(stateWithPlugins(elements, [blockMultiSelectPlugin]), ['b2']);
    const clearTr = afterSet.tr;
    clearTr.setMeta(blockMultiSelectPluginKey, { type: 'clear' });
    expect(hasExplicitBlockSelection(afterSet.apply(clearTr))).toBe(false);
  });

  it('Delete 快捷键不响应 Ctrl/Cmd/Alt/Shift 修饰键组合', () => {
    expect(hasDeleteShortcutModifier({ key: 'Delete' } as unknown as KeyboardEvent)).toBe(false);
    for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const) {
      expect(
        hasDeleteShortcutModifier({ key: 'Delete', [mod]: true } as unknown as KeyboardEvent),
      ).toBe(true);
    }
  });
});

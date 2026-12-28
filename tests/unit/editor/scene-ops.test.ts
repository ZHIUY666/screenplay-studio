import { describe, expect, it } from 'vitest';
import { history, undo } from 'prosemirror-history';
import type { EditorState } from 'prosemirror-state';
import { validateScreenplayInvariants } from '@core/model/invariants';
import { docToScreenplay } from '@renderer/features/script-editor/editor/mapping';
import {
  blockStartPos,
  cloneBlockWithFreshIds,
  collectDocElementIds,
  createUniqueElementIdFactory,
  reorderTopLevelBlocks,
} from '@renderer/features/script-editor/operations/block-ops';
import {
  deleteScene,
  duplicateScene,
  moveScene,
  moveSceneTo,
} from '@renderer/features/script-editor/scene-nav/scene-ops';
import { makeElement, stateWithPlugins, textAt, idAt, kindAt } from './helpers';

const elements = [
  makeElement('h1', 'sceneHeading', 'INT. 便利店 - 夜', '1'),
  makeElement('a1', 'action', '货架上摆着饮料'),
  makeElement('h2', 'sceneHeading', 'INT. 后巷 - 日', '2'),
  makeElement('a2', 'action', '雨后的台阶'),
  makeElement('h3', 'sceneHeading', 'EXT. 街道 - 夜', '3'),
];

function freshState(): EditorState {
  return stateWithPlugins(elements, [history()]);
}

function idsOf(state: EditorState): string[] {
  const ids: string[] = [];
  state.doc.forEach((node) => ids.push(node.attrs.id as string));
  return ids;
}

function applyUndo(state: EditorState): EditorState {
  let next = state;
  undo(state, (tr) => {
    next = next.apply(tr);
  });
  return next;
}

function expectValid(state: EditorState): void {
  const screenplay = docToScreenplay(state.doc, {
    schemaVersion: 1,
    id: 'doc-1',
    meta: { title: '测试剧本' },
  });
  expect(validateScreenplayInvariants(screenplay)).toEqual([]);
}

describe('block-ops', () => {
  it('collectDocElementIds 收集全部顶层块 id', () => {
    const state = freshState();
    expect([...collectDocElementIds(state.doc)].sort()).toEqual(['a1', 'a2', 'h1', 'h2', 'h3']);
  });

  it('createUniqueElementIdFactory 避让已有 id，重复分配加后缀', () => {
    const state = freshState();
    const factory = createUniqueElementIdFactory(state.doc, () => 'dup');
    const first = factory('action');
    const second = factory('action');
    expect(first).not.toBe(second);
    expect(second).toMatch(/^dup_\d+$/);
  });

  it('blockStartPos 返回第 index 个顶层块前的位置', () => {
    const state = freshState();
    expect(blockStartPos(state.doc, 0)).toBe(0);
    expect(blockStartPos(state.doc, 1)).toBe(state.doc.child(0).nodeSize);
  });

  it('reorderTopLevelBlocks 按给定排列重排；非法排列 / 同序返回 null', () => {
    const state = freshState();
    const tr = reorderTopLevelBlocks(state, [2, 3, 0, 1, 4]);
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(idAt(next, 0)).toBe('h2');
    expect(idAt(next, 1)).toBe('a2');
    expect(idAt(next, 2)).toBe('h1');

    expect(reorderTopLevelBlocks(state, [0, 1, 2, 3, 4])).toBeNull();
    expect(reorderTopLevelBlocks(state, [0, 1, 2, 3])).toBeNull();
    expect(reorderTopLevelBlocks(state, [0, 0, 2, 3, 4])).toBeNull();
  });

  it('cloneBlockWithFreshIds 保留正文，分配新 id；override.number 置空', () => {
    const state = freshState();
    const heading = state.doc.child(0);
    const factory = createUniqueElementIdFactory(state.doc, () => 'new-id');
    const clone = cloneBlockWithFreshIds(heading, factory, { number: null });
    expect(clone.attrs.id).not.toBe('h1');
    expect(clone.attrs.number).toBeNull();
    expect(clone.textContent).toBe(heading.textContent);

    const kept = cloneBlockWithFreshIds(heading, factory);
    expect(kept.attrs.number).toBe('1');
  });
});

describe('moveScene', () => {
  it('上移整场：与相邻场景整场交换，id / 文本 / 手写场号不变', () => {
    const state = freshState();
    const tr = moveScene(state, 2, 'up');
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(idsOf(next)).toEqual(['h2', 'a2', 'h1', 'a1', 'h3']);
    expect(textAt(next, 0)).toBe('INT. 后巷 - 日');
    expect(textAt(next, 2)).toBe('INT. 便利店 - 夜');
    expectValid(next);
  });

  it('下移整场：源场景移动到相邻场景之后', () => {
    const state = freshState();
    const tr = moveScene(state, 0, 'down');
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(idsOf(next)).toEqual(['h2', 'a2', 'h1', 'a1', 'h3']);
    expectValid(next);
  });

  it('边界返回 null：第一场上移、最后一场下移', () => {
    const state = freshState();
    expect(moveScene(state, 0, 'up')).toBeNull();
    expect(moveScene(state, 4, 'down')).toBeNull();
  });

  it('起始块不是场景标题返回 null', () => {
    const state = freshState();
    expect(moveScene(state, 1, 'up')).toBeNull();
    expect(moveScene(state, 1, 'down')).toBeNull();
  });

  it('单事务一步撤销后与原文档深度相等', () => {
    const state = freshState();
    const originalJson = state.doc.toJSON();
    const tr = moveScene(state, 2, 'up');
    const next = state.apply(tr!);
    const undone = applyUndo(next);
    expect(undone.doc.toJSON()).toEqual(originalJson);
  });
});

describe('duplicateScene', () => {
  it('在源场景之后插入副本：全新 id、标题场号置空、正文保留', () => {
    const state = freshState();
    const tr = duplicateScene(state, 0);
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(next.doc.childCount).toBe(7);
    expect(idAt(next, 2)).not.toBe('h1');
    expect(next.doc.child(2).attrs.number).toBeNull();
    expect(textAt(next, 2)).toBe('INT. 便利店 - 夜');
    expect(textAt(next, 3)).toBe('货架上摆着饮料');
    expectValid(next);
  });

  it('副本与源场景 id 互不重复', () => {
    const state = freshState();
    const next = state.apply(duplicateScene(state, 0)!);
    const ids = idsOf(next);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('单事务一步撤销后与原文档深度相等', () => {
    const state = freshState();
    const originalJson = state.doc.toJSON();
    const next = state.apply(duplicateScene(state, 0)!);
    const undone = applyUndo(next);
    expect(undone.doc.toJSON()).toEqual(originalJson);
  });

  it('起始块不是场景标题返回 null', () => {
    expect(duplicateScene(freshState(), 1)).toBeNull();
  });
});

describe('deleteScene', () => {
  it('删除整场（标题 + 内容），后续场景上移', () => {
    const state = freshState();
    const tr = deleteScene(state, 2);
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(next.doc.childCount).toBe(3);
    expect(kindAt(next, 1)).toBe('action');
    expect(textAt(next, 1)).toBe('货架上摆着饮料');
    expect(idAt(next, 2)).toBe('h3');
    expectValid(next);
  });

  it('单事务一步撤销后与原文档深度相等', () => {
    const state = freshState();
    const originalJson = state.doc.toJSON();
    const next = state.apply(deleteScene(state, 2)!);
    const undone = applyUndo(next);
    expect(undone.doc.toJSON()).toEqual(originalJson);
  });

  it('起始块不是场景标题返回 null', () => {
    expect(deleteScene(freshState(), 1)).toBeNull();
  });
});

describe('moveSceneTo', () => {
  it('拖拽到目标场景之前', () => {
    const state = freshState();
    const tr = moveSceneTo(state, 4, 0, 'before');
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(idsOf(next)).toEqual(['h3', 'h1', 'a1', 'h2', 'a2']);
    expectValid(next);
  });

  it('拖拽到目标场景之后', () => {
    const state = freshState();
    const tr = moveSceneTo(state, 0, 2, 'after');
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(idsOf(next)).toEqual(['h2', 'a2', 'h1', 'a1', 'h3']);
    expectValid(next);
  });

  it('源与目标相同 / 越界返回 null', () => {
    const state = freshState();
    expect(moveSceneTo(state, 2, 2, 'before')).toBeNull();
    expect(moveSceneTo(state, 9, 0, 'before')).toBeNull();
    expect(moveSceneTo(state, 1, 0, 'before')).toBeNull();
  });

  it('单事务一步撤销后与原文档深度相等', () => {
    const state = freshState();
    const originalJson = state.doc.toJSON();
    const next = state.apply(moveSceneTo(state, 4, 0, 'before')!);
    const undone = applyUndo(next);
    expect(undone.doc.toJSON()).toEqual(originalJson);
  });
});

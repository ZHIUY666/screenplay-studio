import { describe, expect, it } from 'vitest';
import { history, undo } from 'prosemirror-history';
import type { EditorState, Transaction } from 'prosemirror-state';
import {
  closeFindBarTr,
  collectMatches,
  findReplacePlugin,
  getFindState,
  moveMatchTr,
  openFindBarTr,
  replaceAllMatchesTr,
  replaceCurrentMatchTr,
  setFindQueryTr,
  setFindReplacementTr,
  toggleCaseSensitiveTr,
} from '@renderer/features/script-editor/search/find-plugin';
import { makeElement, stateWithPlugins, textAt } from './helpers';

const elements = [
  makeElement('h1', 'sceneHeading', 'INT. 便利店 - 夜'),
  makeElement('a1', 'action', '他走进巷口，巷口的灯亮着。'),
  makeElement('a2', 'action', '巷口在街角。'),
];

function apply(state: EditorState, tr: Transaction | null): EditorState {
  return tr === null ? state : state.apply(tr);
}

function applyUndo(state: EditorState): EditorState {
  let next = state;
  undo(state, (tr) => {
    next = next.apply(tr);
  });
  return next;
}

function freshState(): EditorState {
  return stateWithPlugins(elements, [history(), findReplacePlugin]);
}

function openWithQuery(state: EditorState, query: string): EditorState {
  const opened = apply(state, openFindBarTr(state));
  return apply(opened, setFindQueryTr(opened, query));
}

describe('查找替换插件状态', () => {
  it('打开浮层后记录查询 / 替换值 / 大小写 / 活动序号', () => {
    const state = freshState();
    const opened = apply(state, openFindBarTr(state, '巷口'));
    expect(getFindState(opened).open).toBe(true);
    expect(getFindState(opened).query).toBe('巷口');

    const withReplacement = apply(opened, setFindReplacementTr(opened, '街角'));
    expect(getFindState(withReplacement).replacement).toBe('街角');

    const toggled = apply(withReplacement, toggleCaseSensitiveTr(withReplacement));
    expect(getFindState(toggled).caseSensitive).toBe(true);

    const closed = apply(toggled, closeFindBarTr(toggled));
    expect(getFindState(closed).open).toBe(false);
  });

  it('收集全部块内匹配，不跨块', () => {
    const state = openWithQuery(freshState(), '巷口');
    expect(collectMatches(state)).toHaveLength(3);
  });

  it('查询变化时活动序号归零；切换大小写同样归零', () => {
    let state = openWithQuery(freshState(), '巷口');
    state = apply(state, moveMatchTr(state, 1));
    expect(getFindState(state).activeIndex).toBe(1);
    state = apply(state, setFindQueryTr(state, '街角'));
    expect(getFindState(state).activeIndex).toBe(0);
    state = apply(state, moveMatchTr(state, 1));
    state = apply(state, toggleCaseSensitiveTr(state));
    expect(getFindState(state).activeIndex).toBe(0);
  });
});

describe('匹配跳转', () => {
  it('下一个 / 上一个环绕边界', () => {
    let state = openWithQuery(freshState(), '巷口');
    state = apply(state, moveMatchTr(state, 1));
    state = apply(state, moveMatchTr(state, 1));
    expect(getFindState(state).activeIndex).toBe(2);

    state = apply(state, moveMatchTr(state, 1));
    expect(getFindState(state).activeIndex).toBe(0);

    state = apply(state, moveMatchTr(state, -1));
    expect(getFindState(state).activeIndex).toBe(2);
  });

  it('无匹配时跳转返回 null', () => {
    const state = openWithQuery(freshState(), '不存在的词');
    expect(moveMatchTr(state, 1)).toBeNull();
  });
});

describe('替换当前匹配', () => {
  it('替换活动匹配，单事务一步撤销后与原文档深度相等', () => {
    let state = openWithQuery(freshState(), '巷口');
    state = apply(state, setFindReplacementTr(state, '街角'));
    const originalJson = state.doc.toJSON();

    const tr = replaceCurrentMatchTr(state);
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(textAt(next, 1)).toBe('他走进街角，巷口的灯亮着。');

    const undone = applyUndo(next);
    expect(undone.doc.toJSON()).toEqual(originalJson);
  });

  it('替换内容与原文相同时不产生事务', () => {
    let state = openWithQuery(freshState(), '巷口');
    state = apply(state, setFindReplacementTr(state, '巷口'));
    expect(replaceCurrentMatchTr(state)).toBeNull();
  });

  it('无匹配时替换当前返回 null', () => {
    const state = openWithQuery(freshState(), '不存在的词');
    expect(replaceCurrentMatchTr(state)).toBeNull();
  });
});

describe('全部替换', () => {
  it('单事务替换全部匹配，一步撤销后与原文档深度相等', () => {
    let state = openWithQuery(freshState(), '巷口');
    state = apply(state, setFindReplacementTr(state, '商店'));
    const originalJson = state.doc.toJSON();

    const tr = replaceAllMatchesTr(state);
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(textAt(next, 1)).toBe('他走进商店，商店的灯亮着。');
    expect(textAt(next, 2)).toBe('商店在街角。');

    const undone = applyUndo(next);
    expect(undone.doc.toJSON()).toEqual(originalJson);
  });

  it('全部相同或无匹配时不产生事务', () => {
    let state = openWithQuery(freshState(), '巷口');
    state = apply(state, setFindReplacementTr(state, '巷口'));
    expect(replaceAllMatchesTr(state)).toBeNull();

    const none = openWithQuery(freshState(), '不存在的词');
    expect(replaceAllMatchesTr(none)).toBeNull();
  });
});

describe('大小写敏感', () => {
  it('caseSensitive 时只匹配相同大小写', () => {
    const mixed = [makeElement('b1', 'action', 'The THE the')];
    const state = stateWithPlugins(mixed, [history(), findReplacePlugin]);
    let opened = apply(state, openFindBarTr(state, 'the'));
    expect(collectMatches(opened)).toHaveLength(3);
    opened = apply(opened, toggleCaseSensitiveTr(opened));
    expect(collectMatches(opened)).toHaveLength(1);
  });
});

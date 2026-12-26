import { describe, expect, it } from 'vitest';
import { deriveSpeechGroups } from '@core/layout/speech-groups';
import type { ScriptElement } from '@core/model/element';
import { makeElement } from './layout-test-helpers';

function elements(): ScriptElement[] {
  return [
    makeElement('d0', 'dialogue', '孤立对白'),
    makeElement('c1', 'character', '店员'),
    makeElement('p1', 'parenthetical', '（头也不抬）'),
    makeElement('d1', 'dialogue', '第一句台词'),
    makeElement('d2', 'dialogue', '第二句台词'),
    makeElement('a1', 'action', '动作描述'),
    makeElement('c2', 'character', '顾客'),
    makeElement('c3', 'character', '路人'),
    makeElement('a2', 'action', '又一个动作'),
    makeElement('p2', 'parenthetical', '孤立提示'),
  ];
}

describe('deriveSpeechGroups 对白组派生', () => {
  it('标准组：character + parenthetical + 连续多段 dialogue', () => {
    const groups = deriveSpeechGroups(elements());
    expect(groups).toHaveLength(3);

    const first = groups[0]!;
    expect(first.characterId).toBe('c1');
    expect(first.characterIndex).toBe(1);
    expect(first.startIndex).toBe(1);
    expect(first.endIndex).toBe(5);
    expect(first.parts.map((part) => part.id)).toEqual(['p1', 'd1', 'd2']);
  });

  it('character 后直接 dialogue 也成组', () => {
    const groups = deriveSpeechGroups([
      makeElement('c1', 'character', '甲'),
      makeElement('d1', 'dialogue', '台词'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.parts.map((part) => part.id)).toEqual(['d1']);
    expect(groups[0]!.endIndex).toBe(2);
  });

  it('连续 character 各自成为空组', () => {
    const groups = deriveSpeechGroups(elements());
    const second = groups[1]!;
    const third = groups[2]!;
    expect(second.characterId).toBe('c2');
    expect(second.parts).toEqual([]);
    expect(second.endIndex).toBe(7);
    expect(third.characterId).toBe('c3');
    expect(third.parts).toEqual([]);
    expect(third.endIndex).toBe(8);
  });

  it('孤立 dialogue / parenthetical 不构成组', () => {
    const groups = deriveSpeechGroups(elements());
    const allPartIds = groups.flatMap((group) => group.parts.map((part) => part.id));
    expect(allPartIds).not.toContain('d0');
    expect(allPartIds).not.toContain('p2');
  });

  it('空输入返回空数组', () => {
    expect(deriveSpeechGroups([])).toEqual([]);
  });

  it('纯函数：不修改入参元素流', () => {
    const input = elements();
    const snapshot = input.map((element) => element.id);
    deriveSpeechGroups(input);
    expect(input.map((element) => element.id)).toEqual(snapshot);
  });
});

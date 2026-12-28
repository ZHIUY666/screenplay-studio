import { describe, expect, it } from 'vitest';
import { computeSceneRanges } from '@core/editor-text/scene-ranges';
import type { ScriptElement } from '@core/model/element';
import { countTextChars } from '@core/model/word-count';

function heading(id: string, text: string, number?: string): ScriptElement {
  return number === undefined
    ? { kind: 'sceneHeading', id, text }
    : { kind: 'sceneHeading', id, text, number };
}

function action(id: string, text: string): ScriptElement {
  return { kind: 'action', id, text };
}

describe('computeSceneRanges', () => {
  it('前言块不进入任何场景范围', () => {
    const elements = [
      action('p-1', '开场旁白'),
      heading('h-1', 'INT. 便利店 - 夜'),
      action('a-1', '货架上摆着饮料'),
    ];
    const ranges = computeSceneRanges(elements);
    expect(ranges).toHaveLength(1);
    expect(ranges[0]).toMatchObject({ headingIndex: 1, startIndex: 1, endIndex: 3 });
  });

  it('按文档顺序切分，连续标题产生空内容场', () => {
    const elements = [
      heading('h-1', 'INT. 便利店 - 夜'),
      heading('h-2', 'INT. 后巷 - 日'),
      action('a-1', '雨后的台阶'),
    ];
    const ranges = computeSceneRanges(elements);
    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toMatchObject({ startIndex: 0, endIndex: 1, ordinal: 1 });
    expect(ranges[1]).toMatchObject({ startIndex: 1, endIndex: 3, ordinal: 2 });
  });

  it('持久场号优先，为空回落顺序号', () => {
    const elements = [
      heading('h-1', 'INT. 便利店 - 夜'),
      heading('h-2', 'INT. 后巷 - 日', '2'),
      heading('h-3', 'EXT. 街道 - 夜'),
    ];
    const ranges = computeSceneRanges(elements);
    expect(ranges.map((r) => r.displayNumber)).toEqual(['1', '2', '3']);
  });

  it('标题原文保留，空标题由展示层替换占位', () => {
    const elements = [heading('h-1', '')];
    const [range] = computeSceneRanges(elements);
    expect(range?.title).toBe('');
  });

  it('字数汇总范围内全部元素非空白字符数', () => {
    const elements = [heading('h-1', 'INT. 便利店 - 夜'), action('a-1', '货架上 摆着 饮料')];
    const [range] = computeSceneRanges(elements);
    expect(range?.wordCount).toBe(
      countTextChars('INT. 便利店 - 夜') + countTextChars('货架上 摆着 饮料'),
    );
  });

  it('空元素列表返回空数组', () => {
    expect(computeSceneRanges([])).toEqual([]);
  });

  it('纯前言元素不产生场景', () => {
    expect(computeSceneRanges([action('a-1', '旁白')])).toEqual([]);
  });
});

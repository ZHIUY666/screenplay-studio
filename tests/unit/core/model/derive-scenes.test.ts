import { describe, expect, it } from 'vitest';
import type { ScriptElement } from '@core/model/element';
import { deriveScenes } from '@core/model/derive-scenes';

function action(id: string, text: string): ScriptElement {
  return { kind: 'action', id, text };
}

function heading(id: string, text: string, number?: string): ScriptElement {
  return { kind: 'sceneHeading', id, text, ...(number === undefined ? {} : { number }) };
}

describe('deriveScenes', () => {
  it('空数组返回空数组', () => {
    expect(deriveScenes([])).toEqual([]);
  });

  it('首元素即标题时不产出空的未分场', () => {
    const scenes = deriveScenes([heading('h1', 'INT. 便利店 - 夜'), action('a1', '动作一')]);
    expect(scenes).toHaveLength(1);
    expect(scenes[0]).toMatchObject({ index: 1, headingId: 'h1', startIndex: 0, endIndex: 2 });
  });

  it('标题之前的内容归入未分场 index 0', () => {
    const elements = [action('a0', '开场'), heading('h1', '场景一'), action('a1', '后续')];
    const scenes = deriveScenes(elements);
    expect(scenes).toHaveLength(2);
    expect(scenes[0]).toMatchObject({ index: 0, headingId: null, startIndex: 0, endIndex: 1 });
    expect(scenes[1]).toMatchObject({ index: 1, headingId: 'h1', startIndex: 1, endIndex: 3 });
  });

  it('无标题时全部归入未分场', () => {
    const scenes = deriveScenes([action('a1', '一'), action('a2', '二')]);
    expect(scenes).toHaveLength(1);
    expect(scenes[0]).toMatchObject({ index: 0, headingId: null, startIndex: 0, endIndex: 2 });
  });

  it('连续标题产生空场', () => {
    const scenes = deriveScenes([heading('h1', '场景一'), heading('h2', '场景二')]);
    expect(scenes).toHaveLength(2);
    expect(scenes[0]?.elements).toHaveLength(1);
    expect(scenes[1]?.elements).toHaveLength(1);
    expect(scenes[0]?.endIndex).toBe(1);
  });

  it('number 取自场景标题属性，缺省为 null', () => {
    const scenes = deriveScenes([heading('h1', '场景一', '1'), heading('h2', '场景二')]);
    expect(scenes[0]?.number).toBe('1');
    expect(scenes[1]?.number).toBeNull();
  });

  it('characterCount 去掉空白后按 code point 计数（含 emoji 与中文）', () => {
    const scenes = deriveScenes([
      action('a1', '你好 世界\n🚀🚀'),
    ]);
    expect(scenes[0]?.characterCount).toBe(6);
  });

  it('characterCount 对多场分别统计', () => {
    const scenes = deriveScenes([
      heading('h1', '场一'),
      action('a1', 'abc'),
      heading('h2', '场二'),
      action('a2', 'ab  cd'),
    ]);
    expect(scenes[0]?.characterCount).toBe(5);
    expect(scenes[1]?.characterCount).toBe(6);
  });

  it('不修改入参', () => {
    const elements = [action('a1', 'x')];
    const before = JSON.stringify(elements);
    deriveScenes(elements);
    expect(JSON.stringify(elements)).toBe(before);
  });
});

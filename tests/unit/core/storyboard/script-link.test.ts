import { describe, expect, it } from 'vitest';
import { sceneScriptLines, shotSceneStatus } from '@core/storyboard/script-link';
import { makeScreenplay, heading, action, makeShot } from './helpers';
import type { ScriptElement } from '@core/model/element';

function dialogue(id: string, text: string): ScriptElement {
  return { kind: 'dialogue', id, text };
}

describe('sceneScriptLines', () => {
  it('返回场景标题（含）到下一个场景标题（不含）之间的元素', () => {
    const screenplay = makeScreenplay([
      heading('h1', '场一'),
      action('a1', '推开门'),
      dialogue('d1', '你好'),
      heading('h2', '场二'),
      action('a2', '另一场动作'),
    ]);
    const lines = sceneScriptLines(screenplay, 'h1');
    expect(lines.map((line) => [line.kind, line.text])).toEqual([
      ['sceneHeading', '场一'],
      ['action', '推开门'],
      ['dialogue', '你好'],
    ]);
    const second = sceneScriptLines(screenplay, 'h2');
    expect(second.map((line) => line.text)).toEqual(['场二', '另一场动作']);
  });

  it('sceneRef 为 null 或找不到返回空数组', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    expect(sceneScriptLines(screenplay, null)).toEqual([]);
    expect(sceneScriptLines(screenplay, 'missing')).toEqual([]);
  });
});

describe('shotSceneStatus', () => {
  const screenplay = makeScreenplay([heading('h1', '场一')]);

  it('null 为 unlinked，存在标题为 linked，失联为 missing', () => {
    expect(shotSceneStatus(screenplay, makeShot({ sceneRef: null }))).toBe('unlinked');
    expect(shotSceneStatus(screenplay, makeShot({ sceneRef: 'h1' }))).toBe('linked');
    expect(shotSceneStatus(screenplay, makeShot({ sceneRef: 'gone' }))).toBe('missing');
  });
});

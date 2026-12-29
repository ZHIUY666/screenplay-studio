import { describe, expect, it } from 'vitest';
import { breakdownScene, type ShotCandidate } from '@core/storyboard/breakdown';
import { makeScreenplay, heading, action } from './helpers';
import type { ScriptElement } from '@core/model/element';

function dialogue(id: string, text: string): ScriptElement {
  return { kind: 'dialogue', id, text };
}

function transition(id: string, text: string): ScriptElement {
  return { kind: 'transition', id, text };
}

describe('breakdownScene', () => {
  it('sceneRef 为 null 或找不到返回空数组', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    expect(breakdownScene(screenplay, null)).toEqual([]);
    expect(breakdownScene(screenplay, 'missing')).toEqual([]);
  });

  it('动作按关键词推断景别 / 运镜 / 时长，对白附最近动作描述', () => {
    const screenplay = makeScreenplay([
      heading('h1', '场一'),
      action('a1', '特写画面，镜头推近，5 秒'),
      dialogue('d1', '你好'),
      action('a2', '中景全景，跟拍，12.5 秒'),
      transition('t1', '切到门外'),
      dialogue('d2', '再见'),
    ]);

    const candidates = breakdownScene(screenplay, 'h1');
    expect(candidates).toHaveLength(4);

    const firstAction = candidates[0]!;
    expect(firstAction).toMatchObject({
      sceneRef: 'h1',
      sceneTitle: '场一',
      sceneOrdinal: 1,
      shotNo: '',
      shotSize: 'closeUp',
      cameraMove: 'push',
      durationSec: 5,
      description: '特写画面，镜头推近，5 秒',
      dialogue: '',
      note: '',
    });

    const firstDialogue = candidates[1]!;
    expect(firstDialogue).toMatchObject({
      title: '对白镜头',
      shotSize: 'closeUp',
      cameraMove: 'static',
      durationSec: 3,
      description: firstAction.description,
      dialogue: '你好',
    });

    const secondAction = candidates[2]!;
    expect(secondAction.shotSize).toBe('medium');
    expect(secondAction.cameraMove).toBe('follow');
    expect(secondAction.durationSec).toBe(13);

    const secondDialogue = candidates[3]!;
    expect(secondDialogue.description).toBe(secondAction.description);
    expect(secondDialogue.dialogue).toBe('再见');
  });

  it('动作标题取前 16 字并加省略号；空动作不生成候选', () => {
    const longText = '一'.repeat(20);
    const screenplay = makeScreenplay([
      heading('h1', '场一'),
      action('a1', longText),
      action('a2', '   '),
    ]);
    const candidates = breakdownScene(screenplay, 'h1');
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.title).toBe(`${'一'.repeat(16)}…`);
  });

  it('无前置动作的对白描述为「对白镜头」', () => {
    const screenplay = makeScreenplay([heading('h1', '场一'), dialogue('d1', '开场台词')]);
    const [candidate] = breakdownScene(screenplay, 'h1');
    expect(candidate!.description).toBe('对白镜头');
  });

  it('单场景候选上限 50，超出截断', () => {
    const elements: ScriptElement[] = [heading('h1', '场一')];
    for (let index = 0; index < 60; index += 1) {
      elements.push(action(`a${index}`, `动作 ${index}`));
    }
    const screenplay = makeScreenplay(elements);
    const candidates: readonly ShotCandidate[] = breakdownScene(screenplay, 'h1');
    expect(candidates).toHaveLength(50);
  });

  it('场次序号按场景顺序计数', () => {
    const screenplay = makeScreenplay([
      heading('h1', '场一'),
      action('a1', '动作一'),
      heading('h2', '场二'),
      action('a2', '动作二'),
    ]);
    expect(breakdownScene(screenplay, 'h2')[0]!.sceneOrdinal).toBe(2);
  });
});

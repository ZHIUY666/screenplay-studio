import { describe, expect, it } from 'vitest';
import { countScreenplayWords, countTextChars } from '@core/model/word-count';
import { createEmptyScreenplay } from '@core/model/screenplay';
import type { Screenplay } from '@core/model/screenplay';
import type { ScriptElement } from '@core/model/element';

describe('countTextChars', () => {
  it('空串与纯空白返回 0', () => {
    expect(countTextChars('')).toBe(0);
    expect(countTextChars('   \t\n  ')).toBe(0);
  });

  it('去掉所有空白后按 Unicode code point 计数', () => {
    expect(countTextChars(' 夜班 剧场 ')).toBe(4);
    expect(countTextChars('a\tb\nc')).toBe(3);
  });

  it('代理对（emoji）按一个 code point 计数', () => {
    expect(countTextChars('好😀')).toBe(2);
    expect(countTextChars('😀😀')).toBe(2);
  });
});

describe('countScreenplayWords', () => {
  it('空剧本返回 0', () => {
    const screenplay = createEmptyScreenplay({ id: 'sp_x', title: '空' });
    expect(countScreenplayWords(screenplay)).toBe(0);
  });

  it('累加全部元素的非空白字符数', () => {
    const elements: ScriptElement[] = [
      { kind: 'action', id: 'a1', text: '开场动作。' },
      { kind: 'character', id: 'c1', text: '店员' },
      { kind: 'dialogue', id: 'd1', text: ' 欢迎 光临。 ' },
    ];
    const screenplay: Screenplay = {
      schemaVersion: 1,
      id: 'sp_x',
      meta: { title: 't' },
      elements,
    };
    expect(countScreenplayWords(screenplay)).toBe(5 + 2 + 5);
  });
});

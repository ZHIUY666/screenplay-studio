import { describe, expect, it } from 'vitest';
import { wrapElementText } from '@core/layout/wrap-text';
import { US_FEATURE_FONT_FAMILY } from '@core/layout/presets/us-feature';
import { createFixedMeasurer } from '../../../fixtures/fixed-measure';
import type { MeasureStyle } from '@core/layout/types';

const style: MeasureStyle = { fontFamily: US_FEATURE_FONT_FAMILY, fontSizePt: 12 };
const measure = createFixedMeasurer();

describe('wrapElementText 换行算法', () => {
  it('短行不折行，文本原样保留', () => {
    const lines = wrapElementText('hello world', 6.0, measure, style);
    expect(lines).toEqual([{ text: 'hello world', lineIndexInElement: 0 }]);
  });

  it('超宽英文优先在空格处断行，断行空格不进入下一行行首', () => {
    const text = 'alpha beta gamma delta epsilon zeta';
    // 每个单词 5 字符 + 1 空格 = 0.6 in；栏宽 2.0 in 时每行 3 个词。
    const lines = wrapElementText(text, 2.0, measure, style);
    expect(lines.map((line) => line.text)).toEqual([
      'alpha beta gamma',
      'delta epsilon zeta',
    ]);
    for (const line of lines) {
      expect(line.text.startsWith(' ')).toBe(false);
      expect(line.text.endsWith(' ')).toBe(false);
    }
  });

  it('超宽中文按 code point 断行', () => {
    const text = '一二三四五六七八九十一二三四五六七八';
    // 全角 1/6 in，栏宽 1.0 in → 每行 6 字。
    const lines = wrapElementText(text, 1.0, measure, style);
    expect(lines.map((line) => line.text)).toEqual([
      '一二三四五六',
      '七八九十一二',
      '三四五六七八',
    ]);
  });

  it('中英文混排按宽度贪心折行', () => {
    const text = '用alpha beta gamma delta 中文混排测试';
    const lines = wrapElementText(text, 2.0, measure, style);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(measure(line.text, style)).toBeLessThanOrEqual(2.0 + 1e-9);
    }
  });

  it('硬换行 \\n 拆成多行，空硬行产生空行', () => {
    const lines = wrapElementText('aa\nbb', 6.0, measure, style);
    expect(lines.map((line) => line.text)).toEqual(['aa', 'bb']);
  });

  it('连续空行保留', () => {
    const lines = wrapElementText('a\n\n\nb', 6.0, measure, style);
    expect(lines.map((line) => line.text)).toEqual(['a', '', '', 'b']);
  });

  it('单个超宽 code point 独占一行，不死循环', () => {
    const lines = wrapElementText('中', 0.05, measure, style);
    expect(lines).toEqual([{ text: '中', lineIndexInElement: 0 }]);
  });

  it('折行后忽略断行空格拼接，可还原原文本（除被消耗的断行空格外不丢字符）', () => {
    const text = 'the quick brown fox jumps over 懒惰的 lazy dog 跨越栅栏';
    const lines = wrapElementText(text, 1.5, measure, style);
    const rejoined = lines.map((line) => line.text).join('').replace(/ /g, '');
    expect(rejoined).toBe(text.replace(/ /g, ''));
  });

  it('空字符串产生一个空视觉行', () => {
    const lines = wrapElementText('', 6.0, measure, style);
    expect(lines).toEqual([{ text: '', lineIndexInElement: 0 }]);
  });
});

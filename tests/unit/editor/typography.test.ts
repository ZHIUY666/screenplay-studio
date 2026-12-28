import { describe, expect, it } from 'vitest';
import { US_FEATURE_PRESET } from '@core/layout';
import {
  EDITOR_FONT_SCALES,
  EDITOR_LINE_HEIGHT_RATIO,
  editorFontSizePt,
  editorFontStyle,
  editorLineHeightPx,
  nextEditorFontScale,
  normalizeEditorFontScale,
} from '@renderer/features/script-editor/typography';

describe('编辑区观感排版参数（Round 9 行间距 / 字号缩放）', () => {
  it('行高 = 预设行高 × 1.5 = 24px（12pt），且不修改 US_FEATURE_PRESET', () => {
    expect(EDITOR_LINE_HEIGHT_RATIO).toBe(1.5);
    // 12pt Courier 预设行高为 1/6 in = 16px；编辑区放大到 24px。
    expect(96 * US_FEATURE_PRESET.font.lineHeightIn).toBeCloseTo(16, 5);
    expect(editorLineHeightPx(100)).toBe(24);
    expect(US_FEATURE_PRESET.font.lineHeightIn).toBeCloseTo(1 / 6, 10);
    expect(US_FEATURE_PRESET.font.sizePt).toBe(12);
  });

  it('字号缩放档位：90 / 100 / 110 / 120 同时缩放字号与行高，仅编辑区值', () => {
    expect([...EDITOR_FONT_SCALES]).toEqual([90, 100, 110, 120]);
    expect(editorFontSizePt(100)).toBe('12pt');
    expect(editorFontSizePt(90)).toBe('10.8pt');
    expect(editorFontSizePt(110)).toBe('13.2pt');
    expect(editorFontSizePt(120)).toBe('14.4pt');
    expect(editorLineHeightPx(90)).toBe(22);
    expect(editorLineHeightPx(110)).toBe(26);
    expect(editorLineHeightPx(120)).toBe(29);
    expect(editorFontStyle(100)).toEqual({
      '--sp-font-family': US_FEATURE_PRESET.font.family,
      '--sp-font-size': '12pt',
      '--sp-line-height': '24px',
    });
  });

  it('归一化与循环：非法值回退 100，档位首尾回绕', () => {
    expect(normalizeEditorFontScale('110')).toBe(110);
    expect(normalizeEditorFontScale(90)).toBe(90);
    expect(normalizeEditorFontScale('abc')).toBe(100);
    expect(normalizeEditorFontScale(130)).toBe(100);
    expect(normalizeEditorFontScale(null)).toBe(100);
    expect(nextEditorFontScale(90, 1)).toBe(100);
    expect(nextEditorFontScale(120, 1)).toBe(90);
    expect(nextEditorFontScale(90, -1)).toBe(120);
  });
});

import { US_FEATURE_PRESET } from '@core/layout';

/**
 * 编辑器观感排版参数（Round 9）。
 *
 * 只影响编辑区（稿纸内观感），**不改变** `US_FEATURE_PRESET`、分页测量、分页预览与 PDF 导出：
 * - 行高：基准行高来自预设（`font.lineHeightIn`，12pt Courier 为 1/6in = 16px），编辑区按
 *   `EDITOR_LINE_HEIGHT_RATIO = 1.5` 放大为 24px，避免中文字形上下行贴挤；
 * - 字号缩放：档位 90 / 100 / 110 / 120（%），同时按比例缩放编辑区字号与行高。
 */

/** 96 CSS px / in。 */
const CSS_PX_PER_INCH = 96;

/** 编辑区行高 = 预设行高 × 1.5（12pt → 24px）；仅编辑区观感，不进分页/PDF 测量。 */
export const EDITOR_LINE_HEIGHT_RATIO = 1.5;

/** 编辑区字号缩放档位（%）。 */
export const EDITOR_FONT_SCALES = [90, 100, 110, 120] as const;

export type EditorFontScale = (typeof EDITOR_FONT_SCALES)[number];

/** 归一化字号缩放：非法值回退 100。 */
export function normalizeEditorFontScale(value: unknown): EditorFontScale {
  const num = typeof value === 'string' ? Number(value) : value;
  return (EDITOR_FONT_SCALES as readonly number[]).includes(num as number)
    ? (num as EditorFontScale)
    : 100;
}

/** 档位循环：用于状态栏「字号」按钮。 */
export function nextEditorFontScale(current: EditorFontScale, delta: 1 | -1): EditorFontScale {
  const index = EDITOR_FONT_SCALES.indexOf(current);
  const next = (index + delta + EDITOR_FONT_SCALES.length) % EDITOR_FONT_SCALES.length;
  return EDITOR_FONT_SCALES[next] ?? 100;
}

/** 编辑区行高（px）：24px @100%，按缩放档位取整。 */
export function editorLineHeightPx(fontScale: number = 100): number {
  const ratio = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 100;
  return Math.round(
    CSS_PX_PER_INCH *
      US_FEATURE_PRESET.font.lineHeightIn *
      EDITOR_LINE_HEIGHT_RATIO *
      (ratio / 100),
  );
}

/** 编辑区字号（pt）：12pt × 缩放比例，保留最多两位小数。 */
export function editorFontSizePt(fontScale: number = 100): string {
  const ratio = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 100;
  const value = Math.round(US_FEATURE_PRESET.font.sizePt * ratio) / 100;
  return `${value}pt`;
}

/** 注入到编辑区宿主节点的 CSS 变量（字号/行高/字体族）。 */
export function editorFontStyle(fontScale: number = 100): {
  readonly '--sp-font-family': string;
  readonly '--sp-font-size': string;
  readonly '--sp-line-height': string;
} {
  return {
    '--sp-font-family': US_FEATURE_PRESET.font.family,
    '--sp-font-size': editorFontSizePt(fontScale),
    '--sp-line-height': `${editorLineHeightPx(fontScale)}px`,
  };
}

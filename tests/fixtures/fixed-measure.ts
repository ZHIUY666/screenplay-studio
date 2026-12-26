import type { MeasureStyle, MeasureText } from '@core/layout/types';

/**
 * 测试用固定宽度测量表：排版测试必须确定、快速，不依赖真实 Canvas 字体度量。
 *
 * 宽度规则（单位：英寸）：
 * - ASCII 字符（拉丁字母、数字、标点、空格等）：0.1 in；
 * - CJK / 全角字符（汉字、假名、谚文、全角标点、CJK 符号等）：1/6 in；
 * - 空格按 ASCII 处理，宽 0.1 in。
 *
 * `MeasureStyle` 在此忽略：固定表不随字体族 / 字号变化，保证黄金快照稳定。
 */
const ASCII_WIDTH_IN = 0.1;
const CJK_WIDTH_IN = 1 / 6;

/** 判断 code point 是否落在 CJK / 全角字符区间。 */
function isWideCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x115f) || // Hangul Jamo
    (codePoint >= 0x2e80 && codePoint <= 0x2eff) || // CJK Radicals
    (codePoint >= 0x3000 && codePoint <= 0x303f) || // CJK 符号与标点（含 、。）
    (codePoint >= 0x3040 && codePoint <= 0x30ff) || // 平假名 / 片假名
    (codePoint >= 0x3130 && codePoint <= 0x318f) || // Hangul Compatibility Jamo
    (codePoint >= 0x3200 && codePoint <= 0x32ff) || // Enclosed CJK Letters
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) || // CJK Extension A
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) || // CJK Unified Ideographs
    (codePoint >= 0xa000 && codePoint <= 0xa4cf) || // Yi Syllables
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) || // Hangul Syllables
    (codePoint >= 0xf900 && codePoint <= 0xfaff) || // CJK Compatibility Ideographs
    (codePoint >= 0xfe30 && codePoint <= 0xfe4f) || // CJK Compatibility Forms
    (codePoint >= 0xff00 && codePoint <= 0xffef) || // Halfwidth / Fullwidth Forms
    codePoint >= 0x20000 // CJK Extension B 及以后
  );
}

/** 创建固定宽度测量器：返回文本在给定样式下的排版宽度（英寸）。 */
export function createFixedMeasurer(): MeasureText {
  return (text: string, _style: MeasureStyle): number => {
    let width = 0;
    for (const char of text) {
      const codePoint = char.codePointAt(0)!;
      width += isWideCodePoint(codePoint) ? CJK_WIDTH_IN : ASCII_WIDTH_IN;
    }
    return width;
  };
}

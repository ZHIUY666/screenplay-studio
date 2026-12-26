import type { MeasureStyle, MeasureText } from '@core/layout/types';

/**
 * 全角 / CJK 字符区间（Hangul Jamo、CJK 符号、扩展 A、统一表意、Hangul 音节、
 * 兼容表意、全角字符）。回退估算时这类字符按 1em 计，其余按 0.6em 计。
 */
const WIDE_CHAR_RE =
  /[\u1100-\u11FF\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/u;

/** 离屏 canvas 工厂可注入：测试在 node 环境下返回 null 走估算回退。 */
export interface MeasurerFactoryOptions {
  readonly createCanvas?: () => HTMLCanvasElement | null;
}

/** 估算宽度（英寸）：仅用于 canvas / measureText 不可用时的回退。em = sizePt / 72 in。 */
export function estimateWidthInches(text: string, fontSizePt: number): number {
  if (text.length === 0) return 0;
  const em = fontSizePt / 72;
  let units = 0;
  for (const ch of text) {
    units += WIDE_CHAR_RE.test(ch) ? 1 : 0.6;
  }
  return units * em;
}

function cacheKey(style: MeasureStyle, text: string): string {
  return `${style.fontFamily}\u0000${style.fontSizePt}\u0000${text}`;
}

/**
 * Canvas 文本测量器：优先用离屏 2D context 测量（CSS px ÷ 96 换算为英寸），
 * 按 (font, size, text) 做 Map 缓存；document / canvas / measureText 不可用或抛异常时
 * 退回估算函数。纯结果、不依赖全局状态（canvas 工厂可注入）。
 */
export function createCanvasTextMeasurer(options?: MeasurerFactoryOptions): MeasureText {
  const cache = new Map<string, number>();
  const fallback = (text: string, style: MeasureStyle) => estimateWidthInches(text, style.fontSizePt);

  return function measureText(text: string, style: MeasureStyle): number {
    if (text.length === 0) return 0;
    const key = cacheKey(style, text);
    const cached = cache.get(key);
    if (cached !== undefined) return cached;

    let width: number;
    const canvas =
      options?.createCanvas?.() ??
      (typeof document === 'undefined' ? null : document.createElement('canvas'));
    const ctx = canvas?.getContext('2d') ?? null;
    if (ctx === null) {
      width = fallback(text, style);
    } else {
      try {
        ctx.font = `${style.fontSizePt}pt ${style.fontFamily}`;
        width = ctx.measureText(text).width / 96;
      } catch {
        width = fallback(text, style);
      }
    }
    cache.set(key, width);
    return width;
  };
}

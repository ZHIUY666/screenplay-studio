import { describe, expect, it } from 'vitest';
import {
  createCanvasTextMeasurer,
  estimateWidthInches,
} from '@renderer/services/text-measurer';

const STYLE = { fontFamily: 'Courier', fontSizePt: 12 };

describe('估算回退（无 canvas）', () => {
  const measure = createCanvasTextMeasurer({ createCanvas: () => null });

  it('空串宽度为 0', () => {
    expect(measure('', STYLE)).toBe(0);
    expect(estimateWidthInches('', 12)).toBe(0);
  });

  it('CJK / 全角字符比 ASCII 更宽', () => {
    const cjk = measure('你好世界', STYLE);
    const ascii = measure('hello', STYLE);
    expect(cjk).toBeGreaterThan(ascii);
  });

  it('宽度单位为英寸（em = sizePt / 72）', () => {
    // 两个 ASCII：0.6em × 2，12pt → 12/72 in
    const width = estimateWidthInches('ab', 12);
    expect(width).toBeCloseTo(0.6 * 2 * (12 / 72), 6);
  });
});

describe('canvas 测量与缓存', () => {
  it('同一文本命中缓存，不重复调用 measureText', () => {
    let calls = 0;
    const ctx = {
      set font(_value: string) {
        /* 由测量器写入 */
      },
      measureText: () => {
        calls += 1;
        return { width: 96 };
      },
    };
    const canvas = { getContext: () => ctx };
    const measure = createCanvasTextMeasurer({
      createCanvas: () => canvas as unknown as HTMLCanvasElement,
    });

    expect(measure('repeat', STYLE)).toBeCloseTo(1, 6);
    expect(measure('repeat', STYLE)).toBeCloseTo(1, 6);
    expect(calls).toBe(1);
  });

  it('canvas 不可用时退回估算', () => {
    const measure = createCanvasTextMeasurer({ createCanvas: () => null });
    expect(measure('你好', STYLE)).toBeCloseTo(estimateWidthInches('你好', 12), 6);
  });
});

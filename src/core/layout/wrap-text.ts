import type { MeasureStyle, MeasureText } from './types';

/** 折行后的一条视觉行。`lineIndexInElement` 是该元素内的行序号（从 0 起）。 */
export interface WrappedLine {
  readonly text: string;
  readonly lineIndexInElement: number;
}

/** 宽度比较容差（英寸）：避免浮点测量把恰好等宽的行误判为超宽。 */
const WIDTH_EPS_IN = 1e-9;

/**
 * 私有换行辅助：把单个元素的文本按栏宽贪心折成视觉行。
 *
 * 不变量：
 * - `\n` 是块内硬换行，先拆成硬行，空硬行也产生一个 `text: ''` 的视觉行；
 * - 折行优先在最后一个 ASCII 空格处断开，被消耗的断行空格不进入下一行行首；
 * - 不含空格（如 CJK 混排）时按 code point 断行；
 * - 单个 code point 本身超宽时也至少放 1 个 code point，防止死循环；
 * - 除被消耗的那个断行空格外，不裁剪行首/行尾空白，也不丢失任何字符。
 */
export function wrapElementText(
  text: string,
  columnWidthIn: number,
  measureText: MeasureText,
  style: MeasureStyle,
): WrappedLine[] {
  const hardLines = text.split('\n');
  const result: WrappedLine[] = [];
  for (const hardLine of hardLines) {
    const broken = wrapHardLine(hardLine, columnWidthIn, measureText, style);
    for (const line of broken) {
      result.push({ text: line, lineIndexInElement: result.length });
    }
  }
  return result;
}

function wrapHardLine(
  line: string,
  columnWidthIn: number,
  measureText: MeasureText,
  style: MeasureStyle,
): string[] {
  const codePoints = [...line];
  if (codePoints.length === 0) {
    return [''];
  }
  const lines: string[] = [];
  let current: string[] = [];
  let index = 0;
  while (index < codePoints.length) {
    const next = codePoints[index]!;
    const candidate = current.join('') + next;
    if (measureText(candidate, style) <= columnWidthIn + WIDTH_EPS_IN) {
      current.push(next);
      index += 1;
      continue;
    }
    if (current.length === 0) {
      // 单个 code point 超宽：独占一行，保证循环推进。
      current.push(next);
      index += 1;
    } else {
      const lastSpace = current.lastIndexOf(' ');
      if (lastSpace >= 0) {
        lines.push(current.slice(0, lastSpace).join(''));
        // 断行空格被消耗，下一行从空格之后继续。
        current = current.slice(lastSpace + 1);
      } else {
        lines.push(current.join(''));
        current = [];
      }
    }
  }
  if (current.length > 0) {
    lines.push(current.join(''));
  } else if (lines.length === 0) {
    lines.push('');
  }
  return lines;
}

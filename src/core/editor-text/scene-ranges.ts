import type { ScriptElement } from '@core/model/element';
import { countTextChars } from '@core/model/word-count';

/**
 * 场景范围（纯派生，不写回模型）：每个 `sceneHeading` 开始一个场，到下一个场景标题之前结束；
 * 首个场景标题之前的前言块不进入任何 `SceneRange`。
 */
export interface SceneRange {
  /** 场景标题在 elements 中的索引（= startIndex）。 */
  readonly headingIndex: number;
  /** 范围起始下标（含）。 */
  readonly startIndex: number;
  /** 范围结束下标（不含；下一场景标题或 elements.length）。 */
  readonly endIndex: number;
  /** 持久 `number` 优先；为空回落顺序号字符串（1 起）。 */
  readonly displayNumber: string;
  /** 1 起场景顺序号。 */
  readonly ordinal: number;
  /** 场景标题原文（空串由展示层替换为占位文案）。 */
  readonly title: string;
  /** 范围内全部元素非空白字符数（code point）。 */
  readonly wordCount: number;
}

/** 取持久场号：trim 后非空返回原值，否则 null。 */
function persistedNumber(element: ScriptElement): string | null {
  if (element.kind !== 'sceneHeading') return null;
  return typeof element.number === 'string' && element.number.trim() !== '' ? element.number : null;
}

/**
 * 按文档顺序切分场景范围；空数组返回空数组；连续标题产生空内容场。
 * 纯函数：不修改入参，不分配 id / number。
 */
export function computeSceneRanges(elements: readonly ScriptElement[]): readonly SceneRange[] {
  const headingIndices: number[] = [];
  elements.forEach((element, index) => {
    if (element.kind === 'sceneHeading') headingIndices.push(index);
  });

  const ranges: SceneRange[] = [];
  headingIndices.forEach((headingIndex, ordinalZero) => {
    const ordinal = ordinalZero + 1;
    const startIndex = headingIndex;
    const endIndex = headingIndices[ordinalZero + 1] ?? elements.length;
    const heading = elements[headingIndex]!;
    const persisted = persistedNumber(heading);

    let wordCount = 0;
    for (let i = startIndex; i < endIndex; i += 1) {
      wordCount += countTextChars(elements[i]!.text);
    }

    ranges.push({
      headingIndex,
      startIndex,
      endIndex,
      displayNumber: persisted ?? String(ordinal),
      ordinal,
      title: heading.text,
      wordCount,
    });
  });

  return ranges;
}

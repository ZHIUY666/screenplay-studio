import type { ElementKind, ScriptElement } from './element';

/**
 * 派生场次：每个 `sceneHeading` 开始一个新场；第一个场景标题之前的内容归入
 * `index = 0` 的“未分场”。场次不持久化，编辑后实时重算。
 */
export interface DerivedScene {
  /** 0 表示未分场；1..n 为按出现顺序编号的场次。 */
  readonly index: number;
  /** 场景标题的 `number` 属性；没有标题或未设置时为 null。 */
  readonly number: string | null;
  /** 场景标题元素 id；未分场时为 null。 */
  readonly headingId: string | null;
  /** 在 elements 中的起始下标（含）。 */
  readonly startIndex: number;
  /** 在 elements 中的结束下标（不含）。 */
  readonly endIndex: number;
  readonly elements: readonly ScriptElement[];
  /** 该场全部元素去掉空白字符后的字符数（中英文统一按 code point 计数）。 */
  readonly characterCount: number;
}

/** 去掉所有空白后按 code point 计数；`\s` 覆盖空格、制表、换行等。 */
function countCodePoints(text: string): number {
  return [...text.replace(/\s+/gu, '')].length;
}

/**
 * 把扁平元素流按场景标题切分为场次。
 * 纯函数；不修改入参；空数组返回空数组；首元素即标题时不产出空的未分场。
 */
export function deriveScenes(elements: readonly ScriptElement[]): readonly DerivedScene[] {
  if (elements.length === 0) return [];

  const scenes: DerivedScene[] = [];
  let headingId: string | null = null;
  let number: string | null = null;
  let startIndex = 0;
  let sceneIndex = 0;

  const closeScene = (endIndex: number): void => {
    const slice = elements.slice(startIndex, endIndex);
    scenes.push({
      index: sceneIndex,
      number,
      headingId,
      startIndex,
      endIndex,
      elements: slice,
      characterCount: slice.reduce((sum, element) => sum + countCodePoints(element.text), 0),
    });
  };

  for (let i = 0; i < elements.length; i += 1) {
    const element = elements[i];
    if (element === undefined) break;
    if (element.kind === 'sceneHeading') {
      // 首个未分场在无任何前置内容时不产出空场；其余场在新标题处闭合。
      if (headingId !== null || i > startIndex) closeScene(i);
      sceneIndex += 1;
      startIndex = i;
      headingId = element.id;
      number = element.number ?? null;
    }
  }
  closeScene(elements.length);

  return scenes;
}

/** 元素携带的场景编号辅助类型（供调用方断言）。 */
export type SceneHeadingKind = Extract<ElementKind, 'sceneHeading'>;

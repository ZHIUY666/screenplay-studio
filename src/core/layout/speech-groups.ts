import type {
  CharacterElement,
  DialogueElement,
  ParentheticalElement,
  ScriptElement,
} from '../model/element';

/**
 * 对白组：一个 `character` 加上后续连续的 `parenthetical` / `dialogue` 构成一组。
 * 供排版“角色名与台词不分页断开”和统计使用；不持久化。
 */
export interface SpeechGroup {
  readonly characterId: string;
  /** 角色名元素在 elements 中的下标。 */
  readonly characterIndex: number;
  /** 组起始下标（= characterIndex，含）。 */
  readonly startIndex: number;
  /** 组结束下标（不含）。 */
  readonly endIndex: number;
  readonly character: CharacterElement;
  readonly parts: readonly (ParentheticalElement | DialogueElement)[];
}

/** 判断元素是否属于角色名之后可归入同一对白组的台词部分。 */
function isSpeechPart(element: ScriptElement): element is ParentheticalElement | DialogueElement {
  return element.kind === 'parenthetical' || element.kind === 'dialogue';
}

/**
 * 派生对白组。不强制语法配对：孤立的对白/表演提示不构成组（由校验警告提示）。
 * 连续的 character（前一组没有对话）各自成为空组；纯函数，不修改入参。
 */
export function deriveSpeechGroups(elements: readonly ScriptElement[]): readonly SpeechGroup[] {
  const groups: SpeechGroup[] = [];
  let index = 0;
  while (index < elements.length) {
    const element = elements[index]!;
    if (element.kind !== 'character') {
      index += 1;
      continue;
    }
    const parts: (ParentheticalElement | DialogueElement)[] = [];
    let next = index + 1;
    while (next < elements.length) {
      const nextElement = elements[next]!;
      if (!isSpeechPart(nextElement)) {
        break;
      }
      parts.push(nextElement);
      next += 1;
    }
    groups.push({
      characterId: element.id,
      characterIndex: index,
      startIndex: index,
      endIndex: next,
      character: element,
      parts,
    });
    index = next;
  }
  return groups;
}

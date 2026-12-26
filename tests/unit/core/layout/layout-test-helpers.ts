import type { ElementKind, ScriptElement } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';
import { SCREENPLAY_SCHEMA_VERSION } from '@core/model/screenplay';

/** 构造一个测试元素；仅排版测试使用，属性按 kind 补齐。 */
export function makeElement(
  id: string,
  kind: ElementKind,
  text: string,
  extra?: { readonly number?: string },
): ScriptElement {
  switch (kind) {
    case 'sceneHeading':
      return extra?.number !== undefined
        ? { id, kind, text, number: extra.number }
        : { id, kind, text };
    case 'action':
      return { id, kind, text };
    case 'character':
      return { id, kind, text };
    case 'parenthetical':
      return { id, kind, text };
    case 'dialogue':
      return { id, kind, text };
    case 'transition':
      return { id, kind, text };
  }
}

/** 用给定元素流构造一个最小合法测试剧本。 */
export function makeScreenplay(elements: readonly ScriptElement[]): Screenplay {
  return {
    schemaVersion: SCREENPLAY_SCHEMA_VERSION,
    id: 'test-screenplay',
    meta: { title: '测试剧本' },
    elements,
  };
}

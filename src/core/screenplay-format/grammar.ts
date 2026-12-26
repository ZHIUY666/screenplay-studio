import { assertNever } from '@shared/assert';
import type { ElementKind } from '../model/element';

/** 当前应用支持的 `.screenplay` 格式主版本。 */
export const FORMAT_VERSION = 1 as const;

/** 应用当前支持解析的格式版本列表（仅支持当前版本；迁移链负责升级旧版本）。 */
export const SUPPORTED_FORMAT_VERSIONS: readonly number[] = [FORMAT_VERSION];

/** 六类元素的格式标签（`@<tag>{...}`）。 */
export type FormatTag = 'scene' | 'action' | 'character' | 'parenthetical' | 'dialogue' | 'transition';

export const TAG_BY_KIND: Readonly<Record<ElementKind, FormatTag>> = {
  sceneHeading: 'scene',
  action: 'action',
  character: 'character',
  parenthetical: 'parenthetical',
  dialogue: 'dialogue',
  transition: 'transition',
};

export const KIND_BY_TAG: Readonly<Record<FormatTag, ElementKind>> = {
  scene: 'sceneHeading',
  action: 'action',
  character: 'character',
  parenthetical: 'parenthetical',
  dialogue: 'dialogue',
  transition: 'transition',
};

export const ALL_FORMAT_TAGS: readonly FormatTag[] = [
  'scene',
  'action',
  'character',
  'parenthetical',
  'dialogue',
  'transition',
];

/** 每种元素允许的属性名（不含总是允许的 `id`）。 */
export const EXTRA_ATTRIBUTES_BY_KIND: Readonly<Record<ElementKind, readonly string[]>> = {
  sceneHeading: ['number'],
  action: [],
  character: [],
  parenthetical: [],
  dialogue: [],
  transition: [],
};

/** 头部指令名（`%<name>`）。 */
export const HEADER_DIRECTIVES = {
  version: 'screenplay',
  id: 'id',
  title: 'title',
  author: 'author',
} as const;

export const KNOWN_HEADER_DIRECTIVES: readonly string[] = Object.values(HEADER_DIRECTIVES);

/** 把 `kind` 映射为格式标签；穷尽 switch 防止新增类型时漏改。 */
export function tagForKind(kind: ElementKind): FormatTag {
  switch (kind) {
    case 'sceneHeading':
      return 'scene';
    case 'action':
      return 'action';
    case 'character':
      return 'character';
    case 'parenthetical':
      return 'parenthetical';
    case 'dialogue':
      return 'dialogue';
    case 'transition':
      return 'transition';
    default:
      return assertNever(kind);
  }
}
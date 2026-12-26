/**
 * 领域元素类型：六类元素构成可辨识联合。`kind` 与格式标签的映射在
 * `core/screenplay-format/grammar.ts`，中文显示名在此集中定义。
 */

export const ELEMENT_KINDS = [
  'sceneHeading',
  'action',
  'character',
  'parenthetical',
  'dialogue',
  'transition',
] as const;

export type ElementKind = (typeof ELEMENT_KINDS)[number];

/** 六类元素的界面中文名（菜单、工具栏、帮助页统一引用，禁止手抄）。 */
export const ELEMENT_KIND_LABELS: Readonly<Record<ElementKind, string>> = {
  sceneHeading: '场景标题',
  action: '动作',
  character: '角色名',
  parenthetical: '表演提示',
  dialogue: '对白',
  transition: '转场',
};

export function isElementKind(value: string): value is ElementKind {
  return (ELEMENT_KINDS as readonly string[]).includes(value);
}

export interface ElementBase {
  readonly id: string;
  readonly text: string;
}

export interface SceneHeadingElement extends ElementBase {
  readonly kind: 'sceneHeading';
  /** 场景编号（格式属性 `number`，可选）。 */
  readonly number?: string;
}

export interface ActionElement extends ElementBase {
  readonly kind: 'action';
}

export interface CharacterElement extends ElementBase {
  readonly kind: 'character';
}

export interface ParentheticalElement extends ElementBase {
  readonly kind: 'parenthetical';
}

export interface DialogueElement extends ElementBase {
  readonly kind: 'dialogue';
}

export interface TransitionElement extends ElementBase {
  readonly kind: 'transition';
}

export type ScriptElement =
  | SceneHeadingElement
  | ActionElement
  | CharacterElement
  | ParentheticalElement
  | DialogueElement
  | TransitionElement;

/** 元素携带的可选属性（仅场景标题有 `number`）。 */
export function getSceneNumber(element: ScriptElement): string | undefined {
  return element.kind === 'sceneHeading' ? element.number : undefined;
}
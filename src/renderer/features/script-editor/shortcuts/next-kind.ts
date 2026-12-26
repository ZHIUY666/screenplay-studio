import type { ElementKind } from '@core/model/element';

/**
 * Enter 智能新建的下一类型表（设计 §6.1）：
 * 场景标题 → 动作；动作 → 动作；角色名 → 对白；表演提示 → 对白；对白 → 角色名；转场 → 场景标题。
 */
const NEXT_KIND: Readonly<Record<ElementKind, ElementKind>> = {
  sceneHeading: 'action',
  action: 'action',
  character: 'dialogue',
  parenthetical: 'dialogue',
  dialogue: 'character',
  transition: 'sceneHeading',
};

/** 当前类型按 Enter 后新块应采用的类型。 */
export function computeNextKind(kind: ElementKind): ElementKind {
  return NEXT_KIND[kind];
}

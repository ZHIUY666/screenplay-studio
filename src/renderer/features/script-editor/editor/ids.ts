import type { ElementKind } from '@core/model/element';

/**
 * 编辑器内部生成元素 id。渲染层可用随机数；id 格式 `<kind>_<hex>`，
 * 与格式层的安全 id 规则保持兼容（仅字母数字与下划线）。
 */
export function createElementId(kind: ElementKind): string {
  const hex =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Math.random().toString(16).slice(2, 10)}${Math.random().toString(16).slice(2, 6)}`;
  return `${kind}_${hex}`;
}

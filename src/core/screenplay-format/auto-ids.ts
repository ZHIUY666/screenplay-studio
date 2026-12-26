import type { ElementKind } from '../model/element';
import type { IdSource } from './parser';

/**
 * 解析器未注入 `options.ids` 时的确定性自动 ID 来源：
 * 剧本 `sp_auto_<n>`，元素 `${kind}_auto_<n>`；已占用的 id 自动跳过避免冲突。
 * 占用集合由调用方持有并在去重通过后登记，来源自身不写入，避免与重复检测冲突。
 */
export function createDeterministicIdSource(used: Set<string>): IdSource {
  let scriptCount = 0;
  const elementCounters = new Map<ElementKind, number>();

  return {
    scriptId(): string {
      scriptCount += 1;
      let candidate = `sp_auto_${scriptCount}`;
      while (used.has(candidate)) {
        scriptCount += 1;
        candidate = `sp_auto_${scriptCount}`;
      }
      return candidate;
    },
    elementId(kind: ElementKind): string {
      let next = (elementCounters.get(kind) ?? 0) + 1;
      let candidate = `${kind}_auto_${next}`;
      while (used.has(candidate)) {
        next += 1;
        candidate = `${kind}_auto_${next}`;
      }
      elementCounters.set(kind, next);
      return candidate;
    },
  };
}

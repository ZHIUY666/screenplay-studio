import { isElementKind } from './element';
import type { Screenplay } from './screenplay';

/** 不变量违规项。`code` 取自 `shared/errors` 的错误码。 */
export interface InvariantViolation {
  readonly code: string;
  readonly message: string;
  /** 违规元素在 elements 中的下标（文档级问题缺省）。 */
  readonly elementIndex?: number;
}

/**
 * 校验剧本不变量：
 * - schemaVersion 必须为 1；
 * - 剧本 id 非空；
 * - 元素 id 非空且在剧本内唯一；
 * - `kind` 合法，属性符合类型（仅 sceneHeading 允许 number 字符串）。
 * 空文本合法，不阻止保存。
 */
export function validateScreenplayInvariants(screenplay: Screenplay): readonly InvariantViolation[] {
  const violations: InvariantViolation[] = [];

  if (screenplay.schemaVersion !== 1) {
    violations.push({
      code: 'FORMAT_INVALID_SCREENPLAY',
      message: `schemaVersion 必须为 1，当前为 ${String(screenplay.schemaVersion)}`,
    });
  }
  if (screenplay.id === '') {
    violations.push({ code: 'FORMAT_INVALID_SCREENPLAY', message: '剧本 id 不能为空' });
  }

  const seenIds = new Set<string>();
  screenplay.elements.forEach((element, index) => {
    if (!isElementKind(element.kind)) {
      violations.push({
        code: 'FORMAT_INVALID_SCREENPLAY',
        elementIndex: index,
        message: `元素 #${index} 的 kind 非法`,
      });
    }
    if (element.id === '') {
      violations.push({
        code: 'FORMAT_INVALID_SCREENPLAY',
        elementIndex: index,
        message: `元素 #${index} 的 id 不能为空`,
      });
    } else if (seenIds.has(element.id)) {
      violations.push({
        code: 'FORMAT_DUPLICATE_ID',
        elementIndex: index,
        message: `元素 id 重复：${element.id}`,
      });
    } else {
      seenIds.add(element.id);
    }
    if (typeof element.text !== 'string') {
      violations.push({
        code: 'FORMAT_INVALID_SCREENPLAY',
        elementIndex: index,
        message: `元素 #${index} 的 text 不是字符串`,
      });
    }
    if (element.kind === 'sceneHeading') {
      if (element.number !== undefined && (typeof element.number !== 'string' || element.number === '')) {
        violations.push({
          code: 'FORMAT_INVALID_SCREENPLAY',
          elementIndex: index,
          message: `元素 #${index} 的 number 必须为非空字符串`,
        });
      }
    } else if ('number' in element) {
      violations.push({
        code: 'FORMAT_INVALID_SCREENPLAY',
        elementIndex: index,
        message: `元素 #${index} 不属于场景标题，不得携带 number`,
      });
    }
  });

  return violations;
}

/** 校验失败时抛出 Error（message 包含违规明细）。仅用于内部断言与测试。 */
export function assertValidScreenplay(screenplay: Screenplay): void {
  const violations = validateScreenplayInvariants(screenplay);
  if (violations.length > 0) {
    const detail = violations.map((v) => `[${v.code}] ${v.message}`).join('; ');
    throw new Error(`剧本不变量校验失败：${detail}`);
  }
}

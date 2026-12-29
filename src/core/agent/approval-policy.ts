import type { AgentToolRisk } from '@shared/agent';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 解析一次工具调用的实际风险等级：
 * 导入 `replace` 模式会整体替换现有分镜，按 `destructive` 处理并突出显示。
 */
export function resolveEffectiveRisk(
  toolName: string,
  baseRisk: AgentToolRisk,
  input: unknown,
): AgentToolRisk {
  if (toolName === 'import_storyboard' && isRecord(input) && input.mode === 'replace') {
    return 'destructive';
  }
  return baseRisk;
}

/** 审批策略：仅 read 自动执行；write / destructive / export 必须逐次人工批准（无自动批准）。 */
export function requiresApproval(risk: AgentToolRisk): boolean {
  return risk !== 'read';
}

/** 取消运行作废挂起审批时不计错误；该 helper 仅用于语义表达。 */
export function isCancelledDecision(decision: string): boolean {
  return decision === 'cancelled';
}
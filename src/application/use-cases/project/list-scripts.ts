import type { Result, ScriptSummary } from '@shared/types';
import type { ProjectUseCaseDeps } from '../deps';

export interface ListScriptsInput {
  readonly dir: string;
  readonly traceId: string;
}

/** 列出剧本用例：委托仓库扫描 `scripts/*.screenplay`；失败记 warn，成功不落日志。 */
export async function listScripts(
  input: ListScriptsInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<readonly ScriptSummary[]>> {
  const result = await deps.projects.listScripts({ dir: input.dir, traceId: input.traceId });

  if (!result.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'script.list_failed',
      traceId: input.traceId,
      errorCode: result.error.code,
    });
  }
  return result;
}

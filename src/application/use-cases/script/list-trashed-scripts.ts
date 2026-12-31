import type { Result, TrashedScriptSummary } from '@shared/types';
import type { ProjectUseCaseDeps } from '../deps';
import { levelForRepoError } from '../internal/repo-log-level';

export interface ListTrashedScriptsInput {
  readonly dir: string;
  readonly traceId: string;
}

/** 列出剧本回收站用例：委托仓库扫描项目 `.trash/`，失败记 `script.trash_list_failed`。 */
export async function listTrashedScripts(
  input: ListTrashedScriptsInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<readonly TrashedScriptSummary[]>> {
  const startedAt = Date.now();
  const result = await deps.projects.listTrashedScripts({
    dir: input.dir,
    traceId: input.traceId,
  });
  if (!result.ok) {
    deps.logger.log({
      level: levelForRepoError(result.error.code),
      event: 'script.trash_list_failed',
      traceId: input.traceId,
      errorCode: result.error.code,
      durationMs: Date.now() - startedAt,
    });
  }
  return result;
}

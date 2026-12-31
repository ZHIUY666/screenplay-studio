import { createAppError } from '../../errors/app-error';
import { err, type Result, type TrashedProjectSummary } from '@shared/types';
import type { ProjectUseCaseDeps } from '../deps';
import { levelForRepoError } from '../internal/repo-log-level';

export interface ListTrashedProjectsInput {
  readonly traceId: string;
}

/** 列出项目回收站用例：透传目录适配器结果，失败记 `project.trash_list_failed`（不含路径）。 */
export async function listTrashedProjects(
  input: ListTrashedProjectsInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<readonly TrashedProjectSummary[]>> {
  const catalog = deps.catalog;
  if (catalog === undefined) {
    deps.logger.log({
      level: 'error',
      event: 'project.trash_list_failed',
      traceId: input.traceId,
      errorCode: 'IPC_UNAVAILABLE',
    });
    return err(createAppError({ code: 'IPC_UNAVAILABLE', traceId: input.traceId }));
  }
  const startedAt = Date.now();
  const result = await catalog.listTrashedProjects({ traceId: input.traceId });
  if (!result.ok) {
    deps.logger.log({
      level: levelForRepoError(result.error.code),
      event: 'project.trash_list_failed',
      traceId: input.traceId,
      errorCode: result.error.code,
      durationMs: Date.now() - startedAt,
    });
  }
  return result;
}

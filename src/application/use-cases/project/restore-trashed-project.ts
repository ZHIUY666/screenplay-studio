import { createAppError } from '../../errors/app-error';
import { err, ok, type ManagedProjectSummary, type Result } from '@shared/types';
import { isSafeTrashedProjectId } from '@shared/file-name';
import type { ProjectUseCaseDeps } from '../deps';
import { levelForRepoError } from '../internal/repo-log-level';

export interface RestoreTrashedProjectInput {
  readonly trashedId: string;
  readonly traceId: string;
}

/** 恢复项目用例：校验不透明 trashedId 后委托目录适配器移回、重新注册并移除索引。 */
export async function restoreTrashedProject(
  input: RestoreTrashedProjectInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<ManagedProjectSummary>> {
  if (!isSafeTrashedProjectId(input.trashedId)) {
    deps.logger.log({
      level: 'warn',
      event: 'project.restore_failed',
      traceId: input.traceId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId: input.traceId }));
  }
  const catalog = deps.catalog;
  if (catalog === undefined) {
    deps.logger.log({
      level: 'error',
      event: 'project.restore_failed',
      traceId: input.traceId,
      errorCode: 'IPC_UNAVAILABLE',
    });
    return err(createAppError({ code: 'IPC_UNAVAILABLE', traceId: input.traceId }));
  }
  const startedAt = Date.now();
  const result = await catalog.restoreTrashedProject({
    trashedId: input.trashedId,
    traceId: input.traceId,
  });
  const durationMs = Date.now() - startedAt;
  if (!result.ok) {
    deps.logger.log({
      level: levelForRepoError(result.error.code),
      event: 'project.restore_failed',
      traceId: input.traceId,
      errorCode: result.error.code,
      durationMs,
    });
    return result;
  }
  deps.logger.log({
    level: 'info',
    event: 'project.restored',
    traceId: input.traceId,
    ...(result.value.projectId !== null ? { projectId: result.value.projectId } : {}),
    durationMs,
  });
  return ok(result.value);
}

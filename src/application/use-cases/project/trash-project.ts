import { createAppError } from '../../errors/app-error';
import { err, type Result, type TrashProjectPayload } from '@shared/types';
import type { ProjectUseCaseDeps } from '../deps';

export interface TrashProjectInput {
  /** 项目根目录（绝对路径）。 */
  readonly dir: string;
  readonly traceId: string;
}

/** 非破坏性删除用例：委托适配器把项目移入父目录 `.trash/` 并移除注册记录。 */
export async function trashProject(
  input: TrashProjectInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<TrashProjectPayload>> {
  const catalog = deps.catalog;
  if (catalog === undefined) {
    deps.logger.log({
      level: 'error',
      event: 'project.trash_failed',
      traceId: input.traceId,
      errorCode: 'IPC_UNAVAILABLE',
    });
    return err(createAppError({ code: 'IPC_UNAVAILABLE', traceId: input.traceId }));
  }

  const result = await catalog.trashProject({ dir: input.dir, traceId: input.traceId });
  if (result.ok) {
    deps.logger.log({ level: 'info', event: 'project.trashed', traceId: input.traceId });
    return result;
  }

  deps.logger.log({
    level: 'error',
    event: 'project.trash_failed',
    traceId: input.traceId,
    errorCode: result.error.code,
  });
  return result;
}

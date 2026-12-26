import { createAppError } from '../../errors/app-error';
import { err, type Result } from '@shared/types';
import type { ProjectUseCaseDeps } from '../deps';

export interface RevealProjectInput {
  /** 项目根目录（绝对路径）。 */
  readonly dir: string;
  readonly traceId: string;
}

/** 在系统文件管理器中显示项目目录；失败记 `project.reveal_failed`。 */
export async function revealProject(
  input: RevealProjectInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<null>> {
  const catalog = deps.catalog;
  if (catalog === undefined) {
    deps.logger.log({
      level: 'error',
      event: 'project.reveal_failed',
      traceId: input.traceId,
      errorCode: 'IPC_UNAVAILABLE',
    });
    return err(createAppError({ code: 'IPC_UNAVAILABLE', traceId: input.traceId }));
  }

  const result = await catalog.revealProject({ dir: input.dir, traceId: input.traceId });
  if (result.ok) return result;

  deps.logger.log({
    level: 'error',
    event: 'project.reveal_failed',
    traceId: input.traceId,
    errorCode: result.error.code,
  });
  return result;
}

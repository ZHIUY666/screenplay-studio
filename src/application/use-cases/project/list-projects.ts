import { createAppError } from '../../errors/app-error';
import { err, type ManagedProjectSummary, type Result } from '@shared/types';
import type { ProjectUseCaseDeps } from '../deps';

export interface ListProjectsInput {
  readonly traceId: string;
}

/**
 * 列出注册表中的全部项目（含可用性状态与剧本摘要）。
 * 单条项目读取失败由 catalog 收敛为 `invalid`/`missing` 项；用例层只透传整体错误。
 */
export async function listProjects(
  input: ListProjectsInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<readonly ManagedProjectSummary[]>> {
  const catalog = deps.catalog;
  if (catalog === undefined) {
    deps.logger.log({
      level: 'error',
      event: 'project.list_failed',
      traceId: input.traceId,
      errorCode: 'IPC_UNAVAILABLE',
    });
    return err(createAppError({ code: 'IPC_UNAVAILABLE', traceId: input.traceId }));
  }

  const result = await catalog.listProjects({ traceId: input.traceId });
  if (!result.ok) {
    deps.logger.log({
      level: 'error',
      event: 'project.list_failed',
      traceId: input.traceId,
      errorCode: result.error.code,
    });
  }
  return result;
}

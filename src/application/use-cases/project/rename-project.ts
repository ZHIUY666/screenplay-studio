import { createAppError } from '../../errors/app-error';
import { err, type ManagedProjectSummary, type Result } from '@shared/types';
import { validateProjectName } from '@core/model/project';
import type { ProjectUseCaseDeps } from '../deps';

export interface RenameProjectInput {
  /** 项目根目录（绝对路径）。 */
  readonly dir: string;
  /** 新项目名称（不改文件夹名）。 */
  readonly name: string;
  readonly traceId: string;
}

/** 重命名项目用例：校验名称后委托注册表适配器；成功记 `project.renamed`（带项目 ID）。 */
export async function renameProject(
  input: RenameProjectInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<ManagedProjectSummary>> {
  const validated = validateProjectName(input.name);
  if (!validated.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'project.rename_failed',
      traceId: input.traceId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId: input.traceId }));
  }

  const catalog = deps.catalog;
  if (catalog === undefined) {
    deps.logger.log({
      level: 'error',
      event: 'project.rename_failed',
      traceId: input.traceId,
      errorCode: 'IPC_UNAVAILABLE',
    });
    return err(createAppError({ code: 'IPC_UNAVAILABLE', traceId: input.traceId }));
  }

  const result = await catalog.renameProject({
    dir: input.dir,
    name: validated.name,
    traceId: input.traceId,
  });
  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'project.renamed',
      traceId: input.traceId,
      ...(result.value.projectId !== null ? { projectId: result.value.projectId } : {}),
    });
    return result;
  }

  deps.logger.log({
    level: 'error',
    event: 'project.rename_failed',
    traceId: input.traceId,
    errorCode: result.error.code,
  });
  return result;
}

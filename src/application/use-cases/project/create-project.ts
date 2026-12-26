import { createAppError } from '../../errors/app-error';
import { err, type OpenedProject, type Result } from '@shared/types';
import { levelForRepoError } from '../internal/repo-log-level';
import { registerProjectBestEffort } from '../internal/register-project';
import { validateProjectName } from '@core/model/project';
import type { ProjectUseCaseDeps } from '../deps';

export interface CreateProjectInput {
  /** 项目文件夹的父目录（绝对路径）。 */
  readonly parentDir: string;
  /** 项目名称，同时作为项目文件夹名。 */
  readonly name: string;
  readonly traceId: string;
}

/**
 * 创建项目用例：
 * - 校验名称（非空、不含路径分隔符与非法字符）与父目录（由仓库校验存在性）；
 * - 记录 `project.created` 日志（带项目 ID，不记录路径）；
 * - 成功后 best-effort 注册到项目目录注册表；注册失败仅记 `project.registry_failed`，
 *   不影响创建成功结果；
 * - 失败时把仓库错误原样返回（traceId 保持一致）。
 */
export async function createProject(
  input: CreateProjectInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<OpenedProject>> {
  const validated = validateProjectName(input.name);
  const trimmedParentDir = input.parentDir.trim();
  if (!validated.ok || trimmedParentDir.length === 0) {
    deps.logger.log({
      level: 'warn',
      event: 'project.create_rejected',
      traceId: input.traceId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId: input.traceId }));
  }

  const result = await deps.projects.createProject({
    parentDir: trimmedParentDir,
    name: validated.name,
    traceId: input.traceId,
  });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'project.created',
      traceId: input.traceId,
      projectId: result.value.project.id,
    });
    await registerProjectBestEffort(deps, result.value.dir, input.traceId);
    return result;
  }

  deps.logger.log({
    level: levelForRepoError(result.error.code),
    event: 'project.create_failed',
    traceId: input.traceId,
    errorCode: result.error.code,
  });
  return result;
}

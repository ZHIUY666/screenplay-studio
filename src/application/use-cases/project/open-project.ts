import type { OpenedProject, Result } from '@shared/types';
import { registerProjectBestEffort } from '../internal/register-project';
import type { ProjectUseCaseDeps } from '../deps';

export interface OpenProjectInput {
  /** 项目根目录（绝对路径）。 */
  readonly dir: string;
  readonly traceId: string;
}

/**
 * 打开项目用例：委托仓库读取 project.json 并扫描剧本列表，记录 `project.opened`；
 * 成功后 best-effort 刷新项目目录注册表（失败不影响打开结果）。
 */
export async function openProject(
  input: OpenProjectInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<OpenedProject>> {
  const result = await deps.projects.openProject({ dir: input.dir, traceId: input.traceId });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'project.opened',
      traceId: input.traceId,
      projectId: result.value.project.id,
    });
    await registerProjectBestEffort(deps, result.value.dir, input.traceId);
    return result;
  }

  deps.logger.log({
    level: 'error',
    event: 'project.open_failed',
    traceId: input.traceId,
    errorCode: result.error.code,
  });
  return result;
}

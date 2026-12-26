import type { ProjectUseCaseDeps } from '../deps';

/**
 * 成功打开/创建项目后 best-effort 刷新项目目录注册表：
 * 注册失败仅记 `project.registry_failed`（warn），不影响主用例的成功结果；
 * 未注入 catalog 时直接跳过。
 */
export async function registerProjectBestEffort(
  deps: ProjectUseCaseDeps,
  dir: string,
  traceId: string,
): Promise<void> {
  const catalog = deps.catalog;
  if (catalog === undefined) return;
  const registered = await catalog.registerProject({ dir, traceId });
  if (!registered.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'project.registry_failed',
      traceId,
      errorCode: registered.error.code,
    });
  }
}

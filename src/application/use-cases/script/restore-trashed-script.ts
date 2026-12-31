import { createAppError } from '../../errors/app-error';
import { err, ok, type Result, type ScriptSummary } from '@shared/types';
import { isSafeScriptTrashFileName } from '@shared/file-name';
import type { ProjectUseCaseDeps } from '../deps';
import { levelForRepoError } from '../internal/repo-log-level';

export interface RestoreTrashedScriptInput {
  readonly dir: string;
  readonly trashName: string;
  readonly traceId: string;
}

/** 恢复剧本用例：校验回收条目名后委托仓库移回 `scripts/`；不切换当前文档、不记录标题/文件名。 */
export async function restoreTrashedScript(
  input: RestoreTrashedScriptInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<ScriptSummary>> {
  if (!isSafeScriptTrashFileName(input.trashName)) {
    deps.logger.log({
      level: 'warn',
      event: 'script.restore_failed',
      traceId: input.traceId,
      errorCode: 'FS_INVALID_PATH',
    });
    return err(createAppError({ code: 'FS_INVALID_PATH', traceId: input.traceId }));
  }
  const startedAt = Date.now();
  const result = await deps.projects.restoreTrashedScript({
    dir: input.dir,
    trashName: input.trashName,
    traceId: input.traceId,
  });
  const durationMs = Date.now() - startedAt;
  if (!result.ok) {
    deps.logger.log({
      level: levelForRepoError(result.error.code),
      event: 'script.restore_failed',
      traceId: input.traceId,
      errorCode: result.error.code,
      durationMs,
    });
    return result;
  }
  deps.logger.log({
    level: 'info',
    event: 'script.restored',
    traceId: input.traceId,
    ...(result.value.scriptId !== null ? { scriptId: result.value.scriptId } : {}),
    durationMs,
  });
  return ok(result.value);
}

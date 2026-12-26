import { createAppError } from '../../errors/app-error';
import { err, type Result } from '@shared/types';
import { isSafeScriptFileName } from '@shared/file-name';
import type { ProjectUseCaseDeps } from '../deps';

export interface DeleteScriptInput {
  readonly dir: string;
  readonly fileName: string;
  readonly traceId: string;
}

/** 删除剧本用例：校验文件名后委托仓库移入 `.trash/`，记录 `script.deleted`。 */
export async function deleteScript(
  input: DeleteScriptInput,
  deps: ProjectUseCaseDeps,
): Promise<Result<null>> {
  if (!isSafeScriptFileName(input.fileName)) {
    deps.logger.log({
      level: 'warn',
      event: 'script.delete_rejected',
      traceId: input.traceId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId: input.traceId }));
  }

  const result = await deps.projects.deleteScript({
    dir: input.dir,
    fileName: input.fileName,
    traceId: input.traceId,
  });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'script.deleted',
      traceId: input.traceId,
    });
    return result;
  }

  deps.logger.log({
    level: 'error',
    event: 'script.delete_failed',
    traceId: input.traceId,
    errorCode: result.error.code,
  });
  return result;
}

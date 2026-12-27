import { createAppError } from '../../errors/app-error';
import { err, type Result } from '@shared/types';
import { isSafeBackupFileName, isSafeOpaqueId } from '@shared/file-name';
import type { ScriptUseCaseDeps } from '../deps';

export interface DeleteScriptVersionInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly versionFileName: string;
  readonly traceId: string;
}

/**
 * 删除版本用例（手动里程碑版本或唯一自动快照）：
 * 1. 校验目录 / scriptId / 版本文件名（必须是安全的 `.screenplay` 备份名，穿越与 sidecar `.meta.json` 等拒绝）；
 *    非法 → `script.version_rejected`（warn）+ SYSTEM_INVALID_INPUT；
 * 2. 委托仓库删除快照（手动版本一并删 sidecar；自动版本只删快照）；
 * 3. 成功 `script.version_deleted`（info），失败 `script.version_delete_failed`（warn），原样透传错误码。
 * 日志不含文件名、目录或剧本正文。
 */
export async function deleteScriptVersion(
  input: DeleteScriptVersionInput,
  deps: ScriptUseCaseDeps,
): Promise<Result<null>> {
  if (typeof input.dir !== 'string' || input.dir.trim() === '') {
    deps.logger.log({
      level: 'warn',
      event: 'script.version_rejected',
      traceId: input.traceId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(
      createAppError({
        code: 'SYSTEM_INVALID_INPUT',
        traceId: input.traceId,
        message: '项目目录不能为空',
      }),
    );
  }
  if (!isSafeOpaqueId(input.scriptId)) {
    deps.logger.log({
      level: 'warn',
      event: 'script.version_rejected',
      traceId: input.traceId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(
      createAppError({
        code: 'SYSTEM_INVALID_INPUT',
        traceId: input.traceId,
        message: '剧本 ID 不合法',
      }),
    );
  }
  if (!isSafeBackupFileName(input.versionFileName)) {
    deps.logger.log({
      level: 'warn',
      event: 'script.version_rejected',
      traceId: input.traceId,
      scriptId: input.scriptId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(
      createAppError({
        code: 'SYSTEM_INVALID_INPUT',
        traceId: input.traceId,
        message: '版本文件名不合法',
      }),
    );
  }

  const result = await deps.projects.deleteVersion({
    dir: input.dir,
    scriptId: input.scriptId,
    versionFileName: input.versionFileName,
    traceId: input.traceId,
  });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'script.version_deleted',
      traceId: input.traceId,
      scriptId: input.scriptId,
    });
    return result;
  }

  deps.logger.log({
    level: 'warn',
    event: 'script.version_delete_failed',
    traceId: input.traceId,
    scriptId: input.scriptId,
    errorCode: result.error.code,
  });
  return result;
}

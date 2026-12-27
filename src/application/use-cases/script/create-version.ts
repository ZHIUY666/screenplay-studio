import { createAppError } from '../../errors/app-error';
import { err, type BackupInfo, type Result } from '@shared/types';
import { MAX_VERSION_LABEL_LENGTH } from '@shared/constants';
import { isSafeOpaqueId, isSafeScriptFileName } from '@shared/file-name';
import type { ScriptUseCaseDeps } from '../deps';

export interface CreateScriptVersionInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly fileName: string;
  /** 未传 / null → 无标签；空白串归一化为 null；超长 / 非字符串拒绝。 */
  readonly label?: string | null;
  readonly traceId: string;
}

/** 归一化版本标签：undefined / null / 空白 → null；其余返回 trim 后的字符串。 */
function normalizeLabel(label: string | null | undefined): string | null | 'invalid' {
  if (label === null || label === undefined) return null;
  if (typeof label !== 'string') return 'invalid';
  const trimmed = label.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_VERSION_LABEL_LENGTH) return 'invalid';
  return trimmed;
}

/**
 * 保存手动里程碑版本用例：
 * 1. 校验目录 / scriptId / 剧本文件名 / 标签；非法 → `script.version_rejected`（warn）+ SYSTEM_INVALID_INPUT；
 * 2. 委托仓库把当前已落盘的剧本复制为手动版本；
 * 3. 成功 `script.version_created`（info），失败 `script.version_create_failed`（warn），原样透传错误码。
 * 日志不含标签文本、文件名、目录或剧本正文。
 */
export async function createScriptVersion(
  input: CreateScriptVersionInput,
  deps: ScriptUseCaseDeps,
): Promise<Result<BackupInfo>> {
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
  if (!isSafeScriptFileName(input.fileName)) {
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
        message: '文件名不合法',
      }),
    );
  }

  const normalizedLabel = normalizeLabel(input.label);
  if (normalizedLabel === 'invalid') {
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
        message: '版本标签不合法',
      }),
    );
  }

  const result = await deps.projects.createVersion({
    dir: input.dir,
    scriptId: input.scriptId,
    fileName: input.fileName,
    label: normalizedLabel,
    traceId: input.traceId,
  });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'script.version_created',
      traceId: input.traceId,
      scriptId: input.scriptId,
    });
    return result;
  }

  deps.logger.log({
    level: 'warn',
    event: 'script.version_create_failed',
    traceId: input.traceId,
    scriptId: input.scriptId,
    errorCode: result.error.code,
  });
  return result;
}

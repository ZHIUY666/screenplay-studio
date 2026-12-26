import { validateScreenplayInvariants } from '@core/model/invariants';
import type { Screenplay } from '@core/model/screenplay';
import { serializeScreenplay } from '@core/screenplay-format/serializer';
import { createAppError } from '../../errors/app-error';
import { err, type FileStamp, type Result, type SaveScriptPayload } from '@shared/types';
import type { ScriptUseCaseDeps } from '../deps';

export interface SaveScriptInput {
  readonly dir: string;
  readonly fileName: string;
  readonly scriptId: string;
  readonly screenplay: Screenplay;
  /** 基线版本戳；用当前内容覆盖磁盘版本时由调用方显式传 allowOverwrite: true。 */
  readonly expectedStamp: FileStamp;
  readonly allowOverwrite?: boolean;
  readonly traceId: string;
  readonly projectId?: string;
}

/**
 * 保存剧本用例：
 * 1. `validateScreenplayInvariants` 校验不通过 → FORMAT_INVALID_SCREENPLAY（不落盘）；
 * 2. `serializeScreenplay` 生成标准文本；
 * 3. 调用仓库 saveScript（expectedStamp、allowOverwrite: !!allowOverwrite）；
 * 4. 记录结构化日志：成功 `script.saved`（info + durationMs）、
 *    冲突 `script.save_conflict`（warn + SAVE_CONFLICT）、其他失败 `script.save_failed`（error）。
 * 绝不吞掉错误或改变错误码；日志不包含正文/标题/路径。
 */
export async function saveScript(
  input: SaveScriptInput,
  deps: ScriptUseCaseDeps,
): Promise<Result<SaveScriptPayload>> {
  const violations = validateScreenplayInvariants(input.screenplay);
  if (violations.length > 0) {
    const first = violations[0];
    deps.logger.log({
      level: 'error',
      event: 'script.save_failed',
      traceId: input.traceId,
      scriptId: input.scriptId,
      errorCode: 'FORMAT_INVALID_SCREENPLAY',
    });
    return err(
      createAppError({
        code: 'FORMAT_INVALID_SCREENPLAY',
        traceId: input.traceId,
        message: first === undefined ? '剧本未通过不变量校验' : first.message,
      }),
    );
  }

  const text = serializeScreenplay(input.screenplay);
  const start = deps.clock.nowMs();
  const result = await deps.projects.saveScript({
    dir: input.dir,
    fileName: input.fileName,
    scriptId: input.scriptId,
    text,
    expectedStamp: input.expectedStamp,
    allowOverwrite: input.allowOverwrite === true,
    traceId: input.traceId,
  });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'script.saved',
      traceId: input.traceId,
      ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
      scriptId: input.scriptId,
      durationMs: Math.max(0, deps.clock.nowMs() - start),
    });
    return result;
  }

  if (result.error.code === 'SAVE_CONFLICT') {
    deps.logger.log({
      level: 'warn',
      event: 'script.save_conflict',
      traceId: input.traceId,
      ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
      scriptId: input.scriptId,
      errorCode: result.error.code,
    });
  } else {
    deps.logger.log({
      level: 'error',
      event: 'script.save_failed',
      traceId: input.traceId,
      ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
      scriptId: input.scriptId,
      errorCode: result.error.code,
      err: { name: 'AppError', message: result.error.message },
    });
  }
  return result;
}

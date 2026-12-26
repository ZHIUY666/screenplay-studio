import { createEmptyScreenplay, type Screenplay } from '@core/model/screenplay';
import { serializeScreenplay } from '@core/screenplay-format/serializer';
import { createAppError } from '../../errors/app-error';
import { err, type Result, type ScriptSummary } from '@shared/types';
import { isSafeScriptFileName } from '@shared/file-name';
import { levelForRepoError } from '../internal/repo-log-level';
import type { ScriptUseCaseDeps } from '../deps';

export interface CreateScriptInput {
  readonly dir: string;
  /** 剧本标题（写入 `%title`）。 */
  readonly title: string;
  /** 文件名（含 `.screenplay`）；必须通过 `isSafeScriptFileName`，否则返回 SYSTEM_INVALID_INPUT。 */
  readonly fileName: string;
  readonly traceId: string;
}

export interface CreateScriptOutcome {
  readonly summary: ScriptSummary;
  readonly screenplay: Screenplay;
  readonly text: string;
}

/** 标题允许的最大字符数。 */
const MAX_TITLE_LENGTH = 200;

/**
 * 新建剧本用例：
 * - 校验标题（非空）与文件名；
 * - 用 `createEmptyScreenplay({ id: ids.nextScriptId(), title })` 构造空剧本；
 * - `serializeScreenplay` 后经仓库 createScript 写入（不覆盖已有文件）；
 * - 记录 `script.created` 日志。
 */
export async function createScript(
  input: CreateScriptInput,
  deps: ScriptUseCaseDeps,
): Promise<Result<CreateScriptOutcome>> {
  const trimmedTitle = input.title.trim();
  const titleInvalid = trimmedTitle.length === 0 || trimmedTitle.length > MAX_TITLE_LENGTH;

  if (titleInvalid || !isSafeScriptFileName(input.fileName)) {
    deps.logger.log({
      level: 'warn',
      event: 'script.create_rejected',
      traceId: input.traceId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId: input.traceId }));
  }

  const screenplay = createEmptyScreenplay({
    id: deps.ids.nextScriptId(),
    title: trimmedTitle,
  });
  const text = serializeScreenplay(screenplay);
  const start = deps.clock.nowMs();
  const result = await deps.projects.createScript({
    dir: input.dir,
    fileName: input.fileName,
    text,
    traceId: input.traceId,
  });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'script.created',
      traceId: input.traceId,
      scriptId: screenplay.id,
      durationMs: Math.max(0, deps.clock.nowMs() - start),
    });
    return { ok: true, value: { summary: result.value, screenplay, text } };
  }

  deps.logger.log({
    level: levelForRepoError(result.error.code),
    event: 'script.create_failed',
    traceId: input.traceId,
    scriptId: screenplay.id,
    errorCode: result.error.code,
  });
  return result;
}

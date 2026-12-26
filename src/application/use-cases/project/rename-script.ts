import type { Screenplay } from '@core/model/screenplay';
import { parseScreenplay } from '@core/screenplay-format/parser';
import { serializeScreenplay } from '@core/screenplay-format/serializer';
import { createAppError } from '../../errors/app-error';
import { err, type FileStamp, type Result, type ScriptSummary } from '@shared/types';
import { isSafeScriptFileName } from '@shared/file-name';
import { SCREENPLAY_FILE_EXTENSION } from '@shared/constants';
import { createParseIds } from '../internal/parse-ids';
import { levelForRepoError } from '../internal/repo-log-level';
import type { ScriptUseCaseDeps } from '../deps';

export interface RenameScriptInput {
  readonly dir: string;
  /** 原文件名（含扩展名）。 */
  readonly fileName: string;
  /** 新文件名（含扩展名）。 */
  readonly newFileName: string;
  /** 新标题（写入 `%title`）；为空时沿用新文件名去掉扩展名。 */
  readonly newTitle: string;
  readonly expectedStamp: FileStamp;
  readonly traceId: string;
}

export interface RenameScriptOutcome {
  readonly summary: ScriptSummary;
  readonly screenplay: Screenplay;
  readonly text: string;
  readonly stamp: FileStamp;
}

/** 把首条解析诊断转成面向调用方的简短说明（不含整段正文）。 */
function diagnosticMessage(diagnostics: readonly { line: number; column: number; code: string; message: string }[]): string {
  const first = diagnostics[0];
  if (first === undefined) return '剧本格式不正确';
  return `第 ${first.line} 行第 ${first.column} 列：${first.code}（${first.message}）`;
}

/**
 * 重命名剧本用例：
 * 读取当前文件 → 解析（解析失败返回 FORMAT_INVALID_SCREENPLAY，不修改任何文件）→
 * 更新 meta.title（保留 author）→ 重新序列化 → 调用仓库 renameScript（校验 stamp、不覆盖目标）。
 */
export async function renameScript(
  input: RenameScriptInput,
  deps: ScriptUseCaseDeps,
): Promise<Result<RenameScriptOutcome>> {
  if (!isSafeScriptFileName(input.fileName) || !isSafeScriptFileName(input.newFileName)) {
    deps.logger.log({
      level: 'warn',
      event: 'script.rename_rejected',
      traceId: input.traceId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId: input.traceId }));
  }

  const readResult = await deps.projects.readScript({
    dir: input.dir,
    fileName: input.fileName,
    traceId: input.traceId,
  });
  if (!readResult.ok) {
    deps.logger.log({
      level: levelForRepoError(readResult.error.code),
      event: 'script.rename_failed',
      traceId: input.traceId,
      errorCode: readResult.error.code,
    });
    return readResult;
  }

  const trimmedTitle = input.newTitle.trim();
  const fallbackTitle = input.newFileName.slice(0, -SCREENPLAY_FILE_EXTENSION.length).trim();
  const nextTitle = trimmedTitle.length > 0 ? trimmedTitle : fallbackTitle;

  const parsed = parseScreenplay(readResult.value.text, { ids: createParseIds(deps.ids) });
  if (!parsed.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'script.rename_failed',
      traceId: input.traceId,
      errorCode: 'FORMAT_INVALID_SCREENPLAY',
    });
    return err(
      createAppError({
        code: 'FORMAT_INVALID_SCREENPLAY',
        traceId: input.traceId,
        message: diagnosticMessage(parsed.diagnostics),
      }),
    );
  }

  const screenplay: Screenplay = {
    ...parsed.screenplay,
    meta: { ...parsed.screenplay.meta, title: nextTitle },
  };
  const text = serializeScreenplay(screenplay);

  const result = await deps.projects.renameScript({
    dir: input.dir,
    fileName: input.fileName,
    newFileName: input.newFileName,
    text,
    expectedStamp: input.expectedStamp,
    traceId: input.traceId,
  });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'script.renamed',
      traceId: input.traceId,
      scriptId: screenplay.id,
    });
    return {
      ok: true,
      value: {
        summary: result.value.summary,
        screenplay,
        text,
        stamp: result.value.stamp,
      },
    };
  }

  deps.logger.log({
    level: levelForRepoError(result.error.code),
    event: 'script.rename_failed',
    traceId: input.traceId,
    scriptId: screenplay.id,
    errorCode: result.error.code,
  });
  return result;
}

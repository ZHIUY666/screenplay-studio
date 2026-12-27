import type { Screenplay } from '@core/model/screenplay';
import type { Diagnostic } from '@core/screenplay-format/diagnostics';
import { parseScreenplay } from '@core/screenplay-format/parser';
import { serializeScreenplay } from '@core/screenplay-format/serializer';
import { isErrorCode, type ErrorCode } from '@shared/errors';
import type { FileStamp, Result } from '@shared/types';
import { createParseIds } from '../internal/parse-ids';
import type { ScriptUseCaseDeps } from '../deps';

export interface LoadScriptInput {
  readonly dir: string;
  readonly fileName: string;
  readonly traceId: string;
  readonly projectId?: string;
}

export type LoadScriptOutcome =
  | {
      readonly status: 'loaded';
      readonly screenplay: Screenplay;
      /** 规范化序列化文本（`serializeScreenplay(screenplay)`）。 */
      readonly text: string;
      readonly stamp: FileStamp;
      /** 文件原本缺少 `%id` 或元素 id，解析时已在内存中补齐；不标记脏、不触发自动保存，下次真实编辑保存时随保存写回。 */
      readonly idAssigned: boolean;
      readonly warnings: readonly Diagnostic[];
    }
  | {
      readonly status: 'parse-error';
      readonly diagnostics: readonly Diagnostic[];
      readonly rawText: string;
      readonly stamp: FileStamp;
      /** 是否因为格式版本高于当前应用（只读提示升级，不进入自动保存）。 */
      readonly unsupportedVersion: boolean;
    };

/**
 * 加载剧本用例：
 * - 读文件失败返回 error（FS_*）；
 * - 解析失败不抛异常，返回 `{ status: 'parse-error', diagnostics, rawText, stamp }`，并记录 `format.parse_failed`；
 * - 解析成功时用注入的 ids 补齐缺失 id，返回领域模型与规范化文本；
 * - 若缺失 id 被补齐，记录 `format.ids_assigned`（info）；成功记录 `script.opened`（含 durationMs）。
 * 本用例不写盘：id 只在内存中补齐，不标脏也不触发自动保存；下次真实编辑保存时随保存写回。
 */
export async function loadScript(
  input: LoadScriptInput,
  deps: ScriptUseCaseDeps,
): Promise<Result<LoadScriptOutcome>> {
  const readResult = await deps.projects.readScript({
    dir: input.dir,
    fileName: input.fileName,
    traceId: input.traceId,
  });

  if (!readResult.ok) {
    deps.logger.log({
      level: 'error',
      event: 'script.open_failed',
      traceId: input.traceId,
      ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
      errorCode: readResult.error.code,
    });
    return readResult;
  }

  const start = deps.clock.nowMs();
  const parsed = parseScreenplay(readResult.value.text, { ids: createParseIds(deps.ids) });

  if (!parsed.ok) {
    const unsupportedVersion = parsed.diagnostics.some(
      (d) => d.code === 'FORMAT_UNSUPPORTED_VERSION',
    );
    const matchedCode = parsed.diagnostics.find((d) => isErrorCode(d.code))?.code;
    const errorCode: ErrorCode =
      matchedCode !== undefined && isErrorCode(matchedCode)
        ? matchedCode
        : 'FORMAT_INVALID_SCREENPLAY';
    deps.logger.log({
      level: 'warn',
      event: 'format.parse_failed',
      traceId: input.traceId,
      ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
      errorCode,
    });
    return {
      ok: true,
      value: {
        status: 'parse-error',
        diagnostics: parsed.diagnostics,
        rawText: readResult.value.text,
        stamp: readResult.value.stamp,
        unsupportedVersion,
      },
    };
  }

  const idAssigned = parsed.warnings.some((w) => w.code === 'FORMAT_IDS_ASSIGNED');
  const text = serializeScreenplay(parsed.screenplay);
  const durationMs = Math.max(0, deps.clock.nowMs() - start);

  if (idAssigned) {
    deps.logger.log({
      level: 'info',
      event: 'format.ids_assigned',
      traceId: input.traceId,
      scriptId: parsed.screenplay.id,
    });
  }

  deps.logger.log({
    level: 'info',
    event: 'script.opened',
    traceId: input.traceId,
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    scriptId: parsed.screenplay.id,
    durationMs,
  });

  return {
    ok: true,
    value: {
      status: 'loaded',
      screenplay: parsed.screenplay,
      text,
      stamp: readResult.value.stamp,
      idAssigned,
      warnings: parsed.warnings,
    },
  };
}

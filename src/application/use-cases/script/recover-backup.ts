import type { Screenplay } from '@core/model/screenplay';
import type { Diagnostic } from '@core/screenplay-format/diagnostics';
import { parseScreenplay } from '@core/screenplay-format/parser';
import { serializeScreenplay } from '@core/screenplay-format/serializer';
import { createAppError } from '../../errors/app-error';
import { err, type Result } from '@shared/types';
import { createParseIds } from '../internal/parse-ids';
import type { ScriptUseCaseDeps } from '../deps';

export interface RecoverBackupInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly backupFileName: string;
  readonly traceId: string;
}

export interface RecoverBackupOutcome {
  readonly screenplay: Screenplay;
  readonly text: string;
  readonly backupFileName: string;
  readonly warnings: readonly Diagnostic[];
}

/** 把首条解析诊断转成简短说明（不含整段正文）。 */
function diagnosticMessage(
  diagnostics: readonly { line: number; column: number; code: string; message: string }[],
): string {
  const first = diagnostics[0];
  if (first === undefined) return '备份剧本格式不正确';
  return `第 ${first.line} 行第 ${first.column} 列：${first.code}（${first.message}）`;
}

/**
 * 恢复备份用例：读取 `.backup/<scriptId>/<backupFileName>` 并解析（补齐缺失 id）。
 * 只返回可加载的文档，不直接覆盖当前文件——由用户在编辑器中确认后，经自动保存写入主文件
 * （保存时会先原子写唯一自动快照 `autosave.screenplay`）。
 * 备份解析失败返回 FORMAT_UNSUPPORTED_VERSION / FORMAT_INVALID_SCREENPLAY。
 */
export async function recoverBackup(
  input: RecoverBackupInput,
  deps: ScriptUseCaseDeps,
): Promise<Result<RecoverBackupOutcome>> {
  const readResult = await deps.projects.readBackup({
    dir: input.dir,
    scriptId: input.scriptId,
    backupFileName: input.backupFileName,
    traceId: input.traceId,
  });

  if (!readResult.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'script.backup_failed',
      traceId: input.traceId,
      scriptId: input.scriptId,
      errorCode: readResult.error.code,
    });
    return readResult;
  }

  const parsed = parseScreenplay(readResult.value.text, { ids: createParseIds(deps.ids) });
  if (!parsed.ok) {
    const unsupported = parsed.diagnostics.some((d) => d.code === 'FORMAT_UNSUPPORTED_VERSION');
    const code = unsupported ? 'FORMAT_UNSUPPORTED_VERSION' : 'FORMAT_INVALID_SCREENPLAY';
    deps.logger.log({
      level: 'warn',
      event: 'script.backup_failed',
      traceId: input.traceId,
      scriptId: input.scriptId,
      errorCode: code,
    });
    return err(
      createAppError({
        code,
        traceId: input.traceId,
        message: diagnosticMessage(parsed.diagnostics),
      }),
    );
  }

  const text = serializeScreenplay(parsed.screenplay);
  deps.logger.log({
    level: 'info',
    event: 'script.backup_recovered',
    traceId: input.traceId,
    scriptId: parsed.screenplay.id,
  });

  return {
    ok: true,
    value: {
      screenplay: parsed.screenplay,
      text,
      backupFileName: input.backupFileName,
      warnings: parsed.warnings,
    },
  };
}

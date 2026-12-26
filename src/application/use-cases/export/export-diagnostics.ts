import type { DiagnosticsExportPayload, Result } from '@shared/types';
import type { Logger } from '../../ports/logger';
import type { DiagnosticsExporter } from '../../ports/diagnostics-exporter';

export interface ExportDiagnosticsInput {
  readonly traceId: string;
}

export interface ExportDiagnosticsDeps {
  readonly diagnosticsExporter: DiagnosticsExporter;
  readonly logger: Logger;
}

/**
 * 导出诊断包用例：调用 DiagnosticsExporter 端口，记录 `export.diagnostics_completed` 或
 * `export.diagnostics_failed`。取消（filePath === null）不是错误。
 */
export async function exportDiagnostics(
  input: ExportDiagnosticsInput,
  deps: ExportDiagnosticsDeps,
): Promise<Result<DiagnosticsExportPayload>> {
  const result = await deps.diagnosticsExporter.exportDiagnostics({ traceId: input.traceId });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: result.value.filePath === null ? 'export.diagnostics_cancelled' : 'export.diagnostics_completed',
      traceId: input.traceId,
    });
    return result;
  }

  deps.logger.log({
    level: 'error',
    event: 'export.diagnostics_failed',
    traceId: input.traceId,
    errorCode: result.error.code,
  });
  return result;
}

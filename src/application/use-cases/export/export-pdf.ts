import type { Result, PdfExportPayload } from '@shared/types';
import type { Logger } from '../../ports/logger';
import type { PdfExporter } from '../../ports/pdf-exporter';

export interface ExportPdfInput {
  /** 由 LayoutDocument 生成的自包含只读打印视图 HTML（内联样式，不含脚本）。 */
  readonly html: string;
  readonly suggestedFileName: string;
  readonly traceId: string;
}

export interface ExportDeps {
  readonly pdfExporter: PdfExporter;
  readonly logger: Logger;
}

/**
 * 导出 PDF 用例：调用 PdfExporter 端口，记录 `export.pdf_completed`（info）或
 * `export.pdf_failed`（error + EXPORT_PDF_FAILED）。用户取消（filePath === null）不是错误，不记 error 日志。
 * 日志只携带 traceId 与错误码，不记录导出路径或文件名。
 */
export async function exportPdf(
  input: ExportPdfInput,
  deps: ExportDeps,
): Promise<Result<PdfExportPayload>> {
  const result = await deps.pdfExporter.exportPdf({
    html: input.html,
    suggestedFileName: input.suggestedFileName,
    traceId: input.traceId,
  });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: result.value.filePath === null ? 'export.pdf_cancelled' : 'export.pdf_completed',
      traceId: input.traceId,
    });
    return result;
  }

  deps.logger.log({
    level: 'error',
    event: 'export.pdf_failed',
    traceId: input.traceId,
    errorCode: result.error.code,
  });
  return result;
}

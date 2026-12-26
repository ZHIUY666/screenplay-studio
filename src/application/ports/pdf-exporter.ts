import type { PdfExportPayload, Result } from '@shared/types';

/** PDF 导出端口：渲染进程提供打印 HTML，主进程负责对话框与 printToPDF。 */
export interface PdfExporter {
  /**
   * 导出 PDF；用户取消保存对话框时返回 `{ ok: true, value: { filePath: null } }`（取消不是错误）。
   * 失败时返回 EXPORT_PDF_FAILED 等 AppError。
   */
  exportPdf(input: {
    readonly html: string;
    readonly suggestedFileName: string;
    readonly traceId: string;
  }): Promise<Result<PdfExportPayload>>;
}
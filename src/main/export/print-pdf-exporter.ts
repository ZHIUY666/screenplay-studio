import { BrowserWindow, dialog } from 'electron';
import { randomBytes } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Logger } from '@application/ports/logger';
import type { PdfExporter } from '@application/ports/pdf-exporter';
import { createAppError } from '@application/errors/app-error';
import type { PdfExportPayload, Result } from '@shared/types';
import { err, ok } from '@shared/types';

/**
 * PDF 导出适配器：隐藏 BrowserWindow 加载临时 HTML → printToPDF → 写盘。
 * 对话框取消不是错误；任何宿主失败记录 `export.pdf_host_failed`（不含路径与正文）并返回 EXPORT_PDF_FAILED。
 */

export interface PrintPdfExporterDeps {
  readonly getMainWindow: () => BrowserWindow | null;
  readonly userDataDir: string;
  readonly logger: Logger;
}

function sanitizePdfName(input: string): string {
  const base = path.basename(input).replace(/[\\/:*?"<>|]/g, '').trim();
  const cleaned = base === '' ? 'screenplay' : base;
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

export function createPrintPdfExporter(deps: PrintPdfExporterDeps): PdfExporter {
  return {
    async exportPdf(input): Promise<Result<PdfExportPayload>> {
      const fileName = sanitizePdfName(input.suggestedFileName);
      const e2eDir = process.env.SCREENPLAY_E2E_SAVE_DIR;
      let targetPath: string | null;
      if (e2eDir !== undefined) {
        targetPath = path.join(e2eDir, fileName);
      } else {
        const win = deps.getMainWindow();
        const choice =
          win !== null
            ? await dialog.showSaveDialog(win, {
                title: '导出 PDF',
                defaultPath: fileName,
                filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
              })
            : await dialog.showSaveDialog({
                title: '导出 PDF',
                defaultPath: fileName,
                filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
              });
        targetPath = choice.canceled ? null : (choice.filePath ?? null);
      }
      if (targetPath === null) return ok({ filePath: null });

      const tmpDir = path.join(deps.userDataDir, 'tmp');
      await mkdir(tmpDir, { recursive: true });
      const tmpHtml = path.join(tmpDir, `print-${randomBytes(4).toString('hex')}.html`);
      let pdfWindow: BrowserWindow | null = null;
      try {
        await writeFile(tmpHtml, input.html, 'utf8');
        pdfWindow = new BrowserWindow({
          show: false,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            javascript: false,
          },
        });
        await pdfWindow.loadFile(tmpHtml);
        const pdf = await pdfWindow.webContents.printToPDF({
          preferCSSPageSize: true,
          printBackground: true,
        });
        if (!pdf.subarray(0, 4).toString('utf8').startsWith('%PDF')) {
          throw new Error('invalid-pdf-output');
        }
        await writeFile(targetPath, pdf);
        return ok({ filePath: targetPath });
      } catch (error) {
        deps.logger.log({
          level: 'error',
          event: 'export.pdf_host_failed',
          traceId: input.traceId,
          err: { name: 'PdfExport', message: error instanceof Error ? error.message : String(error) },
        });
        return err(createAppError({ code: 'EXPORT_PDF_FAILED', traceId: input.traceId, cause: error }));
      } finally {
        if (pdfWindow !== null) pdfWindow.destroy();
        await rm(tmpHtml, { force: true }).catch(() => undefined);
      }
    },
  };
}

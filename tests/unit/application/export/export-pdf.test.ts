import { describe, expect, it } from 'vitest';
import { exportPdf } from '@application/use-cases/export/export-pdf';
import {
  FakePdfExporter,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';
import { ok } from '@shared/types';

const TRACE_ID = 'tr_export_pdf';

describe('exportPdf', () => {
  it('导出成功：透传 html / suggestedFileName / traceId，记录 export.pdf_completed', async () => {
    const exporter = new FakePdfExporter();
    const logger = new RecordingLogger();
    exporter.result = ok({ filePath: 'D:/exports/夜班.pdf' });

    const result = await exportPdf(
      { html: '<html>打印视图</html>', suggestedFileName: '夜班.pdf', traceId: TRACE_ID },
      { pdfExporter: exporter, logger },
    );

    expect(result.ok).toBe(true);
    expect(exporter.calls[0]).toEqual({
      html: '<html>打印视图</html>',
      suggestedFileName: '夜班.pdf',
      traceId: TRACE_ID,
    });
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'export.pdf_completed', traceId: TRACE_ID }),
    ]);
  });

  it('用户取消（filePath=null）：记 info export.pdf_cancelled，不算错误', async () => {
    const exporter = new FakePdfExporter();
    const logger = new RecordingLogger();
    exporter.result = ok({ filePath: null });

    const result = await exportPdf(
      { html: '<html>打印视图</html>', suggestedFileName: '夜班.pdf', traceId: TRACE_ID },
      { pdfExporter: exporter, logger },
    );

    expect(result.ok).toBe(true);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'export.pdf_cancelled', traceId: TRACE_ID }),
    ]);
    expect(logger.records.some((r) => r.level === 'error')).toBe(false);
  });

  it('导出失败：记 error export.pdf_failed 并原样透传', async () => {
    const exporter = new FakePdfExporter();
    const logger = new RecordingLogger();
    const repoError = makeRepoError('EXPORT_PDF_FAILED', 'PDF 渲染失败');
    exporter.result = failedResult(repoError);

    const result = await exportPdf(
      { html: '<html>打印视图</html>', suggestedFileName: '夜班.pdf', traceId: TRACE_ID },
      { pdfExporter: exporter, logger },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'error', event: 'export.pdf_failed', errorCode: 'EXPORT_PDF_FAILED' }),
    ]);
  });

  it('日志不包含建议文件名与导出路径', async () => {
    const exporter = new FakePdfExporter();
    const logger = new RecordingLogger();
    exporter.result = ok({ filePath: 'E:/私密导出/秘密剧本.pdf' });

    await exportPdf(
      { html: '<html>x</html>', suggestedFileName: '秘密剧本.pdf', traceId: TRACE_ID },
      { pdfExporter: exporter, logger },
    );
    expect(logger.serialized).not.toContain('秘密剧本.pdf');
    expect(logger.serialized).not.toContain('E:/私密导出');
  });
});

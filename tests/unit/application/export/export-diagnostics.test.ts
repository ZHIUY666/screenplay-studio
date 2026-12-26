import { describe, expect, it } from 'vitest';
import { exportDiagnostics } from '@application/use-cases/export/export-diagnostics';
import {
  FakeDiagnosticsExporter,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';
import { ok } from '@shared/types';

const TRACE_ID = 'tr_export_diag';

describe('exportDiagnostics', () => {
  it('导出成功：透传 traceId，记录 export.diagnostics_completed', async () => {
    const exporter = new FakeDiagnosticsExporter();
    const logger = new RecordingLogger();
    exporter.result = ok({ filePath: 'D:/exports/diag.zip' });

    const result = await exportDiagnostics({ traceId: TRACE_ID }, { diagnosticsExporter: exporter, logger });

    expect(result.ok).toBe(true);
    expect(exporter.calls[0]).toEqual({ traceId: TRACE_ID });
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'export.diagnostics_completed', traceId: TRACE_ID }),
    ]);
  });

  it('取消（filePath=null）：记 info export.diagnostics_cancelled', async () => {
    const exporter = new FakeDiagnosticsExporter();
    const logger = new RecordingLogger();
    exporter.result = ok({ filePath: null });

    const result = await exportDiagnostics({ traceId: TRACE_ID }, { diagnosticsExporter: exporter, logger });

    expect(result.ok).toBe(true);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'export.diagnostics_cancelled', traceId: TRACE_ID }),
    ]);
    expect(logger.records.some((r) => r.level === 'error')).toBe(false);
  });

  it('失败：记 error export.diagnostics_failed 并原样透传', async () => {
    const exporter = new FakeDiagnosticsExporter();
    const logger = new RecordingLogger();
    const repoError = makeRepoError('EXPORT_DIAGNOSTICS_FAILED', '打包失败');
    exporter.result = failedResult(repoError);

    const result = await exportDiagnostics({ traceId: TRACE_ID }, { diagnosticsExporter: exporter, logger });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'export.diagnostics_failed',
        errorCode: 'EXPORT_DIAGNOSTICS_FAILED',
      }),
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { exportStoryboard } from '@application/use-cases/storyboard/export-storyboard';
import {
  FixedClock,
  FakeStoryboardRepository,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_export_sb';

function makeDeps() {
  const storyboards = new FakeStoryboardRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { storyboards, logger, ids, clock, deps: { storyboards, logger, ids, clock } };
}

describe('exportStoryboard', () => {
  it('导出成功：透传 fileName / format / text，记录 storyboard.exported', async () => {
    const { storyboards, logger, clock, deps } = makeDeps();
    storyboards.handlers.exportStoryboard = async (input) => {
      clock.advance(20);
      return { ok: true, value: { filePath: `D:/exports/${input.fileName}` } };
    };

    const result = await exportStoryboard(
      { fileName: '夜班-分镜.storyboard', format: 'storyboard', text: '{}', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    const input = storyboards.lastInput<{
      fileName: string;
      format: string;
      text: string;
      traceId: string;
    }>('exportStoryboard');
    expect(input.fileName).toBe('夜班-分镜.storyboard');
    expect(input.format).toBe('storyboard');
    expect(input.text).toBe('{}');
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'storyboard.exported',
        traceId: TRACE_ID,
        durationMs: 20,
      }),
    ]);
  });

  it('xlsx 导出：base64 文本原样透传，记录 storyboard.exported', async () => {
    const { storyboards, logger, clock, deps } = makeDeps();
    const base64 = Buffer.from('xlsx-binary-payload').toString('base64');
    storyboards.handlers.exportStoryboard = async (input) => {
      clock.advance(15);
      return { ok: true, value: { filePath: `D:/exports/${input.fileName}` } };
    };

    const result = await exportStoryboard(
      { fileName: '夜班-分镜.xlsx', format: 'xlsx', text: base64, traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    const input = storyboards.lastInput<{
      fileName: string;
      format: string;
      text: string;
      traceId: string;
    }>('exportStoryboard');
    expect(input.format).toBe('xlsx');
    expect(input.text).toBe(base64);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'storyboard.exported',
        traceId: TRACE_ID,
        durationMs: 15,
      }),
    ]);
  });

  it('用户取消（filePath=null）：记 info storyboard.export_cancelled，不算错误', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const result = await exportStoryboard(
      { fileName: '夜班-分镜.csv', format: 'csv', text: '', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'storyboard.export_cancelled',
        traceId: TRACE_ID,
      }),
    ]);
    expect(logger.records.some((r) => r.level === 'error')).toBe(false);
    expect(storyboards.callCount('exportStoryboard')).toBe(1);
  });

  it('导出失败：记 error storyboard.export_failed 并原样透传', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const repoError = makeRepoError('STORYBOARD_EXPORT_FAILED', '导出失败');
    storyboards.handlers.exportStoryboard = async () => failedResult(repoError);

    const result = await exportStoryboard(
      { fileName: '夜班-分镜.storyboard', format: 'storyboard', text: '{}', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'storyboard.export_failed',
        errorCode: 'STORYBOARD_EXPORT_FAILED',
        err: { name: 'AppError', message: '导出失败' },
      }),
    ]);
  });

  it('日志不包含文件名与导出路径', async () => {
    const { logger, deps } = makeDeps();
    await exportStoryboard(
      { fileName: '秘密剧本.storyboard', format: 'storyboard', text: '{}', traceId: TRACE_ID },
      deps,
    );
    expect(logger.serialized).not.toContain('秘密剧本');
    expect(logger.serialized).not.toContain('D:/exports');
  });
});

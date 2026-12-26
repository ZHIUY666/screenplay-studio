import { describe, expect, it } from 'vitest';
import { deleteScript } from '@application/use-cases/project/delete-script';
import {
  FakeProjectRepository,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_delete';

describe('deleteScript', () => {
  it('合法文件名：调用仓库并记录 script.deleted（info）', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();

    const result = await deleteScript(
      { dir: 'D:/projects/夜班', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      { projects, logger },
    );

    expect(result.ok).toBe(true);
    expect(projects.lastInput<{ dir: string; fileName: string; traceId: string }>('deleteScript')).toEqual({
      dir: 'D:/projects/夜班',
      fileName: 'episode-01.screenplay',
      traceId: TRACE_ID,
    });
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'script.deleted', traceId: TRACE_ID }),
    ]);
  });

  it('非法文件名：返回 SYSTEM_INVALID_INPUT 且不调仓库', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();

    const result = await deleteScript(
      { dir: 'D:/projects/夜班', fileName: '../evil.screenplay', traceId: TRACE_ID },
      { projects, logger },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(projects.callCount('deleteScript')).toBe(0);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'script.delete_rejected', errorCode: 'SYSTEM_INVALID_INPUT' }),
    ]);
  });

  it('失败：记 error script.delete_failed 并原样透传', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();
    const repoError = makeRepoError('FS_WRITE_FAILED', '写入失败');
    projects.handlers.deleteScript = async () => failedResult(repoError);

    const result = await deleteScript(
      { dir: 'D:/projects/夜班', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      { projects, logger },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'error', event: 'script.delete_failed', errorCode: 'FS_WRITE_FAILED' }),
    ]);
  });
});

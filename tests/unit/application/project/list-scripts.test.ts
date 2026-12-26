import { describe, expect, it } from 'vitest';
import { listScripts } from '@application/use-cases/project/list-scripts';
import {
  FakeProjectRepository,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_list';

describe('listScripts', () => {
  it('成功：返回仓库结果，不落 info 日志', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();

    const result = await listScripts({ dir: 'D:/projects/夜班', traceId: TRACE_ID }, { projects, logger });

    expect(result.ok).toBe(true);
    expect(projects.lastInput<{ dir: string; traceId: string }>('listScripts')).toEqual({
      dir: 'D:/projects/夜班',
      traceId: TRACE_ID,
    });
    expect(logger.records).toHaveLength(0);
  });

  it('失败：记 warn script.list_failed 并原样透传', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();
    const repoError = makeRepoError('FS_SCAN_FAILED', '扫描失败');
    projects.handlers.listScripts = async () => failedResult(repoError);

    const result = await listScripts({ dir: 'D:/projects/夜班', traceId: TRACE_ID }, { projects, logger });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'script.list_failed', errorCode: 'FS_SCAN_FAILED' }),
    ]);
  });
});

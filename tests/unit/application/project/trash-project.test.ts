import { describe, expect, it } from 'vitest';
import { trashProject } from '@application/use-cases/project/trash-project';
import {
  FakeProjectCatalog,
  FakeProjectRepository,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE = 'tr_trash_project';

describe('trashProject', () => {
  it('成功：记 project.trashed，返回 trashed 载荷', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();

    const result = await trashProject({ dir: 'D:/projects/夜班', traceId: TRACE }, { projects, logger, catalog });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual({ trashed: true });
    expect(catalog.calls[0]).toEqual({ method: 'trashProject', input: { dir: 'D:/projects/夜班', traceId: TRACE } });
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'project.trashed', traceId: TRACE }),
    ]);
  });

  it('catalog 失败：记 error project.trash_failed 并透传错误', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();
    const error = makeRepoError('FS_WRITE_FAILED');
    catalog.trashProjectResult = failedResult(error);

    const result = await trashProject({ dir: 'D:/projects/夜班', traceId: TRACE }, { projects, logger, catalog });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(error);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'project.trash_failed',
        errorCode: 'FS_WRITE_FAILED',
      }),
    ]);
  });

  it('未注入 catalog：返回 IPC_UNAVAILABLE', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();

    const result = await trashProject({ dir: 'D:/projects/夜班', traceId: TRACE }, { projects, logger });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IPC_UNAVAILABLE');
  });
});

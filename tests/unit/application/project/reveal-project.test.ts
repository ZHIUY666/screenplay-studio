import { describe, expect, it } from 'vitest';
import { revealProject } from '@application/use-cases/project/reveal-project';
import {
  FakeProjectCatalog,
  FakeProjectRepository,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE = 'tr_reveal_project';

describe('revealProject', () => {
  it('成功：返回 ok(null)，不记失败事件', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();

    const result = await revealProject({ dir: 'D:/projects/夜班', traceId: TRACE }, { projects, logger, catalog });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBeNull();
    expect(logger.records).toEqual([]);
  });

  it('catalog 失败：记 error project.reveal_failed 并透传错误', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();
    const error = makeRepoError('FS_READ_FAILED');
    catalog.revealProjectResult = failedResult(error);

    const result = await revealProject({ dir: 'D:/projects/夜班', traceId: TRACE }, { projects, logger, catalog });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(error);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'project.reveal_failed',
        errorCode: 'FS_READ_FAILED',
      }),
    ]);
  });

  it('未注入 catalog：返回 IPC_UNAVAILABLE', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();

    const result = await revealProject({ dir: 'D:/projects/夜班', traceId: TRACE }, { projects, logger });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IPC_UNAVAILABLE');
  });
});

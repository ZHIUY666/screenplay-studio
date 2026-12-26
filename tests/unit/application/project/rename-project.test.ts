import { describe, expect, it } from 'vitest';
import { renameProject } from '@application/use-cases/project/rename-project';
import {
  FakeProjectCatalog,
  FakeProjectRepository,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE = 'tr_rename_project';

describe('renameProject', () => {
  it('非法名称：返回 SYSTEM_INVALID_INPUT，不调 catalog', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();

    const result = await renameProject(
      { dir: 'D:/projects/夜班', name: 'bad/name', traceId: TRACE },
      { projects, logger, catalog },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(catalog.calls).toEqual([]);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'project.rename_failed',
        errorCode: 'SYSTEM_INVALID_INPUT',
      }),
    ]);
  });

  it('成功：透传摘要，记 project.renamed（带 projectId）', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();

    const result = await renameProject(
      { dir: 'D:/projects/夜班', name: '新剧场', traceId: TRACE },
      { projects, logger, catalog },
    );

    expect(result.ok).toBe(true);
    expect(catalog.calls[0]).toEqual({
      method: 'renameProject',
      input: { dir: 'D:/projects/夜班', name: '新剧场', traceId: TRACE },
    });
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'project.renamed',
        traceId: TRACE,
        projectId: 'prj_fake',
      }),
    ]);
  });

  it('catalog 失败：记 error project.rename_failed 并透传错误', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();
    const error = makeRepoError('FS_WRITE_FAILED');
    catalog.renameProjectResult = failedResult(error);

    const result = await renameProject(
      { dir: 'D:/projects/夜班', name: '新剧场', traceId: TRACE },
      { projects, logger, catalog },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(error);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'project.rename_failed',
        errorCode: 'FS_WRITE_FAILED',
      }),
    ]);
  });

  it('未注入 catalog：返回 IPC_UNAVAILABLE', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();

    const result = await renameProject(
      { dir: 'D:/projects/夜班', name: '新剧场', traceId: TRACE },
      { projects, logger },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IPC_UNAVAILABLE');
  });
});

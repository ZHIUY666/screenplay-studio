import { describe, expect, it } from 'vitest';
import { openProject } from '@application/use-cases/project/open-project';
import {
  FakeProjectCatalog,
  FakeProjectRepository,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_open_project';

describe('openProject', () => {
  it('成功：透传 dir/traceId，记录 project.opened（info）', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();

    const result = await openProject({ dir: 'D:/projects/夜班', traceId: TRACE_ID }, { projects, logger });

    expect(result.ok).toBe(true);
    expect(projects.lastInput<{ dir: string; traceId: string }>('openProject')).toEqual({
      dir: 'D:/projects/夜班',
      traceId: TRACE_ID,
    });
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'project.opened',
        traceId: TRACE_ID,
        projectId: 'prj_fake',
      }),
    ]);
  });

  it('失败：记 error project.open_failed 并原样透传错误', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();
    const repoError = makeRepoError('FS_NOT_FOUND', '目录不存在');
    projects.handlers.openProject = async () => failedResult(repoError);

    const result = await openProject({ dir: 'D:/projects/missing', traceId: TRACE_ID }, { projects, logger });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'error', event: 'project.open_failed', errorCode: 'FS_NOT_FOUND' }),
    ]);
  });

  it('日志不包含项目目录路径', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();
    await openProject({ dir: 'E:/私密工作目录/夜班项目', traceId: TRACE_ID }, { projects, logger });
    expect(logger.serialized).not.toContain('E:/私密工作目录/夜班项目');
  });

  it('成功后 best-effort 刷新注册表', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();

    const result = await openProject(
      { dir: 'D:/projects/夜班', traceId: TRACE_ID },
      { projects, logger, catalog },
    );

    expect(result.ok).toBe(true);
    expect(catalog.calls[0]).toEqual({
      method: 'registerProject',
      input: { dir: 'D:/projects/夜班', traceId: TRACE_ID },
    });
  });

  it('注册表失败不影响打开成功，仅记 project.registry_failed warn', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    catalog.registerProjectResult = failedResult(makeRepoError('FS_READ_FAILED'));
    const logger = new RecordingLogger();

    const result = await openProject(
      { dir: 'D:/projects/夜班', traceId: TRACE_ID },
      { projects, logger, catalog },
    );

    expect(result.ok).toBe(true);
    expect(logger.records).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        event: 'project.registry_failed',
        errorCode: 'FS_READ_FAILED',
      }),
    );
  });
});

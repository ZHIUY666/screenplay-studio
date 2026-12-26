import { describe, expect, it } from 'vitest';
import { listProjects } from '@application/use-cases/project/list-projects';
import {
  FakeProjectCatalog,
  FakeProjectRepository,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE = 'tr_list_projects';

describe('listProjects', () => {
  it('成功：透传注册表结果，不记失败事件', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();

    const result = await listProjects({ traceId: TRACE }, { projects, logger, catalog });

    expect(result.ok).toBe(true);
    expect(catalog.calls[0]).toEqual({ method: 'listProjects', input: { traceId: TRACE } });
    expect(logger.records).toEqual([]);
  });

  it('catalog 失败：记 error project.list_failed 并原样透传错误', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();
    const error = makeRepoError('FS_READ_FAILED');
    catalog.listProjectsResult = failedResult(error);

    const result = await listProjects({ traceId: TRACE }, { projects, logger, catalog });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(error);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'project.list_failed',
        traceId: TRACE,
        errorCode: 'FS_READ_FAILED',
      }),
    ]);
  });

  it('未注入 catalog：返回 IPC_UNAVAILABLE 并记 project.list_failed', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();

    const result = await listProjects({ traceId: TRACE }, { projects, logger });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('IPC_UNAVAILABLE');
      expect(logger.records[0]?.errorCode).toBe('IPC_UNAVAILABLE');
    }
  });
});

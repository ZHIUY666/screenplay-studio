import { describe, expect, it } from 'vitest';
import { listTrashedProjects } from '@application/use-cases/project/list-trashed-projects';
import { restoreTrashedProject } from '@application/use-cases/project/restore-trashed-project';
import { listTrashedScripts } from '@application/use-cases/script/list-trashed-scripts';
import { restoreTrashedScript } from '@application/use-cases/script/restore-trashed-script';
import {
  FakeProjectCatalog,
  FakeProjectRepository,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';
import { ok } from '@shared/types';

const TRACE = 'tr_trash_use_case';

describe('回收站用例', () => {
  it('listTrashedProjects：透传列表；未注入 catalog 返回 IPC_UNAVAILABLE 并记日志', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();
    catalog.listTrashedProjectsResult = ok([
      { id: 'trp_a', name: '夜班', deletedAtMs: 100, recoverable: true },
    ]);

    const listed = await listTrashedProjects({ traceId: TRACE }, { projects, logger, catalog });
    expect(listed.ok).toBe(true);
    if (listed.ok) expect(listed.value).toHaveLength(1);
    expect(catalog.calls[0]).toEqual({ method: 'listTrashedProjects', input: { traceId: TRACE } });

    const unavailableLogger = new RecordingLogger();
    const unavailable = await listTrashedProjects({ traceId: TRACE }, { projects, logger: unavailableLogger });
    expect(unavailable.ok).toBe(false);
    if (!unavailable.ok) expect(unavailable.error.code).toBe('IPC_UNAVAILABLE');
    expect(unavailableLogger.records).toEqual([
      expect.objectContaining({ event: 'project.trash_list_failed', errorCode: 'IPC_UNAVAILABLE' }),
    ]);
  });

  it('listTrashedProjects：失败透传错误并记 project.trash_list_failed（不含路径）', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();
    catalog.listTrashedProjectsResult = failedResult(makeRepoError('FS_READ_FAILED'));

    const result = await listTrashedProjects({ traceId: TRACE }, { projects, logger, catalog });
    expect(result.ok).toBe(false);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'project.trash_list_failed',
        errorCode: 'FS_READ_FAILED',
      }),
    ]);
    expect(JSON.stringify(logger.records)).not.toContain('D:/');
  });

  it('restoreTrashedProject：成功记 project.restored；非法 id 拒绝且不调用 catalog', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();

    const result = await restoreTrashedProject(
      { trashedId: 'trp_abcdef', traceId: TRACE },
      { projects, logger, catalog },
    );
    expect(result.ok).toBe(true);
    expect(catalog.calls[0]).toEqual({
      method: 'restoreTrashedProject',
      input: { trashedId: 'trp_abcdef', traceId: TRACE },
    });
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'project.restored', traceId: TRACE }),
    ]);

    const invalid = await restoreTrashedProject(
      { trashedId: '../escape', traceId: TRACE },
      { projects, logger, catalog },
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(catalog.calls).toHaveLength(1);
  });

  it('restoreTrashedProject：失败记 project.restore_failed 并按错误码映射级别', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();
    catalog.restoreTrashedProjectResult = failedResult(makeRepoError('FS_NOT_FOUND'));

    const result = await restoreTrashedProject(
      { trashedId: 'trp_abcdef', traceId: TRACE },
      { projects, logger, catalog },
    );
    expect(result.ok).toBe(false);
    expect(logger.records).toEqual([
      expect.objectContaining({ event: 'project.restore_failed', errorCode: 'FS_NOT_FOUND' }),
    ]);
  });

  it('listTrashedScripts：成功透传；失败记 script.trash_list_failed', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();
    projects.handlers.listTrashedScripts = async () => ok([
      { trashName: 'abc__a.screenplay', originalFileName: 'a.screenplay', deletedAtMs: 1, sizeBytes: 2, recoverable: true },
    ]);

    const listed = await listTrashedScripts({ dir: 'D:/p', traceId: TRACE }, { projects, logger });
    expect(listed.ok).toBe(true);
    if (listed.ok) expect(listed.value).toHaveLength(1);
    expect(logger.records).toEqual([]);

    projects.handlers.listTrashedScripts = async () => failedResult(makeRepoError('FS_READ_FAILED'));
    const failed = await listTrashedScripts({ dir: 'D:/p', traceId: TRACE }, { projects, logger });
    expect(failed.ok).toBe(false);
    expect(logger.records).toEqual([
      expect.objectContaining({ event: 'script.trash_list_failed', errorCode: 'FS_READ_FAILED' }),
    ]);
  });

  it('restoreTrashedScript：成功记 script.restored；非法回收名拒绝；失败记 script.restore_failed', async () => {
    const projects = new FakeProjectRepository();
    const logger = new RecordingLogger();

    const restored = await restoreTrashedScript(
      { dir: 'D:/p', trashName: 'abc__a.screenplay', traceId: TRACE },
      { projects, logger },
    );
    expect(restored.ok).toBe(true);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'script.restored', traceId: TRACE }),
    ]);

    const before = projects.calls.length;
    const invalid = await restoreTrashedScript(
      { dir: 'D:/p', trashName: '../escape.screenplay', traceId: TRACE },
      { projects, logger },
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe('FS_INVALID_PATH');
    expect(projects.calls).toHaveLength(before);

    projects.handlers.restoreTrashedScript = async () => failedResult(makeRepoError('FS_NOT_FOUND'));
    const failed = await restoreTrashedScript(
      { dir: 'D:/p', trashName: 'abc__a.screenplay', traceId: TRACE },
      { projects, logger },
    );
    expect(failed.ok).toBe(false);
    expect(logger.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event: 'script.restore_failed', errorCode: 'FS_NOT_FOUND' }),
      ]),
    );
    expect(JSON.stringify(logger.records)).not.toContain('D:/');
  });
});

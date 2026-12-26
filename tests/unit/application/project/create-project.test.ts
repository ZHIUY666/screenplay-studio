import { describe, expect, it } from 'vitest';
import { createProject } from '@application/use-cases/project/create-project';
import {
  FakeProjectCatalog,
  FakeProjectRepository,
  RecordingLogger,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_create_project';

function makeDeps() {
  const projects = new FakeProjectRepository();
  const logger = new RecordingLogger();
  return { projects, logger, deps: { projects, logger } };
}

describe('createProject', () => {
  it('合法输入：调用仓库并记录 project.created（info）', async () => {
    const { projects, logger, deps } = makeDeps();
    const result = await createProject(
      { parentDir: '  D:/projects  ', name: ' 夜班剧场  ', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(projects.callCount('createProject')).toBe(1);
    expect(projects.lastInput<{ parentDir: string; name: string; traceId: string }>('createProject')).toEqual({
      parentDir: 'D:/projects',
      name: '夜班剧场',
      traceId: TRACE_ID,
    });
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'project.created',
        traceId: TRACE_ID,
        projectId: 'prj_fake',
      }),
    ]);
  });

  it.each([
    ['空名称', '   ', 'D:/projects'],
    ['超长名称', '名'.repeat(81), 'D:/projects'],
    ['含非法字符', 'bad/name', 'D:/projects'],
    ['点号名称', '.', 'D:/projects'],
    ['双点名称', '..', 'D:/projects'],
    ['点开头名称', '.hidden', 'D:/projects'],
    ['非法父目录', '夜班剧场', '   '],
  ])('输入非法（%s）：返回 SYSTEM_INVALID_INPUT 且不调仓库', async (_label, name, parentDir) => {
    const { projects, logger, deps } = makeDeps();
    const result = await createProject({ parentDir, name, traceId: TRACE_ID }, deps);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('SYSTEM_INVALID_INPUT');
      expect(result.error.traceId).toBe(TRACE_ID);
    }
    expect(projects.callCount('createProject')).toBe(0);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'project.create_rejected',
        traceId: TRACE_ID,
        errorCode: 'SYSTEM_INVALID_INPUT',
      }),
    ]);
  });

  it('仓库返回 FS_ALREADY_EXISTS：记 warn project.create_failed 并原样透传错误', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_ALREADY_EXISTS', '已存在');
    projects.handlers.createProject = async () => failedResult(repoError);

    const result = await createProject({ parentDir: 'D:/projects', name: '夜班剧场', traceId: TRACE_ID }, deps);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'project.create_failed', errorCode: 'FS_ALREADY_EXISTS' }),
    ]);
  });

  it('仓库返回 FS_PERMISSION_DENIED：记 error project.create_failed 并原样透传', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_PERMISSION_DENIED', '权限不足');
    projects.handlers.createProject = async () => failedResult(repoError);

    const result = await createProject({ parentDir: 'D:/projects', name: '夜班剧场', traceId: TRACE_ID }, deps);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'error', event: 'project.create_failed', errorCode: 'FS_PERMISSION_DENIED' }),
    ]);
  });

  it('日志不包含项目名称、父目录等隐私片段', async () => {
    const { logger, deps } = makeDeps();
    await createProject(
      { parentDir: 'E:/私密工作目录/项目根', name: '秘密剧本甲乙丙', traceId: TRACE_ID },
      deps,
    );
    expect(logger.serialized).not.toContain('秘密剧本甲乙丙');
    expect(logger.serialized).not.toContain('E:/私密工作目录/项目根');
  });

  it('成功后 best-effort 注册到项目目录注册表', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    const logger = new RecordingLogger();

    const result = await createProject(
      { parentDir: 'D:/projects', name: '夜班剧场', traceId: TRACE_ID },
      { projects, logger, catalog },
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(catalog.calls[0]).toEqual({
        method: 'registerProject',
        input: { dir: result.value.dir, traceId: TRACE_ID },
      });
    }
  });

  it('注册表失败不影响创建成功，仅记 project.registry_failed warn', async () => {
    const projects = new FakeProjectRepository();
    const catalog = new FakeProjectCatalog();
    catalog.registerProjectResult = failedResult(makeRepoError('FS_READ_FAILED'));
    const logger = new RecordingLogger();

    const result = await createProject(
      { parentDir: 'D:/projects', name: '夜班剧场', traceId: TRACE_ID },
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

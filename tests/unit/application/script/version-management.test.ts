import { describe, expect, it } from 'vitest';
import { createScriptVersion } from '@application/use-cases/script/create-version';
import { deleteScriptVersion } from '@application/use-cases/script/delete-version';
import {
  FakeProjectRepository,
  FixedClock,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_version';

function makeDeps() {
  const projects = new FakeProjectRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { projects, logger, ids, clock, deps: { projects, logger, ids, clock } };
}

describe('createScriptVersion', () => {
  it('成功：trim 标签后调用仓库，记录 script.version_created（info）', async () => {
    const { projects, logger, deps } = makeDeps();

    const result = await createScriptVersion(
      {
        dir: 'D:/projects/夜班',
        scriptId: 'sp_01',
        fileName: 'episode-01.screenplay',
        label: '  第二稿  ',
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(projects.lastInput<{ label: string | null }>('createVersion').label).toBe('第二稿');
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'script.version_created',
        scriptId: 'sp_01',
      }),
    ]);
  });

  it('标签省略 / null / 空白串归一化为 null', async () => {
    const { projects, deps } = makeDeps();

    await createScriptVersion(
      { dir: 'D:/p', scriptId: 'sp_01', fileName: 'a.screenplay', traceId: TRACE_ID },
      deps,
    );
    expect(projects.lastInput<{ label: string | null }>('createVersion').label).toBeNull();

    await createScriptVersion(
      { dir: 'D:/p', scriptId: 'sp_01', fileName: 'a.screenplay', label: null, traceId: TRACE_ID },
      deps,
    );
    expect(projects.lastInput<{ label: string | null }>('createVersion').label).toBeNull();

    await createScriptVersion(
      { dir: 'D:/p', scriptId: 'sp_01', fileName: 'a.screenplay', label: '   ', traceId: TRACE_ID },
      deps,
    );
    expect(projects.lastInput<{ label: string | null }>('createVersion').label).toBeNull();
  });

  it('标签超长：返回 SYSTEM_INVALID_INPUT 且不调仓库', async () => {
    const { projects, logger, deps } = makeDeps();
    const longLabel = 'x'.repeat(61);

    const result = await createScriptVersion(
      {
        dir: 'D:/p',
        scriptId: 'sp_01',
        fileName: 'a.screenplay',
        label: longLabel,
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(projects.callCount('createVersion')).toBe(0);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'script.version_rejected',
        errorCode: 'SYSTEM_INVALID_INPUT',
      }),
    ]);
  });

  it('目录 / scriptId / 文件名非法：拒绝且不调仓库', async () => {
    const { projects, deps } = makeDeps();

    const emptyDir = await createScriptVersion(
      { dir: '  ', scriptId: 'sp_01', fileName: 'a.screenplay', traceId: TRACE_ID },
      deps,
    );
    expect(emptyDir.ok).toBe(false);
    if (!emptyDir.ok) expect(emptyDir.error.code).toBe('SYSTEM_INVALID_INPUT');

    const badId = await createScriptVersion(
      { dir: 'D:/p', scriptId: 'sp bad!', fileName: 'a.screenplay', traceId: TRACE_ID },
      deps,
    );
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.error.code).toBe('SYSTEM_INVALID_INPUT');

    const badName = await createScriptVersion(
      { dir: 'D:/p', scriptId: 'sp_01', fileName: '../evil.screenplay', traceId: TRACE_ID },
      deps,
    );
    expect(badName.ok).toBe(false);
    if (!badName.ok) expect(badName.error.code).toBe('SYSTEM_INVALID_INPUT');

    expect(projects.callCount('createVersion')).toBe(0);
  });

  it('仓库失败：记 warn script.version_create_failed 并原样透传', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_WRITE_FAILED', '写入失败');
    projects.handlers.createVersion = async () => failedResult(repoError);

    const result = await createScriptVersion(
      {
        dir: 'D:/p',
        scriptId: 'sp_01',
        fileName: 'a.screenplay',
        label: '第二稿',
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'script.version_create_failed',
        errorCode: 'FS_WRITE_FAILED',
      }),
    ]);
  });

  it('日志不包含标签文本、文件名与目录', async () => {
    const { logger, deps } = makeDeps();
    await createScriptVersion(
      {
        dir: 'E:/私密目录/夜班',
        scriptId: 'sp_01',
        fileName: 'secret.screenplay',
        label: '秘密里程碑',
        traceId: TRACE_ID,
      },
      deps,
    );
    expect(logger.serialized).not.toContain('秘密里程碑');
    expect(logger.serialized).not.toContain('secret.screenplay');
    expect(logger.serialized).not.toContain('E:/私密目录/夜班');
  });
});

describe('deleteScriptVersion', () => {
  it('成功：调用仓库并记录 script.version_deleted（info）', async () => {
    const { projects, logger, deps } = makeDeps();

    const result = await deleteScriptVersion(
      {
        dir: 'D:/p',
        scriptId: 'sp_01',
        versionFileName: 'v-20260101T103012-000Z.screenplay',
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(projects.lastInput<{ versionFileName: string }>('deleteVersion').versionFileName).toBe(
      'v-20260101T103012-000Z.screenplay',
    );
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'script.version_deleted',
        scriptId: 'sp_01',
      }),
    ]);
  });

  it('唯一自动快照名（autosave.screenplay）可删除：调用仓库并记录 script.version_deleted（info）', async () => {
    const { projects, logger, deps } = makeDeps();

    const result = await deleteScriptVersion(
      {
        dir: 'D:/p',
        scriptId: 'sp_01',
        versionFileName: 'autosave.screenplay',
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(projects.lastInput<{ versionFileName: string }>('deleteVersion').versionFileName).toBe(
      'autosave.screenplay',
    );
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'script.version_deleted',
        scriptId: 'sp_01',
      }),
    ]);
  });

  it('历史自动备份名也可删除（兼容旧数据）', async () => {
    const { projects, deps } = makeDeps();

    const result = await deleteScriptVersion(
      {
        dir: 'D:/p',
        scriptId: 'sp_01',
        versionFileName: '20260101T103012-000Z.screenplay',
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(projects.lastInput<{ versionFileName: string }>('deleteVersion').versionFileName).toBe(
      '20260101T103012-000Z.screenplay',
    );
  });

  it('非法版本名（穿越 / sidecar / 非 .screenplay）：拒绝 SYSTEM_INVALID_INPUT 且不调仓库', async () => {
    const invalidNames = [
      '../escape.screenplay',
      'v-20260101T103012-000Z.screenplay.meta.json',
      'autosave.screenplay.meta.json',
      'notes.txt',
      '.hidden.screenplay',
      '',
    ];
    for (const versionFileName of invalidNames) {
      const { projects, logger, deps } = makeDeps();
      const result = await deleteScriptVersion(
        { dir: 'D:/p', scriptId: 'sp_01', versionFileName, traceId: TRACE_ID },
        deps,
      );

      expect(result.ok, versionFileName).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('SYSTEM_INVALID_INPUT');
      expect(projects.callCount('deleteVersion')).toBe(0);
      expect(logger.records).toEqual([
        expect.objectContaining({
          level: 'warn',
          event: 'script.version_rejected',
          errorCode: 'SYSTEM_INVALID_INPUT',
        }),
      ]);
    }
  });

  it('仓库失败：记 warn script.version_delete_failed 并原样透传', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_NOT_FOUND', '版本不存在');
    projects.handlers.deleteVersion = async () => failedResult(repoError);

    const result = await deleteScriptVersion(
      {
        dir: 'D:/p',
        scriptId: 'sp_01',
        versionFileName: 'v-20260101T103012-000Z.screenplay',
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'script.version_delete_failed',
        errorCode: 'FS_NOT_FOUND',
      }),
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  createStoryboardVersion,
  deleteStoryboardVersion,
  listStoryboardVersions,
  readStoryboardVersion,
  restoreStoryboardVersion,
} from '@application/use-cases/storyboard/storyboard-versions';
import {
  FakeStoryboardRepository,
  FixedClock,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_sb_version';

function makeDeps() {
  const storyboards = new FakeStoryboardRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { storyboards, logger, ids, clock, deps: { storyboards, logger, ids, clock } };
}

describe('storyboard version use cases', () => {
  it('listStoryboardVersions：透传入参并返回列表；非法目录 / scriptId 拒绝且不记文件名', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const result = await listStoryboardVersions(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', traceId: TRACE_ID },
      deps,
    );
    expect(result.ok).toBe(true);
    expect(storyboards.lastInput<{ dir: string }>('listVersions').dir).toBe('D:/projects/夜班');
    expect(logger.records).toHaveLength(0);

    const emptyDir = await listStoryboardVersions(
      { dir: '   ', scriptId: 'sp_01', traceId: TRACE_ID },
      deps,
    );
    expect(emptyDir.ok).toBe(false);
    if (!emptyDir.ok) expect(emptyDir.error.code).toBe('SYSTEM_INVALID_INPUT');

    const badId = await listStoryboardVersions(
      { dir: 'D:/p', scriptId: '../x', traceId: TRACE_ID },
      deps,
    );
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(logger.records.map((record) => record.event)).toEqual([
      'storyboard.version_rejected',
      'storyboard.version_rejected',
    ]);
  });

  it('listStoryboardVersions：仓库失败记录 storyboard.versions_failed 并透传错误码', async () => {
    const { storyboards, logger, deps } = makeDeps();
    storyboards.handlers.listVersions = async () => failedResult(makeRepoError('FS_READ_FAILED'));
    const result = await listStoryboardVersions(
      { dir: 'D:/p', scriptId: 'sp_01', traceId: TRACE_ID },
      deps,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('FS_READ_FAILED');
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'storyboard.versions_failed',
        scriptId: 'sp_01',
        errorCode: 'FS_READ_FAILED',
      }),
    ]);
  });

  it('readStoryboardVersion：合法版本名透传；穿越 / 非版本名拒绝；失败记录 version_read_failed', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const okResult = await readStoryboardVersion(
      {
        dir: 'D:/p',
        scriptId: 'sp_01',
        versionFileName: 'sb-v-2026-01-01T00-00-00-000Z.storyboard',
        traceId: TRACE_ID,
      },
      deps,
    );
    expect(okResult.ok).toBe(true);
    expect(
      storyboards.lastInput<{ versionFileName: string }>('readVersion').versionFileName,
    ).toBe('sb-v-2026-01-01T00-00-00-000Z.storyboard');

    const traversal = await readStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', versionFileName: '../x.storyboard', traceId: TRACE_ID },
      deps,
    );
    expect(traversal.ok).toBe(false);
    if (!traversal.ok) expect(traversal.error.code).toBe('SYSTEM_INVALID_INPUT');

    const notVersion = await readStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', versionFileName: 'plain.storyboard', traceId: TRACE_ID },
      deps,
    );
    expect(notVersion.ok).toBe(false);
    if (!notVersion.ok) expect(notVersion.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(storyboards.callCount('readVersion')).toBe(1);

    storyboards.handlers.readVersion = async () => failedResult(makeRepoError('FS_NOT_FOUND'));
    const missing = await readStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', versionFileName: 'autosave.storyboard', traceId: TRACE_ID },
      deps,
    );
    expect(missing.ok).toBe(false);
    expect(logger.records.at(-1)).toEqual(
      expect.objectContaining({
        level: 'warn',
        event: 'storyboard.version_read_failed',
        errorCode: 'FS_NOT_FOUND',
      }),
    );
  });

  it('createStoryboardVersion：trim 标签并记录 version_created；空白归一化 null；超长拒绝', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const result = await createStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', label: '  初稿  ', traceId: TRACE_ID },
      deps,
    );
    expect(result.ok).toBe(true);
    expect(storyboards.lastInput<{ label: string | null }>('createVersion').label).toBe('初稿');
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'storyboard.version_created',
        scriptId: 'sp_01',
      }),
    ]);

    const blank = await createStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', label: '   ', traceId: TRACE_ID },
      deps,
    );
    expect(blank.ok).toBe(true);
    expect(storyboards.lastInput<{ label: string | null }>('createVersion').label).toBeNull();

    const omitted = await createStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', traceId: TRACE_ID },
      deps,
    );
    expect(omitted.ok).toBe(true);
    expect(storyboards.lastInput<{ label: string | null }>('createVersion').label).toBeNull();

    const tooLong = await createStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', label: 'x'.repeat(61), traceId: TRACE_ID },
      deps,
    );
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(storyboards.callCount('createVersion')).toBe(3);
    expect(logger.records.at(-1)).toEqual(
      expect.objectContaining({
        level: 'warn',
        event: 'storyboard.version_rejected',
        errorCode: 'SYSTEM_INVALID_INPUT',
      }),
    );
  });

  it('createStoryboardVersion：仓库失败记录 version_create_failed 并透传错误码', async () => {
    const { storyboards, logger, deps } = makeDeps();
    storyboards.handlers.createVersion = async () => failedResult(makeRepoError('FS_NOT_FOUND'));
    const result = await createStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', label: null, traceId: TRACE_ID },
      deps,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('FS_NOT_FOUND');
    expect(logger.records.at(-1)).toEqual(
      expect.objectContaining({
        level: 'warn',
        event: 'storyboard.version_create_failed',
        errorCode: 'FS_NOT_FOUND',
      }),
    );
  });

  it('deleteStoryboardVersion：校验版本名后删除；成功 / 失败分别记录事件', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const okResult = await deleteStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', versionFileName: 'autosave.storyboard', traceId: TRACE_ID },
      deps,
    );
    expect(okResult.ok).toBe(true);
    expect(logger.records.at(-1)).toEqual(
      expect.objectContaining({ level: 'info', event: 'storyboard.version_deleted' }),
    );

    const bad = await deleteStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', versionFileName: '../x.storyboard', traceId: TRACE_ID },
      deps,
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(storyboards.callCount('deleteVersion')).toBe(1);

    storyboards.handlers.deleteVersion = async () => failedResult(makeRepoError('FS_NOT_FOUND'));
    const missing = await deleteStoryboardVersion(
      {
        dir: 'D:/p',
        scriptId: 'sp_01',
        versionFileName: 'storyboard-v-2026-01-01T00-00-00-000Z.storyboard',
        traceId: TRACE_ID,
      },
      deps,
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('FS_NOT_FOUND');
    expect(logger.records.at(-1)).toEqual(
      expect.objectContaining({
        level: 'warn',
        event: 'storyboard.version_delete_failed',
        errorCode: 'FS_NOT_FOUND',
      }),
    );
  });

  it('restoreStoryboardVersion：校验版本名后恢复；成功 / 失败分别记录事件', async () => {
    const { storyboards, logger, deps } = makeDeps();
    storyboards.handlers.restoreVersion = async () => ({
      ok: true,
      value: { fileName: 'sp_01.storyboard', text: '{"format":"storyboard"}', stamp: { mtimeMs: 5, size: 3 } },
    });
    const okResult = await restoreStoryboardVersion(
      {
        dir: 'D:/p',
        scriptId: 'sp_01',
        versionFileName: 'sb-v-2026-01-01T00-00-00-000Z.storyboard',
        traceId: TRACE_ID,
      },
      deps,
    );
    expect(okResult.ok).toBe(true);
    expect(logger.records.at(-1)).toEqual(
      expect.objectContaining({
        level: 'info',
        event: 'storyboard.version_restored',
        scriptId: 'sp_01',
      }),
    );

    const bad = await restoreStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', versionFileName: 'x.storyboard', traceId: TRACE_ID },
      deps,
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('SYSTEM_INVALID_INPUT');

    storyboards.handlers.restoreVersion = async () =>
      failedResult(makeRepoError('SYSTEM_INVALID_INPUT'));
    const corrupt = await restoreStoryboardVersion(
      { dir: 'D:/p', scriptId: 'sp_01', versionFileName: 'autosave.storyboard', traceId: TRACE_ID },
      deps,
    );
    expect(corrupt.ok).toBe(false);
    expect(logger.records.at(-1)).toEqual(
      expect.objectContaining({
        level: 'warn',
        event: 'storyboard.version_restore_failed',
        errorCode: 'SYSTEM_INVALID_INPUT',
      }),
    );
  });

  it('日志脱敏：事件序列化后不包含目录、版本文件名或正文', async () => {
    const { storyboards, logger, deps } = makeDeps();
    await createStoryboardVersion(
      { dir: 'D:/secret/夜班项目', scriptId: 'sp_01', label: '绝密标签', traceId: TRACE_ID },
      deps,
    );
    await listStoryboardVersions(
      { dir: 'D:/secret/夜班项目', scriptId: 'sp_01', traceId: TRACE_ID },
      deps,
    );
    await restoreStoryboardVersion(
      {
        dir: 'D:/secret/夜班项目',
        scriptId: 'sp_01',
        versionFileName: 'sb-v-secret.storyboard',
        traceId: TRACE_ID,
      },
      deps,
    );
    expect(storyboards.callCount('restoreVersion')).toBe(1);
    expect(logger.serialized).not.toContain('夜班项目');
    expect(logger.serialized).not.toContain('绝密标签');
    expect(logger.serialized).not.toContain('sb-v-secret');
  });
});
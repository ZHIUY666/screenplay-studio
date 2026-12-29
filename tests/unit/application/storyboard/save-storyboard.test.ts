import { describe, expect, it } from 'vitest';
import { saveStoryboard } from '@application/use-cases/storyboard/save-storyboard';
import type { Storyboard } from '@core/storyboard/types';
import {
  FixedClock,
  FakeStoryboardRepository,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
  makeStamp,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_save_sb';

function makeStoryboard(title = '夜班 分镜'): Storyboard {
  return {
    format: 'storyboard',
    version: 1,
    id: 'sb_ab12cd',
    scriptId: 'sp_01',
    scriptTitle: '夜班',
    title,
    updatedAtMs: 1_766_966_400_000,
    shots: [],
  };
}

function makeDeps() {
  const storyboards = new FakeStoryboardRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { storyboards, logger, ids, clock, deps: { storyboards, logger, ids, clock } };
}

describe('saveStoryboard', () => {
  it('成功：序列化后调用仓库，透传 expectedStamp / allowOverwrite / createBackup / assets，记录 storyboard.saved', async () => {
    const { storyboards, logger, clock, deps } = makeDeps();
    storyboards.handlers.saveStoryboard = async (input) => {
      clock.advance(30);
      return {
        ok: true,
        value: { fileName: input.scriptId, stamp: makeStamp(130, 50), backupFileName: null, savedAtMs: 0 },
      };
    };

    const result = await saveStoryboard(
      {
        dir: 'D:/projects/夜班',
        scriptId: 'sp_01',
        storyboard: makeStoryboard(),
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
        projectId: 'prj_1',
      },
      deps,
    );

    expect(result.ok).toBe(true);
    const input = storyboards.lastInput<{
      scriptId: string;
      text: string;
      expectedStamp: { mtimeMs: number; size: number };
      allowOverwrite: boolean;
      createBackup: boolean;
      assets: readonly { fileName: string; base64: string }[];
      traceId: string;
    }>('saveStoryboard');
    expect(input.scriptId).toBe('sp_01');
    expect(input.allowOverwrite).toBe(false);
    expect(input.createBackup).toBe(false);
    expect(input.assets).toEqual([]);
    expect(input.expectedStamp).toEqual(makeStamp(100, 42));
    expect(input.traceId).toBe(TRACE_ID);
    expect(input.text).toContain('"format": "storyboard"');

    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'storyboard.saved',
        traceId: TRACE_ID,
        projectId: 'prj_1',
        scriptId: 'sp_01',
        durationMs: 30,
      }),
    ]);
  });

  it('allowOverwrite / createBackup / assets 如实透传', async () => {
    const { storyboards, deps } = makeDeps();
    const assets = [{ fileName: 'sh_x1.png', base64: 'aA==' }];
    await saveStoryboard(
      {
        dir: 'D:/projects/夜班',
        scriptId: 'sp_01',
        storyboard: makeStoryboard(),
        expectedStamp: makeStamp(100, 42),
        allowOverwrite: true,
        createBackup: true,
        assets,
        traceId: TRACE_ID,
      },
      deps,
    );

    const input = storyboards.lastInput<{
      allowOverwrite: boolean;
      createBackup: boolean;
      assets: readonly { fileName: string; base64: string }[];
    }>('saveStoryboard');
    expect(input.allowOverwrite).toBe(true);
    expect(input.createBackup).toBe(true);
    expect(input.assets).toEqual(assets);
  });

  it('保存失败：记 error storyboard.save_failed（含 err 摘要）并原样透传', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_WRITE_FAILED', '磁盘写入失败');
    storyboards.handlers.saveStoryboard = async () => failedResult(repoError);

    const result = await saveStoryboard(
      {
        dir: 'D:/projects/夜班',
        scriptId: 'sp_01',
        storyboard: makeStoryboard(),
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'storyboard.save_failed',
        errorCode: 'FS_WRITE_FAILED',
        err: { name: 'AppError', message: '磁盘写入失败' },
      }),
    ]);
  });

  it('日志不包含分镜标题与路径', async () => {
    const { logger, deps } = makeDeps();
    await saveStoryboard(
      {
        dir: 'E:/私密工作目录/夜班',
        scriptId: 'sp_01',
        storyboard: makeStoryboard('秘密标题 分镜'),
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );
    expect(logger.serialized).not.toContain('秘密标题');
    expect(logger.serialized).not.toContain('E:/私密工作目录/夜班');
  });
});

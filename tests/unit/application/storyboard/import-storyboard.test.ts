import { describe, expect, it } from 'vitest';
import {
  confirmStoryboardImport,
  pickStoryboardImport,
} from '@application/use-cases/storyboard/import-storyboard';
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

const TRACE_ID = 'tr_import_sb';

function makeStoryboard(): Storyboard {
  return {
    format: 'storyboard',
    version: 1,
    id: 'sb_ab12cd',
    scriptId: 'sp_01',
    scriptTitle: '夜班',
    title: '夜班 分镜',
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

describe('confirmStoryboardImport', () => {
  it('replace 模式：allowOverwrite=true、createBackup=true，记录 storyboard.imported', async () => {
    const { storyboards, logger, deps } = makeDeps();

    const result = await confirmStoryboardImport(
      {
        dir: 'D:/projects/夜班',
        scriptId: 'sp_01',
        storyboard: makeStoryboard(),
        expectedStamp: makeStamp(100, 42),
        mode: 'replace',
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    const input = storyboards.lastInput<{ allowOverwrite: boolean; createBackup: boolean }>('saveStoryboard');
    expect(input.allowOverwrite).toBe(true);
    expect(input.createBackup).toBe(true);
    expect(logger.records).toContainEqual(
      expect.objectContaining({ level: 'info', event: 'storyboard.imported', traceId: TRACE_ID, scriptId: 'sp_01' }),
    );
  });

  it('append 模式：allowOverwrite=false、createBackup=false，记录 storyboard.imported', async () => {
    const { storyboards, logger, deps } = makeDeps();

    const result = await confirmStoryboardImport(
      {
        dir: 'D:/projects/夜班',
        scriptId: 'sp_01',
        storyboard: makeStoryboard(),
        expectedStamp: makeStamp(100, 42),
        mode: 'append',
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    const input = storyboards.lastInput<{ allowOverwrite: boolean; createBackup: boolean }>('saveStoryboard');
    expect(input.allowOverwrite).toBe(false);
    expect(input.createBackup).toBe(false);
    expect(logger.records).toContainEqual(
      expect.objectContaining({ level: 'info', event: 'storyboard.imported', traceId: TRACE_ID, scriptId: 'sp_01' }),
    );
  });

  it('失败：记 error storyboard.import_failed 并原样透传', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const repoError = makeRepoError('SAVE_CONFLICT', '外部已修改');
    storyboards.handlers.saveStoryboard = async () => failedResult(repoError);

    const result = await confirmStoryboardImport(
      {
        dir: 'D:/projects/夜班',
        scriptId: 'sp_01',
        storyboard: makeStoryboard(),
        expectedStamp: makeStamp(100, 42),
        mode: 'replace',
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toContainEqual(
      expect.objectContaining({
        level: 'error',
        event: 'storyboard.import_failed',
        errorCode: 'SAVE_CONFLICT',
        err: { name: 'AppError', message: '外部已修改' },
      }),
    );
  });
});

describe('pickStoryboardImport', () => {
  it('用户取消：返回 null，不记错误日志', async () => {
    const { storyboards, logger, deps } = makeDeps();

    const result = await pickStoryboardImport({ traceId: TRACE_ID }, deps);

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBeNull();
    expect(logger.records).toHaveLength(0);
    expect(storyboards.callCount('pickImport')).toBe(1);
  });

  it('失败：记 warn storyboard.import_pick_failed 并原样透传', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const repoError = makeRepoError('IMPORT_READ_FAILED', '读取失败');
    storyboards.handlers.pickImport = async () => failedResult(repoError);

    const result = await pickStoryboardImport({ traceId: TRACE_ID }, deps);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'storyboard.import_pick_failed', errorCode: 'IMPORT_READ_FAILED' }),
    ]);
  });
});

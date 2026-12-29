import { describe, expect, it } from 'vitest';
import {
  pickStoryboardImage,
  readStoryboardAsset,
} from '@application/use-cases/storyboard/storyboard-assets';
import {
  FixedClock,
  FakeStoryboardRepository,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_asset_sb';

function makeDeps() {
  const storyboards = new FakeStoryboardRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { storyboards, logger, ids, clock, deps: { storyboards, logger, ids, clock } };
}

describe('pickStoryboardImage', () => {
  it('用户取消：返回 null，不记错误日志', async () => {
    const { storyboards, logger, deps } = makeDeps();

    const result = await pickStoryboardImage(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', shotId: 'sh_01', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBeNull();
    expect(logger.records).toHaveLength(0);
    expect(storyboards.lastInput<{ shotId: string; traceId: string }>('pickImage')).toEqual(
      expect.objectContaining({ shotId: 'sh_01', traceId: TRACE_ID }),
    );
  });

  it('失败：记 warn storyboard.image_pick_failed 并原样透传', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const repoError = makeRepoError('STORYBOARD_IMPORT_UNSUPPORTED', '格式不支持');
    storyboards.handlers.pickImage = async () => failedResult(repoError);

    const result = await pickStoryboardImage(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', shotId: 'sh_01', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'storyboard.image_pick_failed',
        errorCode: 'STORYBOARD_IMPORT_UNSUPPORTED',
      }),
    ]);
  });
});

describe('readStoryboardAsset', () => {
  it('成功：透传资产 base64 与 MIME', async () => {
    const { storyboards, logger, deps } = makeDeps();
    storyboards.handlers.readAsset = async () =>
      ({ ok: true, value: { mimeType: 'image/png', base64: 'aA==' } });

    const result = await readStoryboardAsset(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', assetFileName: 'sh_01.png', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual({ mimeType: 'image/png', base64: 'aA==' });
    expect(storyboards.lastInput<{ assetFileName: string }>('readAsset')).toEqual(
      expect.objectContaining({ assetFileName: 'sh_01.png' }),
    );
    expect(logger.records).toHaveLength(0);
  });

  it('失败：记 warn storyboard.asset_read_failed 并原样透传', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_NOT_FOUND', '资产缺失');
    storyboards.handlers.readAsset = async () => failedResult(repoError);

    const result = await readStoryboardAsset(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', assetFileName: 'sh_01.png', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'storyboard.asset_read_failed',
        errorCode: 'FS_NOT_FOUND',
      }),
    ]);
  });
});

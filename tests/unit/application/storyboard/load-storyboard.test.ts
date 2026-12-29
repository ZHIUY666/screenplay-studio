import { describe, expect, it } from 'vitest';
import { loadStoryboard } from '@application/use-cases/storyboard/load-storyboard';
import {
  FixedClock,
  FakeStoryboardRepository,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
  makeStamp,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_load_sb';

const VALID_TEXT = JSON.stringify({
  format: 'storyboard',
  version: 1,
  id: 'sb_ab12cd',
  scriptId: 'sp_01',
  scriptTitle: '夜班',
  title: '夜班 分镜',
  updatedAtMs: 1_766_966_400_000,
  shots: [],
});

function makeDeps() {
  const storyboards = new FakeStoryboardRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { storyboards, logger, ids, clock, deps: { storyboards, logger, ids, clock } };
}

describe('loadStoryboard', () => {
  it('文件不存在：返回 empty 空白分镜，不写盘，记录 storyboard.opened', async () => {
    const { storyboards, logger, deps } = makeDeps();

    const result = await loadStoryboard(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', scriptTitle: '夜班', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok && result.value.status === 'empty') {
      expect(result.value.stamp).toBeNull();
      expect(result.value.storyboard.id).toBe('sb_1');
      expect(result.value.storyboard.scriptId).toBe('sp_01');
      expect(result.value.storyboard.shots).toHaveLength(0);
    } else {
      expect.fail('应返回 empty');
    }
    expect(storyboards.lastInput<{ dir: string; scriptId: string; traceId: string }>('readStoryboard')).toEqual({
      dir: 'D:/projects/夜班',
      scriptId: 'sp_01',
      traceId: TRACE_ID,
    });
    expect(storyboards.callCount('saveStoryboard')).toBe(0);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'storyboard.opened', traceId: TRACE_ID, scriptId: 'sp_01' }),
    ]);
  });

  it('解析成功：返回 loaded 模型与 stamp，记录 storyboard.opened', async () => {
    const { storyboards, logger, deps } = makeDeps();
    storyboards.handlers.readStoryboard = async () =>
      ({ ok: true, value: { fileName: 'sp_01.storyboard', text: VALID_TEXT, stamp: makeStamp(130, 50) } });

    const result = await loadStoryboard(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', scriptTitle: '夜班', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok && result.value.status === 'loaded') {
      expect(result.value.stamp).toEqual(makeStamp(130, 50));
      expect(result.value.storyboard.id).toBe('sb_ab12cd');
    } else {
      expect.fail('应返回 loaded');
    }
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'storyboard.opened', traceId: TRACE_ID, scriptId: 'sp_01' }),
    ]);
  });

  it('解析失败：返回 parse-error（不写盘、不覆盖），记录 warn storyboard.parse_failed', async () => {
    const { storyboards, logger, deps } = makeDeps();
    storyboards.handlers.readStoryboard = async () =>
      ({ ok: true, value: { fileName: 'sp_01.storyboard', text: '这不是合法 JSON', stamp: makeStamp(100, 42) } });

    const result = await loadStoryboard(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', scriptTitle: '夜班', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok && result.value.status === 'parse-error') {
      expect(result.value.rawText).toBe('这不是合法 JSON');
      expect(result.value.diagnostics.length).toBeGreaterThan(0);
      expect(result.value.stamp).toEqual(makeStamp(100, 42));
    } else {
      expect.fail('应返回 parse-error');
    }
    expect(storyboards.callCount('saveStoryboard')).toBe(0);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'storyboard.parse_failed', traceId: TRACE_ID, scriptId: 'sp_01' }),
    ]);
  });

  it('读取失败：原样透传仓库错误，记录 error storyboard.load_failed', async () => {
    const { storyboards, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_READ_FAILED', '读取失败');
    storyboards.handlers.readStoryboard = async () => failedResult(repoError);

    const result = await loadStoryboard(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', scriptTitle: '夜班', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'error', event: 'storyboard.load_failed', errorCode: 'FS_READ_FAILED' }),
    ]);
  });

  it('日志不包含剧本标题、正文片段与路径', async () => {
    const { storyboards, logger, deps } = makeDeps();
    storyboards.handlers.readStoryboard = async () =>
      ({ ok: true, value: { fileName: 'sp_01.storyboard', text: VALID_TEXT, stamp: makeStamp(100, 42) } });
    await loadStoryboard(
      { dir: 'E:/私密工作目录/夜班', scriptId: 'sp_01', scriptTitle: '秘密标题', traceId: TRACE_ID },
      deps,
    );
    expect(logger.serialized).not.toContain('秘密标题');
    expect(logger.serialized).not.toContain('E:/私密工作目录/夜班');
  });
});

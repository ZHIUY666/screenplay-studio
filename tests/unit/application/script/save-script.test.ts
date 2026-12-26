import { describe, expect, it } from 'vitest';
import { saveScript } from '@application/use-cases/script/save-script';
import {
  FixedClock,
  FakeProjectRepository,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
  makeStamp,
  makeValidScreenplay,
} from '../../../fixtures/application-fakes';
import { ok } from '@shared/types';
import type { Screenplay } from '@core/model/screenplay';

const TRACE_ID = 'tr_save';

function makeDeps() {
  const projects = new FakeProjectRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { projects, logger, ids, clock, deps: { projects, logger, ids, clock } };
}

describe('saveScript', () => {
  it('成功：序列化后调用仓库，透传 expectedStamp / allowOverwrite / scriptId，记录 script.saved', async () => {
    const { projects, logger, clock, deps } = makeDeps();
    projects.handlers.saveScript = async (input) => {
      clock.advance(30);
      return ok({ fileName: input.fileName, stamp: makeStamp(130, 50), backupFileName: null, savedAtMs: 0 });
    };

    const screenplay = makeValidScreenplay('夜班', 'sp_01');
    const result = await saveScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        scriptId: 'sp_01',
        screenplay,
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
        projectId: 'prj_1',
      },
      deps,
    );

    expect(result.ok).toBe(true);
    const input = projects.lastInput<{
      fileName: string;
      scriptId: string;
      text: string;
      expectedStamp: { mtimeMs: number; size: number };
      allowOverwrite: boolean;
      traceId: string;
    }>('saveScript');
    expect(input.fileName).toBe('episode-01.screenplay');
    expect(input.scriptId).toBe('sp_01');
    expect(input.allowOverwrite).toBe(false);
    expect(input.expectedStamp).toEqual(makeStamp(100, 42));
    expect(input.traceId).toBe(TRACE_ID);
    expect(input.text).toContain('%title 夜班');

    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'script.saved',
        traceId: TRACE_ID,
        projectId: 'prj_1',
        scriptId: 'sp_01',
        durationMs: 30,
      }),
    ]);
  });

  it('allowOverwrite=true 时如实透传布尔值', async () => {
    const { projects, deps } = makeDeps();
    const result = await saveScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        scriptId: 'sp_01',
        screenplay: makeValidScreenplay(),
        expectedStamp: makeStamp(100, 42),
        allowOverwrite: true,
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(projects.lastInput<{ allowOverwrite: boolean }>('saveScript').allowOverwrite).toBe(true);
  });

  it('不变量违规：返回 FORMAT_INVALID_SCREENPLAY，不调仓库', async () => {
    const { projects, logger, deps } = makeDeps();
    const invalid: Screenplay = {
      ...makeValidScreenplay(),
      elements: [
        { kind: 'action', id: 'dup', text: '一' },
        { kind: 'action', id: 'dup', text: '二' },
      ],
    };

    const result = await saveScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        scriptId: 'sp_01',
        screenplay: invalid,
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('FORMAT_INVALID_SCREENPLAY');
      expect(result.error.message).toContain('dup');
    }
    expect(projects.callCount('saveScript')).toBe(0);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'error', event: 'script.save_failed', errorCode: 'FORMAT_INVALID_SCREENPLAY' }),
    ]);
  });

  it('保存冲突：记 warn script.save_conflict 并原样透传', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('SAVE_CONFLICT', '外部已修改');
    projects.handlers.saveScript = async () => failedResult(repoError);

    const result = await saveScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        scriptId: 'sp_01',
        screenplay: makeValidScreenplay(),
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'script.save_conflict', errorCode: 'SAVE_CONFLICT' }),
    ]);
  });

  it('其他保存失败：记 error script.save_failed（含 err 摘要）并透传', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_WRITE_FAILED', '磁盘写入失败');
    projects.handlers.saveScript = async () => failedResult(repoError);

    const result = await saveScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        scriptId: 'sp_01',
        screenplay: makeValidScreenplay(),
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
        event: 'script.save_failed',
        errorCode: 'FS_WRITE_FAILED',
        err: { name: 'AppError', message: '磁盘写入失败' },
      }),
    ]);
  });

  it('日志不包含剧本标题与路径', async () => {
    const { logger, deps } = makeDeps();
    await saveScript(
      {
        dir: 'E:/私密工作目录/夜班',
        fileName: 'episode-01.screenplay',
        scriptId: 'sp_01',
        screenplay: makeValidScreenplay('秘密标题'),
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );
    expect(logger.serialized).not.toContain('秘密标题');
    expect(logger.serialized).not.toContain('E:/私密工作目录/夜班');
  });
});

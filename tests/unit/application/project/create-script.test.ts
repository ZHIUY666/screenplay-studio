import { describe, expect, it } from 'vitest';
import { createScript } from '@application/use-cases/project/create-script';
import {
  FixedClock,
  FakeProjectRepository,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_create_script';

function makeDeps() {
  const projects = new FakeProjectRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { projects, logger, ids, clock, deps: { projects, logger, ids, clock } };
}

describe('createScript', () => {
  it('合法输入：序列化空剧本后调用仓库，记录 script.created（info + scriptId）', async () => {
    const { projects, logger, deps } = makeDeps();
    const result = await createScript(
      { dir: 'D:/projects/夜班', title: '  夜班剧场  ', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.screenplay.meta.title).toBe('夜班剧场');
      expect(result.value.screenplay.elements).toHaveLength(0);
      expect(result.value.text).toContain('%id sp_1');
      expect(result.value.text).toContain('%title 夜班剧场');
    }

    const input = projects.lastInput<{ fileName: string; text: string; traceId: string }>('createScript');
    expect(input.fileName).toBe('episode-01.screenplay');
    expect(input.traceId).toBe(TRACE_ID);
    expect(input.text).toBe(result.ok ? result.value.text : '');

    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'script.created',
        traceId: TRACE_ID,
        scriptId: 'sp_1',
        durationMs: 0,
      }),
    ]);
  });

  it.each([
    ['标题为空', '   ', 'episode-01.screenplay'],
    ['标题超长', '长'.repeat(201), 'episode-01.screenplay'],
    ['文件名非法', '夜班剧场', 'episode-01.txt'],
    ['文件名含路径', '夜班剧场', '../episode-01.screenplay'],
  ])('输入非法（%s）：返回 SYSTEM_INVALID_INPUT 且不调仓库', async (_label, title, fileName) => {
    const { projects, logger, deps } = makeDeps();
    const result = await createScript({ dir: 'D:/projects/夜班', title, fileName, traceId: TRACE_ID }, deps);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(projects.callCount('createScript')).toBe(0);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'script.create_rejected', errorCode: 'SYSTEM_INVALID_INPUT' }),
    ]);
  });

  it('仓库返回 FS_ALREADY_EXISTS：记 warn script.create_failed 并透传', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_ALREADY_EXISTS', '已存在');
    projects.handlers.createScript = async () => failedResult(repoError);

    const result = await createScript(
      { dir: 'D:/projects/夜班', title: '夜班剧场', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'script.create_failed', errorCode: 'FS_ALREADY_EXISTS' }),
    ]);
  });

  it('仓库返回 FS_WRITE_FAILED：记 error script.create_failed 并透传', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_WRITE_FAILED', '写入失败');
    projects.handlers.createScript = async () => failedResult(repoError);

    const result = await createScript(
      { dir: 'D:/projects/夜班', title: '夜班剧场', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'error', event: 'script.create_failed', errorCode: 'FS_WRITE_FAILED' }),
    ]);
  });

  it('日志不包含剧本标题', async () => {
    const { logger, deps } = makeDeps();
    await createScript(
      { dir: 'D:/projects/夜班', title: '秘密剧本甲乙丙', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      deps,
    );
    expect(logger.serialized).not.toContain('秘密剧本甲乙丙');
  });
});

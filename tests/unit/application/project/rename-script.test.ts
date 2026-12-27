import { describe, expect, it } from 'vitest';
import { renameScript } from '@application/use-cases/project/rename-script';
import { parseScreenplay } from '@core/screenplay-format/parser';
import { serializeScreenplay } from '@core/screenplay-format/serializer';
import {
  FixedClock,
  FakeProjectRepository,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
  makeStamp,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_rename';
const VALID_TEXT = [
  '%screenplay 1',
  '%id sp_01',
  '%title 旧标题',
  '%author 林默',
  '',
  '@action{id=a01} 正文片段甲乙丙',
  '',
].join('\n');

function makeDeps() {
  const projects = new FakeProjectRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { projects, logger, ids, clock, deps: { projects, logger, ids, clock } };
}

describe('renameScript', () => {
  it('成功：更新标题、保留 author，序列化后调用仓库 renameScript', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = VALID_TEXT;

    const result = await renameScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        newFileName: 'episode-02.screenplay',
        newTitle: '新标题',
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.screenplay.meta.title).toBe('新标题');
      expect(result.value.screenplay.meta.author).toBe('林默');
      expect(result.value.text).toContain('%title 新标题');
      expect(result.value.text).toContain('%author 林默');
    }

    expect(projects.callCount('readScript')).toBe(1);
    const renameInput = projects.lastInput<{
      fileName: string;
      newFileName: string;
      text: string;
      expectedStamp: { mtimeMs: number; size: number };
      traceId: string;
    }>('renameScript');
    expect(renameInput.fileName).toBe('episode-01.screenplay');
    expect(renameInput.newFileName).toBe('episode-02.screenplay');
    expect(renameInput.traceId).toBe(TRACE_ID);
    expect(renameInput.expectedStamp).toEqual(makeStamp(100, 42));
    expect(renameInput.text).toBe(result.ok ? result.value.text : '');

    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'script.renamed',
        traceId: TRACE_ID,
        scriptId: 'sp_01',
      }),
    ]);
  });

  it('新标题含空格：按属性值规则加双引号写入 %title，解析回读为干净标题且保留 author', async () => {
    const { projects, deps } = makeDeps();
    projects.scriptText = VALID_TEXT;
    const newTitle = '第1集 前情轮回·天台篇';

    const result = await renameScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        newFileName: 'episode-02.screenplay',
        newTitle,
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.screenplay.meta.title).toBe(newTitle);
    expect(result.value.screenplay.meta.author).toBe('林默');
    expect(result.value.text).toContain(`%title "${newTitle}"`);
    expect(result.value.text).toContain('%author 林默');

    const reparsed = parseScreenplay(result.value.text);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.screenplay.meta.title).toBe(newTitle);
    expect(reparsed.screenplay.meta.author).toBe('林默');
    // 再次序列化不叠加引号/反斜杠。
    expect(serializeScreenplay(reparsed.screenplay)).toBe(result.value.text);
  });

  it('新标题为空：回退为新文件名去掉扩展名', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = VALID_TEXT;

    const result = await renameScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        newFileName: 'episode-02.screenplay',
        newTitle: '   ',
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.screenplay.meta.title).toBe('episode-02');
    expect(logger.records).toEqual([expect.objectContaining({ event: 'script.renamed' })]);
  });

  it('解析失败：不落盘、不调 renameScript，返回 FORMAT_INVALID_SCREENPLAY', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = '%screenplay 2\n%id sp_01\n';

    const result = await renameScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        newFileName: 'episode-02.screenplay',
        newTitle: '新标题',
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('FORMAT_INVALID_SCREENPLAY');
      expect(result.error.message).toContain('行');
    }
    expect(projects.callCount('renameScript')).toBe(0);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'script.rename_failed',
        errorCode: 'FORMAT_INVALID_SCREENPLAY',
      }),
    ]);
  });

  it('原文件名或新文件名非法：返回 SYSTEM_INVALID_INPUT 且不调仓库', async () => {
    const { projects, deps } = makeDeps();

    const result = await renameScript(
      {
        dir: 'D:/projects/夜班',
        fileName: '../evil.screenplay',
        newFileName: 'episode-02.screenplay',
        newTitle: '新标题',
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(projects.callCount('readScript')).toBe(0);
    expect(projects.callCount('renameScript')).toBe(0);
  });

  it('读取失败：原样透传仓库错误', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_NOT_FOUND', '不存在');
    projects.handlers.readScript = async () => failedResult(repoError);

    const result = await renameScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        newFileName: 'episode-02.screenplay',
        newTitle: '新标题',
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
        event: 'script.rename_failed',
        errorCode: 'FS_NOT_FOUND',
      }),
    ]);
  });

  it('重命名失败：原样透传仓库错误', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = VALID_TEXT;
    const repoError = makeRepoError('SAVE_CONFLICT', '冲突');
    projects.handlers.renameScript = async () => failedResult(repoError);

    const result = await renameScript(
      {
        dir: 'D:/projects/夜班',
        fileName: 'episode-01.screenplay',
        newFileName: 'episode-02.screenplay',
        newTitle: '新标题',
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'script.rename_failed',
        errorCode: 'SAVE_CONFLICT',
      }),
    ]);
  });

  it('日志不包含标题、作者等隐私片段', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = VALID_TEXT;
    await renameScript(
      {
        dir: 'D:/私密目录',
        fileName: 'episode-01.screenplay',
        newFileName: 'episode-02.screenplay',
        newTitle: '秘密标题',
        expectedStamp: makeStamp(100, 42),
        traceId: TRACE_ID,
      },
      deps,
    );
    expect(logger.serialized).not.toContain('秘密标题');
    expect(logger.serialized).not.toContain('林默');
    expect(logger.serialized).not.toContain('D:/私密目录');
  });
});

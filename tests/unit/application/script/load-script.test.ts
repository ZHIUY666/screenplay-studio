import { describe, expect, it } from 'vitest';
import { loadScript } from '@application/use-cases/script/load-script';
import {
  FixedClock,
  FakeProjectRepository,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
  makeStamp,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_load';
const VALID_TEXT = [
  '%screenplay 1',
  '%id sp_01',
  '%title 夜班',
  '%author 林默',
  '',
  '@action{id=a01} 开场动作。',
  '',
].join('\n');

function makeDeps() {
  const projects = new FakeProjectRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { projects, logger, ids, clock, deps: { projects, logger, ids, clock } };
}

describe('loadScript', () => {
  it('解析成功：返回 loaded 模型、规范化文本与 stamp，记录 script.opened', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = VALID_TEXT;

    const result = await loadScript(
      { dir: 'D:/projects/夜班', fileName: 'episode-01.screenplay', traceId: TRACE_ID, projectId: 'prj_1' },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok && result.value.status === 'loaded') {
      expect(result.value.screenplay.id).toBe('sp_01');
      expect(result.value.screenplay.meta.title).toBe('夜班');
      expect(result.value.idAssigned).toBe(false);
      expect(result.value.warnings).toHaveLength(0);
      expect(result.value.stamp).toEqual(makeStamp(100, 42));
      expect(result.value.text).toContain('%title 夜班');
    } else {
      expect(result.ok).toBe(true);
    }

    expect(projects.lastInput<{ dir: string; fileName: string; traceId: string }>('readScript')).toEqual({
      dir: 'D:/projects/夜班',
      fileName: 'episode-01.screenplay',
      traceId: TRACE_ID,
    });
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'script.opened',
        traceId: TRACE_ID,
        projectId: 'prj_1',
        scriptId: 'sp_01',
      }),
    ]);
  });

  it('缺失 id 被补齐：idAssigned=true，记录 format.ids_assigned', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = ['%screenplay 1', '%title 缺id剧本', '', '@action{} 开场动作。', ''].join('\n');

    const result = await loadScript(
      { dir: 'D:/projects/夜班', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok && result.value.status === 'loaded') {
      expect(result.value.idAssigned).toBe(true);
      expect(result.value.warnings.some((w) => w.code === 'FORMAT_IDS_ASSIGNED')).toBe(true);
    }
    const events = logger.records.map((r) => r.event);
    expect(events).toContain('format.ids_assigned');
    expect(events).toContain('script.opened');
  });

  it('普通解析失败：返回 parse-error（不抛异常），记 warn format.parse_failed', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = '@bogus{id=x} 内容\n';

    const result = await loadScript(
      { dir: 'D:/projects/夜班', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok && result.value.status === 'parse-error') {
      expect(result.value.diagnostics.length).toBeGreaterThan(0);
      expect(result.value.rawText).toBe('@bogus{id=x} 内容\n');
      expect(result.value.unsupportedVersion).toBe(false);
      expect(result.value.stamp).toEqual(makeStamp(100, 42));
    } else {
      expect.fail('应返回 parse-error');
    }
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'format.parse_failed', traceId: TRACE_ID }),
    ]);
  });

  it('高版本：unsupportedVersion=true，errorCode 为 FORMAT_UNSUPPORTED_VERSION', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = '%screenplay 9\n%id sp_01\n';

    const result = await loadScript(
      { dir: 'D:/projects/夜班', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok && result.value.status === 'parse-error') {
      expect(result.value.unsupportedVersion).toBe(true);
    }
    expect(logger.records[0]?.errorCode).toBe('FORMAT_UNSUPPORTED_VERSION');
  });

  it('读取失败：原样透传仓库错误，记 error script.open_failed', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_READ_FAILED', '读取失败');
    projects.handlers.readScript = async () => failedResult(repoError);

    const result = await loadScript(
      { dir: 'D:/projects/夜班', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'error', event: 'script.open_failed', errorCode: 'FS_READ_FAILED' }),
    ]);
  });

  it('日志不包含标题、正文片段与路径', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.scriptText = VALID_TEXT;
    await loadScript(
      { dir: 'E:/私密工作目录/夜班', fileName: 'episode-01.screenplay', traceId: TRACE_ID },
      deps,
    );
    expect(logger.serialized).not.toContain('夜班');
    expect(logger.serialized).not.toContain('开场动作');
    expect(logger.serialized).not.toContain('E:/私密工作目录/夜班');
  });
});

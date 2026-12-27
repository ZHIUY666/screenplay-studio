import { describe, expect, it } from 'vitest';
import { parseScreenplay } from '@core/screenplay-format/parser';
import { importDraft, type ImportDraftElement } from '@application/use-cases/project/import-draft';
import {
  FakeProjectRepository,
  FixedClock,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';
import { err, ok, type ScriptSummary } from '@shared/types';

const TRACE_ID = 'tr_import_draft';
const DIR = 'D:/projects/夜班';

function makeDeps() {
  const projects = new FakeProjectRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { projects, logger, ids, clock, deps: { projects, logger, ids, clock } };
}

const ELEMENTS: ImportDraftElement[] = [
  { kind: 'sceneHeading', text: ' 第一场 内景 咖啡馆 ' },
  { kind: 'action', text: '清晨的阳光照进空荡的店内。' },
  { kind: 'character', text: '小明' },
  { kind: 'dialogue', text: '欢迎光临。' },
  { kind: 'sceneHeading', text: '第二场 外景 街道' },
];

function cannedSummary(fileName: string): ScriptSummary {
  return {
    fileName,
    scriptId: 'sp_fake',
    title: '夜班剧场',
    sizeBytes: 1,
    modifiedAtMs: 0,
    createdAtMs: 0,
    parseOk: true,
  };
}

describe('importDraft', () => {
  it('合法输入：构造剧本、重名命名后落盘，记录 script.imported（仅安全字段）', async () => {
    const { projects, logger, deps } = makeDeps();

    const result = await importDraft(
      { dir: DIR, title: '  夜班剧场  ', elements: ELEMENTS, traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { summary, screenplay, text } = result.value;
    expect(screenplay.meta.title).toBe('夜班剧场');
    expect(screenplay.id).toBe('sp_1');
    expect(screenplay.elements).toHaveLength(5);

    const [scene1, action, character, dialogue, scene2] = screenplay.elements;
    expect(scene1?.kind).toBe('sceneHeading');
    expect(scene1?.text).toBe('第一场 内景 咖啡馆');
    if (scene1?.kind === 'sceneHeading') expect(scene1.number).toBe('1');
    expect(action?.kind).toBe('action');
    expect(action?.text).toBe('清晨的阳光照进空荡的店内。');
    expect(action && 'number' in action).toBe(false);
    expect(character?.kind).toBe('character');
    expect(character?.text).toBe('小明');
    expect(dialogue?.kind).toBe('dialogue');
    expect(dialogue?.text).toBe('欢迎光临。');
    expect(scene2?.kind).toBe('sceneHeading');
    if (scene2?.kind === 'sceneHeading') expect(scene2.number).toBe('5');

    const persisted = projects.lastInput<{ fileName: string; text: string; traceId: string }>('createScript');
    expect(persisted.fileName).toBe('夜班剧场.screenplay');
    expect(persisted.traceId).toBe(TRACE_ID);
    expect(persisted.text).toBe(text);
    expect(summary.fileName).toBe('夜班剧场.screenplay');

    // 序列化文本可被解析回来：类型 / 文本 / 场号一致。
    const parsed = parseScreenplay(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.screenplay.meta.title).toBe('夜班剧场');
      expect(parsed.screenplay.elements.map((e) => e.kind)).toEqual(
        ELEMENTS.map((e) => e.kind),
      );
      expect(parsed.screenplay.elements.map((e) => e.text)).toEqual(
        ELEMENTS.map((e) => e.text.trim()),
      );
      const parsedScenes = parsed.screenplay.elements.filter((e) => e.kind === 'sceneHeading');
      expect(parsedScenes.map((e) => e.number)).toEqual(['1', '5']);
    }

    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'script.imported',
        traceId: TRACE_ID,
        scriptId: 'sp_1',
        durationMs: 0,
      }),
    ]);
    // 日志不含标题、正文、目录与文件名。
    expect(logger.serialized).not.toContain('夜班剧场');
    expect(logger.serialized).not.toContain('清晨的阳光');
    expect(logger.serialized).not.toContain(DIR);
  });

  it('基础名已存在：自动命名 -2', async () => {
    const { projects, deps } = makeDeps();
    projects.handlers.listScripts = async () =>
      ok([cannedSummary('夜班剧场.screenplay')]);

    const result = await importDraft(
      { dir: DIR, title: '夜班剧场', elements: ELEMENTS, traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      const persisted = projects.lastInput<{ fileName: string }>('createScript');
      expect(persisted.fileName).toBe('夜班剧场-2.screenplay');
    }
  });

  it('-2 也被占用：继续递增到 -3', async () => {
    const { projects, deps } = makeDeps();
    projects.handlers.listScripts = async () =>
      ok([cannedSummary('夜班剧场.screenplay'), cannedSummary('夜班剧场-2.screenplay')]);

    const result = await importDraft(
      { dir: DIR, title: '夜班剧场', elements: ELEMENTS, traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      const persisted = projects.lastInput<{ fileName: string }>('createScript');
      expect(persisted.fileName).toBe('夜班剧场-3.screenplay');
    }
  });

  it('并发 FS_ALREADY_EXISTS：重新列表并重算文件名，重试一次成功', async () => {
    const { projects, logger, deps } = makeDeps();
    let createCount = 0;
    projects.handlers.createScript = async (input) => {
      createCount += 1;
      if (createCount === 1) {
        return failedResult(makeRepoError('FS_ALREADY_EXISTS', '已存在'));
      }
      return ok(cannedSummary(input.fileName));
    };
    // 重试时列表已包含首个文件，重算得到 -2。
    projects.handlers.listScripts = async () => ok([cannedSummary('夜班剧场.screenplay')]);

    const result = await importDraft(
      { dir: DIR, title: '夜班剧场', elements: ELEMENTS, traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    expect(projects.callCount('createScript')).toBe(2);
    if (result.ok) expect(result.value.summary.fileName).toBe('夜班剧场-2.screenplay');
    expect(logger.records.some((e) => e.event === 'script.imported')).toBe(true);
  });

  it('重试后仍 FS_ALREADY_EXISTS：返回错误并记 script.import_failed', async () => {
    const { projects, logger, deps } = makeDeps();
    const conflict = makeRepoError('FS_ALREADY_EXISTS', '已存在');
    projects.handlers.createScript = async () => failedResult(conflict);

    const result = await importDraft(
      { dir: DIR, title: '夜班剧场', elements: ELEMENTS, traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(conflict);
    expect(projects.callCount('createScript')).toBe(2);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'script.import_failed',
        traceId: TRACE_ID,
        errorCode: 'FS_ALREADY_EXISTS',
      }),
    ]);
  });

  it.each([
    ['标题为空', '   ', ELEMENTS],
    ['标题超长', '长'.repeat(201), ELEMENTS],
    ['元素为空', '夜班剧场', [] as ImportDraftElement[]],
    ['元素类型非法', '夜班剧场', [{ kind: 'unknown', text: 'x' } as unknown as ImportDraftElement]],
    ['元素文本为空', '夜班剧场', [{ kind: 'action', text: '   ' }] as ImportDraftElement[]],
    ['单元素超长', '夜班剧场', [{ kind: 'action', text: '字'.repeat(20001) }] as ImportDraftElement[]],
  ])('输入非法（%s）：SYSTEM_INVALID_INPUT，不调仓库，记 script.import_rejected', async (_label, title, elements) => {
    const { projects, logger, deps } = makeDeps();

    const result = await importDraft({ dir: DIR, title, elements, traceId: TRACE_ID }, deps);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('SYSTEM_INVALID_INPUT');
    expect(projects.callCount('createScript')).toBe(0);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'script.import_rejected',
        traceId: TRACE_ID,
        errorCode: 'SYSTEM_INVALID_INPUT',
      }),
    ]);
  });

  it('列表读取失败：透传错误并记 script.import_failed', async () => {
    const { projects, logger, deps } = makeDeps();
    const listError = makeRepoError('FS_SCAN_FAILED', '扫描失败');
    projects.handlers.listScripts = async () => err(listError);

    const result = await importDraft(
      { dir: DIR, title: '夜班剧场', elements: ELEMENTS, traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(listError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'script.import_failed',
        traceId: TRACE_ID,
        errorCode: 'FS_SCAN_FAILED',
      }),
    ]);
  });
});

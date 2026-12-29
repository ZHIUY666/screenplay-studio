import { describe, expect, it } from 'vitest';
import {
  applyStoryboardImport,
  matchImportScenes,
  parseStoryboardImport,
  type ParsedStoryboardImport,
} from '@core/storyboard/import';
import { serializeStoryboard } from '@core/storyboard/format';
import { makeScreenplay, heading, makeShot, makeStoryboard, sequenceIds } from './helpers';
import type { StoryboardShot } from '@core/storyboard/types';

function parsedFromShots(shots: readonly StoryboardShot[]): ParsedStoryboardImport {
  const sb = makeStoryboard(shots);
  const result = parseStoryboardImport({ format: 'storyboard', text: serializeStoryboard(sb) });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('夹具解析失败');
  return result.value;
}

describe('parseStoryboardImport', () => {
  it('原生分镜：映射为草稿，关联镜头用 sceneRef 作键，失联镜头用快照键', () => {
    const parsed = parsedFromShots([
      makeShot({ id: 's1', sceneRef: 'h1', sceneTitle: '场一', sceneOrdinal: 1, shotNo: '1' }),
      makeShot({ id: 's2', sceneRef: null, sceneTitle: '外场', sceneOrdinal: 0, shotNo: '1' }),
    ]);
    expect(parsed.format).toBe('storyboard');
    expect(parsed.drafts).toHaveLength(2);
    expect(parsed.drafts[0]!.sceneKey).toBe('h1');
    expect(parsed.drafts[1]!.sceneKey).toBe('snap:0:外场');
    expect(parsed.diagnostics).toEqual([]);
  });

  it('CSV：草稿场景键为 csv:序号:标题', () => {
    const csv = [
      '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
      '2,公寓,3,过场,中景,跟,6,,,',
    ].join('\r\n');
    const result = parseStoryboardImport({ format: 'csv', text: csv });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.drafts[0]!.sceneKey).toBe('csv:2:公寓');
    expect(result.value.drafts[0]!.sceneRef).toBeNull();
  });

  it('空文件返回 IMPORT_EMPTY', () => {
    const result = parseStoryboardImport({
      format: 'storyboard',
      text: serializeStoryboard(makeStoryboard([])),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics[0]?.code).toBe('IMPORT_EMPTY');
  });

  it('非法原生 JSON 返回 SB 诊断', () => {
    const result = parseStoryboardImport({ format: 'storyboard', text: '{ bad' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics[0]?.code).toBe('SB_INVALID_JSON');
  });

  it('xlsx 走与 csv 相同的文本解析路径，返回 format 标记为 csv', () => {
    const csv = [
      '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
      '2,公寓,3,过场,中景,跟,6,,,,',
    ].join('\r\n');
    const result = parseStoryboardImport({ format: 'xlsx', text: csv });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.format).toBe('csv');
    expect(result.value.drafts[0]!.sceneKey).toBe('csv:2:公寓');
    expect(result.value.drafts[0]!.sceneRef).toBeNull();
  });
});

describe('matchImportScenes', () => {
  it('优先按 sceneRef 命中（ref）', () => {
    const screenplay = makeScreenplay([heading('h1', '便利店 夜')]);
    const parsed = parsedFromShots([
      makeShot({ id: 's1', sceneRef: 'h1', sceneTitle: '便利店 夜', sceneOrdinal: 1 }),
    ]);
    const matches = matchImportScenes(parsed.drafts, screenplay);
    expect(matches[0]).toMatchObject({ matchedSceneId: 'h1', matchReason: 'ref' });
  });

  it('标题唯一命中按标题匹配（title）', () => {
    const screenplay = makeScreenplay([heading('h1', '便利店 夜'), heading('h2', '公寓 日')]);
    const parsed = parsedFromShots([
      makeShot({ id: 's1', sceneRef: null, sceneTitle: '公寓 日', sceneOrdinal: 2 }),
    ]);
    const matches = matchImportScenes(parsed.drafts, screenplay);
    expect(matches[0]).toMatchObject({ matchedSceneId: 'h2', matchReason: 'title' });
  });

  it('同名多场优先序号相同者', () => {
    const screenplay = makeScreenplay([heading('h1', '重复场'), heading('h2', '重复场')]);
    const parsed = parsedFromShots([
      makeShot({ id: 's1', sceneRef: null, sceneTitle: '重复场', sceneOrdinal: 2 }),
    ]);
    const matches = matchImportScenes(parsed.drafts, screenplay);
    expect(matches[0]).toMatchObject({ matchedSceneId: 'h2', matchReason: 'title' });
  });

  it('标题为空时按序号匹配（ordinal）', () => {
    const screenplay = makeScreenplay([heading('h1', '场一'), heading('h2', '场二')]);
    const parsed = parsedFromShots([
      makeShot({ id: 's1', sceneRef: null, sceneTitle: '', sceneOrdinal: 2 }),
    ]);
    const matches = matchImportScenes(parsed.drafts, screenplay);
    expect(matches[0]).toMatchObject({ matchedSceneId: 'h2', matchReason: 'ordinal' });
  });

  it('标题非空但无同名场景时不退回序号（none）', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    const parsed = parsedFromShots([
      makeShot({ id: 's1', sceneRef: null, sceneTitle: '不存在的场', sceneOrdinal: 1 }),
    ]);
    const matches = matchImportScenes(parsed.drafts, screenplay);
    expect(matches[0]).toMatchObject({ matchedSceneId: null, matchReason: 'none' });
  });

  it('空标题且序号为 0 返回 none', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    const parsed = parsedFromShots([
      makeShot({ id: 's1', sceneRef: null, sceneTitle: '', sceneOrdinal: 0 }),
    ]);
    const matches = matchImportScenes(parsed.drafts, screenplay);
    expect(matches[0]).toMatchObject({ matchedSceneId: null, matchReason: 'none' });
  });
});

describe('applyStoryboardImport', () => {
  const screenplay = makeScreenplay([heading('h1', '便利店 夜'), heading('h2', '公寓 日')], {
    title: '新剧本名',
  });

  it('append：保留现有镜头，新镜头按源顺序追加', () => {
    const current = makeStoryboard([makeShot({ id: 'old', sceneRef: 'h1', shotNo: '1' })], {
      title: '旧分镜标题',
    });
    const parsed = parsedFromShots([
      makeShot({ id: 'x', sceneRef: 'h1', sceneTitle: '便利店 夜', sceneOrdinal: 1, shotNo: '1' }),
      makeShot({ id: 'y', sceneRef: 'h2', sceneTitle: '公寓 日', sceneOrdinal: 2, shotNo: '1' }),
    ]);
    const result = applyStoryboardImport({
      current,
      screenplay,
      parsed,
      mode: 'append',
      availableImageRefs: [],
      newId: sequenceIds('sh'),
      nowMs: 5000,
    });
    expect(result.storyboard.shots.map((s) => s.id)).toEqual(['old', 'sh_1', 'sh_2']);
    expect(result.importedCount).toBe(2);
  });

  it('replace：只保留导入镜头', () => {
    const current = makeStoryboard([makeShot({ id: 'old', sceneRef: 'h1' })]);
    const parsed = parsedFromShots([makeShot({ id: 'x', sceneRef: 'h1', shotNo: '1' })]);
    const result = applyStoryboardImport({
      current,
      screenplay,
      parsed,
      mode: 'replace',
      availableImageRefs: [],
      newId: sequenceIds('sh'),
      nowMs: 5000,
    });
    expect(result.storyboard.shots.map((s) => s.id)).toEqual(['sh_1']);
  });

  it('sceneChoices 覆盖自动匹配：指定场景 id 或 null（未关联）', () => {
    const current = makeStoryboard([]);
    const parsed = parsedFromShots([
      makeShot({ id: 'x', sceneRef: null, sceneTitle: '无人认领', sceneOrdinal: 1, shotNo: '1' }),
    ]);
    const result = applyStoryboardImport({
      current,
      screenplay,
      parsed,
      sceneChoices: { [parsed.drafts[0]!.sceneKey]: 'h2' },
      mode: 'append',
      availableImageRefs: [],
      newId: sequenceIds('sh'),
      nowMs: 5000,
    });
    expect(result.storyboard.shots[0]!.sceneRef).toBe('h2');
    expect(result.storyboard.shots[0]!.sceneTitle).toBe('公寓 日');

    const resultUnlinked = applyStoryboardImport({
      current,
      screenplay,
      parsed,
      sceneChoices: { [parsed.drafts[0]!.sceneKey]: null },
      mode: 'append',
      availableImageRefs: [],
      newId: sequenceIds('sh'),
      nowMs: 5000,
    });
    expect(resultUnlinked.storyboard.shots[0]!.sceneRef).toBeNull();
    expect(resultUnlinked.storyboard.shots[0]!.sceneTitle).toBe('无人认领');
  });

  it('每个镜头分配全新 id，且全部唯一', () => {
    const current = makeStoryboard([]);
    const parsed = parsedFromShots([
      makeShot({ id: 'x' }),
      makeShot({ id: 'y' }),
      makeShot({ id: 'z' }),
    ]);
    const result = applyStoryboardImport({
      current,
      screenplay,
      parsed,
      mode: 'append',
      availableImageRefs: [],
      newId: sequenceIds('sh'),
      nowMs: 5000,
    });
    const ids = result.storyboard.shots.map((s) => s.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((id) => id.startsWith('sh_'))).toBe(true);
  });

  it('图片存在：写入新资产文件名并生成 imageRequests；缺失：留空并告警', () => {
    const current = makeStoryboard([]);
    const parsed = parsedFromShots([
      makeShot({ id: 'x', image: 'sh_a.png' }),
      makeShot({ id: 'y', image: 'sh_b.webp' }),
    ]);
    const result = applyStoryboardImport({
      current,
      screenplay,
      parsed,
      mode: 'append',
      availableImageRefs: ['sh_a.png'],
      newId: sequenceIds('sh'),
      nowMs: 5000,
    });
    const [kept, missing] = result.storyboard.shots;
    expect(kept!.image).toBe('sh_1.png');
    expect(missing!.image).toBeNull();
    expect(result.imageRequests).toEqual([{ assetFileName: 'sh_1.png', sourceRef: 'sh_a.png' }]);
    expect(result.diagnostics.some((d) => d.code === 'IMPORT_IMAGE_MISSING')).toBe(true);
  });

  it('目标组已有镜号冲突时补号', () => {
    const current = makeStoryboard([makeShot({ id: 'old', sceneRef: 'h1', shotNo: '1' })]);
    const parsed = parsedFromShots([
      makeShot({ id: 'x', sceneRef: 'h1', sceneTitle: '便利店 夜', sceneOrdinal: 1, shotNo: '1' }),
      makeShot({ id: 'y', sceneRef: 'h1', sceneTitle: '便利店 夜', sceneOrdinal: 1, shotNo: '' }),
    ]);
    const result = applyStoryboardImport({
      current,
      screenplay,
      parsed,
      mode: 'append',
      availableImageRefs: [],
      newId: sequenceIds('sh'),
      nowMs: 5000,
    });
    const added = result.storyboard.shots.slice(1);
    expect(added.map((s) => s.shotNo)).toEqual(['2', '3']);
  });

  it('保留分镜元数据：id/scriptId/title，scriptTitle 取当前剧本标题，updatedAtMs 注入', () => {
    const current = makeStoryboard([], {
      id: 'sb_keep',
      scriptId: 'sp_keep',
      title: '旧分镜标题',
      scriptTitle: '旧剧本名',
    });
    const parsed = parsedFromShots([
      makeShot({ id: 'x', sceneRef: 'h1', sceneTitle: '便利店 夜', sceneOrdinal: 1 }),
    ]);
    const result = applyStoryboardImport({
      current,
      screenplay,
      parsed,
      mode: 'replace',
      availableImageRefs: [],
      newId: sequenceIds('sh'),
      nowMs: 5000,
    });
    expect(result.storyboard.id).toBe('sb_keep');
    expect(result.storyboard.scriptId).toBe('sp_keep');
    expect(result.storyboard.title).toBe('旧分镜标题');
    expect(result.storyboard.scriptTitle).toBe('新剧本名');
    expect(result.storyboard.updatedAtMs).toBe(5000);
    expect(result.storyboard.format).toBe('storyboard');
    expect(result.storyboard.version).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import { parseStoryboard, serializeStoryboard } from '@core/storyboard/format';
import { STORYBOARD_LIMITS, type ShotSize, type StoryboardShot } from '@core/storyboard/types';
import { makeShot, makeStoryboard } from './helpers';

function validShot(over: Partial<StoryboardShot> = {}): StoryboardShot {
  return makeShot({
    id: 'sh_9f01aa',
    sceneRef: 's01',
    sceneTitle: 'INT. 便利店 - 夜',
    sceneOrdinal: 1,
    shotNo: '1',
    title: '开场全景',
    shotSize: 'full',
    cameraMove: 'push',
    durationSec: 4,
    description: '白炽灯嗡嗡作响。',
    image: 'sh_9f01aa.png',
    ...over,
  });
}

function validText(shots: readonly unknown[]): string {
  return JSON.stringify(
    {
      format: 'storyboard',
      version: 1,
      id: 'sb_ab12cd',
      scriptId: 'sp_01J9Z3K2Q7',
      scriptTitle: '夜班',
      title: '夜班 分镜',
      updatedAtMs: 1766966400000,
      shots,
    },
    null,
    2,
  );
}

describe('serializeStoryboard', () => {
  it('序列化结果确定：两次调用文本一致', () => {
    const storyboard = makeStoryboard([validShot()]);
    expect(serializeStoryboard(storyboard)).toBe(serializeStoryboard(storyboard));
  });

  it('以 LF、2 空格缩进与末尾换行输出', () => {
    const text = serializeStoryboard(makeStoryboard([validShot()]));
    expect(text.endsWith('\n')).toBe(true);
    expect(text.includes('\r')).toBe(false);
    expect(text.includes('  "format"')).toBe(true);
  });

  it('顶层与镜头键顺序固定', () => {
    const text = serializeStoryboard(makeStoryboard([validShot()]));
    const topOrder = [
      'format',
      'version',
      'id',
      'scriptId',
      'scriptTitle',
      'title',
      'updatedAtMs',
      'shots',
    ];
    let last = -1;
    for (const key of topOrder) {
      const at = text.indexOf(`"${key}"`);
      expect(at).toBeGreaterThan(last);
      last = at;
    }
    const shotOrder = [
      'id',
      'sceneRef',
      'sceneTitle',
      'sceneOrdinal',
      'shotNo',
      'title',
      'shotSize',
      'cameraMove',
      'durationSec',
      'description',
      'dialogue',
      'note',
      'image',
    ];
    last = text.lastIndexOf('"shots"');
    for (const key of shotOrder) {
      const at = text.indexOf(`"${key}"`, last);
      expect(at).toBeGreaterThan(last);
      last = at;
    }
  });
});

describe('parseStoryboard 往返', () => {
  it('空镜头列表往返一致', () => {
    const storyboard = makeStoryboard([]);
    const parsed = parseStoryboard(serializeStoryboard(storyboard));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.storyboard).toEqual(storyboard);
  });

  it('中文、引号、换行、emoji 往返不丢失', () => {
    const storyboard = makeStoryboard([
      validShot({
        description: '你好 "世界"\n🚀 🏙️ 便利店',
        dialogue: '台词「嘿嘿」',
        note: '备注 📝',
        title: '镜名 ①',
      }),
    ]);
    const text = serializeStoryboard(storyboard);
    const parsed = parseStoryboard(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.storyboard).toEqual(storyboard);
      expect(serializeStoryboard(parsed.storyboard)).toBe(text);
    }
  });

  it('多镜头往返顺序与字段一致', () => {
    const shots = [
      validShot({ id: 'sh_a1', shotNo: '1' }),
      validShot({ id: 'sh_a2', shotNo: '2', sceneRef: null, sceneTitle: '外场', sceneOrdinal: 0 }),
      validShot({ id: 'sh_a3', shotNo: '12A', image: null }),
    ];
    const parsed = parseStoryboard(validText(shots));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.storyboard.shots).toEqual(shots);
  });
});

describe('parseStoryboard 校验诊断', () => {
  it('非法 JSON 返回 SB_INVALID_JSON', () => {
    const result = parseStoryboard('{ not json');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics[0]?.code).toBe('SB_INVALID_JSON');
    }
  });

  it('顶层不是对象返回 SB_INVALID_FIELD', () => {
    const result = parseStoryboard('[1,2,3]');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics[0]?.code).toBe('SB_INVALID_FIELD');
  });

  it('format 不是 storyboard 返回 SB_INVALID_FIELD', () => {
    const result = parseStoryboard(validText([]).replace('"storyboard"', '"screenplay"'));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(
        result.diagnostics.some((d) => d.code === 'SB_INVALID_FIELD' && d.path === 'format'),
      ).toBe(true);
  });

  it('version 为其它正整数返回 SB_UNSUPPORTED_VERSION', () => {
    const result = parseStoryboard(validText([]).replace('"version": 1', '"version": 2'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics[0]?.code).toBe('SB_UNSUPPORTED_VERSION');
  });

  it('version 非整数返回 SB_INVALID_FIELD', () => {
    const result = parseStoryboard(validText([]).replace('"version": 1', '"version": "1"'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics[0]?.code).toBe('SB_INVALID_FIELD');
  });

  it('顶层未声明字段返回 SB_UNKNOWN_FIELD', () => {
    const record = {
      format: 'storyboard',
      version: 1,
      id: 'sb_ab12cd',
      scriptId: 'sp_01J9Z3K2Q7',
      scriptTitle: '夜班',
      title: '夜班 分镜',
      updatedAtMs: 1766966400000,
      shots: [],
      bogus: 1,
    };
    const result = parseStoryboard(JSON.stringify(record, null, 2));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.diagnostics.some((d) => d.code === 'SB_UNKNOWN_FIELD')).toBe(true);
  });

  it('镜头未声明字段返回 SB_UNKNOWN_FIELD（带路径）', () => {
    const text = validText([{ ...validShot(), bogus: 1 }]);
    const result = parseStoryboard(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(
        result.diagnostics.some(
          (d) => d.code === 'SB_UNKNOWN_FIELD' && d.path === 'shots[0].bogus',
        ),
      ).toBe(true);
    }
  });

  it('景别枚举未知返回 SB_INVALID_FIELD', () => {
    const text = validText([validShot({ shotSize: 'nonexistent' as ShotSize })]);
    const result = parseStoryboard(text);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.diagnostics.some((d) => d.path === 'shots[0].shotSize')).toBe(true);
  });

  it('时长超出范围返回 SB_INVALID_FIELD', () => {
    const text = validText([validShot({ durationSec: STORYBOARD_LIMITS.durationMaxSec + 1 })]);
    const result = parseStoryboard(text);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.diagnostics.some((d) => d.path === 'shots[0].durationSec')).toBe(true);
  });

  it('镜头 id 重复返回 SB_DUPLICATE_ID', () => {
    const text = validText([validShot({ id: 'sh_dup' }), validShot({ id: 'sh_dup', shotNo: '2' })]);
    const result = parseStoryboard(text);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics.some((d) => d.code === 'SB_DUPLICATE_ID')).toBe(true);
  });

  it('图片文件名非法返回 SB_INVALID_FIELD', () => {
    const text = validText([validShot({ image: '../secret.png' })]);
    const result = parseStoryboard(text);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics.some((d) => d.path === 'shots[0].image')).toBe(true);
  });

  it('镜头数超过上限返回 SB_TOO_MANY_SHOTS', () => {
    const many = Array.from({ length: STORYBOARD_LIMITS.maxShots + 1 }, (_, i) =>
      validShot({ id: `sh_${i}` }),
    );
    const result = parseStoryboard(validText(many));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.diagnostics.some((d) => d.code === 'SB_TOO_MANY_SHOTS')).toBe(true);
  });

  it('一次性收集全部错误，不在第一处停止', () => {
    const text = validText([
      validShot({ shotSize: 'bad' as ShotSize, durationSec: 99999, image: 'noext' }),
    ]);
    const result = parseStoryboard(text);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics.length).toBeGreaterThanOrEqual(3);
  });
});

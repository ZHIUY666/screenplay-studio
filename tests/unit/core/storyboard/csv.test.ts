import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCsvTemplate, parseStoryboardCsv, serializeStoryboardCsv } from '@core/storyboard/csv';
import { makeScreenplay, heading, makeShot, makeStoryboard } from './helpers';

const BOM = '\uFEFF';

describe('buildCsvTemplate', () => {
  it('输出 BOM + 表头 + CRLF，无示例行', () => {
    const text = buildCsvTemplate();
    expect(text.startsWith(BOM)).toBe(true);
    expect(text.endsWith('\r\n')).toBe(true);
    const lines = text.slice(BOM.length).split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片');
    expect(lines[1]).toBe('');
  });
});

describe('serializeStoryboardCsv', () => {
  it('按视图顺序输出，未关联场次序号留空、标题取快照', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    const storyboard = makeStoryboard([
      makeShot({
        id: 'a',
        sceneRef: 'h1',
        sceneTitle: '场一',
        sceneOrdinal: 1,
        shotNo: '1',
        title: '开场',
        durationSec: 4,
        description: '画面',
      }),
      makeShot({
        id: 'u',
        sceneRef: null,
        sceneTitle: '外场',
        sceneOrdinal: 0,
        shotNo: '2',
        title: '过场',
      }),
    ]);
    const text = serializeStoryboardCsv(screenplay, storyboard);
    const lines = text.slice(BOM.length).trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]!.split(',')).toEqual([
      '1',
      '场一',
      '1',
      '开场',
      '',
      '',
      '4',
      '画面',
      '',
      '',
      '',
    ]);
    expect(lines[2]!.split(',')).toEqual(['', '外场', '2', '过场', '', '', '', '', '', '', '']);
  });

  it('景别 / 运镜输出中文标签，unspecified 输出空串', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', shotSize: 'full', cameraMove: 'push' }),
    ]);
    const text = serializeStoryboardCsv(screenplay, storyboard);
    expect(text).toContain(',全景,推,');
  });

  it('含逗号 / 引号 / 换行的字段按 RFC 4180 转义', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', description: '你好, "世界"\n第二行' }),
    ]);
    const text = serializeStoryboardCsv(screenplay, storyboard);
    expect(text).toContain('"你好, ""世界""\n第二行"');

    const parsed = parseStoryboardCsv(text);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.records[0]!.description).toBe('你好, "世界"\n第二行');
  });
});

describe('parseStoryboardCsv 编码与换行', () => {
  const header = '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片';
  const row = '1,场一,1,开场,全景,推,4,画面,,,';

  it('接受无 BOM、LF 换行', () => {
    const text = `${header}\n${row}\n`;
    const parsed = parseStoryboardCsv(text);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.records[0]!.shotNo).toBe('1');
  });

  it('接受 BOM 与 CRLF', () => {
    const text = `${BOM}${header}\r\n${row}\r\n`;
    const parsed = parseStoryboardCsv(text);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.records).toHaveLength(1);
  });

  it('空行跳过', () => {
    const text = `${header}\r\n\r\n${row}\r\n`;
    const parsed = parseStoryboardCsv(text);
    expect(parsed.records).toHaveLength(1);
  });
});

describe('parseStoryboardCsv 列映射', () => {
  it('列乱序时按表头名映射', () => {
    const lines = [
      '镜号,场次标题,场次序号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
      '9,场二,2,过场,中景,跟,6,描述,,',
    ];
    const parsed = parseStoryboardCsv(lines.join('\r\n'));
    expect(parsed.diagnostics).toEqual([]);
    const record = parsed.records[0]!;
    expect(record.shotNo).toBe('9');
    expect(record.sceneTitle).toBe('场二');
    expect(record.sceneOrdinal).toBe(2);
    expect(record.title).toBe('过场');
    expect(record.shotSize).toBe('medium');
    expect(record.cameraMove).toBe('follow');
    expect(record.durationSec).toBe(6);
  });

  it('未知列产生 warning 并忽略', () => {
    const lines = [
      '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片,自定义列',
      '1,场一,1,开场,,,,,,,sh_a.png,x',
    ];
    const parsed = parseStoryboardCsv(lines.join('\r\n'));
    expect(parsed.records).toHaveLength(1);
    expect(
      parsed.diagnostics.some((d) => d.code === 'CSV_UNKNOWN_COLUMN' && d.severity === 'warning'),
    ).toBe(true);
  });

  it('缺少必需列返回 CSV_MISSING_COLUMN', () => {
    const parsed = parseStoryboardCsv('镜号,镜名,景别\n1,开场,全景');
    expect(parsed.diagnostics.some((d) => d.code === 'CSV_MISSING_COLUMN')).toBe(true);
    expect(parsed.records).toHaveLength(0);
  });

  it('重复列返回 CSV_DUPLICATE_COLUMN', () => {
    const parsed = parseStoryboardCsv('场次标题,场次标题,镜号\n场一,场二,1');
    expect(parsed.diagnostics.some((d) => d.code === 'CSV_DUPLICATE_COLUMN')).toBe(true);
  });

  it('没有数据行返回 CSV_EMPTY', () => {
    const parsed = parseStoryboardCsv(
      '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片\r\n',
    );
    expect(parsed.diagnostics.some((d) => d.code === 'CSV_EMPTY')).toBe(true);
  });
});

describe('parseStoryboardCsv 行级校验', () => {
  it('中文枚举与英文代码均合法', () => {
    const lines = [
      '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
      '1,场一,1,甲,全景,推,4,,,',
      '1,场一,2,乙,full,push,4,,,',
    ];
    const parsed = parseStoryboardCsv(lines.join('\r\n'));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.records[0]!.shotSize).toBe('full');
    expect(parsed.records[1]!.cameraMove).toBe('push');
  });

  it('非法景别 / 运镜产生行错误（1 起行号）', () => {
    const lines = [
      '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
      '1,场一,1,甲,爆炸,推,4,,,',
      '1,场一,2,乙,全景,飞,4,,,',
    ];
    const parsed = parseStoryboardCsv(lines.join('\r\n'));
    const errors = parsed.diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toHaveLength(2);
    expect(errors[0]!.row).toBe(1);
    expect(errors[1]!.row).toBe(2);
  });

  it('非法时长产生行错误', () => {
    const lines = [
      '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
      '1,场一,1,甲,全景,推,abc,,,',
    ];
    const parsed = parseStoryboardCsv(lines.join('\r\n'));
    expect(parsed.diagnostics.some((d) => d.code === 'CSV_INVALID_VALUE' && d.row === 1)).toBe(
      true,
    );
  });

  it('非法图片文件名产生行错误', () => {
    const lines = [
      '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
      '1,场一,1,甲,全景,推,4,,,,../x.png',
    ];
    const parsed = parseStoryboardCsv(lines.join('\r\n'));
    expect(parsed.diagnostics.some((d) => d.code === 'CSV_INVALID_VALUE')).toBe(true);
  });

  it('合法图片文件名进入 imageRef', () => {
    const lines = [
      '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
      '1,场一,1,甲,全景,推,4,,,,sh_a.webp',
    ];
    const parsed = parseStoryboardCsv(lines.join('\r\n'));
    expect(parsed.records[0]!.imageRef).toBe('sh_a.webp');
  });
});

describe('CSV 模板文件', () => {
  it('examples/分镜导入模板.csv 带 BOM、表头正确且示例行可无诊断解析', () => {
    const templatePath = path.resolve(process.cwd(), 'examples', '分镜导入模板.csv');
    const text = readFileSync(templatePath, 'utf8');
    expect(text.startsWith(BOM)).toBe(true);
    expect(text.slice(BOM.length).startsWith('场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片\r\n')).toBe(true);
    const parsed = parseStoryboardCsv(text);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.records.map((record) => record.title)).toEqual([
      '开场全景',
      '店员特写',
      '值班室空镜',
    ]);
    expect(parsed.records.map((record) => record.sceneOrdinal)).toEqual([1, 1, 2]);
    expect(parsed.records[0]!.shotSize).toBe('full');
    expect(parsed.records[0]!.cameraMove).toBe('push');
  });
});

describe('CSV 往返', () => {
  it('导出后再解析，字段保持一致', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    const storyboard = makeStoryboard([
      makeShot({
        id: 'a',
        sceneRef: 'h1',
        sceneTitle: '场一',
        sceneOrdinal: 1,
        shotNo: '12A',
        title: '开场',
        shotSize: 'mediumCloseUp',
        cameraMove: 'orbit',
        durationSec: 3.5,
        description: '夜晚便利店',
        dialogue: '台词',
        note: '备注',
        image: 'sh_a.png',
      }),
    ]);
    const text = serializeStoryboardCsv(screenplay, storyboard);
    const parsed = parseStoryboardCsv(text);
    expect(parsed.diagnostics).toEqual([]);
    const record = parsed.records[0]!;
    expect(record.sceneOrdinal).toBe(1);
    expect(record.sceneTitle).toBe('场一');
    expect(record.shotNo).toBe('12A');
    expect(record.title).toBe('开场');
    expect(record.shotSize).toBe('mediumCloseUp');
    expect(record.cameraMove).toBe('orbit');
    expect(record.durationSec).toBe(3.5);
    expect(record.description).toBe('夜晚便利店');
    expect(record.dialogue).toBe('台词');
    expect(record.note).toBe('备注');
    expect(record.imageRef).toBe('sh_a.png');
  });
});

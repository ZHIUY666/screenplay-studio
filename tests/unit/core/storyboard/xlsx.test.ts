import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { parseStoryboardCsv, serializeStoryboardCsv } from '@core/storyboard/csv';
import { parseStoryboardXlsx, serializeStoryboardXlsx } from '@core/storyboard/xlsx';
import { makeScreenplay, heading, makeShot, makeStoryboard } from './helpers';

function buildStoryboard() {
  const screenplay = makeScreenplay([heading('h1', '场一'), heading('h2', '场二')]);
  const storyboard = makeStoryboard([
    makeShot({
      id: 'a',
      sceneRef: 'h1',
      sceneTitle: '场一',
      sceneOrdinal: 1,
      shotNo: '1',
      title: '开场,镜名',
      shotSize: 'closeUp',
      cameraMove: 'push',
      durationSec: 4,
      description: '画面 <&> 带引号 "x"',
      dialogue: '台词',
      note: '备注',
      image: 'sh_a.png',
    }),
    makeShot({ id: 'u', sceneRef: null, sceneTitle: '外场', shotNo: '2', title: '过场' }),
  ]);
  return { screenplay, storyboard };
}

describe('serializeStoryboardXlsx / parseStoryboardXlsx 往返', () => {
  it('序列化后解析回的 CSV 与 CSV 导出同序同值', () => {
    const { screenplay, storyboard } = buildStoryboard();
    const bytes = serializeStoryboardXlsx(screenplay, storyboard);
    expect(bytes.length).toBeGreaterThan(0);
    const parsed = parseStoryboardXlsx(bytes);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.csvText).toBe(serializeStoryboardCsv(screenplay, storyboard));
  });

  it('文本中的逗号 / 引号 / XML 特殊字符正确转义与还原', () => {
    const { screenplay, storyboard } = buildStoryboard();
    const parsed = parseStoryboardXlsx(serializeStoryboardXlsx(screenplay, storyboard));
    const csv = parseStoryboardCsv(parsed.csvText);
    expect(csv.diagnostics).toEqual([]);
    expect(csv.records[0]!.title).toBe('开场,镜名');
    expect(csv.records[0]!.description).toBe('画面 <&> 带引号 "x"');
  });
});

describe('parseStoryboardXlsx', () => {
  it('支持 sharedStrings、公式缓存值；无缓存公式视为空', () => {
    const sharedStrings =
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<si><t>近景</t></si><si><t>带,逗号与"引号"</t></si></sst>';
    const sheet =
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="2">' +
      '<c r="A2" t="s"><v>0</v></c>' +
      '<c r="B2" t="s"><v>1</v></c>' +
      '<c r="G2"><f>1+2</f><v>6</v></c>' +
      '<c r="H2"><f>9</f></c>' +
      '</row></sheetData></worksheet>';
    const bytes = zipSync({
      'xl/sharedStrings.xml': strToU8(sharedStrings),
      'xl/worksheets/sheet1.xml': strToU8(sheet),
    });

    const parsed = parseStoryboardXlsx(bytes);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.csvText).toContain('"带,逗号与""引号"""');
    expect(parsed.csvText).toContain(',6,');
    // 无缓存公式的 H 列（画面描述）应为空字段。
    const lines = parsed.csvText
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split('\r\n');
    expect(lines[1]).toBe('近景,"带,逗号与""引号""",,,,,6,,,,');
  });

  it('非法字节返回 XLSX_PARSE_FAILED 诊断且 csvText 为空', () => {
    const parsed = parseStoryboardXlsx(new Uint8Array([1, 2, 3, 4]));
    expect(parsed.csvText).toBe('');
    expect(parsed.diagnostics).toHaveLength(1);
    expect(parsed.diagnostics[0]!.code).toBe('XLSX_PARSE_FAILED');
    expect(parsed.diagnostics[0]!.row).toBeNull();
  });

  it('缺少工作表返回解析失败诊断', () => {
    const bytes = zipSync({ 'xl/workbook.xml': strToU8('<workbook/>') });
    const parsed = parseStoryboardXlsx(bytes);
    expect(parsed.csvText).toBe('');
    expect(parsed.diagnostics[0]!.code).toBe('XLSX_PARSE_FAILED');
  });
});

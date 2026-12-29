import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Screenplay } from '@core/model/screenplay';
import { STORYBOARD_CSV_HEADERS, storyboardExportRows } from './csv';
import type { Storyboard, StoryboardImportDiagnostic } from './types';

/** 时长列在 11 列中的下标（与 CSV 表头一致）。 */
const DURATION_COLUMN = 6;

const BOM = '\uFEFF';
const CRLF = '\r\n';

/** OOXML 解析失败诊断码（文件级，无行号）。 */
const XLSX_PARSE_FAILED = 'XLSX_PARSE_FAILED' as const;

/** XML 文本转义：`& < >`。 */
function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** 列下标（0 起）转列字母：0 → A，10 → K。 */
function columnLetter(index: number): string {
  return String.fromCharCode(65 + index);
}

/** 内联字符串单元格 XML；空值输出自闭合单元格。 */
function inlineCellXml(ref: string, value: string): string {
  if (value === '') return `<c r="${ref}"/>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXmlText(value)}</t></is></c>`;
}

/** 数值单元格 XML。 */
function numberCellXml(ref: string, numeric: string): string {
  return `<c r="${ref}"><v>${escapeXmlText(numeric)}</v></c>`;
}

/** 构造工作表 XML：表头固定为 `STORYBOARD_CSV_HEADERS`，行顺序与 CSV 导出一致。 */
function buildWorksheetXml(rows: readonly (readonly string[])[]): string {
  const rowXmls: string[] = [];
  rowXmls.push(
    `<row r="1">${STORYBOARD_CSV_HEADERS.map((header, column) =>
      inlineCellXml(`${columnLetter(column)}1`, header),
    ).join('')}</row>`,
  );
  rows.forEach((row, rowIndex) => {
    const rowNo = rowIndex + 2;
    const cells = row.map((value, column) => {
      const ref = `${columnLetter(column)}${rowNo}`;
      if (column === DURATION_COLUMN && value !== '') return numberCellXml(ref, value);
      return inlineCellXml(ref, value);
    });
    rowXmls.push(`<row r="${rowNo}">${cells.join('')}</row>`);
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXmls.join('')}</sheetData></worksheet>`;
}

const CONTENT_TYPES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '</Types>';

const PACKAGE_RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '</Relationships>';

const WORKBOOK_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
  '<sheets><sheet name="分镜" sheetId="1" r:id="rId1"/></sheets>' +
  '</workbook>';

const WORKBOOK_RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
  '</Relationships>';

/**
 * 把当前分镜序列化为最小合法 OOXML `.xlsx` 字节流（仅 `[Content_Types].xml`、
 * `_rels/.rels`、`xl/workbook.xml`、`xl/_rels/workbook.xml.rels`、`xl/worksheets/sheet1.xml`，
 * 使用 inlineStr，不含样式 / 列宽）。工作表名「分镜」；表头与 CSV 完全一致，行顺序同 CSV 导出。
 *
 * @param screenplay 当前剧本。
 * @param storyboard 当前分镜。
 * @returns xlsx 二进制字节流。
 */
export function serializeStoryboardXlsx(
  screenplay: Screenplay,
  storyboard: Storyboard,
): Uint8Array {
  const worksheet = buildWorksheetXml(storyboardExportRows(screenplay, storyboard));
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(CONTENT_TYPES_XML),
    '_rels/.rels': strToU8(PACKAGE_RELS_XML),
    'xl/workbook.xml': strToU8(WORKBOOK_XML),
    'xl/_rels/workbook.xml.rels': strToU8(WORKBOOK_RELS_XML),
    'xl/worksheets/sheet1.xml': strToU8(worksheet),
  };
  return zipSync(files);
}

/** XML 实体解码：命名字体 + 数字实体；`&amp;` 最后解码。 */
function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/gu, (_match, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);/gu, (_match, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

/** 从标签属性串中读取指定属性值。 */
function readAttr(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}="([^"]*)"`, 'u').exec(tag);
  return match?.[1];
}

/** 解析单元格引用 `A1` → 列下标（0 起）；无法解析返回 -1。 */
function columnFromRef(ref: string | undefined): number {
  if (ref === undefined) return -1;
  const match = /^[A-Z]+/u.exec(ref);
  if (match === null) return -1;
  let column = 0;
  for (const ch of match[0]) column = column * 26 + (ch.charCodeAt(0) - 64);
  return column - 1;
}

/** 解析 workbook.xml.rels：关系 Id → 目标部件路径（相对 `xl/` 解析）。 */
function parseWorkbookRels(xml: string): ReadonlyMap<string, string> {
  const targets = new Map<string, string>();
  const relRe = /<Relationship\b[^>]*>/gu;
  let match: RegExpExecArray | null;
  while ((match = relRe.exec(xml)) !== null) {
    const id = readAttr(match[0]!, 'Id');
    const target = readAttr(match[0]!, 'Target');
    if (id !== undefined && target !== undefined) {
      targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    }
  }
  return targets;
}

/** 定位第一个工作表部件路径：workbook + rels 解析失败时回退 `xl/worksheets/sheet1.xml`。 */
function resolveWorksheetPath(zip: Readonly<Record<string, Uint8Array>>): string | null {
  const workbookEntry = zip['xl/workbook.xml'];
  if (workbookEntry === undefined) return 'xl/worksheets/sheet1.xml';
  const workbookXml = strFromU8(workbookEntry);
  const sheetTag = /<sheet\b[^>]*\/?>/u.exec(workbookXml);
  if (sheetTag === null) return 'xl/worksheets/sheet1.xml';
  const relId = readAttr(sheetTag[0]!, 'r:id');

  const relsEntry = zip['xl/_rels/workbook.xml.rels'];
  if (relId === undefined || relsEntry === undefined) return 'xl/worksheets/sheet1.xml';
  const rels = parseWorkbookRels(strFromU8(relsEntry));
  const target = rels.get(relId);
  return target ?? 'xl/worksheets/sheet1.xml';
}

/** 解析 sharedStrings.xml：返回共享字符串数组；无该部件返回空数组。 */
function parseSharedStrings(zip: Readonly<Record<string, Uint8Array>>): readonly string[] {
  const entry = zip['xl/sharedStrings.xml'];
  if (entry === undefined) return [];
  const xml = strFromU8(entry);
  const strings: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gu;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRe.exec(xml)) !== null) {
    const parts: string[] = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gu;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRe.exec(siMatch[1]!)) !== null) parts.push(tMatch[1]!);
    strings.push(decodeXmlEntities(parts.join('')));
  }
  return strings;
}

interface ParsedCell {
  readonly column: number;
  readonly value: string;
}

/** 提取单元格文本：sharedStrings / inlineStr / 数值 / 公式缓存值；空单元格与无缓存公式视为空。 */
function parseCells(body: string, attrs: string, shared: readonly string[]): ParsedCell | null {
  const column = columnFromRef(readAttr(attrs, 'r'));
  if (column < 0) return null;
  const cellType = readAttr(attrs, 't');

  const valueMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/u.exec(body);
  if (cellType === 's') {
    if (valueMatch === null) return { column, value: '' };
    const index = Number.parseInt(valueMatch[1]!, 10);
    return { column, value: shared[index] ?? '' };
  }
  if (cellType === 'inlineStr') {
    const parts: string[] = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gu;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRe.exec(body)) !== null) parts.push(tMatch[1]!);
    return { column, value: decodeXmlEntities(parts.join('')) };
  }
  if (valueMatch !== null) return { column, value: decodeXmlEntities(valueMatch[1]!.trim()) };
  return { column, value: '' };
}

/** 解析工作表 XML 为按列对齐的二维字符串数组（列 A..K，缺失列补空串）。 */
function parseSheetRows(xml: string, shared: readonly string[]): readonly (readonly string[])[] {
  const rows: string[][] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gu;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(xml)) !== null) {
    const cells: ParsedCell[] = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gu;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(rowMatch[1]!)) !== null) {
      const cell = parseCells(cellMatch[2] ?? '', cellMatch[1]!, shared);
      if (cell !== null) cells.push(cell);
    }
    if (cells.length === 0) continue;
    const maxColumn = Math.max(...cells.map((cell) => cell.column));
    const row: string[] = new Array(maxColumn + 1).fill('');
    for (const cell of cells) row[cell.column] = cell.value;
    rows.push(row);
  }
  return rows;
}

/** RFC 4180 字段转义：含逗号 / 引号 / 换行时加双引号包裹，内部 `"` 写作 `""`。 */
function escapeCsvField(value: string): string {
  if (/[",\r\n]/u.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** xlsx 解析结果：转换后的 CSV 文本（供 `parseStoryboardCsv` 复用）与诊断。 */
export interface XlsxParseResult {
  readonly csvText: string;
  readonly diagnostics: readonly StoryboardImportDiagnostic[];
}

function parseFailure(message: string): XlsxParseResult {
  return {
    csvText: '',
    diagnostics: [{ severity: 'error', code: XLSX_PARSE_FAILED, row: null, message }],
  };
}

/**
 * 解析 `.xlsx` 字节流为等价 CSV 文本：只读第一个工作表，支持 sharedStrings、inlineStr、
 * 数值单元格、空单元格与公式缓存值（无缓存视为空）；按单元格引用解析列 A..K。
 * 解压失败 / 无工作表 / 无数据行返回 `XLSX_PARSE_FAILED` 诊断且 `csvText` 为 `''`；
 * 成功时诊断为空数组。2MB 上限由调用方在读取前检查，本函数不做大小校验。
 *
 * @param bytes xlsx 二进制字节流。
 * @returns CSV 文本与诊断。
 */
export function parseStoryboardXlsx(bytes: Uint8Array): XlsxParseResult {
  let zip: Readonly<Record<string, Uint8Array>>;
  try {
    zip = unzipSync(bytes);
  } catch {
    return parseFailure('无法解压 xlsx 文件');
  }

  const worksheetPath = resolveWorksheetPath(zip);
  const worksheetEntry = worksheetPath === null ? undefined : zip[worksheetPath];
  if (worksheetEntry === undefined) return parseFailure('xlsx 文件缺少工作表');

  const shared = parseSharedStrings(zip);
  const rows = parseSheetRows(strFromU8(worksheetEntry), shared);
  if (rows.length === 0) return parseFailure('xlsx 文件没有数据行');

  // 首行与 CSV 表头一致时按表头跳过（与 `parseStoryboardCsv` 的行约定对齐）。
  const firstRow = rows[0]!;
  const hasHeader = STORYBOARD_CSV_HEADERS.every(
    (header, column) => (firstRow[column] ?? '') === header,
  );
  const dataRows = hasHeader ? rows.slice(1) : rows;

  const lines: string[] = [
    STORYBOARD_CSV_HEADERS.map((header) => escapeCsvField(header)).join(','),
  ];
  for (const row of dataRows) {
    const fields = STORYBOARD_CSV_HEADERS.map((_, column) => row[column] ?? '');
    lines.push(fields.map((field) => escapeCsvField(field)).join(','));
  }
  return { csvText: `${BOM}${lines.join(CRLF)}${CRLF}`, diagnostics: [] };
}

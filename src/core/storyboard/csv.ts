import type { Screenplay } from '@core/model/screenplay';
import { buildStoryboardView } from './scene-link';
import {
  CAMERA_MOVE_LABELS,
  CAMERA_MOVES,
  SHOT_SIZE_LABELS,
  SHOT_SIZES,
  STORYBOARD_LIMITS,
  isStoryboardAssetFileName,
  type CameraMove,
  type ShotSize,
  type Storyboard,
  type StoryboardImportDiagnostic,
} from './types';

/** CSV 官方表头（11 列，顺序固定；解析时允许列乱序、按表头名映射）。 */
export const STORYBOARD_CSV_HEADERS = [
  '场次序号',
  '场次标题',
  '镜号',
  '镜名',
  '景别',
  '运镜',
  '时长',
  '画面描述',
  '台词',
  '备注',
  '图片',
] as const;

/** 原生 CSV 解析后的规范化镜头记录。 */
export interface CsvShotRecord {
  /** CSV 数据行号（1 起）。 */
  readonly row: number;
  readonly sceneOrdinal: number;
  readonly sceneTitle: string;
  readonly shotNo: string;
  readonly title: string;
  readonly shotSize: ShotSize;
  readonly cameraMove: CameraMove;
  readonly durationSec: number;
  readonly description: string;
  readonly dialogue: string;
  readonly note: string;
  readonly imageRef: string | null;
}

/** CSV 解析结果：规范化记录 + 一次性收集的全部诊断。 */
export interface CsvParseResult {
  readonly records: readonly CsvShotRecord[];
  readonly diagnostics: readonly StoryboardImportDiagnostic[];
}

const BOM = '\uFEFF';
const CRLF = '\r\n';

/** 景别中文名 → 英文代码映射（CSV 双向解析唯一真相源）。 */
const SIZE_LABEL_TO_CODE: Readonly<Record<string, ShotSize>> = Object.fromEntries(
  SHOT_SIZES.map((code) => [SHOT_SIZE_LABELS[code], code]),
);
/** 运镜中文名 → 英文代码映射。 */
const MOVE_LABEL_TO_CODE: Readonly<Record<string, CameraMove>> = Object.fromEntries(
  CAMERA_MOVES.map((code) => [CAMERA_MOVE_LABELS[code], code]),
);

/** RFC 4180 字段转义：含逗号 / 引号 / 换行时加双引号包裹，内部 `"` 写作 `""`。 */
function escapeCsvField(value: string): string {
  if (/[",\r\n]/u.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** 把 CSV 文本拆成行与字段（接受 BOM、CRLF / LF、引号内换行与转义引号）。 */
function parseCsvRows(text: string): readonly string[][] {
  const body = text.startsWith(BOM) ? text.slice(BOM.length) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  const pushField = (): void => {
    row.push(field);
    field = '';
  };
  const pushRow = (): void => {
    pushField();
    rows.push(row);
    row = [];
  };

  while (i < body.length) {
    const ch = body[i];
    if (inQuotes) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      pushField();
      i += 1;
      continue;
    }
    if (ch === '\n') {
      pushRow();
      i += 1;
      continue;
    }
    if (ch === '\r') {
      if (body[i + 1] === '\n') i += 1;
      pushRow();
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (field !== '' || row.length > 0) pushRow();
  return rows;
}

/** 判断一行是否为空行（全部字段去空白后为空）。 */
function isEmptyRow(row: readonly string[]): boolean {
  return row.every((field) => field.trim() === '');
}

/** 解析景别：空 / 未指定 → unspecified；中文名或英文代码合法；其余返回 null。 */
function resolveShotSize(raw: string): ShotSize | null {
  const value = raw.trim();
  if (value === '' || value === '未指定' || value === 'unspecified') return 'unspecified';
  if ((SHOT_SIZES as readonly string[]).includes(value)) return value as ShotSize;
  return SIZE_LABEL_TO_CODE[value] ?? null;
}

/** 解析运镜：空 → unspecified；中文名或英文代码合法；其余返回 null。 */
function resolveCameraMove(raw: string): CameraMove | null {
  const value = raw.trim();
  if (value === '' || value === '未指定' || value === 'unspecified') return 'unspecified';
  if ((CAMERA_MOVES as readonly string[]).includes(value)) return value as CameraMove;
  return MOVE_LABEL_TO_CODE[value] ?? null;
}

/**
 * 解析 CSV 导入文本。一次性收集全部表头与行级诊断，不在第一处停止；
 * 行号从 1 起（仅统计数据行，空行跳过）。
 *
 * @param text CSV 原文（可带 / 不带 BOM，CRLF / LF 均可）。
 * @returns 规范化记录与诊断；错误在 `diagnostics` 中以 severity `error` 标出。
 */
export function parseStoryboardCsv(text: string): CsvParseResult {
  const rows = parseCsvRows(text).filter((row) => !isEmptyRow(row));
  const diagnostics: StoryboardImportDiagnostic[] = [];

  if (rows.length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'CSV_EMPTY',
      row: null,
      message: 'CSV 文件没有数据内容',
    });
    return { records: [], diagnostics };
  }

  const headerRow = rows[0]!;
  const columnIndex = new Map<string, number>();
  const seenHeaders = new Set<string>();
  let headerError = false;
  headerRow.forEach((rawHeader, index) => {
    const header = rawHeader.trim();
    if (header === '') return;
    if (seenHeaders.has(header)) {
      diagnostics.push({
        severity: 'error',
        code: 'CSV_DUPLICATE_COLUMN',
        row: null,
        message: '重复的表头列',
      });
      headerError = true;
      return;
    }
    seenHeaders.add(header);
    columnIndex.set(header, index);
  });

  for (const required of STORYBOARD_CSV_HEADERS) {
    if (!columnIndex.has(required)) {
      diagnostics.push({
        severity: 'error',
        code: 'CSV_MISSING_COLUMN',
        row: null,
        message: '缺少必需的表头列',
      });
      headerError = true;
    }
  }
  for (const header of seenHeaders) {
    if (!(STORYBOARD_CSV_HEADERS as readonly string[]).includes(header)) {
      diagnostics.push({
        severity: 'warning',
        code: 'CSV_UNKNOWN_COLUMN',
        row: null,
        message: '未知表头列已忽略',
      });
    }
  }

  if (headerError) return { records: [], diagnostics };

  const dataRows = rows.slice(1);
  if (dataRows.length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'CSV_EMPTY',
      row: null,
      message: 'CSV 文件没有数据内容',
    });
    return { records: [], diagnostics };
  }

  const get = (row: readonly string[], header: string): string => {
    const index = columnIndex.get(header);
    if (index === undefined) return '';
    return row[index] ?? '';
  };

  const records: CsvShotRecord[] = [];
  dataRows.forEach((row, dataIndex) => {
    const rowNumber = dataIndex + 1;
    const rowErrors: StoryboardImportDiagnostic[] = [];
    const fail = (code: string, message: string): void => {
      rowErrors.push({ severity: 'error', code, row: rowNumber, message });
    };

    const ordinalRaw = get(row, '场次序号').trim();
    let sceneOrdinal = 0;
    if (ordinalRaw !== '') {
      const parsedOrdinal = Number.parseInt(ordinalRaw, 10);
      if (!Number.isInteger(parsedOrdinal) || parsedOrdinal < 1) {
        fail('CSV_INVALID_VALUE', '场次序号必须为正整数或留空');
      } else {
        sceneOrdinal = parsedOrdinal;
      }
    }

    const shotNo = get(row, '镜号').trim();
    if (shotNo.length > STORYBOARD_LIMITS.shotNoMax) fail('CSV_INVALID_VALUE', '镜号超出长度上限');

    const title = get(row, '镜名').trim();
    if (title.length > STORYBOARD_LIMITS.shotTitleMax)
      fail('CSV_INVALID_VALUE', '镜名超出长度上限');

    const shotSize = resolveShotSize(get(row, '景别'));
    if (shotSize === null) fail('CSV_INVALID_VALUE', '景别取值未知');

    const cameraMove = resolveCameraMove(get(row, '运镜'));
    if (cameraMove === null) fail('CSV_INVALID_VALUE', '运镜取值未知');

    const durationRaw = get(row, '时长').trim();
    let durationSec = 0;
    if (durationRaw !== '') {
      const parsedDuration = Number(durationRaw);
      if (
        !Number.isFinite(parsedDuration) ||
        parsedDuration < 0 ||
        parsedDuration > STORYBOARD_LIMITS.durationMaxSec
      ) {
        fail('CSV_INVALID_VALUE', '时长必须为 0..3600 的有限数字');
      } else {
        durationSec = parsedDuration;
      }
    }

    const description = get(row, '画面描述');
    const dialogue = get(row, '台词');
    const note = get(row, '备注');
    if (description.length > STORYBOARD_LIMITS.textFieldMax)
      fail('CSV_INVALID_VALUE', '画面描述超出长度上限');
    if (dialogue.length > STORYBOARD_LIMITS.textFieldMax)
      fail('CSV_INVALID_VALUE', '台词超出长度上限');
    if (note.length > STORYBOARD_LIMITS.textFieldMax) fail('CSV_INVALID_VALUE', '备注超出长度上限');

    const imageRaw = get(row, '图片').trim();
    let imageRef: string | null = null;
    if (imageRaw !== '') {
      if (!isStoryboardAssetFileName(imageRaw)) fail('CSV_INVALID_VALUE', '图片文件名不合法');
      else imageRef = imageRaw;
    }

    if (rowErrors.length > 0) {
      diagnostics.push(...rowErrors);
      return;
    }

    records.push({
      row: rowNumber,
      sceneOrdinal,
      sceneTitle: get(row, '场次标题').trim(),
      shotNo,
      title,
      shotSize: shotSize ?? 'unspecified',
      cameraMove: cameraMove ?? 'unspecified',
      durationSec,
      description,
      dialogue,
      note,
      imageRef,
    });
  });

  return { records, diagnostics };
}

/** 把时长格式化为 CSV 字段：0 输出空串，其余输出数字原样。 */
function formatDuration(durationSec: number): string {
  return durationSec > 0 ? String(durationSec) : '';
}

/**
 * 构造导出行（CSV / XLSX 共用，避免两套行逻辑漂移）：按视图分组顺序，每行 11 列原始字段，
 * 未做 CSV 转义；景别 / 运镜输出中文标签，时长为 0 留空。
 *
 * @param screenplay 当前剧本。
 * @param storyboard 当前分镜。
 * @returns 11 列字段数组（顺序与 `STORYBOARD_CSV_HEADERS` 一致）。
 */
export function storyboardExportRows(
  screenplay: Screenplay,
  storyboard: Storyboard,
): readonly (readonly string[])[] {
  const view = buildStoryboardView(screenplay, storyboard);
  const rows: string[][] = [];
  for (const group of view.groups) {
    const ordinal = group.kind === 'scene' ? String(group.ordinal) : '';
    const heading = group.kind === 'scene' ? group.heading : '';
    for (const shot of group.shots) {
      const sceneTitle = group.kind === 'scene' ? heading : shot.sceneTitle;
      const sizeLabel = shot.shotSize === 'unspecified' ? '' : SHOT_SIZE_LABELS[shot.shotSize];
      const moveLabel =
        shot.cameraMove === 'unspecified' ? '' : CAMERA_MOVE_LABELS[shot.cameraMove];
      rows.push([
        ordinal,
        sceneTitle,
        shot.shotNo,
        shot.title,
        sizeLabel,
        moveLabel,
        formatDuration(shot.durationSec),
        shot.description,
        shot.dialogue,
        shot.note,
        shot.image ?? '',
      ]);
    }
  }
  return rows;
}

/**
 * 把当前分镜导出为 CSV 文本（UTF-8 带 BOM、CRLF、末尾换行）。
 * 按视图顺序输出全部镜头；未关联镜头场次序号留空、标题取快照；景别 / 运镜输出中文标签。
 *
 * @param screenplay 当前剧本。
 * @param storyboard 当前分镜。
 * @returns CSV 文本。
 */
export function serializeStoryboardCsv(screenplay: Screenplay, storyboard: Storyboard): string {
  const lines: string[] = [
    STORYBOARD_CSV_HEADERS.map((header) => escapeCsvField(header)).join(','),
  ];
  for (const fields of storyboardExportRows(screenplay, storyboard)) {
    lines.push(fields.map((field) => escapeCsvField(field)).join(','));
  }
  return `${BOM}${lines.join(CRLF)}${CRLF}`;
}

/**
 * 生成 CSV 导入模板：BOM + 表头 + CRLF（无示例行）。
 *
 * @returns 模板文本。
 */
export function buildCsvTemplate(): string {
  return `${BOM}${STORYBOARD_CSV_HEADERS.map((header) => escapeCsvField(header)).join(',')}${CRLF}`;
}

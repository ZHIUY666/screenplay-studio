import {
  CAMERA_MOVE_LABELS,
  CAMERA_MOVES,
  SHOT_SIZE_LABELS,
  SHOT_SIZES,
  STORYBOARD_LIMITS,
  type CameraMove,
  type ShotSize,
} from './types';
import type { ShotCandidate } from './breakdown';

/** 剪贴板单次粘贴允许的数据行上限。 */
const CLIPBOARD_MAX_ROWS = 200;

/** 可映射的列键（图片列仅识别、不落候选）。 */
type ClipboardColumnKey =
  | 'sceneTitle'
  | 'sceneOrdinal'
  | 'shotNo'
  | 'title'
  | 'shotSize'
  | 'cameraMove'
  | 'durationSec'
  | 'description'
  | 'dialogue'
  | 'note'
  | 'image';

/** CSV 表头列名 → 列键映射（与 CSV 导入表头同一名单）。 */
const HEADER_TO_COLUMN: Readonly<Record<string, ClipboardColumnKey>> = {
  场次标题: 'sceneTitle',
  场次序号: 'sceneOrdinal',
  镜号: 'shotNo',
  镜名: 'title',
  景别: 'shotSize',
  运镜: 'cameraMove',
  时长: 'durationSec',
  画面描述: 'description',
  台词: 'dialogue',
  备注: 'note',
  图片: 'image',
};

/** 无表头时的 11 列位置映射（与 CSV 表头顺序一致）。 */
const POSITIONAL_COLUMNS: readonly ClipboardColumnKey[] = [
  'sceneOrdinal',
  'sceneTitle',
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

const SIZE_LABEL_TO_CODE: Readonly<Record<string, ShotSize>> = Object.fromEntries(
  SHOT_SIZES.map((code) => [SHOT_SIZE_LABELS[code], code]),
);
const MOVE_LABEL_TO_CODE: Readonly<Record<string, CameraMove>> = Object.fromEntries(
  CAMERA_MOVES.map((code) => [CAMERA_MOVE_LABELS[code], code]),
);

/** 按分隔符拆一行字段；支持双引号包裹与字段内转义双引号（`""`）。 */
function splitFields(line: string, separator: string): string[] {
  const fields: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index];
    if (inQuotes) {
      if (ch === '"') {
        if (line[index + 1] === '"') {
          field += '"';
          index += 1;
          continue;
        }
        inQuotes = false;
        continue;
      }
      field += ch;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === separator) {
      fields.push(field);
      field = '';
      continue;
    }
    field += ch;
  }
  fields.push(field);
  return fields;
}

/** 按分隔符把多行文本拆成字段行；CRLF / LF / CR 均可，空行剔除。 */
function splitRows(text: string, separator: string): readonly string[][] {
  const lines = text.split(/\r\n|\r|\n/u);
  const rows: string[][] = [];
  for (const line of lines) {
    const fields = splitFields(line, separator);
    if (fields.every((field) => field.trim() === '')) continue;
    rows.push(fields);
  }
  return rows;
}

/** 解析景别：空 / 未指定 → unspecified；中文标签或英文代码合法；非法记诊断并回退 unspecified。 */
function resolveShotSize(raw: string, rowNo: number, diagnostics: string[]): ShotSize {
  const value = raw.trim();
  if (value === '' || value === '未指定' || value === 'unspecified') return 'unspecified';
  if ((SHOT_SIZES as readonly string[]).includes(value)) return value as ShotSize;
  const code = SIZE_LABEL_TO_CODE[value];
  if (code !== undefined) return code;
  diagnostics.push(`第 ${rowNo} 行：景别「${value}」未知，已回退为未指定`);
  return 'unspecified';
}

/** 解析运镜：空 / 未指定 → unspecified；中文标签或英文代码合法；非法记诊断并回退 unspecified。 */
function resolveCameraMove(raw: string, rowNo: number, diagnostics: string[]): CameraMove {
  const value = raw.trim();
  if (value === '' || value === '未指定' || value === 'unspecified') return 'unspecified';
  if ((CAMERA_MOVES as readonly string[]).includes(value)) return value as CameraMove;
  const code = MOVE_LABEL_TO_CODE[value];
  if (code !== undefined) return code;
  diagnostics.push(`第 ${rowNo} 行：运镜「${value}」未知，已回退为未指定`);
  return 'unspecified';
}

/**
 * 解析时长：空 → 默认 3 秒；非数字 → 3 秒并记诊断；负数 → 0 并记诊断；
 * 超过 3600 → 3600 并记诊断；合法有限数原样保留。
 */
function resolveDuration(raw: string, rowNo: number, diagnostics: string[]): number {
  const value = raw.trim();
  if (value === '') return 3;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    diagnostics.push(`第 ${rowNo} 行：时长不是有效数字，已按默认 3 秒处理`);
    return 3;
  }
  if (parsed < 0) {
    diagnostics.push(`第 ${rowNo} 行：时长为负数，已归 0 秒`);
    return 0;
  }
  if (parsed > STORYBOARD_LIMITS.durationMaxSec) {
    diagnostics.push(
      `第 ${rowNo} 行：时长超过上限，已截断为 ${STORYBOARD_LIMITS.durationMaxSec} 秒`,
    );
    return STORYBOARD_LIMITS.durationMaxSec;
  }
  return parsed;
}

/** 解析场次序号：数字，默认 0；非法记诊断并归 0。 */
function resolveOrdinal(raw: string, rowNo: number, diagnostics: string[]): number {
  const value = raw.trim();
  if (value === '') return 0;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < 0) {
    diagnostics.push(`第 ${rowNo} 行：场次序号不是合法整数，已按 0 处理`);
    return 0;
  }
  return parsed;
}

/** 取前 16 字作为空镜名兜底；空串返回空串。 */
function fallbackTitle(description: string): string {
  const trimmed = description.trim();
  if (trimmed === '') return '';
  return trimmed.length > 16 ? `${trimmed.slice(0, 16)}…` : trimmed;
}

/** 单行候选构造：字段按列键取值并做长度截断。 */
function buildCandidate(
  values: Readonly<Record<ClipboardColumnKey, string>>,
  rowNo: number,
  diagnostics: string[],
): ShotCandidate {
  const description = values.description.trim().slice(0, STORYBOARD_LIMITS.textFieldMax);
  const dialogue = values.dialogue.trim().slice(0, STORYBOARD_LIMITS.textFieldMax);
  const note = values.note.trim().slice(0, STORYBOARD_LIMITS.textFieldMax);
  const shotNo = values.shotNo.trim().slice(0, STORYBOARD_LIMITS.shotNoMax);
  let title = values.title.trim().slice(0, STORYBOARD_LIMITS.shotTitleMax);
  if (title === '') title = fallbackTitle(description).slice(0, STORYBOARD_LIMITS.shotTitleMax);
  return {
    sceneRef: null,
    sceneTitle: values.sceneTitle.trim(),
    sceneOrdinal: resolveOrdinal(values.sceneOrdinal, rowNo, diagnostics),
    shotNo,
    title,
    shotSize: resolveShotSize(values.shotSize, rowNo, diagnostics),
    cameraMove: resolveCameraMove(values.cameraMove, rowNo, diagnostics),
    durationSec: resolveDuration(values.durationSec, rowNo, diagnostics),
    description,
    dialogue,
    note,
  };
}

/** 剪贴板解析结果：候选镜头 + 诊断消息（纯文本说明，不含正文以外的敏感信息）。 */
export interface ClipboardShotParseResult {
  readonly candidates: readonly ShotCandidate[];
  readonly diagnostics: readonly string[];
}

/**
 * 解析剪贴板文本为拆镜候选。支持 TSV（含制表符）、逗号 CSV 与纯文本多行；
 * CRLF / LF / CR 均可，空行跳过，数据行上限 200（超出截断并记诊断）。
 *
 * 识别规则：
 * - 首行匹配 CSV 表头（至少含「画面描述」或「镜名」）→ 按列名映射；
 * - 无表头但每行恰好 11 列 → 按 11 列位置映射；
 * - 单列纯文本 → 每行作为一条画面描述候选；
 * - 其余无法识别的格式返回错误诊断且无候选。
 *
 * @param text 剪贴板原文。
 * @returns 候选镜头与诊断消息。
 */
export function parseClipboardShots(text: string): ClipboardShotParseResult {
  const diagnostics: string[] = [];
  if (text.trim() === '') {
    return { candidates: [], diagnostics: ['剪贴板内容为空'] };
  }

  const separator = text.includes('\t') ? '\t' : ',';
  const rows = splitRows(text, separator);
  if (rows.length === 0) return { candidates: [], diagnostics: ['剪贴板内容为空'] };

  const headerRow = rows[0]!;
  const headerMap = new Map<number, ClipboardColumnKey>();
  headerRow.forEach((rawHeader, index) => {
    const key = HEADER_TO_COLUMN[rawHeader.trim()];
    if (key !== undefined) headerMap.set(index, key);
  });
  const hasDescriptionColumn = [...headerMap.values()].includes('description');
  const hasTitleColumn = [...headerMap.values()].includes('title');

  const useHeader = headerMap.size > 0 && (hasDescriptionColumn || hasTitleColumn);
  const dataRows = useHeader ? rows.slice(1) : rows;

  let positional = false;
  if (!useHeader) {
    if (dataRows.every((row) => row.length === POSITIONAL_COLUMNS.length)) {
      positional = true;
    } else if (dataRows.every((row) => row.length === 1)) {
      // 单列纯文本模式，按描述行处理。
    } else {
      diagnostics.push('无法识别的剪贴板格式：既非表头映射，也不是 11 列数据或单列纯文本');
      return { candidates: [], diagnostics };
    }
  }

  const truncated = dataRows.length > CLIPBOARD_MAX_ROWS;
  const activeRows = truncated ? dataRows.slice(0, CLIPBOARD_MAX_ROWS) : dataRows;
  if (truncated) {
    diagnostics.push(`数据行超过 ${CLIPBOARD_MAX_ROWS} 行上限，已截断`);
  }

  const candidates: ShotCandidate[] = [];
  activeRows.forEach((row, rowIndex) => {
    const rowNo = rowIndex + 1;
    if (positional) {
      const values: Record<ClipboardColumnKey, string> = {
        sceneTitle: '',
        sceneOrdinal: '',
        shotNo: '',
        title: '',
        shotSize: '',
        cameraMove: '',
        durationSec: '',
        description: '',
        dialogue: '',
        note: '',
        image: '',
      };
      POSITIONAL_COLUMNS.forEach((key, columnIndex) => {
        values[key] = row[columnIndex] ?? '';
      });
      candidates.push(buildCandidate(values, rowNo, diagnostics));
      return;
    }

    if (row.length === 1 && !useHeader) {
      const description = row[0]!.trim();
      if (description === '') return;
      candidates.push({
        sceneRef: null,
        sceneTitle: '',
        sceneOrdinal: 0,
        shotNo: '',
        title: fallbackTitle(description),
        shotSize: 'unspecified',
        cameraMove: 'unspecified',
        durationSec: 3,
        description,
        dialogue: '',
        note: '',
      });
      return;
    }

    const values: Record<ClipboardColumnKey, string> = {
      sceneTitle: '',
      sceneOrdinal: '',
      shotNo: '',
      title: '',
      shotSize: '',
      cameraMove: '',
      durationSec: '',
      description: '',
      dialogue: '',
      note: '',
      image: '',
    };
    headerMap.forEach((key, index) => {
      values[key] = row[index] ?? '';
    });
    candidates.push(buildCandidate(values, rowNo, diagnostics));
  });

  if (candidates.length === 0 && diagnostics.length === 0) {
    diagnostics.push('剪贴板中没有可识别的镜头内容');
  }
  return { candidates, diagnostics };
}

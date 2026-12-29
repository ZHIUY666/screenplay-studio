import {
  CAMERA_MOVES,
  SHOT_SIZES,
  STORYBOARD_LIMITS,
  isSafeStoryboardId,
  isStoryboardAssetFileName,
  type CameraMove,
  type ShotSize,
  type Storyboard,
  type StoryboardShot,
} from './types';

/** 原生分镜解析诊断码（稳定契约，禁止改名）。 */
export type StoryboardDiagnosticCode =
  | 'SB_INVALID_JSON'
  | 'SB_UNSUPPORTED_VERSION'
  | 'SB_INVALID_FIELD'
  | 'SB_UNKNOWN_FIELD'
  | 'SB_DUPLICATE_ID'
  | 'SB_TOO_MANY_SHOTS';

/** 一条分镜解析诊断。`path` 形如 `shots[2].shotSize`；消息不含分镜正文。 */
export interface StoryboardDiagnostic {
  readonly code: StoryboardDiagnosticCode;
  readonly path: string;
  readonly message: string;
}

/** 解析结果：成功返回分镜，失败返回一次性收集的全部诊断。 */
export type ParseStoryboardResult =
  | { readonly ok: true; readonly storyboard: Storyboard }
  | { readonly ok: false; readonly diagnostics: readonly StoryboardDiagnostic[] };

/** 顶层声明字段（顺序即序列化键顺序，未声明字段报 SB_UNKNOWN_FIELD）。 */
const TOP_LEVEL_KEYS = [
  'format',
  'version',
  'id',
  'scriptId',
  'scriptTitle',
  'title',
  'updatedAtMs',
  'shots',
] as const;

/** 镜头声明字段（顺序即序列化键顺序，未声明字段报 SB_UNKNOWN_FIELD）。 */
const SHOT_KEYS = [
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
] as const;

/**
 * 把分镜确定性序列化为 UTF-8（无 BOM）JSON 文本：固定字段顺序、2 空格缩进、
 * LF、末尾换行。序列化前不静默修正非法值，调用方保证模型合法。
 *
 * @param storyboard 待序列化分镜。
 * @returns 确定性 JSON 文本。
 */
export function serializeStoryboard(storyboard: Storyboard): string {
  const serialized = {
    format: storyboard.format,
    version: storyboard.version,
    id: storyboard.id,
    scriptId: storyboard.scriptId,
    scriptTitle: storyboard.scriptTitle,
    title: storyboard.title,
    updatedAtMs: storyboard.updatedAtMs,
    shots: storyboard.shots.map((shot) => ({
      id: shot.id,
      sceneRef: shot.sceneRef,
      sceneTitle: shot.sceneTitle,
      sceneOrdinal: shot.sceneOrdinal,
      shotNo: shot.shotNo,
      title: shot.title,
      shotSize: shot.shotSize,
      cameraMove: shot.cameraMove,
      durationSec: shot.durationSec,
      description: shot.description,
      dialogue: shot.dialogue,
      note: shot.note,
      image: shot.image,
    })),
  };
  return `${JSON.stringify(serialized, null, 2)}\n`;
}

function isValidString(value: unknown): value is string {
  return typeof value === 'string';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 校验单个镜头，逐字段收集诊断；返回规范化后的镜头（仅在无诊断时使用）。 */
function validateShot(
  rawShot: unknown,
  index: number,
  diagnostics: StoryboardDiagnostic[],
  seenShotIds: Set<string>,
): StoryboardShot | null {
  const basePath = `shots[${index}]`;
  if (typeof rawShot !== 'object' || rawShot === null || Array.isArray(rawShot)) {
    diagnostics.push({ code: 'SB_INVALID_FIELD', path: basePath, message: '镜头必须是对象' });
    return null;
  }
  const record = rawShot as Record<string, unknown>;

  for (const key of Object.keys(record)) {
    if (!(SHOT_KEYS as readonly string[]).includes(key)) {
      diagnostics.push({
        code: 'SB_UNKNOWN_FIELD',
        path: `${basePath}.${key}`,
        message: '镜头包含未声明字段',
      });
    }
  }

  let shot: StoryboardShot = {
    id: '',
    sceneRef: null,
    sceneTitle: '',
    sceneOrdinal: 0,
    shotNo: '',
    title: '',
    shotSize: 'unspecified',
    cameraMove: 'unspecified',
    durationSec: 0,
    description: '',
    dialogue: '',
    note: '',
    image: null,
  };

  const report = (field: string, code: StoryboardDiagnosticCode, message: string): void => {
    diagnostics.push({ code, path: `${basePath}.${field}`, message });
  };

  const {
    id,
    sceneRef,
    sceneTitle,
    sceneOrdinal,
    shotNo,
    title,
    shotSize,
    cameraMove,
    durationSec,
    image,
  } = record;

  if (!isValidString(id) || !isSafeStoryboardId(id)) {
    report('id', 'SB_INVALID_FIELD', '镜头 id 为空或含非法字符');
  } else if (seenShotIds.has(id)) {
    report('id', 'SB_DUPLICATE_ID', '镜头 id 重复');
  } else {
    seenShotIds.add(id);
    shot = { ...shot, id };
  }

  if (sceneRef === null) {
    shot = { ...shot, sceneRef: null };
  } else if (!isValidString(sceneRef) || sceneRef.trim() === '' || sceneRef.length > 80) {
    report('sceneRef', 'SB_INVALID_FIELD', 'sceneRef 必须为 null 或非空字符串（≤80）');
  } else {
    shot = { ...shot, sceneRef };
  }

  if (!isValidString(sceneTitle)) {
    report('sceneTitle', 'SB_INVALID_FIELD', 'sceneTitle 必须为字符串');
  } else {
    shot = { ...shot, sceneTitle };
  }

  if (typeof sceneOrdinal !== 'number' || !Number.isInteger(sceneOrdinal) || sceneOrdinal < 0) {
    report('sceneOrdinal', 'SB_INVALID_FIELD', 'sceneOrdinal 必须为非负整数');
  } else {
    shot = { ...shot, sceneOrdinal };
  }

  if (!isValidString(shotNo) || shotNo.length > STORYBOARD_LIMITS.shotNoMax) {
    report('shotNo', 'SB_INVALID_FIELD', 'shotNo 必须为字符串且不超过镜号长度上限');
  } else {
    shot = { ...shot, shotNo };
  }

  if (!isValidString(title) || title.length > STORYBOARD_LIMITS.shotTitleMax) {
    report('title', 'SB_INVALID_FIELD', '镜名必须为字符串且不超过镜名长度上限');
  } else {
    shot = { ...shot, title };
  }

  if (!(SHOT_SIZES as readonly string[]).includes(String(shotSize))) {
    report('shotSize', 'SB_INVALID_FIELD', '景别枚举值未知');
  } else {
    shot = { ...shot, shotSize: shotSize as ShotSize };
  }

  if (!(CAMERA_MOVES as readonly string[]).includes(String(cameraMove))) {
    report('cameraMove', 'SB_INVALID_FIELD', '运镜枚举值未知');
  } else {
    shot = { ...shot, cameraMove: cameraMove as CameraMove };
  }

  if (
    !isFiniteNumber(durationSec) ||
    durationSec < 0 ||
    durationSec > STORYBOARD_LIMITS.durationMaxSec
  ) {
    report('durationSec', 'SB_INVALID_FIELD', '时长必须为 0..3600 的有限数字');
  } else {
    shot = { ...shot, durationSec };
  }

  for (const field of ['description', 'dialogue', 'note'] as const) {
    const value = record[field];
    if (!isValidString(value) || value.length > STORYBOARD_LIMITS.textFieldMax) {
      report(field, 'SB_INVALID_FIELD', '文本字段必须为字符串且不超过长度上限');
    } else {
      shot = { ...shot, [field]: value };
    }
  }

  if (image === null) {
    shot = { ...shot, image: null };
  } else if (!isValidString(image) || !isStoryboardAssetFileName(image)) {
    report('image', 'SB_INVALID_FIELD', '图片必须为 null 或合法资产文件名');
  } else {
    shot = { ...shot, image };
  }

  return shot;
}

/**
 * 解析原生 `.storyboard` 文本。严格校验：一次性收集全部错误，不在第一处停止；
 * 任何预期失败都返回诊断数组，不抛异常。
 *
 * @param text 分镜文件文本（UTF-8 原文）。
 * @returns 成功为 `{ ok: true, storyboard }`；失败为 `{ ok: false, diagnostics }`。
 */
export function parseStoryboard(text: string): ParseStoryboardResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      ok: false,
      diagnostics: [{ code: 'SB_INVALID_JSON', path: '', message: '分镜文件不是合法 JSON' }],
    };
  }

  const diagnostics: StoryboardDiagnostic[] = [];

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    diagnostics.push({ code: 'SB_INVALID_FIELD', path: '', message: '分镜文件顶层必须是对象' });
    return { ok: false, diagnostics };
  }
  const record = raw as Record<string, unknown>;

  for (const key of Object.keys(record)) {
    if (!(TOP_LEVEL_KEYS as readonly string[]).includes(key)) {
      diagnostics.push({ code: 'SB_UNKNOWN_FIELD', path: key, message: '包含未声明的顶层字段' });
    }
  }

  if (record.format !== 'storyboard') {
    diagnostics.push({
      code: 'SB_INVALID_FIELD',
      path: 'format',
      message: 'format 必须为 "storyboard"',
    });
  }

  const version = record.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 0) {
    diagnostics.push({
      code: 'SB_INVALID_FIELD',
      path: 'version',
      message: 'version 必须为非负整数',
    });
  } else if (version !== 1) {
    diagnostics.push({
      code: 'SB_UNSUPPORTED_VERSION',
      path: 'version',
      message: '当前版本不支持的分镜格式版本',
    });
  }

  if (!isValidString(record.id) || !isSafeStoryboardId(record.id)) {
    diagnostics.push({ code: 'SB_INVALID_FIELD', path: 'id', message: '分镜 id 为空或含非法字符' });
  }
  if (!isValidString(record.scriptId) || record.scriptId.trim() === '') {
    diagnostics.push({
      code: 'SB_INVALID_FIELD',
      path: 'scriptId',
      message: 'scriptId 必须为非空字符串',
    });
  }
  if (!isValidString(record.scriptTitle)) {
    diagnostics.push({
      code: 'SB_INVALID_FIELD',
      path: 'scriptTitle',
      message: 'scriptTitle 必须为字符串',
    });
  }
  if (!isValidString(record.title) || record.title.length > STORYBOARD_LIMITS.titleMax) {
    diagnostics.push({
      code: 'SB_INVALID_FIELD',
      path: 'title',
      message: '分镜标题必须为字符串且不超过长度上限',
    });
  }
  if (!isFiniteNumber(record.updatedAtMs) || record.updatedAtMs < 0) {
    diagnostics.push({
      code: 'SB_INVALID_FIELD',
      path: 'updatedAtMs',
      message: 'updatedAtMs 必须为非负有限数字',
    });
  }

  if (!Array.isArray(record.shots)) {
    diagnostics.push({ code: 'SB_INVALID_FIELD', path: 'shots', message: 'shots 必须为数组' });
    return { ok: false, diagnostics };
  }
  if (record.shots.length > STORYBOARD_LIMITS.maxShots) {
    diagnostics.push({ code: 'SB_TOO_MANY_SHOTS', path: 'shots', message: '镜头数超过单分镜上限' });
  }

  const seenShotIds = new Set<string>();
  const shots: StoryboardShot[] = [];
  record.shots.forEach((rawShot, index) => {
    const shot = validateShot(rawShot, index, diagnostics, seenShotIds);
    if (shot !== null) shots.push(shot);
  });

  if (diagnostics.length > 0) {
    return { ok: false, diagnostics };
  }

  return {
    ok: true,
    storyboard: {
      format: 'storyboard',
      version: 1,
      id: record.id as string,
      scriptId: record.scriptId as string,
      scriptTitle: record.scriptTitle as string,
      title: record.title as string,
      updatedAtMs: record.updatedAtMs as number,
      shots,
    },
  };
}

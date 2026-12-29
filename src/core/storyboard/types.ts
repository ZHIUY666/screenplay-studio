import { isSafeOpaqueId } from '@shared/file-name';

/** 原生 `.storyboard` 格式版本号（当前仅支持 1）。 */
export const STORYBOARD_FORMAT_VERSION = 1 as const;
/** 原生分镜文件扩展名。 */
export const STORYBOARD_FILE_EXTENSION = '.storyboard';

/** 景别枚举（稳定代码，禁止改动既有成员）。 */
export const SHOT_SIZES = [
  'unspecified',
  'extremeLong',
  'long',
  'full',
  'medium',
  'mediumCloseUp',
  'closeUp',
  'extremeCloseUp',
  'empty',
] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];

/** 景别中文标签（界面与 CSV 共用唯一真相源）。 */
export const SHOT_SIZE_LABELS: Readonly<Record<ShotSize, string>> = {
  unspecified: '未指定',
  extremeLong: '大远景',
  long: '远景',
  full: '全景',
  medium: '中景',
  mediumCloseUp: '中近景',
  closeUp: '近景',
  extremeCloseUp: '特写',
  empty: '空镜',
};

/** 运镜枚举（稳定代码，禁止改动既有成员）。 */
export const CAMERA_MOVES = [
  'unspecified',
  'static',
  'push',
  'pull',
  'pan',
  'tilt',
  'track',
  'follow',
  'crane',
  'handheld',
  'zoom',
  'orbit',
] as const;
export type CameraMove = (typeof CAMERA_MOVES)[number];

/** 运镜中文标签（界面与 CSV 共用唯一真相源）。 */
export const CAMERA_MOVE_LABELS: Readonly<Record<CameraMove, string>> = {
  unspecified: '未指定',
  static: '固定',
  push: '推',
  pull: '拉',
  pan: '摇',
  tilt: '俯仰',
  track: '横移',
  follow: '跟',
  crane: '升降',
  handheld: '手持',
  zoom: '变焦',
  orbit: '环绕',
};

/** 分镜各字段与总量上限（核心纯规则，应用层与校验共用）。 */
export const STORYBOARD_LIMITS = {
  /** 分镜标题最大字符数。 */
  titleMax: 80,
  /** 镜名最大字符数。 */
  shotTitleMax: 60,
  /** 镜号最大字符数。 */
  shotNoMax: 12,
  /** 画面描述 / 台词 / 备注各自最大字符数。 */
  textFieldMax: 2000,
  /** 单镜时长上限（秒）。 */
  durationMaxSec: 3600,
  /** 单个分镜文件最大镜头数。 */
  maxShots: 2000,
  /** 导入文件最大字节数。 */
  maxImportFileBytes: 2 * 1024 * 1024,
  /** 单次导入图片张数上限。 */
  maxImportImages: 40,
  /** 单张图片最大字节数。 */
  maxImageBytes: 5 * 1024 * 1024,
  /** 单次导入图片累计字节数上限。 */
  maxImportImagesTotalBytes: 30 * 1024 * 1024,
} as const;

/** 允许的镜头图片 MIME 类型。 */
export type StoryboardImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

/** 一张分镜镜头。全部字段只读，操作纯函数返回新对象。 */
export interface StoryboardShot {
  /** 镜头稳定 id：`sh_...`（符合不透明 id 字符规则）。 */
  readonly id: string;
  /** 关联的剧本 `@scene` 元素 id；`null` 表示未关联。 */
  readonly sceneRef: string | null;
  /** 场次标题快照（未关联时用于显示与再次导入匹配）。 */
  readonly sceneTitle: string;
  /** 场次序号快照：1 起；0 表示未知。 */
  readonly sceneOrdinal: number;
  /** 镜号（字符串，可为 `12A`；新建/复制默认自动取组内下一个整数）。 */
  readonly shotNo: string;
  /** 镜名。 */
  readonly title: string;
  readonly shotSize: ShotSize;
  readonly cameraMove: CameraMove;
  /** 时长（秒）：0..3600 的有限数。 */
  readonly durationSec: number;
  /** 画面内容。 */
  readonly description: string;
  /** 台词/声音。 */
  readonly dialogue: string;
  /** 备注。 */
  readonly note: string;
  /** 资产文件名（仅 basename，如 `sh_ab12.png`）；`null` 表示无图。 */
  readonly image: string | null;
}

/** 一份剧本对应的分镜文档。 */
export interface Storyboard {
  readonly format: 'storyboard';
  readonly version: 1;
  /** 分镜 id：`sb_...`。 */
  readonly id: string;
  /** 所属剧本 `%id`。 */
  readonly scriptId: string;
  /** 剧本标题快照（显示/导出用，保存前同步）。 */
  readonly scriptTitle: string;
  /** 分镜标题，默认 `${scriptTitle} 分镜`。 */
  readonly title: string;
  /** 更新时间戳（信息字段，不参与冲突检测）。 */
  readonly updatedAtMs: number;
  /** 全局顺序：数组顺序即镜头顺序。 */
  readonly shots: readonly StoryboardShot[];
}

/** 镜头图片资产文件名正则：字母/数字/下划线/短横线，合法图片扩展名。 */
const ASSET_FILE_NAME_RE = /^[A-Za-z0-9_-]{1,80}\.(png|jpg|jpeg|webp)$/u;

/**
 * 校验分镜图片资产文件名：仅 basename，字符集与扩展名受限。
 *
 * @param name 待校验文件名（不得含目录分隔符）。
 * @returns 合法返回 `true`。
 */
export function isStoryboardAssetFileName(name: string): boolean {
  return ASSET_FILE_NAME_RE.test(name);
}

/**
 * 判断字符串是否为允许的图片 MIME 类型。
 *
 * @param value 待校验 MIME 字符串。
 */
export function isImageMimeType(value: string): value is StoryboardImageMime {
  return value === 'image/png' || value === 'image/jpeg' || value === 'image/webp';
}

/** 资产文件名扩展名到 MIME 类型的映射（扩展名须已小写）。 */
const EXT_TO_MIME: Readonly<Record<string, StoryboardImageMime>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

/**
 * 由合法资产文件名推导 MIME 类型。调用方须保证文件名已通过
 * `isStoryboardAssetFileName`；非法输入按 `image/png` 兜底。
 *
 * @param name 资产文件名（basename）。
 */
export function mimeTypeFromAssetFileName(name: string): StoryboardImageMime {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return EXT_TO_MIME[ext] ?? 'image/png';
}

/**
 * 创建一份空白分镜。
 *
 * @param input.id 分镜 id（`sb_...`）。
 * @param input.scriptId 所属剧本 id。
 * @param input.scriptTitle 剧本标题快照。
 * @param input.title 分镜标题；缺省为 `${scriptTitle || '未命名剧本'} 分镜`。
 * @param input.nowMs 注入的更新时间戳（core 不取系统时间）。
 * @returns 空镜头列表的新分镜。
 */
export function createEmptyStoryboard(input: {
  readonly id: string;
  readonly scriptId: string;
  readonly scriptTitle: string;
  readonly title?: string;
  readonly nowMs: number;
}): Storyboard {
  const fallbackTitle = input.scriptTitle.trim() === '' ? '未命名剧本' : input.scriptTitle.trim();
  return {
    format: 'storyboard',
    version: STORYBOARD_FORMAT_VERSION,
    id: input.id,
    scriptId: input.scriptId,
    scriptTitle: input.scriptTitle,
    title: input.title ?? `${fallbackTitle} 分镜`,
    updatedAtMs: input.nowMs,
    shots: [],
  };
}

/** 校验不透明 id 字符规则（复用共享规则，保持单一真相源）。 */
export function isSafeStoryboardId(id: string): boolean {
  return isSafeOpaqueId(id);
}

/** 导入诊断（CSV 与原生分镜导入共用）。 */
export interface StoryboardImportDiagnostic {
  readonly severity: 'error' | 'warning';
  /** 诊断码（CSV_* / SB_* / IMPORT_*）。 */
  readonly code: string;
  /** CSV 数据行号（1 起）；文件级错误为 `null`。 */
  readonly row: number | null;
  readonly message: string;
}

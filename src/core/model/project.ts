export const PROJECT_SCHEMA_VERSION = 1 as const;

export const PROJECT_PRESETS = ['us-feature'] as const;

export type ProjectPreset = (typeof PROJECT_PRESETS)[number];

export const DEFAULT_PROJECT_AUTOSAVE_MS = 1200;

/** 项目名称允许的最大长度。 */
export const MAX_PROJECT_NAME_LENGTH = 80;

/** 非法路径字符：Windows / macOS / Linux 路径非法字符并集。 */
const ILLEGAL_PROJECT_NAME_CHARS = /[\\/:*?"<>|]/;

/** 项目名校验结果：成功携带 trim 后的合法名称。 */
export type ProjectNameValidation =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false };

/**
 * 校验项目名称（同时作为项目文件夹名）：
 * trim 后 1..80 字；拒绝 `.`、`..`、前导点；拒绝路径非法字符。
 * core 层纯函数，不触碰 IO / 时间。
 */
export function validateProjectName(raw: string): ProjectNameValidation {
  const name = raw.trim();
  if (name.length === 0 || name.length > MAX_PROJECT_NAME_LENGTH) return { ok: false };
  if (name === '.' || name === '..' || name.startsWith('.')) return { ok: false };
  if (ILLEGAL_PROJECT_NAME_CHARS.test(name)) return { ok: false };
  return { ok: true, name };
}

/** `project.json` 的领域模型。只存项目元数据，不缓存剧本列表。 */
export interface Project {
  readonly schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly preset: ProjectPreset;
  readonly autosaveMs: number;
  /** ISO-8601 时间戳（UTC）。 */
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function isProjectPreset(value: string): value is ProjectPreset {
  return (PROJECT_PRESETS as readonly string[]).includes(value);
}
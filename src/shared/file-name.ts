import {
  MANUAL_VERSION_META_SUFFIX,
  MANUAL_VERSION_PREFIX,
  SCREENPLAY_FILE_EXTENSION,
  STORYBOARD_AUTO_VERSION_FILE_NAME,
  STORYBOARD_BACKUP_PREFIX,
  STORYBOARD_MANUAL_VERSION_PREFIX,
} from './constants';

/** 文件名（含 `.screenplay` 扩展名）允许的最大长度。 */
export const MAX_SCRIPT_FILE_NAME_LENGTH = 120;

/** 非法路径字符：Windows / macOS / Linux 的并集，另加控制字符。 */
// eslint-disable-next-line no-control-regex -- 需要匹配控制字符
const ILLEGAL_FILE_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f]/;

/**
 * 校验剧本文件名（含扩展名）：必须是单层文件名、以 `.screenplay` 结尾、不含路径分隔符。
 * 供主进程 Zod 校验与 application 用例共用，保证两端规则同源。
 */
export function isSafeScriptFileName(fileName: string): boolean {
  if (fileName.length === 0 || fileName.length > MAX_SCRIPT_FILE_NAME_LENGTH) return false;
  if (!fileName.endsWith(SCREENPLAY_FILE_EXTENSION)) return false;
  if (fileName.startsWith('.') || fileName.includes('..')) return false;
  if (ILLEGAL_FILE_NAME_CHARS.test(fileName)) return false;
  const base = fileName.slice(0, -SCREENPLAY_FILE_EXTENSION.length).trim();
  return base.length > 0;
}

/** 把用户输入的标题/名称转成合法的文件名主体（不含扩展名）。空结果回退为 `untitled`。 */
export function slugifyScriptBaseName(input: string): string {
  const cleaned = input
    .trim()
    .replace(ILLEGAL_FILE_NAME_CHARS, '')
    .replace(/\.+/g, '.')
    .replace(/\s+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, MAX_SCRIPT_FILE_NAME_LENGTH - SCREENPLAY_FILE_EXTENSION.length);
  return cleaned.length > 0 ? cleaned : 'untitled';
}

/** 由标题生成不与现有列表重名的剧本文件名（-2 / -3 递增）。 */
export function uniqueScriptFileName(title: string, existingNames: readonly string[]): string {
  const base = slugifyScriptBaseName(title);
  let candidate = `${base}${SCREENPLAY_FILE_EXTENSION}`;
  let n = 2;
  while (existingNames.includes(candidate)) {
    candidate = `${base}-${n}${SCREENPLAY_FILE_EXTENSION}`;
    n += 1;
  }
  return candidate;
}

/** 校验备份文件名：只允许时间戳加 `.screenplay`，杜绝路径穿越。 */
export function isSafeBackupFileName(fileName: string): boolean {
  return (
    /^[0-9A-Za-z._-]+\.screenplay$/.test(fileName) &&
    !fileName.includes('..') &&
    !fileName.startsWith('.')
  );
}

/** 校验手动版本文件名：`v-<timestamp>.screenplay`，仍受备份文件名安全规则约束。 */
export function isManualVersionFileName(fileName: string): boolean {
  return fileName.startsWith(MANUAL_VERSION_PREFIX) && isSafeBackupFileName(fileName);
}

/** 校验手动版本 sidecar 文件名：`<versionFileName>.meta.json`。 */
export function isSafeManualVersionMetaFileName(fileName: string): boolean {
  if (!fileName.endsWith(MANUAL_VERSION_META_SUFFIX)) return false;
  const base = fileName.slice(0, -MANUAL_VERSION_META_SUFFIX.length);
  return isManualVersionFileName(base);
}

/**
 * 校验回收站剧本条目文件名：单层 `<stamp>[-counter]__<originalFileName>`，
 * 且原始文件名通过 `isSafeScriptFileName`；杜绝路径穿越与非剧本条目。
 */
export function isSafeScriptTrashFileName(trashName: string): boolean {
  if (trashName.length === 0 || trashName.length > 300) return false;
  if (trashName.startsWith('.') || trashName.includes('..')) return false;
  if (ILLEGAL_FILE_NAME_CHARS.test(trashName)) return false;
  const separator = trashName.indexOf('__');
  if (separator <= 0) return false;
  const prefix = trashName.slice(0, separator);
  const originalFileName = trashName.slice(separator + 2);
  if (!/^[A-Za-z0-9]+(?:-\d+)?$/.test(prefix)) return false;
  return isSafeScriptFileName(originalFileName);
}

/** 校验回收站项目条目不透明标识：`trp_*`（索引）或 `legacy_*`（历史扫描推断）。 */
export function isSafeTrashedProjectId(id: string): boolean {
  return /^(?:trp|legacy)_[A-Za-z0-9_-]{1,80}$/.test(id);
}

/** 校验不透明 ID（projectId / scriptId）：小写字母、数字、下划线，长度受限。 */
export function isSafeOpaqueId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,80}$/.test(id);
}

/** 校验分镜图片资产文件名：单层文件名 + 白名单图片扩展名，杜绝路径穿越。 */
export function isSafeStoryboardAssetFileName(name: string): boolean {
  return /^[A-Za-z0-9_-]{1,80}\.(png|jpg|jpeg|webp)$/.test(name);
}

/** 校验分镜备份文件名：只允许时间戳字符加 `.storyboard`，不含 `..`、不以点开头。 */
export function isSafeStoryboardBackupFileName(name: string): boolean {
  return (
    /^[0-9A-Za-z._-]+\.storyboard$/.test(name) &&
    !name.includes('..') &&
    !name.startsWith('.')
  );
}

/** 校验分镜手动版本文件名：`sb-v-<timestamp>.storyboard`，受分镜备份文件名安全规则约束。 */
export function isManualStoryboardVersionFileName(name: string): boolean {
  return name.startsWith(STORYBOARD_MANUAL_VERSION_PREFIX) && isSafeStoryboardBackupFileName(name);
}

/**
 * 校验分镜版本文件名（用于读取 / 恢复 / 删除）：只接受自动快照 `autosave.storyboard`、
 * 历史安全备份 `storyboard-v-*` 与手动版本 `sb-v-*`；其它 `.storyboard` 名与穿越一律拒绝。
 */
export function isStoryboardVersionFileName(name: string): boolean {
  return (
    isSafeStoryboardBackupFileName(name) &&
    (name === STORYBOARD_AUTO_VERSION_FILE_NAME ||
      name.startsWith(STORYBOARD_BACKUP_PREFIX) ||
      name.startsWith(STORYBOARD_MANUAL_VERSION_PREFIX))
  );
}

/** 由剧本 ID 生成分镜原生文件名：`<scriptId>.storyboard`。 */
export function storyboardFileNameFor(scriptId: string): string {
  return `${scriptId}.storyboard`;
}

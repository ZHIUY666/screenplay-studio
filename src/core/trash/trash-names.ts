import { isSafeScriptFileName } from '@shared/file-name';

/**
 * 回收站条目文件名纯解析工具：无 IO、无时钟，供主进程仓库 / 目录适配器与单测共用。
 * 现有命名兼容规则：
 * - 剧本：`<stamp>[-counter]__<originalFileName>`（stamp 为 base36 毫秒时间戳）；
 * - 项目：`<folderName>-<stamp>[-counter]`。
 */

export interface ParsedScriptTrashName {
  readonly originalFileName: string;
  /** stamp 可解码为正有限毫秒时间戳时给出；否则为 null（调用方回退 mtimeMs）。 */
  readonly deletedAtMs: number | null;
}

export interface ParsedProjectTrashName {
  readonly folderName: string;
  readonly deletedAtMs: number | null;
}

function decodeBase36Stamp(stamp: string): number | null {
  if (!/^[A-Za-z0-9]+$/.test(stamp)) return null;
  const value = Number.parseInt(stamp, 36);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** 解析剧本回收条目名；后缀必须通过安全 `.screenplay` 文件名校验，非法返回 null。 */
export function parseScriptTrashName(trashName: string): ParsedScriptTrashName | null {
  if (typeof trashName !== 'string' || trashName.length === 0) return null;
  if (trashName.startsWith('.') || trashName.includes('..') || /[\\/]/.test(trashName)) return null;
  const separator = trashName.indexOf('__');
  if (separator <= 0) return null;
  const prefix = trashName.slice(0, separator);
  const originalFileName = trashName.slice(separator + 2);
  if (!isSafeScriptFileName(originalFileName)) return null;
  const prefixMatch = /^([A-Za-z0-9]+)(?:-(\d+))?$/.exec(prefix);
  if (prefixMatch === null || prefixMatch[1] === undefined) return null;
  if (prefixMatch[2] !== undefined) {
    const counter = Number.parseInt(prefixMatch[2], 10);
    if (!Number.isFinite(counter) || counter <= 0) return null;
  }
  return { originalFileName, deletedAtMs: decodeBase36Stamp(prefixMatch[1]) };
}

/**
 * 解析项目回收目录名 `<folderName>-<stamp>[-counter]`。
 * 优先把末尾 `<stamp>-<counter>` 识别为计数器形式；否则把最后一段作为 stamp。
 * folderName 不能为空或包含路径分隔符；无法归属返回 null。
 */
export function parseProjectTrashName(trashName: string): ParsedProjectTrashName | null {
  if (typeof trashName !== 'string' || trashName.length === 0) return null;
  if (trashName.startsWith('.') || trashName.includes('..') || /[\\/]/.test(trashName)) return null;
  if (/^\d+$/.test(trashName)) return null;
  const segments = trashName.split('-');
  if (segments.length < 2) return null;
  const last = segments[segments.length - 1];
  if (last === undefined || last.length === 0) return null;

  // 计数器形式：...-<stamp>-<digits>
  if (segments.length >= 3 && /^\d+$/.test(last)) {
    const stamp = segments[segments.length - 2];
    const folderName = segments.slice(0, -2).join('-');
    if (
      stamp !== undefined &&
      /^[A-Za-z0-9]+$/.test(stamp) &&
      folderName.length > 0 &&
      !folderName.startsWith('.')
    ) {
      return { folderName, deletedAtMs: decodeBase36Stamp(stamp) };
    }
  }

  const stamp = last;
  const folderName = segments.slice(0, -1).join('-');
  if (!/^[A-Za-z0-9]+$/.test(stamp)) return null;
  if (folderName.length === 0 || folderName.startsWith('.')) return null;
  return { folderName, deletedAtMs: decodeBase36Stamp(stamp) };
}

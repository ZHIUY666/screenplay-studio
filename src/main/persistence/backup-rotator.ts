import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { AUTO_VERSION_FILE_NAME, MANUAL_VERSION_PREFIX } from '@shared/constants';
import { isSafeBackupFileName } from '@shared/file-name';
import { atomicWriteFile } from './atomic-writer';

/**
 * 自动版本快照与清理：
 * - 每个剧本只保留唯一一份自动版本 `.backup/<scriptId>/autosave.screenplay`，内容 = 最近一次真实保存后的最新文本；
 * - 写入走原子写（临时文件 → fsync → rename），覆盖旧单份快照；写入失败向上抛出（仓库层映射为 SAVE_BACKUP_FAILED）；
 * - 清理仅删除非手动（非 `v-` 前缀）的 `.screenplay` 旧自动保存文件（兼容历史 `<timestamp>.screenplay`、`auto-*.screenplay`），
 *   手动里程碑版本（`v-*.screenplay`）及其 `.meta.json` sidecar 永不触碰；清理失败 best-effort 忽略。
 */

/** 把 ISO 时间戳中的 `:` / `.` 替换为 `-`，得到安全文件名主体（用于手动版本命名）。 */
export function sanitizeTimestamp(iso: string): string {
  return iso.replace(/[.:]/g, '-');
}

/** 是否为自动版本快照文件名：合法备份文件名且非手动 `v-` 前缀。 */
export function isAutoVersionFileName(name: string): boolean {
  return isSafeBackupFileName(name) && !name.startsWith(MANUAL_VERSION_PREFIX);
}

/**
 * 写入唯一自动版本快照：确保 `.backup/<scriptId>/` 存在，把当前修改后的最新文本原子写入 `autosave.screenplay`（覆盖旧单份）。
 * 任何写入失败都会向上抛出（由仓库层映射为 SAVE_BACKUP_FAILED）。
 * @returns 自动版本文件名（含扩展名，不含目录）。
 */
export async function writeAutoVersion(input: {
  readonly backupRoot: string;
  readonly scriptId: string;
  readonly content: Buffer | string;
}): Promise<{ backupFileName: string }> {
  const backupDir = join(input.backupRoot, input.scriptId);
  await mkdir(backupDir, { recursive: true });
  await atomicWriteFile(join(backupDir, AUTO_VERSION_FILE_NAME), input.content);
  return { backupFileName: AUTO_VERSION_FILE_NAME };
}

/**
 * 清理某剧本目录下的旧自动版本，只保留唯一一份自动快照：
 * - 指定 `keepFileName` 且该文件存在 → 保留它；
 * - 否则若存在 `autosave.screenplay` → 保留它；
 * - 否则（仅历史时间戳自动备份）→ 按 mtime 保留最新一份。
 * 手动版本（`v-*.screenplay`）与 sidecar（`.meta.json`）永不触碰；删除失败忽略。
 */
export async function pruneAutoVersions(backupDir: string, keepFileName?: string): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(backupDir);
  } catch {
    return;
  }
  const autos = entries.filter(isAutoVersionFileName);
  if (autos.length === 0) return;

  let keep: string | null = null;
  if (keepFileName !== undefined && autos.includes(keepFileName)) {
    keep = keepFileName;
  } else if (autos.includes(AUTO_VERSION_FILE_NAME)) {
    keep = AUTO_VERSION_FILE_NAME;
  } else {
    let newest = Number.NEGATIVE_INFINITY;
    for (const name of autos) {
      try {
        const info = await stat(join(backupDir, name));
        if (info.mtimeMs > newest) {
          newest = info.mtimeMs;
          keep = name;
        }
      } catch {
        // 单个条目 stat 失败不影响其余清理。
      }
    }
  }

  const removals = autos
    .filter((name) => name !== keep)
    .map((name) => rm(join(backupDir, name), { force: true }).catch(() => undefined));
  await Promise.all(removals);
}

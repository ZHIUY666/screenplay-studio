import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Clock } from '@application/ports/clock';
import {
  BACKUP_RETENTION_COUNT,
  BACKUP_RETENTION_DAYS,
  MANUAL_VERSION_PREFIX,
  SCREENPLAY_FILE_EXTENSION,
} from '@shared/constants';

/**
 * 备份写入与轮转：覆盖前把旧版本复制到 `.backup/<scriptId>/<timestamp>.screenplay`。
 * 备份文件名只含安全字符（ISO 时间戳中的 `:` / `.` 替换为 `-`）；同毫秒冲突追加 `-N`。
 * 轮转仅作用于自动版本；手动里程碑版本（`v-*.screenplay`）及其 `.meta.json` 长期保留。
 * 轮转失败不影响主保存流程（best-effort）。
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** 把 ISO 时间戳中的 `:` / `.` 替换为 `-`，得到安全文件名主体。 */
export function sanitizeTimestamp(iso: string): string {
  return iso.replace(/[.:]/g, '-');
}

async function uniqueBackupPath(backupDir: string, baseName: string): Promise<string> {
  let candidate = join(backupDir, `${baseName}${SCREENPLAY_FILE_EXTENSION}`);
  let counter = 1;
  while (true) {
    try {
      await stat(candidate);
      candidate = join(backupDir, `${baseName}-${counter}${SCREENPLAY_FILE_EXTENSION}`);
      counter += 1;
    } catch {
      return candidate;
    }
  }
}

/**
 * 写入一份备份。目录不存在时自动创建；任何写入失败都会向上抛出（由仓库层映射为 SAVE_BACKUP_FAILED）。
 * @returns 备份文件名（不含目录）。
 */
export async function writeBackup(input: {
  readonly backupRoot: string;
  readonly scriptId: string;
  readonly content: Buffer;
  readonly clock: Clock;
}): Promise<{ backupFileName: string }> {
  const backupDir = join(input.backupRoot, input.scriptId);
  await mkdir(backupDir, { recursive: true });
  const baseName = sanitizeTimestamp(input.clock.nowIso());
  const backupPath = await uniqueBackupPath(backupDir, baseName);
  await writeFile(backupPath, input.content);
  return { backupFileName: backupPath.split(/[\\/]/).pop() ?? baseName };
}

/**
 * 轮转某剧本的备份：按 mtime 倒序保留最近 `BACKUP_RETENTION_COUNT` 份，
 * 且清理超过 `BACKUP_RETENTION_DAYS` 天的旧备份。删除失败忽略。
 */
export async function rotateBackups(backupDir: string, nowMs: number): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(backupDir);
  } catch {
    return;
  }
  const cutoff = nowMs - BACKUP_RETENTION_DAYS * DAY_MS;
  const stats: Array<{ name: string; mtimeMs: number }> = [];
  for (const name of entries) {
    if (!name.endsWith(SCREENPLAY_FILE_EXTENSION)) continue;
    // 手动里程碑版本及其 sidecar 不参与自动轮转（20 份 / 7 天）清理。
    if (name.startsWith(MANUAL_VERSION_PREFIX)) continue;
    try {
      const info = await stat(join(backupDir, name));
      stats.push({ name, mtimeMs: info.mtimeMs });
    } catch {
      // 单个条目 stat 失败不影响其余轮转。
    }
  }
  stats.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const removals: Promise<void>[] = [];
  stats.forEach((entry, index) => {
    const expired = entry.mtimeMs < cutoff;
    const beyondLimit = index >= BACKUP_RETENTION_COUNT;
    if (expired || beyondLimit) {
      removals.push(rm(join(backupDir, entry.name), { force: true }).catch(() => undefined));
    }
  });
  await Promise.all(removals);
}

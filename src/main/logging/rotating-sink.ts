import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { RecentErrorEntry, LogRecord } from '@shared/types';
import { LOG_MAX_BYTES, LOG_RETENTION_DAYS } from '@shared/constants';

/**
 * JSONL 落盘槽位：按天命名、超 `maxBytes` 轮转、保留期外清理。
 * 写入失败不抛到业务层（吞掉并 console.error 一次）；读取最近错误按文件新到旧。
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const LOG_FILE_PATTERN = /^main-.*\.jsonl$/;

export interface RotatingSinkOptions {
  readonly dir: string;
  readonly maxBytes?: number | undefined;
  readonly retentionDays?: number | undefined;
  readonly now?: (() => Date) | undefined;
}

export interface RotatingSink {
  readonly append: (record: LogRecord) => void;
  readonly readRecentErrors: (limit: number) => RecentErrorEntry[];
  /** 读取全部日志原文（诊断包用），按文件名倒序；坏文件跳过。 */
  readonly readAllLogs: () => readonly { readonly name: string; readonly content: string }[];
}

function dateStamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function createRotatingSink(options: RotatingSinkOptions): RotatingSink {
  const dir = options.dir;
  const maxBytes = options.maxBytes ?? LOG_MAX_BYTES;
  const retentionDays = options.retentionDays ?? LOG_RETENTION_DAYS;
  const now = options.now ?? (() => new Date());

  mkdirSync(dir, { recursive: true });
  pruneExpired();

  function pruneExpired(): void {
    const cutoff = now().getTime() - retentionDays * DAY_MS;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (!LOG_FILE_PATTERN.test(name)) continue;
      try {
        const info = statSync(join(dir, name));
        if (info.mtimeMs < cutoff) unlinkSync(join(dir, name));
      } catch {
        // 单个文件清理失败忽略。
      }
    }
  }

  function currentLogFile(): string {
    const base = `main-${dateStamp(now())}.jsonl`;
    let candidate = join(dir, base);
    let counter = 1;
    try {
      while (statSync(candidate).size >= maxBytes) {
        candidate = join(dir, `main-${dateStamp(now())}.${counter}.jsonl`);
        counter += 1;
      }
    } catch {
      // 文件不存在时直接使用候选名。
    }
    return candidate;
  }

  function append(record: LogRecord): void {
    try {
      const file = currentLogFile();
      appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8');
      // 轮转后新文件可能仍在保留期边界，顺手清理一次过期文件。
      if (counterBumped(file)) pruneExpired();
    } catch (error) {
      console.error('[file-logger] 写入日志失败', error instanceof Error ? error.message : error);
    }
  }

  function counterBumped(file: string): boolean {
    return /\.\d+\.jsonl$/.test(file);
  }

  function listLogFiles(): string[] {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return [];
    }
    const withStats = entries
      .filter((name) => LOG_FILE_PATTERN.test(name))
      .map((name) => ({ name, mtimeMs: safeMtime(name) }))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    return withStats.map((entry) => entry.name);
  }

  function safeMtime(name: string): number {
    try {
      return statSync(join(dir, name)).mtimeMs;
    } catch {
      return 0;
    }
  }

  function readRecentErrors(limit: number): RecentErrorEntry[] {
    const entries: RecentErrorEntry[] = [];
    for (const name of listLogFiles()) {
      if (entries.length >= limit) break;
      let lines: string;
      try {
        lines = readFileSync(join(dir, name), 'utf8');
      } catch {
        continue;
      }
      const fileEntries: RecentErrorEntry[] = [];
      for (const line of lines.split('\n')) {
        const trimmed = line.trim();
        if (trimmed === '') continue;
        try {
          const record = JSON.parse(trimmed) as Partial<LogRecord>;
          if (
            typeof record.errorCode === 'string' &&
            typeof record.ts === 'string' &&
            typeof record.event === 'string'
          ) {
            fileEntries.push({ ts: record.ts, errorCode: record.errorCode, event: record.event });
          }
        } catch {
          // 坏行跳过。
        }
      }
      // 同一文件内行按时间正序落盘，倒序取出最新条目。
      entries.push(...fileEntries.reverse());
    }
    return entries.slice(0, limit);
  }

  function readAllLogs(): readonly { name: string; content: string }[] {
    const result: { name: string; content: string }[] = [];
    for (const name of listLogFiles()) {
      try {
        result.push({ name, content: readFileSync(join(dir, name), 'utf8') });
      } catch {
        // 坏文件跳过。
      }
    }
    return result;
  }

  return { append, readRecentErrors, readAllLogs };
}

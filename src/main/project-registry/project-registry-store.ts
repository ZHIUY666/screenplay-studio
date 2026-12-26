import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { atomicWriteFile } from '../persistence/atomic-writer';

/** 注册表文件结构版本。 */
export const REGISTRY_SCHEMA_VERSION = 1 as const;

/** 注册表缓存项：只保存目录、名称与时间戳，剧本数 / 字数 / 修改时间由扫描派生。 */
export interface RegistryEntry {
  readonly dir: string;
  readonly name: string;
  readonly createdAtMs: number;
  readonly lastOpenedAtMs: number;
}

interface RegistryFile {
  readonly schemaVersion: number;
  readonly projects: readonly RegistryEntry[];
}

/** 注册表读写端口：内存缓存为权威值，落盘串行化；缺失 / 损坏回退空表不抛异常。 */
export interface ProjectRegistryStore {
  list(): readonly RegistryEntry[];
  /** 注册或刷新：保留原 `createdAtMs`，更新名称与最近打开时间。 */
  register(input: { dir: string; name: string; createdAtMs: number; lastOpenedAtMs: number }): void;
  rename(dir: string, name: string): void;
  remove(dir: string): void;
  /** 等待尾部落盘写入完成；写入失败已内部吞掉，不会 reject。 */
  flush(): Promise<void>;
}

/** 规范化路径去重键：Windows 大小写不敏感，其余平台按解析后原值比较。 */
export function normalizeRegistryPath(dir: string): string {
  const resolved = resolve(dir);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isValidEntry(value: unknown): value is RegistryEntry {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.dir === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.createdAtMs === 'number' &&
    typeof candidate.lastOpenedAtMs === 'number'
  );
}

function load(filePath: string): RegistryEntry[] {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as RegistryFile;
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray(parsed.projects)) return [];
    return parsed.projects.filter(isValidEntry);
  } catch {
    return [];
  }
}

/** 创建本地 JSON 注册表存储（`<userData>/projects.json`）。 */
export function createProjectRegistryStore(filePath: string): ProjectRegistryStore {
  let cached: RegistryEntry[] | null = null;
  /** 落盘 Promise 链：多次写同一文件串行化，避免并发交错；flush 可等待尾部写入。 */
  let pending: Promise<void> = Promise.resolve();

  function current(): RegistryEntry[] {
    if (cached === null) cached = load(filePath);
    return cached;
  }

  function persist(next: RegistryEntry[]): void {
    pending = pending
      .then(() =>
        atomicWriteFile(
          filePath,
          `${JSON.stringify({ schemaVersion: REGISTRY_SCHEMA_VERSION, projects: next }, null, 2)}\n`,
        ),
      )
      .catch(() => undefined);
  }

  return {
    list: () => [...current()],
    register({ dir, name, createdAtMs, lastOpenedAtMs }) {
      const key = normalizeRegistryPath(dir);
      const entries = current();
      const index = entries.findIndex((entry) => normalizeRegistryPath(entry.dir) === key);
      const resolvedDir = resolve(dir);
      const next =
        index >= 0
          ? entries.map((entry, i) =>
              i === index
                ? { dir: resolvedDir, name, createdAtMs: entry.createdAtMs, lastOpenedAtMs }
                : entry,
            )
          : [...entries, { dir: resolvedDir, name, createdAtMs, lastOpenedAtMs }];
      cached = next;
      persist(next);
    },
    rename(dir, name) {
      const key = normalizeRegistryPath(dir);
      const next = current().map((entry) =>
        normalizeRegistryPath(entry.dir) === key ? { ...entry, name } : entry,
      );
      cached = next;
      persist(next);
    },
    remove(dir) {
      const key = normalizeRegistryPath(dir);
      const next = current().filter((entry) => normalizeRegistryPath(entry.dir) !== key);
      cached = next;
      persist(next);
    },
    flush: () => pending,
  };
}

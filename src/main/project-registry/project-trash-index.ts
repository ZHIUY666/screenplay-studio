import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { atomicWriteFile } from '../persistence/atomic-writer';
import { isSafeTrashedProjectId } from '@shared/file-name';

/** 回收站项目索引文件结构版本。 */
export const TRASH_INDEX_SCHEMA_VERSION = 1 as const;

/** 一条回收索引记录：只保存定位恢复所需的最小信息，不缓存扫描派生结果。 */
export interface TrashedProjectEntry {
  /** `trp_*`，创建时生成。 */
  readonly id: string;
  /** 项目父目录绝对路径。 */
  readonly parentDir: string;
  /** `<parentDir>/.trash` 下的目录名（单层 basename）。 */
  readonly trashName: string;
  /** 删除前的项目绝对路径。 */
  readonly originalDir: string;
  /** 删除前展示名称（project.json 的 name，缺失回退文件夹名）。 */
  readonly name: string;
  readonly deletedAtMs: number;
}

interface TrashIndexFile {
  readonly schemaVersion: number;
  readonly entries: readonly TrashedProjectEntry[];
}

/** 回收站项目索引读写端口：内存缓存为权威值，落盘串行化；缺失/损坏回退空表不抛异常。 */
export interface ProjectTrashIndexStore {
  list(): readonly TrashedProjectEntry[];
  add(entry: TrashedProjectEntry): void;
  remove(id: string): void;
  /** 等待尾部落盘写入完成；写入失败已内部吞掉，不会 reject。 */
  flush(): Promise<void>;
}

/** 校验单层回收目录名：不含路径分隔符、不是 `.`/`..`、不以点开头。 */
export function isSafeTrashedProjectName(trashName: string): boolean {
  if (typeof trashName !== 'string' || trashName.length === 0) return false;
  if (trashName === '.' || trashName === '..' || trashName.startsWith('.')) return false;
  if (/[\\/]/.test(trashName)) return false;
  return true;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isValidEntry(value: unknown): value is TrashedProjectEntry {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    isSafeTrashedProjectId(typeof candidate.id === 'string' ? candidate.id : '') &&
    isSafeTrashedProjectName(
      typeof candidate.trashName === 'string' ? candidate.trashName : '',
    ) &&
    isNonEmptyString(candidate.parentDir) &&
    isNonEmptyString(candidate.originalDir) &&
    isNonEmptyString(candidate.name) &&
    typeof candidate.deletedAtMs === 'number' &&
    Number.isFinite(candidate.deletedAtMs) &&
    candidate.deletedAtMs > 0
  );
}

function load(filePath: string): TrashedProjectEntry[] {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as TrashIndexFile;
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray(parsed.entries)) return [];
    if (parsed.schemaVersion !== TRASH_INDEX_SCHEMA_VERSION) return [];
    return parsed.entries.filter(isValidEntry);
  } catch {
    return [];
  }
}

/** 生成默认回收索引 ID：`trp_<hex>`。 */
export function defaultTrashId(): string {
  return `trp_${randomBytes(6).toString('hex')}`;
}

/** 创建本地回收站项目索引存储（`<userData>/trash-index.json`）。 */
export function createProjectTrashIndexStore(filePath: string): ProjectTrashIndexStore {
  let cached: TrashedProjectEntry[] | null = null;
  /** 落盘 Promise 链：多次写同一文件串行化，避免并发交错；flush 可等待尾部写入。 */
  let pending: Promise<void> = Promise.resolve();

  function current(): TrashedProjectEntry[] {
    if (cached === null) cached = load(filePath);
    return cached;
  }

  function persist(next: TrashedProjectEntry[]): void {
    pending = pending
      .then(() =>
        atomicWriteFile(
          filePath,
          `${JSON.stringify(
            { schemaVersion: TRASH_INDEX_SCHEMA_VERSION, entries: next },
            null,
            2,
          )}\n`,
        ),
      )
      .catch(() => undefined);
  }

  return {
    list: () => [...current()],
    add(entry) {
      const entries = current();
      const existingIndex = entries.findIndex((item) => item.id === entry.id);
      const normalized: TrashedProjectEntry = {
        id: entry.id,
        parentDir: resolve(entry.parentDir),
        trashName: entry.trashName,
        originalDir: resolve(entry.originalDir),
        name: entry.name,
        deletedAtMs: entry.deletedAtMs,
      };
      const next =
        existingIndex >= 0
          ? entries.map((item, i) => (i === existingIndex ? normalized : item))
          : [...entries, normalized];
      cached = next;
      persist(next);
    },
    remove(id) {
      const next = current().filter((item) => item.id !== id);
      cached = next;
      persist(next);
    },
    flush: () => pending,
  };
}

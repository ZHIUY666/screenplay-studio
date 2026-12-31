import { copyFile, mkdir, readFile, readdir, rename, stat } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import type { Clock } from '@application/ports/clock';
import type { ProjectCatalog } from '@application/ports/project-catalog';
import { createAppError } from '@application/errors/app-error';
import type { AppError } from '@shared/errors';
import {
  err,
  ok,
  type ManagedProjectStatus,
  type ManagedProjectSummary,
  type Result,
  type ScriptSummary,
  type TrashProjectPayload,
  type TrashedProjectSummary,
} from '@shared/types';
import type { Project } from '@core/model/project';
import { validateProjectName } from '@core/model/project';
import { BACKUP_DIR_NAME, PROJECT_FILE_NAME, TRASH_DIR_NAME } from '@shared/constants';
import { parseProjectTrashName } from '@core/trash/trash-names';
import { parseProjectManifest } from '../persistence/project-manifest';
import { scanScripts } from '../persistence/project-scanner';
import { mapReadError, mapWriteError } from '../persistence/fs-errors';
import { atomicWriteFile } from '../persistence/atomic-writer';
import { normalizeRegistryPath, type ProjectRegistryStore } from './project-registry-store';
import {
  defaultTrashId,
  isSafeTrashedProjectName,
  type ProjectTrashIndexStore,
} from './project-trash-index';

/**
 * 文件系统项目目录注册表适配器：`ProjectCatalog` 的本地实现。
 * 注册表只缓存 `dir / name / createdAtMs / lastOpenedAtMs`；剧本数、字数、修改时间
 * 每次列出时由目录扫描派生，不回写 project.json。单条读取失败不影响其它项目。
 */

export interface FsProjectCatalogDeps {
  readonly registry: ProjectRegistryStore;
  readonly clock: Clock;
  /** 在系统文件管理器中打开目录；返回错误字符串（null 表示成功）。 */
  readonly revealDirectory: (absoluteDir: string) => Promise<string | null>;
  /** 可选回收站索引：注入后删除/恢复同步记录；不注入则行为与旧版一致（仅历史扫描）。 */
  readonly trashIndex?: ProjectTrashIndexStore | undefined;
  /** 可选注入确定性回收 ID 生成器；默认 `trp_<hex>`。 */
  readonly newTrashId?: (() => string) | undefined;
}

interface Inspected {
  readonly status: ManagedProjectStatus;
  readonly project: Project | null;
  readonly scripts: readonly ScriptSummary[];
}

/** 回收站候选：索引条目与历史扫描条目统一派生，只在主进程内部使用，不回传 UI。 */
interface TrashedCandidate {
  readonly id: string;
  readonly parentDir: string;
  readonly trashName: string;
  readonly sourceDir: string;
  readonly originalDir: string;
  readonly folderName: string;
  readonly name: string;
  readonly deletedAtMs: number;
  readonly recoverable: boolean;
  readonly fromIndex: boolean;
}

function epochOf(iso: string): number {
  const epoch = Date.parse(iso);
  return Number.isNaN(epoch) ? Number.NaN : epoch;
}

async function inspectProject(dir: string, traceId: string): Promise<Inspected> {
  let dirStat;
  try {
    dirStat = await stat(dir);
  } catch {
    return { status: 'missing', project: null, scripts: [] };
  }
  if (!dirStat.isDirectory()) {
    return { status: 'missing', project: null, scripts: [] };
  }
  let raw: string;
  try {
    raw = await readFile(join(dir, PROJECT_FILE_NAME), 'utf8');
  } catch {
    return { status: 'invalid', project: null, scripts: [] };
  }
  const manifest = parseProjectManifest(raw);
  if (!manifest.ok) return { status: 'invalid', project: null, scripts: [] };
  const scripts = await scanScripts(dir, traceId);
  if (!scripts.ok) return { status: 'invalid', project: manifest.value, scripts: [] };
  return { status: 'ok', project: manifest.value, scripts: scripts.value };
}

function buildSummary(
  dir: string,
  inspected: Inspected,
  entry: { readonly name: string; readonly createdAtMs: number; readonly lastOpenedAtMs: number },
): ManagedProjectSummary {
  const projectCreatedAt = inspected.project !== null ? epochOf(inspected.project.createdAt) : Number.NaN;
  const createdAtMs = Number.isNaN(projectCreatedAt) ? entry.createdAtMs : projectCreatedAt;
  let modifiedAtMs = createdAtMs;
  if (inspected.project !== null) {
    const updatedAt = epochOf(inspected.project.updatedAt);
    if (!Number.isNaN(updatedAt)) modifiedAtMs = Math.max(modifiedAtMs, updatedAt);
  }
  for (const script of inspected.scripts) {
    modifiedAtMs = Math.max(modifiedAtMs, script.modifiedAtMs);
  }
  const name = inspected.project?.name ?? (entry.name || basename(dir));
  return {
    dir,
    projectId: inspected.project?.id ?? null,
    name,
    status: inspected.status,
    scriptCount: inspected.scripts.length,
    modifiedAtMs,
    createdAtMs,
    lastOpenedAtMs: entry.lastOpenedAtMs,
    scripts: inspected.scripts,
  };
}

/** 判断 `candidate` 规范化后是否位于 `base` 之内（含相等）。 */
function isWithinBase(base: string, candidate: string): boolean {
  const rel = relative(base, candidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function trashRootOf(parentDir: string): string {
  return join(parentDir, TRASH_DIR_NAME);
}

/** 读取回收目录内 project.json；损坏/缺失时回退展示名并标记不可恢复。 */
async function inspectTrashed(
  dir: string,
  fallbackName: string,
): Promise<{ readonly name: string; readonly recoverable: boolean; readonly manifest: Project | null }> {
  let raw: string;
  try {
    raw = await readFile(join(dir, PROJECT_FILE_NAME), 'utf8');
  } catch {
    return { name: fallbackName, recoverable: false, manifest: null };
  }
  const manifest = parseProjectManifest(raw);
  if (!manifest.ok) return { name: fallbackName, recoverable: false, manifest: null };
  return { name: manifest.value.name, recoverable: true, manifest: manifest.value };
}

function legacyTrashedId(parentDir: string, trashName: string): string {
  const digest = createHash('sha256').update(`${parentDir}\0${trashName}`).digest('hex');
  return `legacy_${digest.slice(0, 24)}`;
}

/** 创建本地文件系统项目目录注册表适配器。 */
export function createFsProjectCatalog(deps: FsProjectCatalogDeps): ProjectCatalog {
  const { registry, clock, revealDirectory, trashIndex } = deps;
  const newTrashId = deps.newTrashId ?? defaultTrashId;

  /** 汇总索引条目与已注册父目录 `.trash` 历史扫描候选；不回传绝对路径给上层。 */
  async function collectTrashed(traceId: string): Promise<Result<readonly TrashedCandidate[], AppError>> {
    const candidates: TrashedCandidate[] = [];
    const covered = new Set<string>();

    // 1) 索引条目：校验路径仍位于记录父目录 `.trash` 内且条目存在。
    for (const entry of trashIndex?.list() ?? []) {
      const parentDir = resolve(entry.parentDir);
      if (parentDir === dirname(parentDir)) continue;
      if (!isSafeTrashedProjectName(entry.trashName)) continue;
      const trashRoot = trashRootOf(parentDir);
      const sourceDir = join(trashRoot, entry.trashName);
      if (!isWithinBase(trashRoot, sourceDir)) continue;
      let sourceStat;
      try {
        sourceStat = await stat(sourceDir);
      } catch {
        continue;
      }
      if (!sourceStat.isDirectory()) continue;
      const inspected = await inspectTrashed(sourceDir, entry.name || basename(sourceDir));
      const resolvedOriginal = resolve(entry.originalDir);
      const deletedAtMs = Number.isFinite(entry.deletedAtMs)
        ? entry.deletedAtMs
        : Math.floor(sourceStat.mtimeMs);
      candidates.push({
        id: entry.id,
        parentDir,
        trashName: entry.trashName,
        sourceDir,
        originalDir: resolvedOriginal,
        folderName: basename(resolvedOriginal),
        name: inspected.name,
        deletedAtMs,
        recoverable: inspected.recoverable,
        fromIndex: true,
      });
      covered.add(`${normalizeRegistryPath(parentDir)}\0${entry.trashName}`);
    }

    // 2) 历史未索引条目：扫描注册表父目录与索引父目录的 `.trash`。
    const rawParents = new Map<string, string>();
    for (const entry of registry.list()) {
      const parent = dirname(resolve(entry.dir));
      rawParents.set(normalizeRegistryPath(parent), parent);
    }
    for (const entry of trashIndex?.list() ?? []) {
      const parent = resolve(entry.parentDir);
      rawParents.set(normalizeRegistryPath(parent), parent);
    }

    for (const normalizedParent of rawParents.keys()) {
      const parentDir = rawParents.get(normalizedParent)!;
      const trashRoot = trashRootOf(parentDir);
      let entries: readonly Dirent[];
      try {
        entries = await readdir(trashRoot, { withFileTypes: true });
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'ENOENT') continue;
        return err(mapReadError(error, traceId));
      }
      for (const dirent of entries) {
        if (!dirent.isDirectory()) continue;
        const trashName = dirent.name;
        if (!isSafeTrashedProjectName(trashName)) continue;
        if (covered.has(`${normalizeRegistryPath(parentDir)}\0${trashName}`)) continue;
        const parsed = parseProjectTrashName(trashName);
        if (parsed === null) continue;
        const sourceDir = join(trashRoot, trashName);
        if (!isWithinBase(trashRoot, sourceDir)) continue;
        let sourceStat;
        try {
          sourceStat = await stat(sourceDir);
        } catch {
          continue;
        }
        if (!sourceStat.isDirectory()) continue;
        const inspected = await inspectTrashed(sourceDir, parsed.folderName);
        candidates.push({
          id: legacyTrashedId(normalizeRegistryPath(parentDir), trashName),
          parentDir,
          trashName,
          sourceDir,
          originalDir: join(parentDir, parsed.folderName),
          folderName: parsed.folderName,
          name: inspected.name,
          deletedAtMs: parsed.deletedAtMs ?? Math.floor(sourceStat.mtimeMs),
          recoverable: inspected.recoverable,
          fromIndex: false,
        });
      }
    }

    candidates.sort(
      (a, b) => b.deletedAtMs - a.deletedAtMs || a.name.localeCompare(b.name, 'en'),
    );
    return ok(candidates);
  }

  return {
    async listProjects({ traceId }) {
      const summaries: ManagedProjectSummary[] = [];
      for (const entry of registry.list()) {
        const resolved = resolve(entry.dir);
        const inspected = await inspectProject(resolved, traceId);
        summaries.push(buildSummary(resolved, inspected, entry));
      }
      summaries.sort(
        (a, b) =>
          b.lastOpenedAtMs - a.lastOpenedAtMs ||
          b.modifiedAtMs - a.modifiedAtMs ||
          a.name.localeCompare(b.name, 'en'),
      );
      return ok(summaries);
    },

    async registerProject({ dir, traceId }) {
      const resolved = resolve(dir.trim());
      const inspected = await inspectProject(resolved, traceId);
      if (inspected.status === 'missing') {
        return err(createAppError({ code: 'FS_NOT_FOUND', traceId }));
      }
      if (inspected.status === 'invalid' || inspected.project === null) {
        return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId }));
      }
      const existing = registry
        .list()
        .find((entry) => normalizeRegistryPath(entry.dir) === normalizeRegistryPath(resolved));
      const projectCreatedAt = epochOf(inspected.project.createdAt);
      const createdAtMs =
        existing?.createdAtMs ?? (Number.isNaN(projectCreatedAt) ? clock.nowMs() : projectCreatedAt);
      const lastOpenedAtMs = clock.nowMs();
      registry.register({ dir: resolved, name: inspected.project.name, createdAtMs, lastOpenedAtMs });
      return ok(buildSummary(resolved, inspected, { name: inspected.project.name, createdAtMs, lastOpenedAtMs }));
    },

    async renameProject({ dir, name, traceId }) {
      const validated = validateProjectName(name);
      if (!validated.ok) {
        return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId }));
      }
      const resolved = resolve(dir.trim());
      let dirStat;
      try {
        dirStat = await stat(resolved);
      } catch {
        return err(createAppError({ code: 'FS_NOT_FOUND', traceId }));
      }
      if (!dirStat.isDirectory()) {
        return err(createAppError({ code: 'FS_NOT_FOUND', traceId }));
      }
      const manifestPath = join(resolved, PROJECT_FILE_NAME);
      let raw: string;
      try {
        raw = await readFile(manifestPath, 'utf8');
      } catch {
        return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId }));
      }
      const manifest = parseProjectManifest(raw);
      if (!manifest.ok) {
        return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId }));
      }

      // 覆盖前先备份旧 project.json；备份失败中止，不覆盖原文件。
      const backupDir = join(resolved, BACKUP_DIR_NAME);
      await mkdir(backupDir, { recursive: true });
      const backupName = `project-${clock.nowMs().toString(36)}.json`;
      try {
        await copyFile(manifestPath, join(backupDir, backupName));
      } catch {
        return err(createAppError({ code: 'FS_WRITE_FAILED', traceId }));
      }

      const updated: Project = {
        ...manifest.value,
        name: validated.name,
        updatedAt: clock.nowIso(),
      };
      try {
        await atomicWriteFile(manifestPath, `${JSON.stringify(updated, null, 2)}\n`);
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }

      const existing = registry
        .list()
        .find((entry) => normalizeRegistryPath(entry.dir) === normalizeRegistryPath(resolved));
      registry.rename(resolved, validated.name);
      const scripts = await scanScripts(resolved, traceId);
      const inspected: Inspected = {
        status: 'ok',
        project: updated,
        scripts: scripts.ok ? scripts.value : [],
      };
      return ok(
        buildSummary(resolved, inspected, {
          name: validated.name,
          createdAtMs: existing?.createdAtMs ?? epochOf(updated.createdAt),
          lastOpenedAtMs: existing?.lastOpenedAtMs ?? clock.nowMs(),
        }),
      );
    },

    async trashProject({ dir, traceId }) {
      const resolved = resolve(dir.trim());
      const root = resolve(dirname(resolved));
      if (resolved === root) {
        return err(createAppError({ code: 'FS_INVALID_PATH', traceId }));
      }
      let dirStat;
      try {
        dirStat = await stat(resolved);
      } catch {
        registry.remove(resolved);
        return ok<TrashProjectPayload>({ trashed: false });
      }
      if (!dirStat.isDirectory()) {
        registry.remove(resolved);
        return ok<TrashProjectPayload>({ trashed: false });
      }

      const trashRoot = join(root, TRASH_DIR_NAME);
      await mkdir(trashRoot, { recursive: true });
      const stamp = clock.nowMs().toString(36);
      const folderName = basename(resolved);
      let trashName = `${folderName}-${stamp}`;
      let counter = 1;
      for (;;) {
        const candidate = join(trashRoot, trashName);
        let taken = true;
        try {
          await stat(candidate);
        } catch {
          taken = false;
        }
        if (!taken) {
          try {
            await rename(resolved, candidate);
          } catch (error) {
            return err(mapWriteError(error, traceId));
          }
          // 目录确实移入 `.trash` 后再写回收索引；索引写失败不撤销已完成的移动。
          if (trashIndex !== undefined) {
            let storedName = folderName;
            try {
              const raw = await readFile(join(candidate, PROJECT_FILE_NAME), 'utf8');
              const manifest = parseProjectManifest(raw);
              if (manifest.ok) storedName = manifest.value.name;
            } catch {
              // 回退原文件夹名。
            }
            trashIndex.add({
              id: newTrashId(),
              parentDir: root,
              trashName,
              originalDir: resolved,
              name: storedName,
              deletedAtMs: clock.nowMs(),
            });
          }
          registry.remove(resolved);
          return ok<TrashProjectPayload>({ trashed: true });
        }
        trashName = `${folderName}-${stamp}-${counter}`;
        counter += 1;
      }
    },

    async listTrashedProjects({ traceId }) {
      const collected = await collectTrashed(traceId);
      if (!collected.ok) return collected;
      const summaries: TrashedProjectSummary[] = collected.value.map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
        deletedAtMs: candidate.deletedAtMs,
        recoverable: candidate.recoverable,
      }));
      return ok(summaries);
    },

    async restoreTrashedProject({ trashedId, traceId }) {
      const collected = await collectTrashed(traceId);
      if (!collected.ok) return collected;
      const candidate = collected.value.find((item) => item.id === trashedId);
      if (candidate === undefined) {
        return err(createAppError({ code: 'FS_NOT_FOUND', traceId }));
      }

      // 路径安全校验：源必须位于记录父目录 `.trash` 内且仍为目录。
      const trashRoot = trashRootOf(candidate.parentDir);
      if (!isSafeTrashedProjectName(candidate.trashName) || !isWithinBase(trashRoot, candidate.sourceDir)) {
        return err(createAppError({ code: 'FS_INVALID_PATH', traceId }));
      }
      let sourceStat;
      try {
        sourceStat = await stat(candidate.sourceDir);
      } catch {
        return err(createAppError({ code: 'FS_NOT_FOUND', traceId }));
      }
      if (!sourceStat.isDirectory()) {
        return err(createAppError({ code: 'FS_NOT_FOUND', traceId }));
      }

      // 原目录必须是父目录直接子目录且不等于父目录。
      const originalDir = resolve(candidate.originalDir);
      const resolvedParent = resolve(candidate.parentDir);
      if (originalDir === resolvedParent || dirname(originalDir) !== resolvedParent) {
        return err(createAppError({ code: 'FS_INVALID_PATH', traceId }));
      }

      // project.json 合法才允许移动；非法不移动、不删索引。
      let raw: string;
      try {
        raw = await readFile(join(candidate.sourceDir, PROJECT_FILE_NAME), 'utf8');
      } catch {
        return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId }));
      }
      const manifest = parseProjectManifest(raw);
      if (!manifest.ok) {
        return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId }));
      }

      // 目标目录：原目录不存在则直接用；冲突时在同一父目录生成不冲突的 `-恢复` 名。
      let targetDir = originalDir;
      let taken = true;
      try {
        await stat(targetDir);
      } catch {
        taken = false;
      }
      if (taken) {
        let suffix = 1;
        for (;;) {
          const candidateName =
            suffix === 1
              ? `${candidate.folderName}-恢复`
              : `${candidate.folderName}-恢复-${suffix}`;
          const candidateDir = join(resolvedParent, candidateName);
          if (!isWithinBase(resolvedParent, candidateDir)) {
            return err(createAppError({ code: 'FS_INVALID_PATH', traceId }));
          }
          let exists = true;
          try {
            await stat(candidateDir);
          } catch {
            exists = false;
          }
          if (!exists) {
            targetDir = candidateDir;
            break;
          }
          suffix += 1;
        }
      }

      // 移动到目标目录；失败保留索引条目与源目录。
      try {
        await rename(candidate.sourceDir, targetDir);
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }

      const inspectAfter = await inspectProject(targetDir, traceId);
      if (
        inspectAfter.status === 'missing' ||
        inspectAfter.status === 'invalid' ||
        inspectAfter.project === null
      ) {
        // 注册前校验失败：移回原 `.trash` 位置并保留索引。
        await rename(targetDir, candidate.sourceDir).catch(() => undefined);
        return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId }));
      }

      const existing = registry
        .list()
        .find((entry) => normalizeRegistryPath(entry.dir) === normalizeRegistryPath(targetDir));
      const projectCreatedAt = epochOf(inspectAfter.project.createdAt);
      const createdAtMs =
        existing?.createdAtMs ?? (Number.isNaN(projectCreatedAt) ? clock.nowMs() : projectCreatedAt);
      const lastOpenedAtMs = clock.nowMs();
      registry.register({
        dir: targetDir,
        name: inspectAfter.project.name,
        createdAtMs,
        lastOpenedAtMs,
      });
      if (candidate.fromIndex && trashIndex !== undefined) {
        trashIndex.remove(candidate.id);
      }
      return ok(
        buildSummary(targetDir, inspectAfter, {
          name: inspectAfter.project.name,
          createdAtMs,
          lastOpenedAtMs,
        }),
      );
    },

    async revealProject({ dir, traceId }) {
      const resolved = resolve(dir.trim());
      let dirStat;
      try {
        dirStat = await stat(resolved);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      if (!dirStat.isDirectory()) {
        return err(createAppError({ code: 'FS_NOT_FOUND', traceId }));
      }
      const failure = await revealDirectory(resolved);
      if (failure !== null) {
        return err(createAppError({ code: 'FS_READ_FAILED', traceId }));
      }
      return ok(null);
    },
  };
}

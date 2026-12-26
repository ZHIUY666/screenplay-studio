import { copyFile, mkdir, readFile, rename, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { Clock } from '@application/ports/clock';
import type { ProjectCatalog } from '@application/ports/project-catalog';
import { createAppError } from '@application/errors/app-error';
import { err, ok, type ManagedProjectStatus, type ManagedProjectSummary, type ScriptSummary, type TrashProjectPayload } from '@shared/types';
import type { Project } from '@core/model/project';
import { validateProjectName } from '@core/model/project';
import { BACKUP_DIR_NAME, PROJECT_FILE_NAME, TRASH_DIR_NAME } from '@shared/constants';
import { parseProjectManifest } from '../persistence/project-manifest';
import { scanScripts } from '../persistence/project-scanner';
import { mapReadError, mapWriteError } from '../persistence/fs-errors';
import { atomicWriteFile } from '../persistence/atomic-writer';
import { normalizeRegistryPath, type ProjectRegistryStore } from './project-registry-store';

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
}

interface Inspected {
  readonly status: ManagedProjectStatus;
  readonly project: Project | null;
  readonly scripts: readonly ScriptSummary[];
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

/** 创建本地文件系统项目目录注册表适配器。 */
export function createFsProjectCatalog(deps: FsProjectCatalogDeps): ProjectCatalog {
  const { registry, clock, revealDirectory } = deps;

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
          registry.remove(resolved);
          return ok<TrashProjectPayload>({ trashed: true });
        }
        trashName = `${folderName}-${stamp}-${counter}`;
        counter += 1;
      }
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


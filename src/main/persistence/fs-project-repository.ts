import type { Dirent } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { Clock } from '@application/ports/clock';
import type { IdGenerator } from '@application/ports/id-generator';
import type {
  CreateVersionRepoInput,
  DeleteVersionRepoInput,
  ProjectRepository,
} from '@application/ports/project-repository';
import { createAppError } from '@application/errors/app-error';
import type { AppError } from '@shared/errors';
import {
  AUTO_VERSION_FILE_NAME,
  BACKUP_DIR_NAME,
  EXPORTS_DIR_NAME,
  MANUAL_VERSION_META_SUFFIX,
  MANUAL_VERSION_PREFIX,
  MAX_VERSION_LABEL_LENGTH,
  PROJECT_FILE_NAME,
  SCREENPLAY_FILE_EXTENSION,
  SCRIPTS_DIR_NAME,
  TRASH_DIR_NAME,
} from '@shared/constants';
import {
  isManualVersionFileName,
  isSafeBackupFileName,
  isSafeOpaqueId,
  isSafeScriptFileName,
  isSafeScriptTrashFileName,
  MAX_SCRIPT_FILE_NAME_LENGTH,
} from '@shared/file-name';
import type {
  BackupInfo,
  FileStamp,
  OpenedProject,
  RenameScriptPayload,
  Result,
  SaveScriptPayload,
  ScriptFilePayload,
  ScriptSummary,
  TrashedScriptSummary,
} from '@shared/types';
import { parseScriptTrashName } from '@core/trash/trash-names';
import { err, ok } from '@shared/types';
import type { Project } from '@core/model/project';
import { DEFAULT_PROJECT_AUTOSAVE_MS, PROJECT_SCHEMA_VERSION } from '@core/model/project';
import { countScreenplayWords } from '@core/model/word-count';
import { parseScreenplay } from '@core/screenplay-format/parser';
import { atomicWriteFile } from './atomic-writer';
import { pruneAutoVersions, sanitizeTimestamp, writeAutoVersion } from './backup-rotator';
import { scanScripts } from './project-scanner';
import { parseProjectManifest } from './project-manifest';
import { mapReadError, mapWriteError } from './fs-errors';

/**
 * 文件系统项目仓库：`ProjectRepository` 的本地适配器。
 * 不导入 Electron；所有 IO 经此处收口，错误统一映射为 AppError，不向调用方抛异常。
 */

export interface FsProjectRepositoryDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

const PROJECT_NAME_ILLEGAL = /[\\/:*?"<>|]/;

function invalidInput(traceId: string, message: string): AppError {
  return createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId, message });
}

function invalidPath(traceId: string, message: string): AppError {
  return createAppError({ code: 'FS_INVALID_PATH', traceId, message });
}

/** 校验目录参数非空；返回解析后的绝对路径。 */
function resolveProjectDir(dir: string, traceId: string): Result<string, AppError> {
  if (typeof dir !== 'string' || dir.trim() === '') {
    return err(invalidInput(traceId, '项目目录不能为空'));
  }
  return ok(resolve(dir));
}

/** 拼接项目子路径并防穿越：结果必须仍位于项目目录内。 */
function safeJoin(projectDir: string, fileName: string): string | null {
  const root = resolve(projectDir);
  const target = resolve(root, fileName);
  return target === root || target.startsWith(root + sep) ? target : null;
}

function stampFromStat(info: { mtimeMs: number; size: number }): FileStamp {
  // Windows NTFS 的 mtimeMs 可能是小数；统一向下取整为整数毫秒，保证与回传的 expectedStamp 口径一致。
  return { mtimeMs: Math.floor(info.mtimeMs), size: info.size };
}

function stampsEqual(a: FileStamp, b: FileStamp): boolean {
  return a.mtimeMs === b.mtimeMs && a.size === b.size;
}

function summaryStamp(summary: ScriptSummary): FileStamp {
  return { mtimeMs: summary.modifiedAtMs, size: summary.sizeBytes };
}

function summarize(
  fileName: string,
  text: string,
  info: { mtimeMs: number; size: number; birthtimeMs: number },
): ScriptSummary {
  let scriptId: string | null = null;
  let title = fileName.replace(/\.screenplay$/, '');
  let parseOk = false;
  let wordCount: number | undefined;
  try {
    const parsed = parseScreenplay(text);
    if (parsed.ok) {
      parseOk = true;
      scriptId = parsed.screenplay.id;
      title = parsed.screenplay.meta.title !== '' ? parsed.screenplay.meta.title : title;
      wordCount = countScreenplayWords(parsed.screenplay);
    }
  } catch {
    parseOk = false;
  }
  return {
    fileName,
    scriptId,
    title,
    sizeBytes: info.size,
    modifiedAtMs: Math.floor(info.mtimeMs),
    createdAtMs: info.birthtimeMs,
    parseOk,
    ...(wordCount === undefined ? {} : { wordCount }),
  };
}

interface ManualVersionMeta {
  readonly label: string | null;
  readonly createdAtMs: number;
}

/** 严格解析手动版本 sidecar；JSON 缺失 / 非法 / 字段越界时返回 null（回退 mtimeMs）。 */
function parseManualVersionMeta(raw: string): ManualVersionMeta | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) return null;
  if (
    typeof obj.createdAtMs !== 'number' ||
    !Number.isFinite(obj.createdAtMs) ||
    obj.createdAtMs < 0
  )
    return null;
  if (obj.label !== null && typeof obj.label !== 'string') return null;
  if (
    typeof obj.label === 'string' &&
    (obj.label.length === 0 || obj.label.length > MAX_VERSION_LABEL_LENGTH)
  )
    return null;
  return { label: obj.label, createdAtMs: obj.createdAtMs };
}

async function entryExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

/** 为手动版本挑选不与快照 / sidecar 重名的文件名；同毫秒冲突追加 -1 / -2…。 */
async function uniqueVersionPaths(
  backupDir: string,
  baseName: string,
): Promise<{ snapshotName: string; metaName: string }> {
  let snapshot = `${baseName}${SCREENPLAY_FILE_EXTENSION}`;
  let meta = `${snapshot}${MANUAL_VERSION_META_SUFFIX}`;
  let counter = 1;
  while (
    (await entryExists(join(backupDir, snapshot))) ||
    (await entryExists(join(backupDir, meta)))
  ) {
    snapshot = `${baseName}-${counter}${SCREENPLAY_FILE_EXTENSION}`;
    meta = `${snapshot}${MANUAL_VERSION_META_SUFFIX}`;
    counter += 1;
  }
  return { snapshotName: snapshot, metaName: meta };
}

/**
 * 为恢复回 `scripts/` 的剧本挑选不冲突文件名：
 * 原名占用时依次尝试 `<base>-恢复.screenplay`、`<base>-恢复-2.screenplay`…，保持长度上限与扩展名，绝不覆盖。
 */
async function uniqueRestoreScriptName(
  scriptsDir: string,
  originalFileName: string,
): Promise<string> {
  const ext = SCREENPLAY_FILE_EXTENSION;
  const base = originalFileName.slice(0, -ext.length);
  let candidate = originalFileName;
  let counter = 1;
  while (await entryExists(join(scriptsDir, candidate))) {
    const suffix = counter === 1 ? '-恢复' : `-恢复-${counter}`;
    const maxBaseLength = MAX_SCRIPT_FILE_NAME_LENGTH - ext.length - suffix.length;
    const trimmedBase = base.length > maxBaseLength ? base.slice(0, maxBaseLength) : base;
    candidate = `${trimmedBase}${suffix}${ext}`;
    counter += 1;
  }
  return candidate;
}

/** 创建本地文件系统仓库适配器。 */
export function createFsProjectRepository(deps: FsProjectRepositoryDeps): ProjectRepository {
  const { clock, ids } = deps;

  async function ensureScriptSummary(
    dir: string,
    fileName: string,
    text: string,
  ): Promise<ScriptSummary> {
    const info = await stat(join(dir, SCRIPTS_DIR_NAME, fileName));
    return summarize(fileName, text, info);
  }

  const repository: ProjectRepository = {
    async createProject({ parentDir, name, traceId }) {
      if (typeof parentDir !== 'string' || parentDir.trim() === '') {
        return err(invalidInput(traceId, '父目录不能为空'));
      }
      const trimmedName = name.trim();
      if (
        trimmedName === '' ||
        PROJECT_NAME_ILLEGAL.test(trimmedName) ||
        trimmedName === '.' ||
        trimmedName === '..'
      ) {
        return err(invalidPath(traceId, '项目名称包含非法字符'));
      }
      let parentStat;
      try {
        parentStat = await stat(parentDir);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      if (!parentStat.isDirectory()) {
        return err(invalidPath(traceId, '父目录不是文件夹'));
      }
      const projectDir = join(resolve(parentDir), trimmedName);
      let exists = true;
      try {
        await stat(projectDir);
      } catch {
        exists = false;
      }
      if (exists) {
        return err(createAppError({ code: 'FS_ALREADY_EXISTS', traceId }));
      }

      const createdDirs: string[] = [];
      try {
        await mkdir(projectDir, { recursive: false });
        createdDirs.push(projectDir);
        for (const sub of [SCRIPTS_DIR_NAME, EXPORTS_DIR_NAME, BACKUP_DIR_NAME, TRASH_DIR_NAME]) {
          const subDir = join(projectDir, sub);
          await mkdir(subDir, { recursive: true });
          createdDirs.push(subDir);
        }
        const now = clock.nowIso();
        const project: Project = {
          schemaVersion: PROJECT_SCHEMA_VERSION,
          id: ids.nextProjectId(),
          name: trimmedName,
          preset: 'us-feature',
          autosaveMs: DEFAULT_PROJECT_AUTOSAVE_MS,
          createdAt: now,
          updatedAt: now,
        };
        await atomicWriteFile(
          join(projectDir, PROJECT_FILE_NAME),
          `${JSON.stringify(project, null, 2)}\n`,
        );
        return ok<OpenedProject>({ project, dir: projectDir, scripts: [] });
      } catch (error) {
        for (const dir of [...createdDirs].reverse()) {
          await rm(dir, { recursive: true, force: true }).catch(() => undefined);
        }
        return err(mapWriteError(error, traceId));
      }
    },

    async openProject({ dir, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      const projectDir = resolved.value;
      let dirStat;
      try {
        dirStat = await stat(projectDir);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      if (!dirStat.isDirectory()) {
        return err(invalidPath(traceId, '路径不是文件夹'));
      }
      let raw: string;
      try {
        raw = await readFile(join(projectDir, PROJECT_FILE_NAME), 'utf8');
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'ENOENT') {
          return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId }));
        }
        return err(mapReadError(error, traceId));
      }
      const project = parseProjectManifest(raw);
      if (!project.ok) return err(project.error);
      await mkdir(join(projectDir, SCRIPTS_DIR_NAME), { recursive: true });
      const scripts = await scanScripts(projectDir, traceId);
      if (!scripts.ok) return err(scripts.error);
      return ok({ project: project.value, dir: projectDir, scripts: scripts.value });
    },

    async listScripts({ dir, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      return scanScripts(resolved.value, traceId);
    },

    async createScript({ dir, fileName, text, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeScriptFileName(fileName)) {
        return err(invalidPath(traceId, '文件名不合法'));
      }
      const scriptsDir = join(resolved.value, SCRIPTS_DIR_NAME);
      try {
        await stat(scriptsDir);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      const target = safeJoin(scriptsDir, fileName);
      if (target === null) {
        return err(invalidPath(traceId, '文件名越界'));
      }
      let exists = true;
      try {
        await stat(target);
      } catch {
        exists = false;
      }
      if (exists) {
        return err(createAppError({ code: 'FS_ALREADY_EXISTS', traceId }));
      }
      try {
        await atomicWriteFile(target, text);
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      const summary = await ensureScriptSummary(resolved.value, fileName, text);
      return ok(summary);
    },

    async deleteScript({ dir, fileName, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeScriptFileName(fileName)) {
        return err(invalidPath(traceId, '文件名不合法'));
      }
      const source = safeJoin(join(resolved.value, SCRIPTS_DIR_NAME), fileName);
      if (source === null) {
        return err(invalidPath(traceId, '文件名越界'));
      }
      try {
        await stat(source);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      const trashDir = join(resolved.value, TRASH_DIR_NAME);
      await mkdir(trashDir, { recursive: true });
      const stamp = clock.nowMs().toString(36);
      let trashName = `${stamp}__${fileName}`;
      let counter = 1;
      for (;;) {
        const candidate = join(trashDir, trashName);
        let taken = true;
        try {
          await stat(candidate);
        } catch {
          taken = false;
        }
        if (!taken) {
          await rename(source, candidate);
          return ok(null);
        }
        trashName = `${stamp}-${counter}__${fileName}`;
        counter += 1;
      }
    },

    async listTrashedScripts({ dir, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      const projectDir = resolved.value;
      const trashDir = join(projectDir, TRASH_DIR_NAME);
      let entries: readonly Dirent[];
      try {
        entries = await readdir(trashDir, { withFileTypes: true });
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'ENOENT') return ok<readonly TrashedScriptSummary[]>([]);
        return err(mapReadError(error, traceId));
      }
      const summaries: TrashedScriptSummary[] = [];
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const trashName = entry.name;
        if (!isSafeScriptTrashFileName(trashName)) continue;
        const parsed = parseScriptTrashName(trashName);
        if (parsed === null) continue;
        const sourcePath = join(trashDir, trashName);
        let info;
        try {
          info = await stat(sourcePath);
        } catch (error) {
          // 条目缺失（并发清理）时忽略；其它读取错误按既有口径映射。
          const code = (error as { code?: string }).code;
          if (code === 'ENOENT') continue;
          return err(mapReadError(error, traceId));
        }
        const deletedAtMs = parsed.deletedAtMs ?? Math.floor(info.mtimeMs);
        summaries.push({
          trashName,
          originalFileName: parsed.originalFileName,
          deletedAtMs,
          sizeBytes: info.size,
          recoverable: info.isFile(),
        });
      }
      summaries.sort((a, b) => {
        if (b.deletedAtMs !== a.deletedAtMs) return b.deletedAtMs - a.deletedAtMs;
        const byOriginal = a.originalFileName.localeCompare(b.originalFileName, 'en');
        if (byOriginal !== 0) return byOriginal;
        return a.trashName.localeCompare(b.trashName, 'en');
      });
      return ok(summaries);
    },

    async restoreTrashedScript({ dir, trashName, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      const projectDir = resolved.value;
      if (!isSafeScriptTrashFileName(trashName)) {
        return err(invalidPath(traceId, '回收条目名不合法'));
      }
      const trashDir = join(projectDir, TRASH_DIR_NAME);
      const source = safeJoin(trashDir, trashName);
      if (source === null) {
        return err(invalidPath(traceId, '回收条目越界'));
      }
      let sourceStat;
      try {
        sourceStat = await stat(source);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      if (!sourceStat.isFile()) {
        return err(invalidPath(traceId, '回收条目不是文件'));
      }
      const parsed = parseScriptTrashName(trashName);
      const separator = trashName.indexOf('__');
      const fallbackName = separator >= 0 ? trashName.slice(separator + 2) : '';
      const originalFileName = parsed?.originalFileName ?? fallbackName;
      if (!isSafeScriptFileName(originalFileName)) {
        return err(invalidPath(traceId, '回收条目原文件名不合法'));
      }
      const scriptsDir = join(projectDir, SCRIPTS_DIR_NAME);
      await mkdir(scriptsDir, { recursive: true });
      const targetName = await uniqueRestoreScriptName(scriptsDir, originalFileName);
      const target = safeJoin(scriptsDir, targetName);
      if (target === null) {
        return err(invalidPath(traceId, '目标文件名越界'));
      }
      try {
        await rename(source, target);
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      let text: string;
      try {
        text = await readFile(target, 'utf8');
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      const summary = await ensureScriptSummary(projectDir, targetName, text);
      return ok(summary);
    },

    async renameScript({ dir, fileName, newFileName, text, expectedStamp, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeScriptFileName(fileName) || !isSafeScriptFileName(newFileName)) {
        return err(invalidPath(traceId, '文件名不合法'));
      }
      if (fileName === newFileName) {
        return err(invalidInput(traceId, '新旧文件名相同'));
      }
      const scriptsDir = join(resolved.value, SCRIPTS_DIR_NAME);
      const source = safeJoin(scriptsDir, fileName);
      const target = safeJoin(scriptsDir, newFileName);
      if (source === null || target === null) {
        return err(invalidPath(traceId, '文件名越界'));
      }
      let sourceStat;
      try {
        sourceStat = await stat(source);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      if (!stampsEqual(stampFromStat(sourceStat), expectedStamp)) {
        return err(createAppError({ code: 'SAVE_CONFLICT', traceId }));
      }
      let targetExists = true;
      try {
        await stat(target);
      } catch {
        targetExists = false;
      }
      if (targetExists) {
        return err(createAppError({ code: 'FS_ALREADY_EXISTS', traceId }));
      }
      try {
        await atomicWriteFile(target, text);
        await rm(source, { force: true });
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      const summary = await ensureScriptSummary(resolved.value, newFileName, text);
      return ok<RenameScriptPayload>({ summary, text, stamp: summaryStamp(summary) });
    },

    async readScript({ dir, fileName, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeScriptFileName(fileName)) {
        return err(invalidPath(traceId, '文件名不合法'));
      }
      const target = safeJoin(join(resolved.value, SCRIPTS_DIR_NAME), fileName);
      if (target === null) {
        return err(invalidPath(traceId, '文件名越界'));
      }
      let info;
      try {
        info = await stat(target);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      let text: string;
      try {
        text = await readFile(target, 'utf8');
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      return ok<ScriptFilePayload>({ fileName, text, stamp: stampFromStat(info) });
    },

    async saveScript({ dir, fileName, scriptId, text, expectedStamp, allowOverwrite, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeScriptFileName(fileName)) {
        return err(invalidPath(traceId, '文件名不合法'));
      }
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidPath(traceId, '剧本 ID 不合法'));
      }
      const target = safeJoin(join(resolved.value, SCRIPTS_DIR_NAME), fileName);
      if (target === null) {
        return err(invalidPath(traceId, '文件名越界'));
      }
      let currentStat;
      try {
        currentStat = await stat(target);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      const currentStamp = stampFromStat(currentStat);
      const conflict =
        expectedStamp === null
          ? !allowOverwrite
          : !stampsEqual(currentStamp, expectedStamp) && !allowOverwrite;
      if (conflict) {
        return err(createAppError({ code: 'SAVE_CONFLICT', traceId }));
      }

      let oldBytes: Buffer;
      try {
        oldBytes = await readFile(target);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      // 内容幂等兜底：新旧字节完全相同 → 不写主文件、不更新自动快照、不改 stamp / mtime，直接成功返回。
      const newBytes = Buffer.from(text, 'utf8');
      if (oldBytes.equals(newBytes)) {
        return ok<SaveScriptPayload>({
          fileName,
          stamp: stampFromStat(currentStat),
          backupFileName: null,
          savedAtMs: clock.nowMs(),
        });
      }

      // 先原子写入唯一自动版本快照（内容 = 当前修改后的新文本）；失败则不动主文件。
      const backupDir = join(resolved.value, BACKUP_DIR_NAME, scriptId);
      try {
        await writeAutoVersion({
          backupRoot: join(resolved.value, BACKUP_DIR_NAME),
          scriptId,
          content: newBytes,
        });
      } catch (error) {
        return err(createAppError({ code: 'SAVE_BACKUP_FAILED', traceId, cause: error }));
      }

      try {
        await atomicWriteFile(target, text);
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      const newStat = await stat(target);
      // 清理历史多份自动快照（旧时间戳 / auto-* 等），只保留唯一 autosave.screenplay；best-effort。
      await pruneAutoVersions(backupDir, AUTO_VERSION_FILE_NAME);
      return ok<SaveScriptPayload>({
        fileName,
        stamp: stampFromStat(newStat),
        backupFileName: AUTO_VERSION_FILE_NAME,
        savedAtMs: clock.nowMs(),
      });
    },

    async listBackups({ dir, scriptId, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidPath(traceId, '剧本 ID 不合法'));
      }
      const backupDir = join(resolved.value, BACKUP_DIR_NAME, scriptId);
      let entries: string[];
      try {
        entries = await readdir(backupDir);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'ENOENT') return ok<readonly BackupInfo[]>([]);
        return err(mapReadError(error, traceId));
      }
      // 旧数据迁移清理：只保留唯一一份自动快照（已有 autosave.screenplay 则以它为准，否则保留 mtime 最新一份历史自动备份）；
      // 手动版本与 sidecar 全保留；清理失败不使列表失败。
      if (entries.some((name) => isSafeBackupFileName(name) && !isManualVersionFileName(name))) {
        await pruneAutoVersions(backupDir);
        try {
          entries = await readdir(backupDir);
        } catch {
          // 清理后重新读取失败时沿用首次枚举结果（best-effort，不使列表失败）。
        }
      }
      const backups: BackupInfo[] = [];
      for (const name of entries) {
        if (!isSafeBackupFileName(name)) continue;
        try {
          const info = await stat(join(backupDir, name));
          if (!isManualVersionFileName(name)) {
            backups.push({
              fileName: name,
              savedAtMs: info.mtimeMs,
              sizeBytes: info.size,
              kind: 'auto',
              label: null,
            });
            continue;
          }
          let label: string | null = null;
          let savedAtMs = info.mtimeMs;
          try {
            const raw = await readFile(
              join(backupDir, `${name}${MANUAL_VERSION_META_SUFFIX}`),
              'utf8',
            );
            const meta = parseManualVersionMeta(raw);
            if (meta !== null) {
              label = meta.label;
              savedAtMs = meta.createdAtMs;
            }
          } catch {
            // sidecar 缺失 / 不可读 / 非法 → 回退 mtimeMs 与 null，不影响列表。
          }
          backups.push({ fileName: name, savedAtMs, sizeBytes: info.size, kind: 'manual', label });
        } catch (error) {
          return err(mapReadError(error, traceId));
        }
      }
      backups.sort((a, b) => {
        if (b.savedAtMs !== a.savedAtMs) return b.savedAtMs - a.savedAtMs;
        return a.fileName < b.fileName ? 1 : a.fileName > b.fileName ? -1 : 0;
      });
      return ok(backups);
    },

    async readBackup({ dir, scriptId, backupFileName, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidPath(traceId, '剧本 ID 不合法'));
      }
      if (!isSafeBackupFileName(backupFileName)) {
        return err(invalidPath(traceId, '备份文件名不合法'));
      }
      const target = safeJoin(join(resolved.value, BACKUP_DIR_NAME, scriptId), backupFileName);
      if (target === null) {
        return err(invalidPath(traceId, '备份文件名越界'));
      }
      let info;
      try {
        info = await stat(target);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      let text: string;
      try {
        text = await readFile(target, 'utf8');
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      return ok<ScriptFilePayload>({ fileName: backupFileName, text, stamp: stampFromStat(info) });
    },

    async createVersion({ dir, scriptId, fileName, label, traceId }: CreateVersionRepoInput) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidPath(traceId, '剧本 ID 不合法'));
      }
      if (!isSafeScriptFileName(fileName)) {
        return err(invalidPath(traceId, '文件名不合法'));
      }

      let normalizedLabel: string | null;
      if (label === null || label === undefined) {
        normalizedLabel = null;
      } else if (typeof label === 'string') {
        const trimmed = label.trim();
        if (trimmed.length === 0) {
          normalizedLabel = null;
        } else if (trimmed.length > MAX_VERSION_LABEL_LENGTH) {
          return err(invalidInput(traceId, '版本标签过长'));
        } else {
          normalizedLabel = trimmed;
        }
      } else {
        return err(invalidInput(traceId, '版本标签类型不合法'));
      }

      const target = safeJoin(join(resolved.value, SCRIPTS_DIR_NAME), fileName);
      if (target === null) {
        return err(invalidPath(traceId, '文件名越界'));
      }
      let bytes: Buffer;
      try {
        bytes = await readFile(target);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }

      const backupDir = join(resolved.value, BACKUP_DIR_NAME, scriptId);
      await mkdir(backupDir, { recursive: true });
      const baseName = `${MANUAL_VERSION_PREFIX}${sanitizeTimestamp(clock.nowIso())}`;
      const { snapshotName, metaName } = await uniqueVersionPaths(backupDir, baseName);
      const snapshotPath = join(backupDir, snapshotName);
      const metaPath = join(backupDir, metaName);
      const createdAtMs = clock.nowMs();
      const metaJson = `${JSON.stringify({ schemaVersion: 1, label: normalizedLabel, createdAtMs }, null, 2)}\n`;

      try {
        await atomicWriteFile(snapshotPath, bytes);
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      try {
        await atomicWriteFile(metaPath, metaJson);
      } catch (error) {
        await rm(snapshotPath, { force: true }).catch(() => undefined);
        return err(mapWriteError(error, traceId));
      }

      return ok<BackupInfo>({
        fileName: snapshotName,
        savedAtMs: createdAtMs,
        sizeBytes: bytes.length,
        kind: 'manual',
        label: normalizedLabel,
      });
    },

    async deleteVersion({ dir, scriptId, versionFileName, traceId }: DeleteVersionRepoInput) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidPath(traceId, '剧本 ID 不合法'));
      }
      if (!isSafeBackupFileName(versionFileName)) {
        return err(invalidInput(traceId, '版本文件名不合法'));
      }
      const backupDir = join(resolved.value, BACKUP_DIR_NAME, scriptId);
      const target = safeJoin(backupDir, versionFileName);
      if (target === null) {
        return err(invalidPath(traceId, '版本文件名越界'));
      }
      try {
        await rm(target, { force: false });
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      // 仅手动版本带 sidecar；删除自动版本快照时只删快照本身。
      if (isManualVersionFileName(versionFileName)) {
        const metaPath = join(backupDir, `${versionFileName}${MANUAL_VERSION_META_SUFFIX}`);
        await rm(metaPath, { force: true }).catch(() => undefined);
      }
      return ok(null);
    },
  };

  return repository;
}

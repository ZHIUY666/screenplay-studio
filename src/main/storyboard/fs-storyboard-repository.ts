import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import type { Clock } from '@application/ports/clock';
import type { StoryboardRepository } from '@application/ports/storyboard-repository';
import { STORYBOARD_LIMITS } from '@core/storyboard/types';
import type { StoryboardImageMime } from '@core/storyboard/types';
import { parseStoryboard } from '@core/storyboard/format';
import { parseStoryboardXlsx } from '@core/storyboard/xlsx';
import { createAppError } from '@application/errors/app-error';
import type { AppError } from '@shared/errors';
import {
  BACKUP_DIR_NAME,
  MANUAL_VERSION_META_SUFFIX,
  MAX_VERSION_LABEL_LENGTH,
  STORYBOARD_ASSETS_DIR_NAME,
  STORYBOARD_AUTO_VERSION_FILE_NAME,
  STORYBOARD_BACKUP_PREFIX,
  STORYBOARD_BACKUP_SUBDIR,
  STORYBOARD_MANUAL_VERSION_PREFIX,
  STORYBOARDS_DIR_NAME,
} from '@shared/constants';
import {
  isManualStoryboardVersionFileName,
  isSafeOpaqueId,
  isSafeStoryboardAssetFileName,
  isSafeStoryboardBackupFileName,
  isStoryboardVersionFileName,
  storyboardFileNameFor,
} from '@shared/file-name';
import type {
  BackupInfo,
  FileStamp,
  Result,
  StoryboardAssetPayload,
  StoryboardExportFormat,
  StoryboardExportPayload,
  StoryboardFilePayload,
  StoryboardImagePayload,
  StoryboardImportImage,
  StoryboardImportPayload,
  StoryboardSaveAsset,
  StoryboardSavePayload,
} from '@shared/types';
import { err, ok } from '@shared/types';
import { atomicWriteFile } from '../persistence/atomic-writer';
import { sanitizeTimestamp } from '../persistence/backup-rotator';
import { mapReadError, mapWriteError } from '../persistence/fs-errors';

/**
 * 文件系统分镜仓库：`StoryboardRepository` 的本地适配器。
 * 不导入 Electron 静态运行时（对话框按需动态加载）；所有 IO 收口于此，
 * 错误统一映射为 AppError，不向调用方抛异常；日志与错误不含正文、标题、文件名与绝对路径。
 */

export interface FsStoryboardRepositoryDeps {
  readonly clock: Clock;
}

/** 外部分镜文件大小上限（核心 `STORYBOARD_LIMITS` 单一真相源）。 */
const MAX_IMPORT_FILE_BYTES = STORYBOARD_LIMITS.maxImportFileBytes;
/** 单次导入随附图片数量上限。 */
const MAX_IMPORT_IMAGES = STORYBOARD_LIMITS.maxImportImages;
/** 单张镜头图片大小上限。 */
const MAX_IMAGE_BYTES = STORYBOARD_LIMITS.maxImageBytes;
/** 单次导入随附图片累计大小上限。 */
const MAX_IMPORT_IMAGES_TOTAL_BYTES = STORYBOARD_LIMITS.maxImportImagesTotalBytes;

const IMAGE_MIME_BY_EXT: Readonly<Record<string, StoryboardImageMime>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const ILLEGAL_EXPORT_CHARS = /[\\/:*?"<>|]/g;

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
  return { mtimeMs: Math.floor(info.mtimeMs), size: info.size };
}

function stampsEqual(a: FileStamp, b: FileStamp): boolean {
  return a.mtimeMs === b.mtimeMs && a.size === b.size;
}

function mimeForFileName(name: string): StoryboardImageMime | null {
  return IMAGE_MIME_BY_EXT[extname(name).toLowerCase()] ?? null;
}

async function entryExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

/** ISO 时间戳 → `YYYYMMDD-HHmmss`（本地/UTC 均可，供备份文件名使用）。 */
function backupStamp(iso: string): string {
  const date = iso.slice(0, 10).replace(/-/g, '');
  const time = iso.slice(11, 19).replace(/:/g, '');
  return `${date}-${time}`;
}

/** 为备份目录挑选不与既有文件重名的文件名；同秒冲突追加 `-1`、`-2`…。 */
async function uniqueBackupName(backupDir: string, stamp: string): Promise<string> {
  let candidate = `${STORYBOARD_BACKUP_PREFIX}${stamp}.storyboard`;
  let counter = 1;
  while (await entryExists(join(backupDir, candidate))) {
    candidate = `${STORYBOARD_BACKUP_PREFIX}${stamp}-${counter}.storyboard`;
    counter += 1;
  }
  return candidate;
}

/** 把现有分镜内容原子写入备份目录；返回备份文件名。失败由调用方映射为 SAVE_BACKUP_FAILED。 */
async function writeBackup(backupDir: string, content: Buffer, clock: Clock): Promise<string> {
  const backupName = await uniqueBackupName(backupDir, backupStamp(clock.nowIso()));
  if (!isSafeStoryboardBackupFileName(backupName)) {
    throw new Error('invalid backup file name');
  }
  await atomicWriteFile(join(backupDir, backupName), content);
  return backupName;
}

interface ManualStoryboardVersionMeta {
  readonly label: string | null;
  readonly createdAtMs: number;
}

/** 严格解析手动分镜版本 sidecar；缺失 / 非法 / 字段越界时返回 null（回退 mtimeMs 与 null）。 */
function parseManualVersionMeta(raw: string): ManualStoryboardVersionMeta | null {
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
  ) {
    return null;
  }
  if (obj.label !== null && typeof obj.label !== 'string') return null;
  if (
    typeof obj.label === 'string' &&
    (obj.label.length === 0 || obj.label.length > MAX_VERSION_LABEL_LENGTH)
  ) {
    return null;
  }
  return { label: obj.label, createdAtMs: obj.createdAtMs };
}

/** 为手动分镜版本挑选不与快照 / sidecar 重名的文件名；同毫秒冲突追加 `-1`、`-2`…。 */
async function uniqueManualVersionPaths(
  backupDir: string,
  baseName: string,
): Promise<{ snapshotName: string; metaName: string }> {
  let snapshot = `${baseName}.storyboard`;
  let meta = `${snapshot}${MANUAL_VERSION_META_SUFFIX}`;
  let counter = 1;
  while (
    (await entryExists(join(backupDir, snapshot))) ||
    (await entryExists(join(backupDir, meta)))
  ) {
    snapshot = `${baseName}-${counter}.storyboard`;
    meta = `${snapshot}${MANUAL_VERSION_META_SUFFIX}`;
    counter += 1;
  }
  return { snapshotName: snapshot, metaName: meta };
}

/** 校验手动版本标签：空白归一化为 null，超长 / 类型非法返回 'invalid'。 */
function normalizeVersionLabel(label: string | null | undefined): string | null | 'invalid' {
  if (label === null || label === undefined) return null;
  if (typeof label !== 'string') return 'invalid';
  const trimmed = label.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_VERSION_LABEL_LENGTH) return 'invalid';
  return trimmed;
}

/** 收集源文件同目录（非递归）的白名单图片，按文件名排序并受数量 / 累计大小上限约束；超限跳过不报错。 */
async function collectImportImages(dir: string): Promise<StoryboardImportImage[]> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return [];
  }
  const candidates = entries
    .filter((name) => mimeForFileName(name) !== null)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const images: StoryboardImportImage[] = [];
  let totalBytes = 0;
  for (const name of candidates) {
    if (images.length >= MAX_IMPORT_IMAGES) break;
    const full = join(dir, name);
    let info;
    try {
      info = await stat(full);
    } catch {
      continue;
    }
    if (!info.isFile() || info.size > MAX_IMAGE_BYTES) continue;
    let bytes: Buffer;
    try {
      bytes = await readFile(full);
    } catch {
      continue;
    }
    if (totalBytes + bytes.length > MAX_IMPORT_IMAGES_TOTAL_BYTES) continue;
    totalBytes += bytes.length;
    images.push({
      ref: name,
      mimeType: mimeForFileName(name)!,
      base64: bytes.toString('base64'),
      sizeBytes: bytes.length,
    });
  }
  return images;
}

/** 净化导出文件名：去路径分隔符与非法字符，空结果回退 `storyboard`；强制扩展名与格式一致。 */
function sanitizeExportFileName(input: string, format: StoryboardExportFormat): string {
  const ext = format === 'storyboard' ? '.storyboard' : format === 'csv' ? '.csv' : '.xlsx';
  const cleaned = input.replace(ILLEGAL_EXPORT_CHARS, '').trim();
  const base = cleaned.length > 0 ? cleaned : 'storyboard';
  const dotIndex = base.lastIndexOf('.');
  const stem = dotIndex >= 0 ? base.slice(0, dotIndex) : base;
  return `${stem}${ext}`;
}

/** 创建本地文件系统分镜仓库适配器。 */
export function createFsStoryboardRepository(
  deps: FsStoryboardRepositoryDeps,
): StoryboardRepository {
  const { clock } = deps;

  /** 解码并校验保存入参中的图片资产；非法输入返回错误，不写盘。 */
  function validateAssets(
    assets: readonly StoryboardSaveAsset[],
    traceId: string,
  ): Result<ReadonlyArray<{ fileName: string; bytes: Buffer }>, AppError> {
    if (assets.length > MAX_IMPORT_IMAGES) {
      return err(createAppError({ code: 'STORYBOARD_IMPORT_TOO_LARGE', traceId }));
    }
    const decoded: Array<{ fileName: string; bytes: Buffer }> = [];
    let totalBytes = 0;
    for (const asset of assets) {
      if (!isSafeStoryboardAssetFileName(asset.fileName)) {
        return err(invalidInput(traceId, '图片文件名不合法'));
      }
      const bytes = Buffer.from(asset.base64, 'base64');
      if (bytes.length === 0) {
        return err(invalidInput(traceId, '图片内容为空'));
      }
      if (bytes.length > MAX_IMAGE_BYTES) {
        return err(createAppError({ code: 'STORYBOARD_IMPORT_TOO_LARGE', traceId }));
      }
      totalBytes += bytes.length;
      if (totalBytes > MAX_IMPORT_IMAGES_TOTAL_BYTES) {
        return err(createAppError({ code: 'STORYBOARD_IMPORT_TOO_LARGE', traceId }));
      }
      decoded.push({ fileName: asset.fileName, bytes });
    }
    return ok(decoded);
  }

  const repository: StoryboardRepository = {
    async readStoryboard({ dir, scriptId, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidInput(traceId, '分镜 ID 不合法'));
      }
      const fileName = storyboardFileNameFor(scriptId);
      const target = safeJoin(join(resolved.value, STORYBOARDS_DIR_NAME), fileName);
      if (target === null) {
        return err(invalidPath(traceId, '分镜文件名越界'));
      }
      let info;
      try {
        info = await stat(target);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'ENOENT') return ok(null);
        return err(mapReadError(error, traceId));
      }
      let text: string;
      try {
        text = await readFile(target, 'utf8');
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      return ok<StoryboardFilePayload>({ fileName, text, stamp: stampFromStat(info) });
    },

    async saveStoryboard({
      dir,
      scriptId,
      text,
      expectedStamp,
      allowOverwrite,
      createBackup,
      assets,
      traceId,
    }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidInput(traceId, '分镜 ID 不合法'));
      }

      const validated = validateAssets(assets, traceId);
      if (!validated.ok) return validated;
      const decodedAssets = validated.value;

      // 资产先写：任一资产写入失败则不写主分镜文件。
      const assetsDir = join(
        resolved.value,
        STORYBOARDS_DIR_NAME,
        STORYBOARD_ASSETS_DIR_NAME,
        scriptId,
      );
      try {
        await mkdir(assetsDir, { recursive: true });
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      for (const asset of decodedAssets) {
        const target = safeJoin(assetsDir, asset.fileName);
        if (target === null) {
          return err(invalidPath(traceId, '图片文件名越界'));
        }
        let existing: Buffer | null = null;
        try {
          existing = await readFile(target);
        } catch {
          existing = null;
        }
        if (existing !== null && existing.equals(asset.bytes)) continue;
        try {
          await atomicWriteFile(target, asset.bytes);
        } catch (error) {
          return err(mapWriteError(error, traceId));
        }
      }

      const fileName = storyboardFileNameFor(scriptId);
      const mainTarget = safeJoin(join(resolved.value, STORYBOARDS_DIR_NAME), fileName);
      if (mainTarget === null) {
        return err(invalidPath(traceId, '分镜文件名越界'));
      }

      let existingStat: Awaited<ReturnType<typeof stat>> | null = null;
      let existingBytes: Buffer | null = null;
      try {
        existingStat = await stat(mainTarget);
        existingBytes = await readFile(mainTarget);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code !== 'ENOENT') return err(mapReadError(error, traceId));
      }

      const newBytes = Buffer.from(text, 'utf8');

      // 幂等：新旧字节完全相同 → 不写盘、不备份，返回现有 stamp。
      if (existingBytes !== null && existingBytes.equals(newBytes)) {
        return ok<StoryboardSavePayload>({
          fileName,
          stamp: stampFromStat(existingStat!),
          backupFileName: null,
          savedAtMs: clock.nowMs(),
        });
      }

      // 冲突：现有存在而未要求覆盖；或现有不存在却携带非空 expectedStamp；或戳不一致。
      const conflict =
        existingStat === null
          ? expectedStamp !== null
          : expectedStamp === null || !stampsEqual(stampFromStat(existingStat), expectedStamp);
      if (conflict && !allowOverwrite) {
        return err(createAppError({ code: 'SAVE_CONFLICT', traceId }));
      }

      let backupFileName: string | null = null;
      if (createBackup && existingStat !== null && existingBytes !== null) {
        const backupDir = join(resolved.value, BACKUP_DIR_NAME, scriptId, STORYBOARD_BACKUP_SUBDIR);
        try {
          await mkdir(backupDir, { recursive: true });
          backupFileName = await writeBackup(backupDir, existingBytes, clock);
        } catch (error) {
          return err(createAppError({ code: 'SAVE_BACKUP_FAILED', traceId, cause: error }));
        }
      }

      // 每次真实保存先原子刷新唯一自动版本快照（内容 = 本次最新文本）；失败则不动正文件。
      try {
        const backupDir = join(
          resolved.value,
          BACKUP_DIR_NAME,
          scriptId,
          STORYBOARD_BACKUP_SUBDIR,
        );
        await mkdir(backupDir, { recursive: true });
        await atomicWriteFile(join(backupDir, STORYBOARD_AUTO_VERSION_FILE_NAME), newBytes);
      } catch (error) {
        return err(createAppError({ code: 'SAVE_BACKUP_FAILED', traceId, cause: error }));
      }

      try {
        await atomicWriteFile(mainTarget, text);
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      const newStat = await stat(mainTarget);
      return ok<StoryboardSavePayload>({
        fileName,
        stamp: stampFromStat(newStat),
        backupFileName,
        savedAtMs: clock.nowMs(),
      });
    },

    async readAsset({ dir, scriptId, assetFileName, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidInput(traceId, '分镜 ID 不合法'));
      }
      if (!isSafeStoryboardAssetFileName(assetFileName)) {
        return err(invalidInput(traceId, '图片文件名不合法'));
      }
      const assetsDir = join(
        resolved.value,
        STORYBOARDS_DIR_NAME,
        STORYBOARD_ASSETS_DIR_NAME,
        scriptId,
      );
      const target = safeJoin(assetsDir, assetFileName);
      if (target === null) {
        return err(invalidPath(traceId, '图片文件名越界'));
      }
      let bytes: Buffer;
      try {
        bytes = await readFile(target);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      const mimeType = mimeForFileName(assetFileName);
      if (mimeType === null) {
        return err(invalidInput(traceId, '图片类型不合法'));
      }
      return ok<StoryboardAssetPayload>({ mimeType, base64: bytes.toString('base64') });
    },

    async pickImport({ traceId }) {
      const envPath = process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT;
      let filePath: string | null;
      if (envPath !== undefined && envPath !== '') {
        filePath = envPath;
      } else {
        const { dialog } = await import('electron');
        const choice = await dialog.showOpenDialog({
          properties: ['openFile'],
          title: '选择分镜文件',
          filters: [{ name: '分镜文件', extensions: ['storyboard', 'csv', 'xlsx'] }],
        });
        if (choice.canceled) return ok(null);
        filePath = choice.filePaths[0] ?? null;
      }
      if (filePath === null) return ok(null);

      const fileName = basename(filePath);
      const ext = extname(filePath).toLowerCase();
      const format: StoryboardExportFormat | null =
        ext === '.storyboard'
          ? 'storyboard'
          : ext === '.csv'
            ? 'csv'
            : ext === '.xlsx'
              ? 'xlsx'
              : null;
      if (format === null) {
        return err(createAppError({ code: 'STORYBOARD_IMPORT_UNSUPPORTED', traceId }));
      }

      let bytes: Buffer;
      try {
        bytes = await readFile(filePath);
      } catch {
        return err(createAppError({ code: 'IMPORT_READ_FAILED', traceId }));
      }
      if (bytes.length > MAX_IMPORT_FILE_BYTES) {
        return err(createAppError({ code: 'STORYBOARD_IMPORT_TOO_LARGE', traceId }));
      }

      let text: string;
      if (format === 'xlsx') {
        const parsed = parseStoryboardXlsx(new Uint8Array(bytes));
        if (parsed.diagnostics.some((diag) => diag.severity === 'error')) {
          return err(createAppError({ code: 'STORYBOARD_IMPORT_UNSUPPORTED', traceId }));
        }
        text = parsed.csvText;
      } else {
        text = new TextDecoder('utf-8').decode(bytes);
      }
      const images = await collectImportImages(dirname(filePath));
      return ok<StoryboardImportPayload>({
        fileName,
        format,
        text,
        sizeBytes: bytes.length,
        images,
      });
    },

    async pickImage({ dir, scriptId, shotId, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidInput(traceId, '分镜 ID 不合法'));
      }
      if (!isSafeOpaqueId(shotId)) {
        return err(invalidInput(traceId, '镜头 ID 不合法'));
      }

      const envPath = process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMAGE;
      let filePath: string | null;
      if (envPath !== undefined && envPath !== '') {
        filePath = envPath;
      } else {
        const { dialog } = await import('electron');
        const choice = await dialog.showOpenDialog({
          properties: ['openFile'],
          title: '选择镜头图片',
          filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        });
        if (choice.canceled) return ok(null);
        filePath = choice.filePaths[0] ?? null;
      }
      if (filePath === null) return ok(null);

      const mimeType = mimeForFileName(filePath);
      if (mimeType === null) {
        return err(createAppError({ code: 'STORYBOARD_IMPORT_UNSUPPORTED', traceId }));
      }

      let bytes: Buffer;
      try {
        bytes = await readFile(filePath);
      } catch {
        return err(createAppError({ code: 'IMPORT_READ_FAILED', traceId }));
      }
      if (bytes.length > MAX_IMAGE_BYTES) {
        return err(createAppError({ code: 'STORYBOARD_IMPORT_TOO_LARGE', traceId }));
      }

      const assetsDir = join(
        resolved.value,
        STORYBOARDS_DIR_NAME,
        STORYBOARD_ASSETS_DIR_NAME,
        scriptId,
      );
      try {
        await mkdir(assetsDir, { recursive: true });
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      const assetFileName = `${shotId}${extname(filePath).toLowerCase()}`;
      const target = safeJoin(assetsDir, assetFileName);
      if (target === null) {
        return err(invalidPath(traceId, '图片文件名越界'));
      }
      try {
        await atomicWriteFile(target, bytes);
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      return ok<StoryboardImagePayload>({
        assetFileName,
        mimeType,
        base64: bytes.toString('base64'),
        sizeBytes: bytes.length,
      });
    },

    async exportStoryboard({ fileName, format, text, traceId }) {
      const safeName = sanitizeExportFileName(fileName, format);
      const envDir = process.env.SCREENPLAY_E2E_SAVE_STORYBOARD_DIR;
      let targetPath: string | null;
      if (envDir !== undefined && envDir !== '') {
        try {
          await mkdir(envDir, { recursive: true });
        } catch (error) {
          return err(mapWriteError(error, traceId));
        }
        targetPath = join(envDir, safeName);
      } else {
        const { dialog } = await import('electron');
        const filters =
          format === 'storyboard'
            ? [{ name: '分镜文件', extensions: ['storyboard'] }]
            : format === 'csv'
              ? [{ name: 'CSV 文件', extensions: ['csv'] }]
              : [{ name: 'Excel 文件', extensions: ['xlsx'] }];
        const choice = await dialog.showSaveDialog({
          title: '导出分镜',
          defaultPath: safeName,
          filters,
        });
        targetPath = choice.canceled ? null : (choice.filePath ?? null);
      }
      if (targetPath === null) return ok<StoryboardExportPayload>({ filePath: null });

      // xlsx 的 `text` 是 base64 编码的二进制内容，先解码再按字节落盘；其它格式仍按 UTF-8 文本写。
      const data = format === 'xlsx' ? Buffer.from(text, 'base64') : text;
      try {
        await atomicWriteFile(targetPath, data);
      } catch (error) {
        return err(createAppError({ code: 'STORYBOARD_EXPORT_FAILED', traceId, cause: error }));
      }
      return ok<StoryboardExportPayload>({ filePath: targetPath });
    },

    async listVersions({ dir, scriptId, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidInput(traceId, '分镜 ID 不合法'));
      }
      const backupDir = join(
        resolved.value,
        BACKUP_DIR_NAME,
        scriptId,
        STORYBOARD_BACKUP_SUBDIR,
      );
      let entries: string[];
      try {
        entries = await readdir(backupDir);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'ENOENT') return ok<readonly BackupInfo[]>([]);
        return err(mapReadError(error, traceId));
      }
      const versions: BackupInfo[] = [];
      for (const name of entries) {
        if (!isStoryboardVersionFileName(name)) continue;
        let info;
        try {
          info = await stat(join(backupDir, name));
        } catch (error) {
          return err(mapReadError(error, traceId));
        }
        if (!info.isFile()) continue;
        if (!isManualStoryboardVersionFileName(name)) {
          versions.push({
            fileName: name,
            savedAtMs: Math.floor(info.mtimeMs),
            sizeBytes: info.size,
            kind: 'auto',
            label: null,
          });
          continue;
        }
        let label: string | null = null;
        let savedAtMs = Math.floor(info.mtimeMs);
        try {
          const raw = await readFile(join(backupDir, `${name}${MANUAL_VERSION_META_SUFFIX}`), 'utf8');
          const meta = parseManualVersionMeta(raw);
          if (meta !== null) {
            label = meta.label;
            savedAtMs = meta.createdAtMs;
          }
        } catch {
          // sidecar 缺失 / 不可读 / 非法 → 回退 mtimeMs 与 null，不影响列表。
        }
        versions.push({
          fileName: name,
          savedAtMs,
          sizeBytes: info.size,
          kind: 'manual',
          label,
        });
      }
      versions.sort((a, b) => {
        if (b.savedAtMs !== a.savedAtMs) return b.savedAtMs - a.savedAtMs;
        return a.fileName < b.fileName ? 1 : a.fileName > b.fileName ? -1 : 0;
      });
      return ok(versions);
    },

    async readVersion({ dir, scriptId, versionFileName, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidInput(traceId, '分镜 ID 不合法'));
      }
      if (!isStoryboardVersionFileName(versionFileName)) {
        return err(invalidInput(traceId, '版本文件名不合法'));
      }
      const backupDir = join(
        resolved.value,
        BACKUP_DIR_NAME,
        scriptId,
        STORYBOARD_BACKUP_SUBDIR,
      );
      const target = safeJoin(backupDir, versionFileName);
      if (target === null) {
        return err(invalidPath(traceId, '版本文件名越界'));
      }
      let info;
      try {
        info = await stat(target);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      if (!info.isFile()) {
        return err(createAppError({ code: 'FS_NOT_FOUND', traceId }));
      }
      let text: string;
      try {
        text = await readFile(target, 'utf8');
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      return ok<StoryboardFilePayload>({
        fileName: versionFileName,
        text,
        stamp: stampFromStat(info),
      });
    },

    async createVersion({ dir, scriptId, label, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidInput(traceId, '分镜 ID 不合法'));
      }
      const normalizedLabel = normalizeVersionLabel(label);
      if (normalizedLabel === 'invalid') {
        return err(invalidInput(traceId, '版本标签不合法'));
      }
      const fileName = storyboardFileNameFor(scriptId);
      const mainTarget = safeJoin(join(resolved.value, STORYBOARDS_DIR_NAME), fileName);
      if (mainTarget === null) {
        return err(invalidPath(traceId, '分镜文件名越界'));
      }
      let bytes: Buffer;
      try {
        bytes = await readFile(mainTarget);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }

      const backupDir = join(
        resolved.value,
        BACKUP_DIR_NAME,
        scriptId,
        STORYBOARD_BACKUP_SUBDIR,
      );
      try {
        await mkdir(backupDir, { recursive: true });
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      const baseName = `${STORYBOARD_MANUAL_VERSION_PREFIX}${sanitizeTimestamp(clock.nowIso())}`;
      const { snapshotName, metaName } = await uniqueManualVersionPaths(backupDir, baseName);
      const snapshotPath = join(backupDir, snapshotName);
      const metaPath = join(backupDir, metaName);
      const createdAtMs = clock.nowMs();
      const metaJson = `${JSON.stringify(
        { schemaVersion: 1, label: normalizedLabel, createdAtMs },
        null,
        2,
      )}\n`;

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

    async deleteVersion({ dir, scriptId, versionFileName, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidInput(traceId, '分镜 ID 不合法'));
      }
      if (!isStoryboardVersionFileName(versionFileName)) {
        return err(invalidInput(traceId, '版本文件名不合法'));
      }
      const backupDir = join(
        resolved.value,
        BACKUP_DIR_NAME,
        scriptId,
        STORYBOARD_BACKUP_SUBDIR,
      );
      const target = safeJoin(backupDir, versionFileName);
      if (target === null) {
        return err(invalidPath(traceId, '版本文件名越界'));
      }
      try {
        await rm(target, { force: false });
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      // 仅手动版本带 sidecar；删除自动快照 / 历史安全备份时只删快照本身。
      if (isManualStoryboardVersionFileName(versionFileName)) {
        const metaPath = join(backupDir, `${versionFileName}${MANUAL_VERSION_META_SUFFIX}`);
        await rm(metaPath, { force: true }).catch(() => undefined);
      }
      return ok(null);
    },

    async restoreVersion({ dir, scriptId, versionFileName, traceId }) {
      const resolved = resolveProjectDir(dir, traceId);
      if (!resolved.ok) return resolved;
      if (!isSafeOpaqueId(scriptId)) {
        return err(invalidInput(traceId, '分镜 ID 不合法'));
      }
      if (!isStoryboardVersionFileName(versionFileName)) {
        return err(invalidInput(traceId, '版本文件名不合法'));
      }
      const backupDir = join(
        resolved.value,
        BACKUP_DIR_NAME,
        scriptId,
        STORYBOARD_BACKUP_SUBDIR,
      );
      const sourcePath = safeJoin(backupDir, versionFileName);
      if (sourcePath === null) {
        return err(invalidPath(traceId, '版本文件名越界'));
      }
      let bytes: Buffer;
      try {
        bytes = await readFile(sourcePath);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      const text = new TextDecoder('utf-8').decode(bytes);
      const parsed = parseStoryboard(text);
      if (!parsed.ok) {
        return err(invalidInput(traceId, '版本内容已损坏，无法切换'));
      }

      const fileName = storyboardFileNameFor(scriptId);
      const storyboardsDir = join(resolved.value, STORYBOARDS_DIR_NAME);
      const mainTarget = safeJoin(storyboardsDir, fileName);
      if (mainTarget === null) {
        return err(invalidPath(traceId, '分镜文件名越界'));
      }
      try {
        await mkdir(storyboardsDir, { recursive: true });
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      // 同步刷新唯一自动快照（切换到手动版本后自动快照跟随最新已落盘内容）；失败则不动正文件。
      if (versionFileName !== STORYBOARD_AUTO_VERSION_FILE_NAME) {
        try {
          await atomicWriteFile(join(backupDir, STORYBOARD_AUTO_VERSION_FILE_NAME), bytes);
        } catch (error) {
          return err(createAppError({ code: 'SAVE_BACKUP_FAILED', traceId, cause: error }));
        }
      }
      try {
        await atomicWriteFile(mainTarget, bytes);
      } catch (error) {
        return err(mapWriteError(error, traceId));
      }
      let newStat;
      try {
        newStat = await stat(mainTarget);
      } catch (error) {
        return err(mapReadError(error, traceId));
      }
      return ok<StoryboardFilePayload>({
        fileName,
        text,
        stamp: stampFromStat(newStat),
      });
    },
  };

  return repository;
}

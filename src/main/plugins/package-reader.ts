import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import {
  isSafeRelativePluginPath,
  validatePluginManifest,
  type PluginManifest,
} from '@core/plugins/manifest';
import { createPluginError } from '@application/plugins/plugin-errors';

/**
 * 安装包安全读取与暂存：本地 zip / 文件夹。
 * 硬限制（防 zip 炸弹 / 路径穿越 / 符号链接）：
 * - zip 原始文件 ≤ 5MB；解压后总大小 ≤ 20MB；文件数 ≤ 200
 * - plugin.json ≤ 256KB；进程入口 ≤ 2MB；技能 md ≤ 256KB；条目路径 ≤ 200 字符
 * 校验失败全部收敛为 AppError，不向 UI 暴露绝对路径 / 包内正文。
 */

export const PKG_ZIP_MAX_BYTES = 5 * 1024 * 1024;
export const PKG_EXTRACTED_MAX_BYTES = 20 * 1024 * 1024;
export const PKG_MAX_FILES = 200;
export const PKG_MANIFEST_MAX_BYTES = 256 * 1024;
export const PKG_ENTRY_MAX_BYTES = 2 * 1024 * 1024;
export const PKG_SKILL_MAX_BYTES = 256 * 1024;
export const PKG_PATH_MAX = 200;

const UNIX_SYMLINK_MODE = 0o120000;
const UNIX_FILE_TYPE_MASK = 0o170000;

export interface StagedPackage {
  readonly stagingDir: string;
  readonly manifest: PluginManifest;
  readonly manifestSha256: string;
  readonly fileCount: number;
  readonly packageSizeBytes: number;
}

export interface ReadPackageInput {
  readonly sourcePath: string;
  readonly kind: 'zip' | 'folder';
  readonly appVersion: string;
  readonly traceId: string;
  readonly stagingDir: string;
}

function ioFailed(error: unknown, traceId: string, message: string): never {
  throw createPluginError('PLUGIN_IO_FAILED', message, traceId);
}

function packageUnsafe(traceId: string, message: string): never {
  throw createPluginError('PLUGIN_PACKAGE_UNSAFE', message, traceId);
}

/** 校验条目路径：拒绝绝对路径 / 盘符 / UNC / 反斜杠 / `.` / `..` / 空段 / 超长。 */
function assertSafeEntryPath(name: string, traceId: string): asserts name is string {
  if (name.length === 0 || name.length > PKG_PATH_MAX) {
    packageUnsafe(traceId, '插件包条目路径为空或超出长度限制。');
  }
  if (!isSafeRelativePluginPath(name)) {
    packageUnsafe(traceId, '插件包包含非法路径（绝对路径、盘符、UNC 或路径穿越）。');
  }
}

/** 把包内相对路径解析到根目录内；越界返回 null。 */
export function resolveInside(rootDir: string, relPath: string): string | null {
  if (!isSafeRelativePluginPath(relPath)) return null;
  const full = resolve(rootDir, relPath);
  const rel = relative(rootDir, full);
  if (rel.length === 0 || rel.startsWith('..')) return null;
  return full;
}

interface ZipCounter {
  count: number;
  bytes: number;
}

function validateZipEntry(name: string, attrs: number, counter: ZipCounter, traceId: string): void {
  assertSafeEntryPath(name, traceId);
  const unixMode = (attrs >>> 16) & UNIX_FILE_TYPE_MASK;
  if (unixMode === UNIX_SYMLINK_MODE) {
    packageUnsafe(traceId, '插件包包含符号链接，已拒绝。');
  }
  counter.count += 1;
  if (counter.count > PKG_MAX_FILES) {
    packageUnsafe(traceId, `插件包文件数超出上限（${PKG_MAX_FILES}）。`);
  }
  if (counter.bytes > PKG_EXTRACTED_MAX_BYTES) {
    packageUnsafe(traceId, `插件包解压后总大小超出上限（20MB）。`);
  }
}

async function stageZip(input: ReadPackageInput, bytes: Uint8Array, counter: ZipCounter): Promise<void> {
  let archive: Record<string, Uint8Array>;
  try {
    archive = unzipSync(bytes, {
      filter: (info) => {
        validateZipEntry(info.name, info.attrs ?? 0, counter, input.traceId);
        const original = info.originalSize ?? 0;
        counter.bytes += original;
        return true;
      },
    }) as Record<string, Uint8Array>;
  } catch (error) {
    if (isPackageUnsafe(error)) throw error;
    packageUnsafe(input.traceId, '插件压缩包已损坏或格式不合法。');
  }

  await mkdir(input.stagingDir, { recursive: true });
  let written = 0;
  for (const [name, content] of Object.entries(archive)) {
    if (name.endsWith('/')) continue; // 目录条目
    assertSafeEntryPath(name, input.traceId);
    if (content.length > PKG_ENTRY_MAX_BYTES) {
      packageUnsafe(input.traceId, `插件包单文件超出大小限制（${name}）。`);
    }
    const target = resolveInside(input.stagingDir, name);
    if (target === null) {
      packageUnsafe(input.traceId, '插件包条目解压后越出暂存目录。');
    }
    await mkdir(join(target, '..'), { recursive: true });
    await writeFile(target, content);
    written += 1;
  }
  if (written === 0) {
    packageUnsafe(input.traceId, '插件包内没有可用文件。');
  }
}

async function collectFolder(sourceDir: string, traceId: string, counter: ZipCounter): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await readdir(sourceDir, { withFileTypes: true });
  } catch (error) {
    ioFailed(error, traceId, '插件源目录读取失败，请确认目录可访问后重试。');
  }
  for (const entry of entries) {
    const full = join(sourceDir, entry.name);
    assertSafeEntryPath(entry.name, traceId);
    if (entry.isSymbolicLink()) {
      packageUnsafe(traceId, '插件目录包含符号链接，已拒绝。');
    }
    if (entry.isDirectory()) {
      await collectFolder(full, traceId, counter);
    } else if (entry.isFile()) {
      counter.count += 1;
      if (counter.count > PKG_MAX_FILES) {
        packageUnsafe(traceId, `插件包文件数超出上限（${PKG_MAX_FILES}）。`);
      }
      let size: number;
      try {
        size = (await lstat(full)).size;
      } catch (error) {
        ioFailed(error, traceId, '插件源文件读取失败，请确认目录可访问后重试。');
      }
      counter.bytes += size;
      if (counter.bytes > PKG_EXTRACTED_MAX_BYTES) {
        packageUnsafe(traceId, `插件包解压后总大小超出上限（20MB）。`);
      }
    }
  }
}

async function stageFolder(input: ReadPackageInput, counter: ZipCounter): Promise<void> {
  let sourceStat;
  try {
    sourceStat = await lstat(input.sourcePath);
  } catch (error) {
    ioFailed(error, input.traceId, '插件源目录读取失败，请确认目录可访问后重试。');
  }
  if (sourceStat.isSymbolicLink()) {
    packageUnsafe(input.traceId, '插件源目录是符号链接，已拒绝。');
  }
  if (!sourceStat.isDirectory()) {
    packageUnsafe(input.traceId, '所选插件包不是有效文件夹。');
  }
  await collectFolder(input.sourcePath, input.traceId, counter);
  await mkdir(input.stagingDir, { recursive: true });
  // 复制到暂存目录（不修改源目录）。
  await cp(input.sourcePath, input.stagingDir, {
    recursive: true,
    filter: (_src, _dest) => true,
  });
}

function isPackageUnsafe(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'PLUGIN_PACKAGE_UNSAFE'
  );
}

async function readManifestBytes(stagingDir: string, traceId: string): Promise<Buffer> {
  const manifestPath = join(stagingDir, 'plugin.json');
  let bytes: Buffer;
  try {
    bytes = await readFile(manifestPath);
  } catch {
    throw createPluginError('PLUGIN_MANIFEST_INVALID', '插件包根目录缺少 plugin.json 清单文件。', traceId);
  }
  if (bytes.length > PKG_MANIFEST_MAX_BYTES) {
    packageUnsafe(traceId, 'plugin.json 超出大小限制（256KB）。');
  }
  return bytes;
}

async function verifyContributionFiles(manifest: PluginManifest, stagingDir: string, traceId: string): Promise<void> {
  for (const skill of manifest.contributes.skills) {
    const target = resolveInside(stagingDir, skill.path);
    if (target === null) {
      throw createPluginError('PLUGIN_MANIFEST_INVALID', `技能文件路径不合法：${skill.id}。`, traceId);
    }
    let size: number;
    try {
      size = (await lstat(target)).size;
    } catch {
      throw createPluginError('PLUGIN_MANIFEST_INVALID', `技能文件不存在：${skill.id}。`, traceId);
    }
    if (size > PKG_SKILL_MAX_BYTES) {
      packageUnsafe(traceId, `技能文件超出大小限制（${skill.id}）。`);
    }
  }
  if (manifest.entry !== null) {
    const target = resolveInside(stagingDir, manifest.entry);
    if (target === null) {
      throw createPluginError('PLUGIN_MANIFEST_INVALID', '插件入口路径不合法。', traceId);
    }
    let size: number;
    try {
      size = (await lstat(target)).size;
    } catch {
      throw createPluginError('PLUGIN_MANIFEST_INVALID', '插件入口文件不存在。', traceId);
    }
    if (size > PKG_ENTRY_MAX_BYTES) {
      packageUnsafe(traceId, '插件入口文件超出大小限制（2MB）。');
    }
  }
}

/**
 * 读取并暂存安装包：安全解压/复制到 `stagingDir`，校验清单与贡献点文件。
 * 任何失败都会 best-effort 清理暂存目录，不留下半成品。
 */
export async function readAndStagePackage(input: ReadPackageInput): Promise<StagedPackage> {
  const counter: ZipCounter = { count: 0, bytes: 0 };
  let cleaned = false;
  const cleanup = async (): Promise<void> => {
    if (cleaned) return;
    cleaned = true;
    await rm(input.stagingDir, { recursive: true, force: true }).catch(() => undefined);
  };

  try {
    if (input.kind === 'zip') {
      let bytes: Uint8Array;
      try {
        bytes = await readFile(input.sourcePath);
      } catch (error) {
        ioFailed(error, input.traceId, '插件安装包读取失败，请确认文件可访问后重试。');
      }
      if (bytes.length > PKG_ZIP_MAX_BYTES) {
        packageUnsafe(input.traceId, '插件压缩包超出大小限制（5MB）。');
      }
      await stageZip(input, bytes, counter);
    } else {
      await stageFolder(input, counter);
    }

    const manifestBytes = await readManifestBytes(input.stagingDir, input.traceId);
    let raw: unknown;
    try {
      raw = JSON.parse(manifestBytes.toString('utf8')) as unknown;
    } catch {
      throw createPluginError('PLUGIN_MANIFEST_INVALID', 'plugin.json 不是合法 JSON。', input.traceId);
    }
    const validation = validatePluginManifest(raw, { appVersion: input.appVersion });
    if (!validation.ok) {
      throw createPluginError(validation.code, validation.message, input.traceId);
    }
    const manifest = validation.manifest;
    await verifyContributionFiles(manifest, input.stagingDir, input.traceId);

    const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex');

    let fileCount = 0;
    let packageSizeBytes = 0;
    await countFiles(input.stagingDir, (size) => {
      fileCount += 1;
      packageSizeBytes += size;
    });
    if (packageSizeBytes > PKG_EXTRACTED_MAX_BYTES) {
      packageUnsafe(input.traceId, '插件包解压后总大小超出上限（20MB）。');
    }
    if (fileCount > PKG_MAX_FILES) {
      packageUnsafe(input.traceId, `插件包文件数超出上限（${PKG_MAX_FILES}）。`);
    }

    return {
      stagingDir: input.stagingDir,
      manifest,
      manifestSha256,
      fileCount,
      packageSizeBytes,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

async function countFiles(rootDir: string, onFile: (size: number) => void): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await readdir(rootDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(rootDir, entry.name);
    if (entry.isDirectory()) {
      await countFiles(full, onFile);
    } else if (entry.isFile()) {
      try {
        onFile((await lstat(full)).size);
      } catch {
        // 单个文件统计失败不阻断安装流程。
      }
    }
  }
}

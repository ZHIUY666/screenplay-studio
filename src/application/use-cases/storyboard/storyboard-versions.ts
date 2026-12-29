import { createAppError } from '../../errors/app-error';
import { err, type BackupInfo, type Result, type StoryboardFilePayload } from '@shared/types';
import { MAX_VERSION_LABEL_LENGTH } from '@shared/constants';
import { isSafeOpaqueId, isStoryboardVersionFileName } from '@shared/file-name';
import type { StoryboardUseCaseDeps } from '../deps';

export interface ListStoryboardVersionsInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly traceId: string;
}

export interface ReadStoryboardVersionInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly versionFileName: string;
  readonly traceId: string;
}

export interface CreateStoryboardVersionInput {
  readonly dir: string;
  readonly scriptId: string;
  /** 未传 / null → 无标签；空白串归一化为 null；超长 / 非字符串拒绝。 */
  readonly label?: string | null;
  readonly traceId: string;
}

export interface DeleteStoryboardVersionInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly versionFileName: string;
  readonly traceId: string;
}

export interface RestoreStoryboardVersionInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly versionFileName: string;
  readonly traceId: string;
}

/** 归一化版本标签：undefined / null / 空白 → null；其余返回 trim 后的字符串。 */
function normalizeLabel(label: string | null | undefined): string | null | 'invalid' {
  if (label === null || label === undefined) return null;
  if (typeof label !== 'string') return 'invalid';
  const trimmed = label.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_VERSION_LABEL_LENGTH) return 'invalid';
  return trimmed;
}

function reject(
  deps: StoryboardUseCaseDeps,
  traceId: string,
  message: string,
  scriptId?: string,
): Result<never> {
  deps.logger.log({
    level: 'warn',
    event: 'storyboard.version_rejected',
    traceId,
    ...(scriptId !== undefined ? { scriptId } : {}),
    errorCode: 'SYSTEM_INVALID_INPUT',
  });
  return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId, message }));
}

/** 校验目录与 scriptId；通过返回 null，否则返回已记录日志的错误。 */
function validateScope(
  input: { readonly dir: string; readonly scriptId: string; readonly traceId: string },
  deps: StoryboardUseCaseDeps,
): Result<never> | null {
  if (typeof input.dir !== 'string' || input.dir.trim() === '') {
    return reject(deps, input.traceId, '项目目录不能为空');
  }
  if (!isSafeOpaqueId(input.scriptId)) {
    return reject(deps, input.traceId, '剧本 ID 不合法');
  }
  return null;
}

function validateVersionFileName(
  input: { readonly scriptId: string; readonly versionFileName: string; readonly traceId: string },
  deps: StoryboardUseCaseDeps,
): Result<never> | null {
  if (!isStoryboardVersionFileName(input.versionFileName)) {
    return reject(deps, input.traceId, '版本文件名不合法', input.scriptId);
  }
  return null;
}

/**
 * 列出分镜历史版本用例：校验目录 / scriptId 后委托仓库扫描 `.backup/<scriptId>/storyboards/`。
 * 成功不记日志（高频列表），失败记 `storyboard.versions_failed`（warn）。日志不含文件名 / 路径 / 正文。
 */
export async function listStoryboardVersions(
  input: ListStoryboardVersionsInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<readonly BackupInfo[]>> {
  const invalid = validateScope(input, deps);
  if (invalid !== null) return invalid;
  const result = await deps.storyboards.listVersions({
    dir: input.dir,
    scriptId: input.scriptId,
    traceId: input.traceId,
  });
  if (!result.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'storyboard.versions_failed',
      traceId: input.traceId,
      scriptId: input.scriptId,
      errorCode: result.error.code,
    });
  }
  return result;
}

/** 读取指定分镜版本文本（只读预览）；失败记 `storyboard.version_read_failed`（warn）。 */
export async function readStoryboardVersion(
  input: ReadStoryboardVersionInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<StoryboardFilePayload>> {
  const invalid = validateScope(input, deps);
  if (invalid !== null) return invalid;
  const badName = validateVersionFileName(input, deps);
  if (badName !== null) return badName;
  const result = await deps.storyboards.readVersion({
    dir: input.dir,
    scriptId: input.scriptId,
    versionFileName: input.versionFileName,
    traceId: input.traceId,
  });
  if (!result.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'storyboard.version_read_failed',
      traceId: input.traceId,
      scriptId: input.scriptId,
      errorCode: result.error.code,
    });
  }
  return result;
}

/**
 * 保存手动分镜版本用例：校验目录 / scriptId / 标签后，委托仓库把当前已落盘的分镜复制为手动版本。
 * 成功记 `storyboard.version_created`（info），失败记 `storyboard.version_create_failed`（warn）。
 * 日志不含标签文本、文件名、目录或分镜正文。
 */
export async function createStoryboardVersion(
  input: CreateStoryboardVersionInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<BackupInfo>> {
  const invalid = validateScope(input, deps);
  if (invalid !== null) return invalid;
  const normalizedLabel = normalizeLabel(input.label);
  if (normalizedLabel === 'invalid') {
    return reject(deps, input.traceId, '版本标签不合法', input.scriptId);
  }
  const result = await deps.storyboards.createVersion({
    dir: input.dir,
    scriptId: input.scriptId,
    label: normalizedLabel,
    traceId: input.traceId,
  });
  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'storyboard.version_created',
      traceId: input.traceId,
      scriptId: input.scriptId,
    });
    return result;
  }
  deps.logger.log({
    level: 'warn',
    event: 'storyboard.version_create_failed',
    traceId: input.traceId,
    scriptId: input.scriptId,
    errorCode: result.error.code,
  });
  return result;
}

/**
 * 删除分镜版本用例（自动快照 / 历史安全备份 / 手动版本）：手动版本连带清理 sidecar。
 * 成功记 `storyboard.version_deleted`（info），失败记 `storyboard.version_delete_failed`（warn）。
 */
export async function deleteStoryboardVersion(
  input: DeleteStoryboardVersionInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<null>> {
  const invalid = validateScope(input, deps);
  if (invalid !== null) return invalid;
  const badName = validateVersionFileName(input, deps);
  if (badName !== null) return badName;
  const result = await deps.storyboards.deleteVersion({
    dir: input.dir,
    scriptId: input.scriptId,
    versionFileName: input.versionFileName,
    traceId: input.traceId,
  });
  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'storyboard.version_deleted',
      traceId: input.traceId,
      scriptId: input.scriptId,
    });
    return result;
  }
  deps.logger.log({
    level: 'warn',
    event: 'storyboard.version_delete_failed',
    traceId: input.traceId,
    scriptId: input.scriptId,
    errorCode: result.error.code,
  });
  return result;
}

/**
 * 切换分镜版本用例：校验版本名后委托仓库校验内容并覆盖正文件 / 刷新自动快照。
 * 成功记 `storyboard.version_restored`（info），失败记 `storyboard.version_restore_failed`（warn）。
 */
export async function restoreStoryboardVersion(
  input: RestoreStoryboardVersionInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<StoryboardFilePayload>> {
  const invalid = validateScope(input, deps);
  if (invalid !== null) return invalid;
  const badName = validateVersionFileName(input, deps);
  if (badName !== null) return badName;
  const result = await deps.storyboards.restoreVersion({
    dir: input.dir,
    scriptId: input.scriptId,
    versionFileName: input.versionFileName,
    traceId: input.traceId,
  });
  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'storyboard.version_restored',
      traceId: input.traceId,
      scriptId: input.scriptId,
    });
    return result;
  }
  deps.logger.log({
    level: 'warn',
    event: 'storyboard.version_restore_failed',
    traceId: input.traceId,
    scriptId: input.scriptId,
    errorCode: result.error.code,
  });
  return result;
}
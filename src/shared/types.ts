import type { Project } from '@core/model/project';
import type { StoryboardImageMime } from '@core/storyboard/types';
import type { AppError, ErrorCode } from './errors';

/** Result 形状：预期失败一律通过返回值表达，不用异常。 */
export type Result<T, E = AppError> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

/** 文件版本戳：用于保存前的冲突检测（mtime + size）。 */
export interface FileStamp {
  readonly mtimeMs: number;
  readonly size: number;
}

/** 剧本列表项，由扫描 `scripts/*.screenplay` 派生，不缓存在 project.json。 */
export interface ScriptSummary {
  /** 带扩展名的文件名，例如 `episode-01.screenplay`。 */
  readonly fileName: string;
  /** 文件内 `%id`；解析失败或无 id 时为 null。 */
  readonly scriptId: string | null;
  /** 文件内 `%title`；缺失或解析失败时回退为去扩展名的文件名。 */
  readonly title: string;
  readonly sizeBytes: number;
  readonly modifiedAtMs: number;
  readonly createdAtMs: number;
  readonly parseOk: boolean;
  /** 非空白字符数；解析失败时不填充。 */
  readonly wordCount?: number;
}

/** 注册表项目的可用性状态：目录缺失 / 项目文件损坏或扫描失败 / 正常。 */
export type ManagedProjectStatus = 'ok' | 'missing' | 'invalid';

/** 「我的项目」列表项，由注册表缓存 + 目录扫描派生，不回写 project.json。 */
export interface ManagedProjectSummary {
  /** 规范化绝对路径，仅本地 UI 与主进程使用；禁止写入日志。 */
  readonly dir: string;
  readonly projectId: string | null;
  readonly name: string;
  readonly status: ManagedProjectStatus;
  readonly scriptCount: number;
  readonly modifiedAtMs: number;
  readonly createdAtMs: number;
  readonly lastOpenedAtMs: number;
  readonly scripts: readonly ScriptSummary[];
}

/** `project:trash` 的响应值：`trashed=false` 表示目录本就不存在，仅移除了注册记录。 */
export interface TrashProjectPayload {
  readonly trashed: boolean;
}

/** 回收站中的项目摘要（由 `trash-index.json` 与父目录 `.trash` 扫描派生，仅本地 UI 使用）。 */
export interface TrashedProjectSummary {
  /** 不透明标识：索引条目 id（`trp_*`）或历史条目推断 id（`legacy_*`）。 */
  readonly id: string;
  readonly name: string;
  readonly deletedAtMs: number;
  /** 回收目录存在且可解析 project.json 时为 true；损坏项为 false（列表可见但禁止恢复）。 */
  readonly recoverable: boolean;
}

/** 回收站中的剧本摘要（由项目 `.trash` 扫描派生）。 */
export interface TrashedScriptSummary {
  /** `.trash` 中的实际文件名（`<stamp>[-counter]__<originalFileName>`），恢复时作为定位键。 */
  readonly trashName: string;
  readonly originalFileName: string;
  readonly deletedAtMs: number;
  readonly sizeBytes: number;
  readonly recoverable: boolean;
}

export interface OpenedProject {
  readonly project: Project;
  readonly dir: string;
  readonly scripts: readonly ScriptSummary[];
}

/** `script:read` / `script:read-backup` 的响应值。 */
export interface ScriptFilePayload {
  readonly fileName: string;
  readonly text: string;
  readonly stamp: FileStamp;
}

/** `script:save` 的响应值。 */
export interface SaveScriptPayload {
  readonly fileName: string;
  readonly stamp: FileStamp;
  readonly backupFileName: string | null;
  readonly savedAtMs: number;
}

/** 粗稿文件选择/读取结果（主进程读取用户经系统对话框选中的文件后回传内容，不回传绝对路径）。 */
export interface DraftFilePayload {
  /** 仅基础文件名（不含目录）。 */
  readonly fileName: string;
  readonly format: 'txt' | 'md' | 'docx' | 'screenplay';
  /** 文本内容（docx 为主进程提取后的纯文本；text 格式为解码后的文本）。 */
  readonly text: string;
  /** 原始文件字节数。 */
  readonly sizeBytes: number;
  readonly encoding: 'utf-8' | 'gb18030' | 'utf-16le' | 'utf-16be' | 'docx';
}

/** `script:rename` 的响应值。 */
export interface RenameScriptPayload {
  readonly summary: ScriptSummary;
  readonly text: string;
  readonly stamp: FileStamp;
}

/** 历史版本类别：auto=唯一自动快照（最近一次真实保存后的当前内容）/ manual=用户手动保存的里程碑版本。 */
export type BackupKind = 'auto' | 'manual';

/**
 * 一份历史版本，由扫描 `.backup/<scriptId>/` 派生；唯一自动快照与手动版本在同一时间线上列出。
 * - 自动：`autosave.screenplay`（兼容读取历史时间戳自动备份），`label` 恒为 null，`savedAtMs` 取文件 mtimeMs；
 * - 手动：`v-<timestamp>.screenplay`，`label` 取 sidecar（缺失/非法时回退 null），
 *   `savedAtMs` 优先取 sidecar 的 `createdAtMs`（否则回退 mtimeMs）。
 */
export interface BackupInfo {
  /** 版本文件名（位于 `.backup/<scriptId>/` 下，不含目录）。 */
  readonly fileName: string;
  readonly savedAtMs: number;
  readonly sizeBytes: number;
  readonly kind: BackupKind;
  /** 手动版本的用户标签；自动版本恒为 null。 */
  readonly label: string | null;
}

export interface AppSettings {
  /** 远程错误上报，默认关闭；只有用户显式开启后才启用。 */
  readonly remoteErrorReportingEnabled: boolean;
  /** 是否把 debug 级别日志落盘，默认关闭。 */
  readonly debugLoggingEnabled: boolean;
}

export interface AppInfo {
  readonly appVersion: string;
  readonly platform: string;
  readonly osVersion: string;
  readonly logsDir: string;
  readonly userDataDir: string;
  readonly settings: AppSettings;
  /** 仅测试/自动化使用：环境变量 SCREENPLAY_OPEN_PROJECT_DIR 指定的初始项目目录。 */
  readonly initialProjectDir: string | null;
  /** 最近 N 条错误码（来自本地日志，按时间倒序），仅错误码与时间，不含正文。 */
  readonly recentErrors: readonly RecentErrorEntry[];
}

export interface RecentErrorEntry {
  readonly ts: string;
  readonly errorCode: ErrorCode | string;
  readonly event: string;
}

export interface PdfExportPayload {
  /** 导出文件绝对路径；null 表示用户取消（取消不是错误）。 */
  readonly filePath: string | null;
}

export interface DiagnosticsExportPayload {
  readonly filePath: string | null;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogErrorInfo {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
}

/** 落盘日志的完整记录（JSON Lines 一行）。禁止携带剧本正文、标题、作者、绝对路径。 */
export interface LogRecord {
  readonly ts: string;
  readonly level: LogLevel;
  readonly event: string;
  readonly appVersion: string;
  readonly traceId: string;
  readonly projectId?: string;
  readonly scriptId?: string;
  readonly durationMs?: number;
  readonly errorCode?: ErrorCode;
  readonly err?: LogErrorInfo;
  readonly runId?: string;
  readonly sessionId?: string;
  readonly provider?: string;
  readonly model?: string;
  readonly promptVersion?: string;
  readonly toolName?: string;
  readonly risk?: string;
  readonly exposure?: string;
  readonly steps?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly pluginId?: string;
  readonly pluginVersion?: string;
  readonly contributionType?: string;
  readonly contributionId?: string;
}

/** 业务层交给 Logger 端口的事件；ts / appVersion 由日志适配器补齐。 */
export interface LogEventInput {
  readonly level: LogLevel;
  readonly event: string;
  readonly traceId: string;
  readonly projectId?: string;
  readonly scriptId?: string;
  readonly durationMs?: number;
  readonly errorCode?: ErrorCode;
  readonly runId?: string;
  readonly sessionId?: string;
  readonly provider?: string;
  readonly model?: string;
  readonly promptVersion?: string;
  readonly toolName?: string;
  readonly risk?: string;
  readonly exposure?: string;
  readonly steps?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly pluginId?: string;
  readonly pluginVersion?: string;
  readonly contributionType?: string;
  readonly contributionId?: string;
  readonly err?: LogErrorInfo;
}

/** `storyboard:read` 的响应值：分镜原生文件内容与版本戳；文件不存在时为 null。 */
export interface StoryboardFilePayload {
  readonly fileName: string;
  readonly text: string;
  readonly stamp: FileStamp;
}

/** `storyboard:save` 入参中的镜头图片资产：基础文件名 + base64 内容。 */
export interface StoryboardSaveAsset {
  readonly fileName: string;
  readonly base64: string;
}

/** `storyboard:save` 的响应值。 */
export interface StoryboardSavePayload {
  readonly fileName: string;
  readonly stamp: FileStamp;
  readonly backupFileName: string | null;
  readonly savedAtMs: number;
}

/** `storyboard:read-asset` 的响应值：图片 MIME 与 base64 内容。 */
export interface StoryboardAssetPayload {
  readonly mimeType: StoryboardImageMime;
  readonly base64: string;
}

/** `storyboard:pick-image` 的响应值：落盘后的资产文件名、MIME、base64 与字节数。 */
export interface StoryboardImagePayload {
  readonly assetFileName: string;
  readonly mimeType: StoryboardImageMime;
  readonly base64: string;
  readonly sizeBytes: number;
}

/** 分镜导入 / 导出支持的格式：原生 `.storyboard`、CSV 与 Excel `.xlsx`。 */
export type StoryboardExportFormat = 'storyboard' | 'csv' | 'xlsx';

/** 外部分镜导入时随文件一并收集的同目录图片。 */
export interface StoryboardImportImage {
  /** 同目录图片文件名（basename，作为 imageRef 匹配键）。 */
  readonly ref: string;
  readonly mimeType: StoryboardImageMime;
  readonly base64: string;
  readonly sizeBytes: number;
}

/** `storyboard:pick-import` 的响应值：源文件内容与同目录图片集合；取消时为 null。 */
export interface StoryboardImportPayload {
  /** 仅基础文件名（不含目录）。 */
  readonly fileName: string;
  readonly format: StoryboardExportFormat;
  readonly text: string;
  readonly sizeBytes: number;
  readonly images: readonly StoryboardImportImage[];
}

/** `storyboard:export` 的响应值：导出文件绝对路径；null 表示用户取消（取消不是错误）。 */
export interface StoryboardExportPayload {
  readonly filePath: string | null;
}

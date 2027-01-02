/**
 * 错误码与 AppError —— 唯一权威定义。
 * 命名空间：FORMAT_ / FS_ / SAVE_ / EXPORT_ / IPC_ / IMPORT_ / STORYBOARD_ / SYSTEM_。
 * 面向用户的文案与重试语义在 `application/errors/user-messages.ts` 中按此表穷尽映射。
 */

export const ERROR_CODES = [
  // FORMAT_* —— .screenplay 解析、校验、迁移
  'FORMAT_MISSING_VERSION',
  'FORMAT_UNSUPPORTED_VERSION',
  'FORMAT_UNKNOWN_DIRECTIVE',
  'FORMAT_INVALID_DIRECTIVE',
  'FORMAT_UNKNOWN_TAG',
  'FORMAT_INVALID_ATTRIBUTE',
  'FORMAT_UNKNOWN_ATTRIBUTE',
  'FORMAT_DUPLICATE_ID',
  'FORMAT_MIGRATION_FAILED',
  'FORMAT_INVALID_SCREENPLAY',
  // FS_* —— 文件系统与项目磁盘结构
  'FS_NOT_FOUND',
  'FS_PERMISSION_DENIED',
  'FS_DISK_FULL',
  'FS_ALREADY_EXISTS',
  'FS_INVALID_PATH',
  'FS_READ_FAILED',
  'FS_WRITE_FAILED',
  'FS_SCAN_FAILED',
  // SAVE_* —— 保存与冲突
  'SAVE_CONFLICT',
  'SAVE_FAILED',
  'SAVE_BACKUP_FAILED',
  // EXPORT_* —— PDF / 诊断包导出
  'EXPORT_PDF_FAILED',
  'EXPORT_DIAGNOSTICS_FAILED',
  // IPC_* —— 进程边界
  'IPC_INVALID_PAYLOAD',
  'IPC_HANDLER_FAILED',
  'IPC_UNAVAILABLE',
  // IMPORT_* —— 粗稿文件选择 / 读取 / 解析
  'IMPORT_FILE_TOO_LARGE',
  'IMPORT_UNSUPPORTED_FORMAT',
  'IMPORT_EMPTY_FILE',
  'IMPORT_INVALID_DOCX',
  'IMPORT_READ_FAILED',
  // STORYBOARD_* —— 分镜文件导入 / 导出
  'STORYBOARD_IMPORT_UNSUPPORTED',
  'STORYBOARD_IMPORT_TOO_LARGE',
  'STORYBOARD_EXPORT_FAILED',
  // AGENT_* —— 内置 Agent 配置、Provider 请求、审批与运行限制
  'AGENT_DISABLED',
  'AGENT_NOT_CONFIGURED',
  'AGENT_AUTH_FAILED',
  'AGENT_RATE_LIMITED',
  'AGENT_NETWORK_FAILED',
  'AGENT_REQUEST_TIMEOUT',
  'AGENT_PROVIDER_INVALID_RESPONSE',
  'AGENT_TOOL_INPUT_INVALID',
  'AGENT_APPROVAL_STALE',
  'AGENT_LIMIT_EXCEEDED',
  'AGENT_SESSION_FAILED',
  'AGENT_DOUBAO_CLI_NOT_FOUND',
  'AGENT_DOUBAO_CLI_LOGIN_REQUIRED',
  'AGENT_DOUBAO_CLI_TIMEOUT',
  'AGENT_DOUBAO_CLI_FAILED',
  'AGENT_DOUBAO_CLI_BUSY',
  'AGENT_DOUBAO_CLI_DENIED',
  'AGENT_DOUBAO_CLI_UNAVAILABLE',
  // PLUGIN_* —— 插件清单、安装、权限、进程调用与输出校验
  'PLUGIN_MANIFEST_INVALID',
  'PLUGIN_INCOMPATIBLE',
  'PLUGIN_PACKAGE_UNSAFE',
  'PLUGIN_ALREADY_INSTALLED',
  'PLUGIN_PERMISSION_DENIED',
  'PLUGIN_TIMEOUT',
  'PLUGIN_CRASHED',
  'PLUGIN_INVALID_OUTPUT',
  'PLUGIN_DISABLED',
  'PLUGIN_IO_FAILED',
  // SYSTEM_* —— 输入校验与意外异常
  'SYSTEM_INVALID_INPUT',
  'SYSTEM_PROJECT_INVALID',
  'SYSTEM_UNEXPECTED',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * 统一错误形状。跨 IPC 时不传 `cause`（避免传输堆栈/系统对象），
 * 因此 `cause` 仅用于同进程诊断，UI 不得展示。
 */
export interface AppError {
  readonly code: ErrorCode;
  readonly message: string;
  readonly traceId: string;
  readonly retryable: boolean;
  readonly cause?: unknown;
}

/** IPC 线路上传输的错误体：不含 cause，防止堆栈跨进程泄漏。 */
export interface IpcErrorBody {
  readonly code: ErrorCode;
  readonly message: string;
  readonly traceId: string;
  readonly retryable: boolean;
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}
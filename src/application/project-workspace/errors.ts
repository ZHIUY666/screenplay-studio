/**
 * 无头项目能力层（共享于 MCP Server 与内置 Agent）的业务错误模型。
 * 工具处理器通过抛出 {@link WorkspaceError} 表达预期失败，由协议/运行时适配器统一转换。
 */

/** 工具业务错误码集合（MCP 稳定契约，文档 `docs/spec/mcp-server.md` 同步）。 */
export const WORKSPACE_ERROR_CODES = [
  'NOT_FOUND',
  'CONFLICT',
  'INVALID_INPUT',
  'PARSE_FAILED',
  'READ_ONLY',
  'UNKNOWN_TOOL',
  'FILE_EXISTS',
  'WRITE_FAILED',
] as const;

export type WorkspaceErrorCode = (typeof WORKSPACE_ERROR_CODES)[number];

/** 工具处理器抛出的预期业务错误。 */
export class WorkspaceError extends Error {
  /** 业务错误码，取自 {@link WorkspaceErrorCode}。 */
  readonly code: WorkspaceErrorCode;
  /** 可选明细（诊断列表 / 当前 stamp 等），不含剧本正文与绝对路径。 */
  readonly details?: unknown;

  constructor(code: WorkspaceErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'WorkspaceError';
    this.code = code;
    this.details = details;
  }
}

/** 把底层 fs 错误消息中的绝对路径替换为 `<PATH>`，避免经错误明细泄露本机路径。 */
export function redactErrorDetail(detail: string): string {
  return detail
    .replace(/[A-Za-z]:\\[^\s:'"<>|]+/g, '<PATH>')
    .replace(/(^|[\s(])\/[^\s:'"<>|]+/g, '$1<PATH>');
}
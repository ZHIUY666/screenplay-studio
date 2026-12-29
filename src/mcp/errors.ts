/**
 * MCP 业务错误模型：工具处理器通过抛出 {@link McpError} 表达预期失败，
 * 由服务器层统一转换为 `tools/call` 的 `isError:true` 结果。
 */

/** MCP 业务错误码集合（稳定契约，文档 `docs/spec/mcp-server.md` 同步）。 */
export const MCP_ERROR_CODES = [
  'NOT_FOUND',
  'CONFLICT',
  'INVALID_INPUT',
  'PARSE_FAILED',
  'READ_ONLY',
  'UNKNOWN_TOOL',
  'FILE_EXISTS',
  'WRITE_FAILED',
] as const;

export type McpErrorCode = (typeof MCP_ERROR_CODES)[number];

/** 工具处理器抛出的预期业务错误。 */
export class McpError extends Error {
  /** 业务错误码，取自 {@link McpErrorCode}。 */
  readonly code: McpErrorCode;
  /** 可选明细（诊断列表 / 当前 stamp 等），不含剧本正文与绝对路径。 */
  readonly details?: unknown;

  constructor(code: McpErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'McpError';
    this.code = code;
    this.details = details;
  }
}

/** 把底层 fs 错误消息中的绝对路径替换为 `<PATH>`，避免经 MCP 错误明细泄露本机路径。 */
export function redactErrorDetail(detail: string): string {
  return detail
    .replace(/[A-Za-z]:\\[^\s:'"<>|]+/g, '<PATH>')
    .replace(/(^|[\s(])\/[^\s:'"<>|]+/g, '$1<PATH>');
}

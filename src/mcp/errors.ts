/** MCP 协议层错误模型：复用无头项目能力层定义，保持原导出名与错误码不变。 */
export {
  WORKSPACE_ERROR_CODES as MCP_ERROR_CODES,
  WorkspaceError as McpError,
  redactErrorDetail,
  type WorkspaceErrorCode as McpErrorCode,
} from '@application/project-workspace/errors';
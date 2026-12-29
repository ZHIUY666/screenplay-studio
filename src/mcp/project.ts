/**
 * MCP 项目访问层适配：复用共享无头 `FileSystemProjectWorkspace`，
 * 保留 `McpProject` 名称与类型导出以兼容 MCP 入口与既有测试。
 */
export {
  FileSystemProjectWorkspace as McpProject,
  FileSystemProjectWorkspace,
} from '../main/project-workspace/fs-project-workspace';
export type {
  ProjectMeta,
  ResolvedScript,
  ScriptSummary,
  StoryboardFile,
} from '@application/project-workspace/workspace-port';
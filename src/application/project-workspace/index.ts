/**
 * 无头项目能力层（端口、共享工具目录、错误模型）。
 * 不依赖 Electron；MCP Server 与内置 Agent 都通过它复用同一套项目读写与分镜工具规则。
 */
export * from './errors';
export * from './workspace-port';
export * from './tool-catalog';
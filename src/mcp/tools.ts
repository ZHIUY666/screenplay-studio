/**
 * MCP 工具注册表：仅做协议适配——从共享工具目录读取定义，
 * 过滤掉仅应用内可用（exposure:'in-app'）的工具，保持 MCP 16 工具对外契约不变。
 */
import type { z } from 'zod';
import {
  TOOLS as WORKSPACE_TOOLS,
  type ToolDefinition as WorkspaceToolDefinition,
  type WorkspaceToolContext,
} from '@application/project-workspace';

export type McpContext = WorkspaceToolContext;

/** MCP 视角的工具定义（与抽取前保持一致）。 */
export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  /** 对外暴露的 JSON Schema（additionalProperties:false）。 */
  readonly inputSchema: Record<string, unknown>;
  readonly schema: z.ZodType<unknown>;
  readonly run: (ctx: McpContext, input: unknown) => Promise<unknown>;
}

function isMcpExposed(tool: WorkspaceToolDefinition): boolean {
  return tool.exposure === 'mcp' || tool.exposure === 'both';
}

/** MCP 暴露的工具列表（保持 16 个工具的原有名称与顺序）。 */
export const TOOLS: readonly ToolDefinition[] = WORKSPACE_TOOLS.filter(isMcpExposed).map(
  (tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    schema: tool.schema,
    run: tool.run,
  }),
);

const TOOL_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

/** 按名称查找 MCP 暴露的工具；未注册或仅应用内工具返回 undefined。 */
export function findTool(name: string): ToolDefinition | undefined {
  return TOOL_BY_NAME.get(name);
}

export type { ToolDefinition as WorkspaceToolDefinition };

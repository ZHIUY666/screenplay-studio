import { z } from 'zod';
import type { Logger } from '@application/ports/logger';
import type { ProjectWorkspace } from '@application/project-workspace/workspace-port';
import {
  TOOLS,
  type ToolDefinition,
  type WorkspaceToolContext,
} from '@application/project-workspace/tool-catalog';
import { isAppError } from '@application/errors';
import { createPluginError } from '@application/plugins/plugin-errors';
import type {
  PluginManagerPort,
  PluginProcessHostPort,
} from '@application/plugins/plugin-contracts';
import type { AppError, ErrorCode } from '@shared/errors';
import type { PluginReadSnapshot, PluginToolSource } from '@shared/plugins';

/**
 * 插件工具适配器：只把已启用进程插件的只读工具转为共享 ToolDefinition。
 * 每次 getAgentTools 按当前启用状态实时计算，停用 / 卸载 / 总开关关闭后立即消失。
 */

const MAX_TOOL_INPUT_BYTES = 256 * 1024;
const CORE_TOOL_NAMES = new Set(TOOLS.map((tool) => tool.name));

export interface PluginToolAdapterOptions {
  readonly manager: PluginManagerPort;
  readonly processHost: PluginProcessHostPort;
  readonly snapshotBuilder: (
    workspace: ProjectWorkspace,
    scriptId: string | null,
  ) => Promise<PluginReadSnapshot>;
  readonly logger?: Logger;
  readonly processTimeoutMs?: number;
  readonly coreToolNames?: readonly string[];
}

interface PluginToolDefinition extends ToolDefinition {
  readonly source?: PluginToolSource;
}

function assertToolInput(input: unknown): void {
  let serialized: string;
  try {
    serialized = JSON.stringify(input);
  } catch {
    throw createPluginError('PLUGIN_INVALID_OUTPUT', '工具参数无法序列化。', 'plugin-tool');
  }
  if (serialized.length > MAX_TOOL_INPUT_BYTES) {
    throw createPluginError('PLUGIN_INVALID_OUTPUT', '工具参数超过大小上限。', 'plugin-tool');
  }
}

function extractScriptId(activeContext: unknown): string | null {
  if (typeof activeContext === 'string') return activeContext;
  if (typeof activeContext === 'object' && activeContext !== null) {
    const candidate = (activeContext as { readonly scriptId?: unknown }).scriptId;
    if (typeof candidate === 'string') return candidate;
  }
  return null;
}

function normalizeError(error: unknown, traceId: string): AppError {
  if (isAppError(error)) return error;
  return createPluginError('PLUGIN_IO_FAILED', '插件调用失败，请重试。', traceId);
}

export interface PluginToolAdapter {
  readonly getAgentTools: () => Promise<readonly ToolDefinition[]>;
}

export function createPluginToolAdapter(options: PluginToolAdapterOptions): PluginToolAdapter {
  const { manager, processHost, snapshotBuilder, logger } = options;
  const processTimeoutMs = options.processTimeoutMs;
  const reservedNames = new Set(options.coreToolNames ?? [...CORE_TOOL_NAMES]);

  function logFailure(
    pluginId: string,
    pluginVersion: string,
    toolName: string,
    code: ErrorCode,
    durationMs: number,
  ): void {
    logger?.log({
      level: 'warn',
      event: code === 'PLUGIN_INVALID_OUTPUT' ? 'plugin.output_rejected' : 'plugin.invoke_failed',
      traceId: 'plugin-tool',
      durationMs,
      errorCode: code,
      pluginId,
      pluginVersion,
      contributionType: 'tool',
      contributionId: toolName,
    });
  }

  async function getAgentTools(): Promise<readonly ToolDefinition[]> {
    const list = await manager.list();
    if (!list.systemEnabled || list.killSwitch) return [];
    const records = await manager.getRuntimeRecords();
    const tools: PluginToolDefinition[] = [];
    const seenNames = new Set<string>(reservedNames);

    for (const record of records) {
      const { summary, manifest } = record;
      if (summary.enabled !== true || manifest.kind !== 'process') continue;

      for (const tool of manifest.contributes.tools) {
        if (seenNames.has(tool.name)) {
          logger?.log({
            level: 'warn',
            event: 'plugin.tool_conflict',
            traceId: 'plugin-tool',
            pluginId: summary.id,
            pluginVersion: summary.version,
            contributionType: 'tool',
            contributionId: tool.name,
          });
          continue;
        }
        seenNames.add(tool.name);

        const source: PluginToolSource = {
          kind: 'plugin',
          pluginId: summary.id,
          pluginVersion: summary.version,
          pluginName: summary.name,
        };
        const pluginId = summary.id;
        const pluginVersion = summary.version;
        const toolEntry = tool.entry;

        tools.push({
          name: tool.name,
          description: `${tool.description}（来源插件：${summary.name}）`,
          inputSchema: tool.inputSchema,
          schema: z.unknown(),
          risk: 'read',
          exposure: 'in-app',
          source,
          async run(ctx: WorkspaceToolContext, rawInput: unknown): Promise<unknown> {
            const startedAt = Date.now();
            assertToolInput(rawInput);
            const scriptId = extractScriptId(ctx.activeContext);
            const snapshot = await snapshotBuilder(ctx.project, scriptId);
            try {
              const result = await processHost.invoke({
                pluginId,
                pluginVersion,
                installDir: record.installDir,
                entry: manifest.entry ?? '',
                contributionType: 'tool',
                contributionId: tool.name,
                method: toolEntry,
                input: rawInput,
                snapshot,
                ...(processTimeoutMs !== undefined ? { timeoutMs: processTimeoutMs } : {}),
                traceId: 'plugin-tool',
              });
              await manager.reportRuntimeSuccess(pluginId);
              return result;
            } catch (error) {
              const appError = normalizeError(error, 'plugin-tool');
              await manager.reportRuntimeFailure(pluginId, appError.code, 'plugin-tool');
              logFailure(pluginId, pluginVersion, tool.name, appError.code, Date.now() - startedAt);
              throw appError;
            }
          },
        });
      }
    }

    return tools;
  }

  return { getAgentTools };
}

import type { Logger } from '@application/ports/logger';
import type { ProjectWorkspace } from '@application/project-workspace/workspace-port';
import {
  buildDeclarativeReport,
  validateReportOutput,
} from '@core/plugins';
import { isAppError } from '@application/errors';
import { createPluginError } from '@application/plugins/plugin-errors';
import type {
  PluginManagerPort,
  PluginProcessHostPort,
  PluginReportRequest,
} from '@application/plugins/plugin-contracts';
import type { AppError, ErrorCode } from '@shared/errors';
import type { PluginReportNode, PluginReportResult } from '@shared/plugins';
import { buildPluginSnapshot } from './plugin-snapshot';

/**
 * 报告服务：受控只读快照 + 声明式规则 / 进程插件调用编排。
 * 失败统一记录熔断计数与白名单日志，错误文案脱敏，不回传路径或 stderr。
 */

export interface PluginReportServiceOptions {
  readonly manager: PluginManagerPort;
  readonly processHost?: PluginProcessHostPort;
  readonly workspaceFactory: (dir: string) => Promise<ProjectWorkspace>;
  readonly logger?: Logger;
  readonly processTimeoutMs?: number;
  readonly now?: () => number;
}

export interface PluginReportService {
  readonly runReport: (input: PluginReportRequest) => Promise<PluginReportResult>;
}

function failureEvent(code: ErrorCode): 'plugin.invoke_failed' | 'plugin.output_rejected' {
  return code === 'PLUGIN_INVALID_OUTPUT' ? 'plugin.output_rejected' : 'plugin.invoke_failed';
}

function normalizeError(error: unknown, traceId: string): AppError {
  if (isAppError(error)) return error;
  return createPluginError('PLUGIN_IO_FAILED', '读取项目内容失败，请重试。', traceId);
}

export function createPluginReportService(options: PluginReportServiceOptions): PluginReportService {
  const { manager, processHost, workspaceFactory, logger } = options;
  const processTimeoutMs = options.processTimeoutMs;
  const now = options.now ?? (() => Date.now());

  function logFailure(
    pluginId: string,
    pluginVersion: string,
    reportId: string,
    code: ErrorCode,
    durationMs: number,
    traceId: string,
  ): void {
    logger?.log({
      level: 'warn',
      event: failureEvent(code),
      traceId,
      durationMs,
      errorCode: code,
      pluginId,
      pluginVersion,
      contributionType: 'report',
      contributionId: reportId,
    });
  }

  async function runReport(input: PluginReportRequest): Promise<PluginReportResult> {
    const startedAt = now();
    const record = await manager.getRuntimeRecord(input.pluginId);
    if (record === null) {
      throw createPluginError('PLUGIN_DISABLED', '插件不存在或已停用。', input.traceId);
    }
    const { summary, manifest, installDir } = record;

    if (summary.status === 'pending_confirmation') {
      throw createPluginError('PLUGIN_PERMISSION_DENIED', '插件权限尚未确认。', input.traceId);
    }
    if (summary.status === 'incompatible') {
      throw createPluginError('PLUGIN_INCOMPATIBLE', '插件与当前版本不兼容。', input.traceId);
    }
    if (!summary.enabled) {
      throw createPluginError('PLUGIN_DISABLED', '插件已停用或不可用。', input.traceId);
    }

    const report = manifest.contributes.reports.find((candidate) => candidate.id === input.reportId);
    if (report === undefined) {
      throw createPluginError('PLUGIN_DISABLED', '插件未提供该报告或已停用。', input.traceId);
    }

    let workspace: ProjectWorkspace;
    try {
      workspace = await workspaceFactory(input.dir);
    } catch {
      throw createPluginError('PLUGIN_IO_FAILED', '读取项目内容失败，请检查目录权限后重试。', input.traceId);
    }
    const snapshot = await buildPluginSnapshot(workspace, input.scriptId);

    let blocks: readonly PluginReportNode[];
    try {
      if (manifest.kind === 'declarative') {
        if (report.rule === null) {
          throw createPluginError('PLUGIN_INVALID_OUTPUT', '声明式报告缺少规则定义。', input.traceId);
        }
        blocks = buildDeclarativeReport(report.rule, snapshot, input.scriptId);
      } else {
        if (processHost === undefined || manifest.entry === null || report.entry === null) {
          throw createPluginError('PLUGIN_CRASHED', '进程插件宿主不可用。', input.traceId);
        }
        const result = await processHost.invoke({
          pluginId: summary.id,
          pluginVersion: summary.version,
          installDir,
          entry: manifest.entry,
          contributionType: 'report',
          contributionId: report.id,
          method: report.entry,
          input: {},
          snapshot,
          ...(processTimeoutMs !== undefined ? { timeoutMs: processTimeoutMs } : {}),
          traceId: input.traceId,
        });
        const validation = validateReportOutput(result);
        if (!validation.ok) {
          throw createPluginError('PLUGIN_INVALID_OUTPUT', validation.message, input.traceId);
        }
        blocks = validation.nodes;
      }
      await manager.reportRuntimeSuccess(summary.id);
    } catch (error) {
      const appError = normalizeError(error, input.traceId);
      await manager.reportRuntimeFailure(summary.id, appError.code, input.traceId);
      logFailure(summary.id, summary.version, report.id, appError.code, now() - startedAt, input.traceId);
      throw appError;
    }

    return {
      pluginId: summary.id,
      pluginName: summary.name,
      pluginVersion: summary.version,
      reportId: report.id,
      reportTitle: report.title,
      target: report.target,
      scriptId: snapshot.activeScript?.scriptId ?? null,
      generatedAt: new Date(now()).toISOString(),
      blocks,
    };
  }

  return { runReport };
}

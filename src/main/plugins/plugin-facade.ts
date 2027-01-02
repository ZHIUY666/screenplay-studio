import type { Logger } from '@application/ports/logger';
import type { ProjectWorkspace } from '@application/project-workspace/workspace-port';
import type {
  PluginAgentExtensions,
  PluginAgentSkill,
  PluginManagerPort,
  PluginProcessHostPort,
  PluginReportRequest,
  PluginService,
} from '@application/plugins/plugin-contracts';
import type { PluginConfigPatch } from '@shared/plugins';
import { createPluginManager, type PluginManager } from './plugin-manager';
import { createPluginProcessHost } from './process-host';
import { buildPluginSnapshot } from './plugin-snapshot';
import { createPluginReportService } from './report-service';
import { createPluginToolAdapter } from './plugin-tool-adapter';

/**
 * 插件系统门面：组合管理器（B）、进程宿主、报告服务与工具适配器，
 * 对外暴露 PluginService + Agent 扩展端口；IPC handlers 与 Agent Runtime 只依赖本门面。
 */

export interface PluginFacadeOptions {
  readonly userDataDir: string;
  readonly appVersion: string;
  readonly logger: Logger;
  readonly workspaceFactory: (dir: string) => Promise<ProjectWorkspace>;
  readonly choosePackagePath?: (kind: 'zip' | 'folder', traceId: string) => Promise<string | null>;
  readonly now?: () => number;
  readonly newId?: () => string;
  readonly killSwitch?: boolean;
  /** 测试注入：复用已有宿主；生产省略。 */
  readonly processHost?: PluginProcessHostPort;
  readonly processTimeoutMs?: number;
  readonly initializeTimeoutMs?: number;
  readonly cancelGraceMs?: number;
  readonly nodeExecPath?: string;
}

export interface PluginFacade extends PluginService, PluginAgentExtensions {
  readonly manager: PluginManager;
  /** 只读查询：某插件当前是否有效启用（总开关关闭时返回 false）。 */
  isBuiltinPluginEnabled(pluginId: string): Promise<boolean>;
  dispose(): Promise<void>;
}

const MAX_SKILL_CONTENT_CHARS = 4_000;

function truncateSkill(content: string): string {
  if (content.length <= MAX_SKILL_CONTENT_CHARS) return content;
  return `${content.slice(0, MAX_SKILL_CONTENT_CHARS)}…（技能内容已截断）`;
}

export function createPluginFacade(options: PluginFacadeOptions): PluginFacade {
  const manager = createPluginManager({
    userDataDir: options.userDataDir,
    appVersion: options.appVersion,
    logger: options.logger,
    killSwitch: options.killSwitch ?? false,
    ...(options.now !== undefined ? { now: options.now } : {}),
    ...(options.newId !== undefined ? { newId: options.newId } : {}),
    ...(options.choosePackagePath !== undefined ? { choosePackagePath: options.choosePackagePath } : {}),
  });

  const processHost =
    options.processHost ??
    createPluginProcessHost({
      logger: options.logger,
      ...(options.processTimeoutMs !== undefined ? { processTimeoutMs: options.processTimeoutMs } : {}),
      ...(options.initializeTimeoutMs !== undefined ? { initializeTimeoutMs: options.initializeTimeoutMs } : {}),
      ...(options.cancelGraceMs !== undefined ? { cancelGraceMs: options.cancelGraceMs } : {}),
      ...(options.nodeExecPath !== undefined ? { nodeExecPath: options.nodeExecPath } : {}),
      ...(options.now !== undefined ? { now: options.now } : {}),
    });

  const reportService = createPluginReportService({
    manager,
    processHost,
    workspaceFactory: options.workspaceFactory,
    logger: options.logger,
    ...(options.processTimeoutMs !== undefined ? { processTimeoutMs: options.processTimeoutMs } : {}),
    ...(options.now !== undefined ? { now: options.now } : {}),
  });

  const toolAdapter = createPluginToolAdapter({
    manager,
    processHost,
    snapshotBuilder: buildPluginSnapshot,
    logger: options.logger,
    ...(options.processTimeoutMs !== undefined ? { processTimeoutMs: options.processTimeoutMs } : {}),
  });

  async function getAgentSkills(): Promise<readonly PluginAgentSkill[]> {
    const list = await manager.list();
    if (!list.systemEnabled || list.killSwitch) return [];

    const records = await manager.getRuntimeRecords();
    const skills: PluginAgentSkill[] = [];
    for (const record of records) {
      if (record.summary.enabled !== true) continue;
      for (const skill of record.manifest.contributes.skills) {
        const content = await manager.readSkillContent(record, skill.id);
        if (content === null || content.trim().length === 0) continue;
        skills.push({
          pluginId: record.summary.id,
          pluginVersion: record.summary.version,
          pluginName: record.summary.name,
          skillId: skill.id,
          title: skill.title,
          description: skill.description,
          content: truncateSkill(content),
        });
      }
    }
    return skills;
  }

  const delegated: PluginManagerPort = {
    list: () => manager.list(),
    updateConfig: (patch: PluginConfigPatch, traceId: string) => manager.updateConfig(patch, traceId),
    pickPackage: (input) => manager.pickPackage(input),
    install: (input) => manager.install(input),
    setEnabled: (input) => manager.setEnabled(input),
    uninstall: (input) => manager.uninstall(input),
    rollback: (input) => manager.rollback(input),
    getRuntimeRecords: () => manager.getRuntimeRecords(),
    getRuntimeRecord: (pluginId: string) => manager.getRuntimeRecord(pluginId),
    readSkillContent: (record, skillId) => manager.readSkillContent(record, skillId),
    reportRuntimeFailure: (pluginId: string, code: string, traceId: string) =>
      manager.reportRuntimeFailure(pluginId, code, traceId),
    reportRuntimeSuccess: (pluginId: string) => manager.reportRuntimeSuccess(pluginId),
  };

  async function isBuiltinPluginEnabled(pluginId: string): Promise<boolean> {
    const list = await manager.list();
    if (!list.systemEnabled) return false;
    const plugin = list.plugins.find((entry) => entry.id === pluginId);
    return plugin !== undefined && plugin.enabled;
  }

  const facade: PluginFacade = {
    ...delegated,
    manager,
    runReport: (input: PluginReportRequest) => reportService.runReport(input),
    getAgentSkills,
    getAgentTools: () => toolAdapter.getAgentTools(),
    isBuiltinPluginEnabled,
    async dispose(): Promise<void> {
      await manager.dispose();
      await processHost.disposeAll();
    },
  };

  return facade;
}

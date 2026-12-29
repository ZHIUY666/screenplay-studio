import type { PluginManifest } from '@core/plugins/manifest';
import type { ToolDefinition } from '@application/project-workspace/tool-catalog';
import type {
  PluginConfigPatch,
  PluginInstallPreview,
  PluginListResult,
  PluginReadSnapshot,
  PluginReportResult,
  PluginSummary,
} from '@shared/plugins';

/**
 * 插件应用层冻结端口：主进程插件管理器 / 门面实现，IPC handlers、报告服务与 Agent 只依赖这些类型。
 */

export type PluginPackageKind = 'zip' | 'folder';

export interface PluginManagerPickInput {
  readonly kind: PluginPackageKind;
  readonly traceId: string;
}

export interface PluginManagerInstallInput {
  readonly installToken: string;
  readonly confirmPermissions: boolean;
  readonly traceId: string;
}

export interface PluginManagerSetEnabledInput {
  readonly pluginId: string;
  readonly enabled: boolean;
  readonly confirmPermissions: boolean;
  readonly traceId: string;
}

export interface PluginManagerUninstallInput {
  readonly pluginId: string;
  readonly deleteData: boolean;
  readonly traceId: string;
}

export interface PluginManagerRollbackInput {
  readonly pluginId: string;
  readonly traceId: string;
}

/** 已安装/内置插件的运行期记录（含主进程绝对路径，禁止跨 IPC 传出）。 */
export interface PluginRuntimeRecord {
  readonly summary: PluginSummary;
  readonly manifest: PluginManifest;
  readonly installDir: string;
  readonly dataDir: string;
}

export interface PluginManagerPort {
  list(): Promise<PluginListResult>;
  updateConfig(patch: PluginConfigPatch, traceId: string): Promise<PluginListResult>;
  pickPackage(input: PluginManagerPickInput): Promise<PluginInstallPreview | null>;
  install(input: PluginManagerInstallInput): Promise<PluginSummary>;
  setEnabled(input: PluginManagerSetEnabledInput): Promise<PluginSummary>;
  uninstall(input: PluginManagerUninstallInput): Promise<void>;
  rollback(input: PluginManagerRollbackInput): Promise<PluginSummary>;
  /** 读取当前所有插件运行记录（含停用；用于 UI 报告筛选、技能/工具构建）。 */
  getRuntimeRecords(): Promise<readonly PluginRuntimeRecord[]>;
  getRuntimeRecord(pluginId: string): Promise<PluginRuntimeRecord | null>;
  /** 读取插件技能 Markdown 文本（大小受限；插件不存在/停用返回 null）。 */
  readSkillContent(record: PluginRuntimeRecord, skillId: string): Promise<string | null>;
  /** 运行期失败记录：连续失败达到阈值自动熔断停用并标记 error。 */
  reportRuntimeFailure(pluginId: string, code: string, traceId: string): Promise<void>;
  /** 成功调用清零连续失败计数。 */
  reportRuntimeSuccess(pluginId: string): Promise<void>;
}

export interface PluginReportRequest {
  readonly pluginId: string;
  readonly reportId: string;
  readonly dir: string;
  readonly scriptId: string | null;
  readonly traceId: string;
}

export interface PluginAgentSkill {
  readonly pluginId: string;
  readonly pluginVersion: string;
  readonly pluginName: string;
  readonly skillId: string;
  readonly title: string;
  readonly description: string;
  readonly content: string;
}

/**
 * AgentRuntime 依赖的插件扩展端口（D 负责接入 runtime）：
 * 每次调用都按当前启用状态实时计算，因此停用/卸载/总开关关闭后立即消失。
 */
export interface PluginAgentExtensions {
  getAgentSkills(): Promise<readonly PluginAgentSkill[]>;
  getAgentTools(): Promise<readonly ToolDefinition[]>;
}

/** IPC handlers 依赖的完整插件服务门面（C 的 plugin-facade 实现）。 */
export interface PluginService extends PluginManagerPort {
  runReport(input: PluginReportRequest): Promise<PluginReportResult>;
}

/** 进程插件调用上下文（宿主构建快照后传入）。 */
export interface PluginProcessInvocationContext {
  readonly snapshot: PluginReadSnapshot;
}

/** 进程宿主端口（C 实现；供报告服务与工具适配器调用）。 */
export interface PluginProcessHostPort {
  invoke(input: {
    readonly pluginId: string;
    readonly pluginVersion: string;
    readonly installDir: string;
    readonly entry: string;
    readonly contributionType: 'tool' | 'report';
    readonly contributionId: string;
    readonly method: string;
    readonly input: unknown;
    readonly snapshot: PluginReadSnapshot;
    readonly timeoutMs?: number;
    readonly traceId: string;
  }): Promise<unknown>;
  disposePlugin(pluginId: string): Promise<void>;
  disposeAll(): Promise<void>;
}
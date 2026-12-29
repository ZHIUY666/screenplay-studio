import type { ErrorCode } from './errors';

/**
 * 插件系统公共线类型（冻结契约）。
 * 仅放纯类型 / 常量 / 文案表，不得依赖 Node / Electron / React 运行时。
 */

export const PLUGIN_SCHEMA_VERSION = 1 as const;
export const PLUGIN_API_VERSION = 1 as const;
export const PLUGIN_PROTOCOL_VERSION = 1 as const;
export const PLUGIN_KILL_SWITCH_ENV = 'SCREENPLAY_DISABLE_PLUGINS';
export const PLUGIN_RESERVED_ID_PREFIXES = ['builtin.', 'paper.'] as const;
export const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;
export const PLUGIN_TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]{2,47}$/;

export type PluginErrorCode =
  | 'PLUGIN_MANIFEST_INVALID'
  | 'PLUGIN_INCOMPATIBLE'
  | 'PLUGIN_PACKAGE_UNSAFE'
  | 'PLUGIN_ALREADY_INSTALLED'
  | 'PLUGIN_PERMISSION_DENIED'
  | 'PLUGIN_TIMEOUT'
  | 'PLUGIN_CRASHED'
  | 'PLUGIN_INVALID_OUTPUT'
  | 'PLUGIN_DISABLED'
  | 'PLUGIN_IO_FAILED';

export type PluginPermissionName =
  | 'project:read'
  | 'project:write'
  | 'export:write'
  | 'network:hosts'
  | 'secrets:ref';

/** 首版只允许 project:read（或空权限）。 */
export type PluginPermission = 'project:read';

export const PLUGIN_PERMISSION_NAMES = [
  'project:read',
  'project:write',
  'export:write',
  'network:hosts',
  'secrets:ref',
] as const satisfies readonly PluginPermissionName[];

export const ALLOWED_PLUGIN_PERMISSIONS = ['project:read'] as const satisfies readonly PluginPermission[];

export const PLUGIN_PERMISSION_LABELS: Readonly<Record<PluginPermissionName, string>> = {
  'project:read': '读取当前项目内容（只读快照）',
  'project:write': '修改项目文件（首版不支持）',
  'export:write': '写入导出文件（首版不支持）',
  'network:hosts': '访问网络主机（首版不支持）',
  'secrets:ref': '读取应用密钥（首版不支持）',
};

export type PluginReportTarget = 'storyboard' | 'script' | 'project';
export type PluginReportRule = 'storyboard-scene-overview' | 'script-scene-list' | 'shot-completeness';

export interface PluginReportContribution {
  readonly id: string;
  readonly title: string;
  readonly target: PluginReportTarget;
  readonly description: string;
  /** 声明式报告规则（Tier A / 内置声明式）；进程插件为 null。 */
  readonly rule: PluginReportRule | null;
  /** 进程插件方法名（仅进程插件有值）。 */
  readonly entry: string | null;
}

export interface PluginSkillContribution {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** 相对插件包内的 Markdown 路径（仅宿主可见，不返回渲染层）。 */
  readonly path: string;
}

export interface PluginToolContribution {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  /** 首版进程工具风险固定为 read。 */
  readonly risk: 'read';
  readonly inputSchema: Record<string, unknown>;
  /** 进程插件方法名（仅宿主可见，不返回渲染层）。 */
  readonly entry: string;
}

/** 公开给渲染层的贡献点（隐藏内部相对路径/方法名）。 */
export interface PluginToolSource {
  readonly kind: 'plugin';
  readonly pluginId: string;
  readonly pluginVersion: string;
  readonly pluginName: string;
}

export interface PluginPublicContributions {
  readonly reports: readonly {
    readonly id: string;
    readonly title: string;
    readonly target: PluginReportTarget;
    readonly description: string;
  }[];
  readonly skills: readonly {
    readonly id: string;
    readonly title: string;
    readonly description: string;
  }[];
  readonly tools: readonly {
    readonly name: string;
    readonly title: string;
    readonly description: string;
    readonly risk: 'read';
    readonly inputSchema: Record<string, unknown>;
  }[];
}

export interface PluginManifestPublic {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly apiVersion: 1;
  readonly engines: { readonly paperStudio: string };
  readonly description: string;
  readonly author: string;
  readonly license: string | null;
  readonly permissions: readonly PluginPermission[];
  readonly contributes: PluginPublicContributions;
  readonly entry: string | null;
  readonly kind: 'declarative' | 'process';
}

export type PluginSource = 'builtin' | 'local';
export type PluginTier = 'builtin' | 'declarative' | 'process';

export type PluginStatus =
  | 'enabled'
  | 'disabled'
  | 'pending_confirmation'
  | 'incompatible'
  | 'error';

export interface PluginSummary {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly apiVersion: number;
  readonly description: string;
  readonly author: string;
  readonly license: string | null;
  readonly source: PluginSource;
  readonly tier: PluginTier;
  readonly builtin: boolean;
  readonly enabled: boolean;
  readonly canDisable: boolean;
  readonly canUninstall: boolean;
  readonly canRollback: boolean;
  readonly previousVersion: string | null;
  readonly status: PluginStatus;
  readonly errorCode: ErrorCode | null;
  readonly permissions: readonly PluginPermission[];
  readonly pendingPermissions: readonly PluginPermission[];
  readonly contributes: PluginPublicContributions;
  readonly installedAtMs: number | null;
  readonly updatedAtMs: number | null;
}

export interface PluginListResult {
  readonly systemEnabled: boolean;
  readonly killSwitch: boolean;
  readonly plugins: readonly PluginSummary[];
}

export interface PluginConfigPatch {
  readonly enabled: boolean;
}

export interface PluginInstallPreview {
  /** 主进程暂存安装包的随机一次性令牌，渲染层拿不到真实路径。 */
  readonly installToken: string;
  readonly action: 'install' | 'upgrade' | 'downgrade';
  readonly manifest: PluginManifestPublic;
  readonly currentVersion: string | null;
  readonly addedPermissions: readonly PluginPermission[];
  readonly removedPermissions: readonly PluginPermission[];
  readonly requiresConfirmation: boolean;
  readonly packageSizeBytes: number;
  readonly fileCount: number;
  readonly manifestSha256: string;
}

/** 声明式报告安全视图节点白名单（禁止 HTML）。 */
export type PluginReportNode =
  | { readonly type: 'heading'; readonly text: string; readonly level?: 1 | 2 | 3 }
  | { readonly type: 'text'; readonly text: string }
  | {
      readonly type: 'kv';
      readonly items: readonly { readonly label: string; readonly value: string }[];
    }
  | {
      readonly type: 'table';
      readonly columns: readonly string[];
      readonly rows: readonly (readonly string[])[];
    }
  | { readonly type: 'list'; readonly items: readonly string[]; readonly ordered?: boolean }
  | {
      readonly type: 'badge';
      readonly text: string;
      readonly tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
    }
  | {
      readonly type: 'alert';
      readonly tone: 'info' | 'warning' | 'danger' | 'success';
      readonly text: string;
    };

export interface PluginReportResult {
  readonly pluginId: string;
  readonly pluginName: string;
  readonly pluginVersion: string;
  readonly reportId: string;
  readonly reportTitle: string;
  readonly target: PluginReportTarget;
  readonly scriptId: string | null;
  readonly generatedAt: string;
  readonly blocks: readonly PluginReportNode[];
}

/** 宿主构建的受控只读项目快照（传给声明式规则 / 进程插件）。 */
export interface PluginSnapshotScene {
  readonly id: string;
  readonly number: string;
  readonly heading: string;
  readonly ordinal: number;
}

export interface PluginSnapshotScript {
  readonly scriptId: string;
  readonly fileName: string;
  readonly title: string;
  readonly text: string;
  readonly scenes: readonly PluginSnapshotScene[];
}

export interface PluginSnapshotShot {
  readonly id: string;
  readonly shotNo: string;
  readonly sceneRef: string;
  readonly sceneTitle: string;
  readonly sceneOrdinal: number;
  readonly title: string;
  readonly shotSize: string;
  readonly cameraMove: string;
  readonly durationSec: number;
  readonly description: string;
  readonly dialogue: string;
  readonly note: string;
}

export interface PluginReadSnapshot {
  readonly project: { readonly id: string; readonly name: string };
  readonly scripts: readonly {
    readonly scriptId: string;
    readonly fileName: string;
    readonly title: string;
    readonly sceneCount: number;
  }[];
  readonly activeScript: PluginSnapshotScript | null;
  readonly storyboard: {
    readonly scriptId: string;
    readonly title: string;
    readonly shots: readonly PluginSnapshotShot[];
  } | null;
}

/** 进程插件 invoke 的 params 形状（JSON-RPC 2.0 NDJSON）。 */
export interface PluginProcessInvokeParams {
  readonly callId: string;
  readonly contributionType: 'tool' | 'report';
  readonly contributionId: string;
  readonly input: unknown;
  readonly context: PluginReadSnapshot;
}

export const PLUGIN_PROCESS_METHODS = {
  initialize: 'initialize',
  invoke: 'invoke',
  cancel: 'cancel',
} as const;
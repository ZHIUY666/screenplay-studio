import type { IpcErrorBody } from './errors';
import type {
  AgentActiveContext,
  AgentApprovalResult,
  AgentConfigPatch,
  AgentConfigPublic,
  AgentConnectionTestResult,
  AgentDoubaoProbeResult,
  AgentEvent,
  AgentRunEngine,
  AgentRunHandle,
  AgentSession,
  AgentSessionSummary,
} from './agent';
import type {
  PluginConfigPatch,
  PluginInstallPreview,
  PluginListResult,
  PluginReportResult,
  PluginSummary,
} from './plugins';
import type {
  AppInfo,
  AppSettings,
  BackupInfo,
  DiagnosticsExportPayload,
  DraftFilePayload,
  FileStamp,
  LogRecord,
  ManagedProjectSummary,
  OpenedProject,
  PdfExportPayload,
  RenameScriptPayload,
  SaveScriptPayload,
  ScriptFilePayload,
  ScriptSummary,
  StoryboardAssetPayload,
  StoryboardExportFormat,
  StoryboardExportPayload,
  StoryboardFilePayload,
  StoryboardImagePayload,
  StoryboardImportPayload,
  StoryboardSaveAsset,
  StoryboardSavePayload,
  TrashProjectPayload,
  TrashedProjectSummary,
  TrashedScriptSummary,
} from './types';

/**
 * IPC 通道名（domain:action）。请求/响应结构是公共契约，任何变化必须同步
 * `src/main/ipc/contract.ts`（Zod 校验）、`src/preload/preload.ts`、`src/shared/bridge.ts` 与文档。
 */
export const IPC_CHANNELS = {
  projectCreate: 'project:create',
  projectOpen: 'project:open',
  projectList: 'project:list',
  projectRegister: 'project:register',
  projectRename: 'project:rename',
  projectTrash: 'project:trash',
  projectReveal: 'project:reveal',
  projectListTrashed: 'project:list-trashed',
  projectRestoreTrashed: 'project:restore-trashed',
  scriptList: 'script:list',
  scriptCreate: 'script:create',
  scriptDelete: 'script:delete',
  scriptListTrashed: 'script:list-trashed',
  scriptRestoreTrashed: 'script:restore-trashed',
  scriptRename: 'script:rename',
  scriptRead: 'script:read',
  scriptSave: 'script:save',
  scriptBackups: 'script:backups',
  scriptReadBackup: 'script:read-backup',
  scriptVersionCreate: 'script:version-create',
  scriptVersionDelete: 'script:version-delete',
  logAppend: 'log:append',
  exportPdf: 'export:pdf',
  exportDiagnostics: 'export:diagnostics',
  appInfo: 'app:info',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  dialogChooseDirectory: 'dialog:choose-directory',
  /** 选择并读取导入文件（txt/md/markdown/docx 粗稿或 screenplay 原生剧本）；用户取消返回 null。 */
  draftPick: 'draft:pick',
  storyboardRead: 'storyboard:read',
  storyboardSave: 'storyboard:save',
  storyboardReadAsset: 'storyboard:read-asset',
  storyboardPickImport: 'storyboard:pick-import',
  storyboardPickImage: 'storyboard:pick-image',
  storyboardExport: 'storyboard:export',
  /** 分镜版本管理：列出 / 读取 / 保存手动版本 / 删除 / 切换恢复。 */
  storyboardVersions: 'storyboard:versions',
  storyboardReadVersion: 'storyboard:read-version',
  storyboardVersionCreate: 'storyboard:version-create',
  storyboardVersionDelete: 'storyboard:version-delete',
  storyboardVersionRestore: 'storyboard:version-restore',
  /** 读取系统剪贴板纯文本（主进程 Electron clipboard；E2E 可经 SCREENPLAY_E2E_CLIPBOARD_TEXT 覆盖）。 */
  clipboardReadText: 'clipboard:read-text',
  /** 主进程 → 渲染进程：应用菜单/快捷键触发命令。payload 为 CommandId 字符串。 */
  menuCommand: 'menu:command',
  /** 内置 Agent：配置 / 密钥 / 会话 / 运行 / 审批 + 主→渲染事件流。 */
  agentConfigGet: 'agent:config-get',
  agentConfigUpdate: 'agent:config-update',
  agentSecretSet: 'agent:secret-set',
  agentSecretClear: 'agent:secret-clear',
  agentTestConnection: 'agent:test-connection',
  agentDoubaoProbe: 'agent:doubao-cli-probe',
  agentSessionsList: 'agent:sessions-list',
  agentSessionGet: 'agent:session-get',
  agentSessionCreate: 'agent:session-create',
  agentSessionDelete: 'agent:session-delete',
  agentRunStart: 'agent:run-start',
  agentRunCancel: 'agent:run-cancel',
  agentApprovalRespond: 'agent:approval-respond',
  agentEvent: 'agent:event',
  /** 插件管理：列表 / 配置 / 选包 / 安装 / 启停 / 卸载 / 回滚 / 运行报告。无主→渲染事件通道。 */
  pluginsList: 'plugins:list',
  pluginsUpdateConfig: 'plugins:update-config',
  pluginsPickPackage: 'plugins:pick-package',
  pluginsInstall: 'plugins:install',
  pluginsSetEnabled: 'plugins:set-enabled',
  pluginsUninstall: 'plugins:uninstall',
  pluginsRollback: 'plugins:rollback',
  pluginsRunReport: 'plugins:run-report',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
export type IpcInvokeChannel = Exclude<
  IpcChannel,
  typeof IPC_CHANNELS.menuCommand | typeof IPC_CHANNELS.agentEvent
>;

export interface IpcRequestMap {
  'project:create': { readonly parentDir: string; readonly name: string; readonly traceId: string };
  'project:open': { readonly dir: string; readonly traceId: string };
  'project:list': { readonly traceId: string };
  'project:register': { readonly dir: string; readonly traceId: string };
  'project:rename': { readonly dir: string; readonly name: string; readonly traceId: string };
  'project:trash': { readonly dir: string; readonly traceId: string };
  'project:reveal': { readonly dir: string; readonly traceId: string };
  'project:list-trashed': { readonly traceId: string };
  'project:restore-trashed': { readonly trashedId: string; readonly traceId: string };
  'script:list': { readonly dir: string; readonly traceId: string };
  'script:list-trashed': { readonly dir: string; readonly traceId: string };
  'script:restore-trashed': {
    readonly dir: string;
    readonly trashName: string;
    readonly traceId: string;
  };
  'script:create': {
    readonly dir: string;
    readonly fileName: string;
    readonly text: string;
    readonly traceId: string;
  };
  'script:delete': { readonly dir: string; readonly fileName: string; readonly traceId: string };
  'script:rename': {
    readonly dir: string;
    readonly fileName: string;
    readonly newFileName: string;
    readonly text: string;
    readonly expectedStamp: FileStamp;
    readonly traceId: string;
  };
  'script:read': { readonly dir: string; readonly fileName: string; readonly traceId: string };
  'script:save': {
    readonly dir: string;
    readonly fileName: string;
    readonly scriptId: string;
    readonly text: string;
    readonly expectedStamp: FileStamp | null;
    readonly allowOverwrite: boolean;
    readonly traceId: string;
  };
  'script:backups': { readonly dir: string; readonly scriptId: string; readonly traceId: string };
  'script:read-backup': {
    readonly dir: string;
    readonly scriptId: string;
    readonly backupFileName: string;
    readonly traceId: string;
  };
  'script:version-create': {
    readonly dir: string;
    readonly scriptId: string;
    readonly fileName: string;
    readonly label: string | null;
    readonly traceId: string;
  };
  'script:version-delete': {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  };
  'log:append': { readonly records: readonly LogRecord[] };
  'export:pdf': {
    readonly html: string;
    readonly suggestedFileName: string;
    readonly traceId: string;
  };
  'export:diagnostics': { readonly traceId: string };
  'app:info': Record<string, never>;
  'settings:get': Record<string, never>;
  'settings:update': { readonly patch: Readonly<Partial<AppSettings>>; readonly traceId: string };
  'dialog:choose-directory': { readonly title: string; readonly traceId: string };
  'draft:pick': { readonly traceId: string };
  'storyboard:read': {
    readonly dir: string;
    readonly scriptId: string;
    readonly traceId: string;
  };
  'storyboard:save': {
    readonly dir: string;
    readonly scriptId: string;
    readonly text: string;
    readonly expectedStamp: FileStamp | null;
    readonly allowOverwrite: boolean;
    readonly createBackup: boolean;
    readonly assets: readonly StoryboardSaveAsset[];
    readonly traceId: string;
  };
  'storyboard:read-asset': {
    readonly dir: string;
    readonly scriptId: string;
    readonly assetFileName: string;
    readonly traceId: string;
  };
  'storyboard:pick-import': { readonly traceId: string };
  'storyboard:pick-image': {
    readonly dir: string;
    readonly scriptId: string;
    readonly shotId: string;
    readonly traceId: string;
  };
  'storyboard:export': {
    readonly fileName: string;
    readonly format: StoryboardExportFormat;
    readonly text: string;
    readonly traceId: string;
  };
  'storyboard:versions': {
    readonly dir: string;
    readonly scriptId: string;
    readonly traceId: string;
  };
  'storyboard:read-version': {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  };
  'storyboard:version-create': {
    readonly dir: string;
    readonly scriptId: string;
    readonly label: string | null;
    readonly traceId: string;
  };
  'storyboard:version-delete': {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  };
  'storyboard:version-restore': {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  };
  'clipboard:read-text': { readonly traceId: string };
  'agent:config-get': { readonly traceId: string };
  'agent:config-update': { readonly patch: AgentConfigPatch; readonly traceId: string };
  'agent:secret-set': { readonly apiKey: string; readonly traceId: string };
  'agent:secret-clear': { readonly traceId: string };
  'agent:test-connection': { readonly traceId: string };
  'agent:doubao-cli-probe': { readonly traceId: string };
  'agent:sessions-list': { readonly projectId: string; readonly traceId: string };
  'agent:session-get': {
    readonly projectId: string;
    readonly sessionId: string;
    readonly traceId: string;
  };
  'agent:session-create': {
    readonly projectId: string;
    readonly title: string | null;
    readonly traceId: string;
  };
  'agent:session-delete': {
    readonly projectId: string;
    readonly sessionId: string;
    readonly traceId: string;
  };
  'agent:run-start': {
    readonly projectId: string;
    readonly dir: string;
    readonly sessionId: string;
    readonly userMessage: string;
    readonly activeContext: AgentActiveContext | null;
    readonly engine?: AgentRunEngine;
    readonly traceId: string;
  };
  'agent:run-cancel': { readonly runId: string; readonly traceId: string };
  'agent:approval-respond': {
    readonly runId: string;
    readonly toolCallId: string;
    readonly decision: 'approve' | 'reject';
    readonly traceId: string;
  };
  'plugins:list': { readonly traceId: string };
  'plugins:update-config': { readonly patch: PluginConfigPatch; readonly traceId: string };
  'plugins:pick-package': { readonly kind: 'zip' | 'folder'; readonly traceId: string };
  'plugins:install': {
    readonly installToken: string;
    readonly confirmPermissions: boolean;
    readonly traceId: string;
  };
  'plugins:set-enabled': {
    readonly pluginId: string;
    readonly enabled: boolean;
    readonly confirmPermissions: boolean;
    readonly traceId: string;
  };
  'plugins:uninstall': {
    readonly pluginId: string;
    readonly deleteData: boolean;
    readonly traceId: string;
  };
  'plugins:rollback': { readonly pluginId: string; readonly traceId: string };
  'plugins:run-report': {
    readonly pluginId: string;
    readonly reportId: string;
    readonly dir: string;
    readonly scriptId: string | null;
    readonly traceId: string;
  };
}

export interface IpcResponseMap {
  'project:create': OpenedProject;
  'project:open': OpenedProject;
  'project:list': readonly ManagedProjectSummary[];
  'project:register': ManagedProjectSummary;
  'project:rename': ManagedProjectSummary;
  'project:trash': TrashProjectPayload;
  'project:reveal': null;
  'project:list-trashed': readonly TrashedProjectSummary[];
  'project:restore-trashed': ManagedProjectSummary;
  'script:list': readonly ScriptSummary[];
  'script:list-trashed': readonly TrashedScriptSummary[];
  'script:restore-trashed': ScriptSummary;
  'script:create': ScriptSummary;
  'script:delete': null;
  'script:rename': RenameScriptPayload;
  'script:read': ScriptFilePayload;
  'script:save': SaveScriptPayload;
  'script:backups': readonly BackupInfo[];
  'script:read-backup': ScriptFilePayload;
  'script:version-create': BackupInfo;
  'script:version-delete': null;
  'log:append': null;
  'export:pdf': PdfExportPayload;
  'export:diagnostics': DiagnosticsExportPayload;
  'app:info': AppInfo;
  'settings:get': AppSettings;
  'settings:update': AppSettings;
  'dialog:choose-directory': { readonly path: string | null };
  'draft:pick': DraftFilePayload | null;
  'storyboard:read': StoryboardFilePayload | null;
  'storyboard:save': StoryboardSavePayload;
  'storyboard:read-asset': StoryboardAssetPayload;
  'storyboard:pick-import': StoryboardImportPayload | null;
  'storyboard:pick-image': StoryboardImagePayload | null;
  'storyboard:export': StoryboardExportPayload;
  'storyboard:versions': readonly BackupInfo[];
  'storyboard:read-version': StoryboardFilePayload;
  'storyboard:version-create': BackupInfo;
  'storyboard:version-delete': null;
  'storyboard:version-restore': StoryboardFilePayload;
  'clipboard:read-text': { readonly text: string };
  'agent:config-get': AgentConfigPublic;
  'agent:config-update': AgentConfigPublic;
  'agent:secret-set': AgentConfigPublic;
  'agent:secret-clear': AgentConfigPublic;
  'agent:test-connection': AgentConnectionTestResult;
  'agent:doubao-cli-probe': AgentDoubaoProbeResult;
  'agent:sessions-list': readonly AgentSessionSummary[];
  'agent:session-get': AgentSession;
  'agent:session-create': AgentSession;
  'agent:session-delete': null;
  'agent:run-start': AgentRunHandle;
  'agent:run-cancel': { readonly cancelled: boolean };
  'agent:approval-respond': AgentApprovalResult;
  'plugins:list': PluginListResult;
  'plugins:update-config': PluginListResult;
  'plugins:pick-package': PluginInstallPreview | null;
  'plugins:install': PluginSummary;
  'plugins:set-enabled': PluginSummary;
  'plugins:uninstall': null;
  'plugins:rollback': PluginSummary;
  'plugins:run-report': PluginReportResult;
}
export type AgentEventPayload = AgentEvent;

/** 统一响应封套：成功带 value，失败带结构化 error（不含堆栈）。 */
export type IpcResponse<T> =
  | { readonly ok: true; readonly value: T; readonly traceId: string }
  | { readonly ok: false; readonly traceId: string; readonly error: IpcErrorBody };

/** 通道 → 请求/响应载荷的类型映射（供 bridge、preload、renderer 适配器共用）。 */
export interface IpcContractMap {
  [IPC_CHANNELS.projectCreate]: {
    req: IpcRequestMap['project:create'];
    res: IpcResponseMap['project:create'];
  };
  [IPC_CHANNELS.projectOpen]: {
    req: IpcRequestMap['project:open'];
    res: IpcResponseMap['project:open'];
  };
  [IPC_CHANNELS.projectList]: {
    req: IpcRequestMap['project:list'];
    res: IpcResponseMap['project:list'];
  };
  [IPC_CHANNELS.projectRegister]: {
    req: IpcRequestMap['project:register'];
    res: IpcResponseMap['project:register'];
  };
  [IPC_CHANNELS.projectRename]: {
    req: IpcRequestMap['project:rename'];
    res: IpcResponseMap['project:rename'];
  };
  [IPC_CHANNELS.projectTrash]: {
    req: IpcRequestMap['project:trash'];
    res: IpcResponseMap['project:trash'];
  };
  [IPC_CHANNELS.projectReveal]: {
    req: IpcRequestMap['project:reveal'];
    res: IpcResponseMap['project:reveal'];
  };
  [IPC_CHANNELS.projectListTrashed]: {
    req: IpcRequestMap['project:list-trashed'];
    res: IpcResponseMap['project:list-trashed'];
  };
  [IPC_CHANNELS.projectRestoreTrashed]: {
    req: IpcRequestMap['project:restore-trashed'];
    res: IpcResponseMap['project:restore-trashed'];
  };
  [IPC_CHANNELS.scriptList]: {
    req: IpcRequestMap['script:list'];
    res: IpcResponseMap['script:list'];
  };
  [IPC_CHANNELS.scriptListTrashed]: {
    req: IpcRequestMap['script:list-trashed'];
    res: IpcResponseMap['script:list-trashed'];
  };
  [IPC_CHANNELS.scriptRestoreTrashed]: {
    req: IpcRequestMap['script:restore-trashed'];
    res: IpcResponseMap['script:restore-trashed'];
  };
  [IPC_CHANNELS.scriptCreate]: {
    req: IpcRequestMap['script:create'];
    res: IpcResponseMap['script:create'];
  };
  [IPC_CHANNELS.scriptDelete]: {
    req: IpcRequestMap['script:delete'];
    res: IpcResponseMap['script:delete'];
  };
  [IPC_CHANNELS.scriptRename]: {
    req: IpcRequestMap['script:rename'];
    res: IpcResponseMap['script:rename'];
  };
  [IPC_CHANNELS.scriptRead]: {
    req: IpcRequestMap['script:read'];
    res: IpcResponseMap['script:read'];
  };
  [IPC_CHANNELS.scriptSave]: {
    req: IpcRequestMap['script:save'];
    res: IpcResponseMap['script:save'];
  };
  [IPC_CHANNELS.scriptBackups]: {
    req: IpcRequestMap['script:backups'];
    res: IpcResponseMap['script:backups'];
  };
  [IPC_CHANNELS.scriptReadBackup]: {
    req: IpcRequestMap['script:read-backup'];
    res: IpcResponseMap['script:read-backup'];
  };
  [IPC_CHANNELS.scriptVersionCreate]: {
    req: IpcRequestMap['script:version-create'];
    res: IpcResponseMap['script:version-create'];
  };
  [IPC_CHANNELS.scriptVersionDelete]: {
    req: IpcRequestMap['script:version-delete'];
    res: IpcResponseMap['script:version-delete'];
  };
  [IPC_CHANNELS.logAppend]: { req: IpcRequestMap['log:append']; res: IpcResponseMap['log:append'] };
  [IPC_CHANNELS.exportPdf]: { req: IpcRequestMap['export:pdf']; res: IpcResponseMap['export:pdf'] };
  [IPC_CHANNELS.exportDiagnostics]: {
    req: IpcRequestMap['export:diagnostics'];
    res: IpcResponseMap['export:diagnostics'];
  };
  [IPC_CHANNELS.appInfo]: { req: IpcRequestMap['app:info']; res: IpcResponseMap['app:info'] };
  [IPC_CHANNELS.settingsGet]: {
    req: IpcRequestMap['settings:get'];
    res: IpcResponseMap['settings:get'];
  };
  [IPC_CHANNELS.settingsUpdate]: {
    req: IpcRequestMap['settings:update'];
    res: IpcResponseMap['settings:update'];
  };
  [IPC_CHANNELS.dialogChooseDirectory]: {
    req: IpcRequestMap['dialog:choose-directory'];
    res: IpcResponseMap['dialog:choose-directory'];
  };
  [IPC_CHANNELS.draftPick]: {
    req: IpcRequestMap['draft:pick'];
    res: IpcResponseMap['draft:pick'];
  };
  [IPC_CHANNELS.storyboardRead]: {
    req: IpcRequestMap['storyboard:read'];
    res: IpcResponseMap['storyboard:read'];
  };
  [IPC_CHANNELS.storyboardSave]: {
    req: IpcRequestMap['storyboard:save'];
    res: IpcResponseMap['storyboard:save'];
  };
  [IPC_CHANNELS.storyboardReadAsset]: {
    req: IpcRequestMap['storyboard:read-asset'];
    res: IpcResponseMap['storyboard:read-asset'];
  };
  [IPC_CHANNELS.storyboardPickImport]: {
    req: IpcRequestMap['storyboard:pick-import'];
    res: IpcResponseMap['storyboard:pick-import'];
  };
  [IPC_CHANNELS.storyboardPickImage]: {
    req: IpcRequestMap['storyboard:pick-image'];
    res: IpcResponseMap['storyboard:pick-image'];
  };
  [IPC_CHANNELS.storyboardExport]: {
    req: IpcRequestMap['storyboard:export'];
    res: IpcResponseMap['storyboard:export'];
  };
  [IPC_CHANNELS.storyboardVersions]: {
    req: IpcRequestMap['storyboard:versions'];
    res: IpcResponseMap['storyboard:versions'];
  };
  [IPC_CHANNELS.storyboardReadVersion]: {
    req: IpcRequestMap['storyboard:read-version'];
    res: IpcResponseMap['storyboard:read-version'];
  };
  [IPC_CHANNELS.storyboardVersionCreate]: {
    req: IpcRequestMap['storyboard:version-create'];
    res: IpcResponseMap['storyboard:version-create'];
  };
  [IPC_CHANNELS.storyboardVersionDelete]: {
    req: IpcRequestMap['storyboard:version-delete'];
    res: IpcResponseMap['storyboard:version-delete'];
  };
  [IPC_CHANNELS.storyboardVersionRestore]: {
    req: IpcRequestMap['storyboard:version-restore'];
    res: IpcResponseMap['storyboard:version-restore'];
  };
  [IPC_CHANNELS.clipboardReadText]: {
    req: IpcRequestMap['clipboard:read-text'];
    res: IpcResponseMap['clipboard:read-text'];
  };
  [IPC_CHANNELS.agentConfigGet]: {
    req: IpcRequestMap['agent:config-get'];
    res: IpcResponseMap['agent:config-get'];
  };
  [IPC_CHANNELS.agentConfigUpdate]: {
    req: IpcRequestMap['agent:config-update'];
    res: IpcResponseMap['agent:config-update'];
  };
  [IPC_CHANNELS.agentSecretSet]: {
    req: IpcRequestMap['agent:secret-set'];
    res: IpcResponseMap['agent:secret-set'];
  };
  [IPC_CHANNELS.agentSecretClear]: {
    req: IpcRequestMap['agent:secret-clear'];
    res: IpcResponseMap['agent:secret-clear'];
  };
  [IPC_CHANNELS.agentTestConnection]: {
    req: IpcRequestMap['agent:test-connection'];
    res: IpcResponseMap['agent:test-connection'];
  };
  [IPC_CHANNELS.agentDoubaoProbe]: {
    req: IpcRequestMap['agent:doubao-cli-probe'];
    res: IpcResponseMap['agent:doubao-cli-probe'];
  };
  [IPC_CHANNELS.agentSessionsList]: {
    req: IpcRequestMap['agent:sessions-list'];
    res: IpcResponseMap['agent:sessions-list'];
  };
  [IPC_CHANNELS.agentSessionGet]: {
    req: IpcRequestMap['agent:session-get'];
    res: IpcResponseMap['agent:session-get'];
  };
  [IPC_CHANNELS.agentSessionCreate]: {
    req: IpcRequestMap['agent:session-create'];
    res: IpcResponseMap['agent:session-create'];
  };
  [IPC_CHANNELS.agentSessionDelete]: {
    req: IpcRequestMap['agent:session-delete'];
    res: IpcResponseMap['agent:session-delete'];
  };
  [IPC_CHANNELS.agentRunStart]: {
    req: IpcRequestMap['agent:run-start'];
    res: IpcResponseMap['agent:run-start'];
  };
  [IPC_CHANNELS.agentRunCancel]: {
    req: IpcRequestMap['agent:run-cancel'];
    res: IpcResponseMap['agent:run-cancel'];
  };
  [IPC_CHANNELS.agentApprovalRespond]: {
    req: IpcRequestMap['agent:approval-respond'];
    res: IpcResponseMap['agent:approval-respond'];
  };
  [IPC_CHANNELS.pluginsList]: {
    req: IpcRequestMap['plugins:list'];
    res: IpcResponseMap['plugins:list'];
  };
  [IPC_CHANNELS.pluginsUpdateConfig]: {
    req: IpcRequestMap['plugins:update-config'];
    res: IpcResponseMap['plugins:update-config'];
  };
  [IPC_CHANNELS.pluginsPickPackage]: {
    req: IpcRequestMap['plugins:pick-package'];
    res: IpcResponseMap['plugins:pick-package'];
  };
  [IPC_CHANNELS.pluginsInstall]: {
    req: IpcRequestMap['plugins:install'];
    res: IpcResponseMap['plugins:install'];
  };
  [IPC_CHANNELS.pluginsSetEnabled]: {
    req: IpcRequestMap['plugins:set-enabled'];
    res: IpcResponseMap['plugins:set-enabled'];
  };
  [IPC_CHANNELS.pluginsUninstall]: {
    req: IpcRequestMap['plugins:uninstall'];
    res: IpcResponseMap['plugins:uninstall'];
  };
  [IPC_CHANNELS.pluginsRollback]: {
    req: IpcRequestMap['plugins:rollback'];
    res: IpcResponseMap['plugins:rollback'];
  };
  [IPC_CHANNELS.pluginsRunReport]: {
    req: IpcRequestMap['plugins:run-report'];
    res: IpcResponseMap['plugins:run-report'];
  };
}

export type IpcInvokeResponse<K extends IpcInvokeChannel> = IpcResponse<IpcResponseMap[K]>;
export type IpcRequest<K extends IpcInvokeChannel> = IpcRequestMap[K];

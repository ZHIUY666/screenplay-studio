import type { ScreenplayBridge } from '@shared/bridge';
import type { AgentConfigPublic, AgentEvent } from '@shared/agent';
import type { IpcResponse } from '@shared/ipc';
import type {
  PluginInstallPreview,
  PluginListResult,
  PluginReportResult,
  PluginSummary,
} from '@shared/plugins';
import type {
  AppInfo,
  AppSettings,
  BackupInfo,
  DiagnosticsExportPayload,
  DraftFilePayload,
  LogRecord,
  ManagedProjectSummary,
  OpenedProject,
  PdfExportPayload,
  RenameScriptPayload,
  SaveScriptPayload,
  ScriptFilePayload,
  ScriptSummary,
  StoryboardAssetPayload,
  StoryboardExportPayload,
  StoryboardFilePayload,
  StoryboardImagePayload,
  StoryboardImportPayload,
  StoryboardSavePayload,
  TrashProjectPayload,
  TrashedProjectSummary,
  TrashedScriptSummary,
} from '@shared/types';

/** 记录到的调用：key 为方法路径，value 为每次调用的入参列表。 */
export type BridgeCalls = Record<string, unknown[][]>;

const OK = <T,>(value: T, traceId = 'tr_test'): IpcResponse<T> => ({ ok: true, value, traceId });

const EMPTY_SETTINGS: AppSettings = { remoteErrorReportingEnabled: false, debugLoggingEnabled: false };

const DEFAULT_AGENT_CONFIG: AgentConfigPublic = {
  schemaVersion: 1,
  provider: 'openai-compatible',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  maxSteps: 8,
  enabled: true,
  approvalMode: 'always_confirm',
  hasApiKey: false,
  privacyAccepted: false,
  doubaoCliPath: '',
};

const DEFAULT_DOUBAO_PROBE = {
  state: 'ready' as const,
  message: '豆包 CLI 已就绪（官方 CLI）',
  cliKind: 'classic' as const,
};

const EMPTY_PLUGIN_CONTRIBUTES = { reports: [], skills: [], tools: [] } as const;

/** 默认插件列表（空清单），供组件 / 契约测试复用。 */
export const DEFAULT_PLUGIN_LIST: PluginListResult = {
  systemEnabled: true,
  killSwitch: false,
  plugins: [],
};

const DEFAULT_PLUGIN_SUMMARY: PluginSummary = {
  id: 'plugin.fake',
  name: '示例插件',
  version: '1.0.0',
  apiVersion: 1,
  description: '测试替身插件',
  author: '测试',
  license: null,
  source: 'local',
  tier: 'declarative',
  builtin: false,
  enabled: true,
  canDisable: true,
  canUninstall: true,
  canRollback: false,
  previousVersion: null,
  status: 'enabled',
  errorCode: null,
  permissions: ['project:read'],
  pendingPermissions: [],
  contributes: EMPTY_PLUGIN_CONTRIBUTES,
  installedAtMs: 0,
  updatedAtMs: 0,
};

const DEFAULT_PLUGIN_REPORT: PluginReportResult = {
  pluginId: 'plugin.fake',
  pluginName: '示例插件',
  pluginVersion: '1.0.0',
  reportId: 'fake-report',
  reportTitle: '示例报告',
  target: 'storyboard',
  scriptId: null,
  generatedAt: '2026-01-01T00:00:00.000Z',
  blocks: [],
};

const DEFAULT_PLUGIN_PREVIEW: PluginInstallPreview = {
  installToken: 'fake-token-123456',
  action: 'install',
  manifest: {
    schemaVersion: 1,
    id: 'plugin.fake',
    name: '示例插件',
    version: '1.0.0',
    apiVersion: 1,
    engines: { paperStudio: '>=0.1.0' },
    description: '测试替身插件',
    author: '测试',
    license: null,
    permissions: ['project:read'],
    contributes: EMPTY_PLUGIN_CONTRIBUTES,
    entry: null,
    kind: 'declarative',
  },
  currentVersion: null,
  addedPermissions: ['project:read'],
  removedPermissions: [],
  requiresConfirmation: false,
  packageSizeBytes: 0,
  fileCount: 0,
  manifestSha256: '',
};

export const FAKE_APP_INFO: AppInfo = {
  appVersion: '0.1.0-test',
  platform: 'win32',
  osVersion: '10.0',
  logsDir: '',
  userDataDir: '',
  settings: EMPTY_SETTINGS,
  initialProjectDir: null,
  recentErrors: [],
};

export const EMPTY_PROJECT: OpenedProject = {
  project: {
    schemaVersion: 1,
    id: 'prj_test',
    name: '测试项目',
    preset: 'us-feature',
    autosaveMs: 1200,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  dir: '/tmp/projects/test',
  scripts: [],
};

function fakeSummary(dir: string, name = '测试项目'): ManagedProjectSummary {
  return {
    dir,
    projectId: 'prj_fake',
    name,
    status: 'ok',
    scriptCount: 0,
    modifiedAtMs: 0,
    createdAtMs: 0,
    lastOpenedAtMs: 0,
    scripts: [],
  };
}

export interface FakeBridgeOverrides {
  readonly projectCreate?: (input: {
    readonly parentDir: string;
    readonly name: string;
    readonly traceId: string;
  }) => IpcResponse<OpenedProject> | Promise<IpcResponse<OpenedProject>>;
  readonly projectOpen?: (input: {
    readonly dir: string;
    readonly traceId: string;
  }) => IpcResponse<OpenedProject> | Promise<IpcResponse<OpenedProject>>;
  readonly projectList?: (input: {
    readonly traceId: string;
  }) => IpcResponse<readonly ManagedProjectSummary[]> | Promise<IpcResponse<readonly ManagedProjectSummary[]>>;
  readonly projectRegister?: (input: {
    readonly dir: string;
    readonly traceId: string;
  }) => IpcResponse<ManagedProjectSummary> | Promise<IpcResponse<ManagedProjectSummary>>;
  readonly projectRename?: (input: {
    readonly dir: string;
    readonly name: string;
    readonly traceId: string;
  }) => IpcResponse<ManagedProjectSummary> | Promise<IpcResponse<ManagedProjectSummary>>;
  readonly projectTrash?: (input: {
    readonly dir: string;
    readonly traceId: string;
  }) => IpcResponse<TrashProjectPayload> | Promise<IpcResponse<TrashProjectPayload>>;
  readonly projectReveal?: (input: {
    readonly dir: string;
    readonly traceId: string;
  }) => IpcResponse<null> | Promise<IpcResponse<null>>;
  readonly projectListTrashed?: (input: {
    readonly traceId: string;
  }) =>
    | IpcResponse<readonly TrashedProjectSummary[]>
    | Promise<IpcResponse<readonly TrashedProjectSummary[]>>;
  readonly projectRestoreTrashed?: (input: {
    readonly trashedId: string;
    readonly traceId: string;
  }) => IpcResponse<ManagedProjectSummary> | Promise<IpcResponse<ManagedProjectSummary>>;
  readonly scriptList?: (input: {
    readonly dir: string;
    readonly traceId: string;
  }) => IpcResponse<readonly ScriptSummary[]> | Promise<IpcResponse<readonly ScriptSummary[]>>;
  readonly scriptListTrashed?: (input: {
    readonly dir: string;
    readonly traceId: string;
  }) =>
    | IpcResponse<readonly TrashedScriptSummary[]>
    | Promise<IpcResponse<readonly TrashedScriptSummary[]>>;
  readonly scriptRestoreTrashed?: (input: {
    readonly dir: string;
    readonly trashName: string;
    readonly traceId: string;
  }) => IpcResponse<ScriptSummary> | Promise<IpcResponse<ScriptSummary>>;
  readonly scriptCreate?: (input: {
    readonly dir: string;
    readonly fileName: string;
    readonly text: string;
    readonly traceId: string;
  }) => IpcResponse<ScriptSummary> | Promise<IpcResponse<ScriptSummary>>;
  readonly scriptRemove?: (input: {
    readonly dir: string;
    readonly fileName: string;
    readonly traceId: string;
  }) => IpcResponse<null> | Promise<IpcResponse<null>>;
  readonly scriptRename?: (input: {
    readonly dir: string;
    fileName: string;
    newFileName: string;
    text: string;
    expectedStamp: { mtimeMs: number; size: number };
    traceId: string;
  }) => IpcResponse<RenameScriptPayload>;
  readonly scriptRead?: (input: {
    readonly dir: string;
    readonly fileName: string;
    readonly traceId: string;
  }) => IpcResponse<ScriptFilePayload>;
  readonly scriptSave?: (input: {
    readonly dir: string;
    fileName: string;
    scriptId: string;
    text: string;
    expectedStamp: { mtimeMs: number; size: number } | null;
    allowOverwrite: boolean;
    traceId: string;
  }) => IpcResponse<SaveScriptPayload>;
  readonly scriptBackups?: (input: {
    readonly dir: string;
    readonly scriptId: string;
    traceId: string;
  }) => IpcResponse<readonly BackupInfo[]>;
  readonly scriptReadBackup?: (input: {
    readonly dir: string;
    scriptId: string;
    backupFileName: string;
    traceId: string;
  }) => IpcResponse<ScriptFilePayload>;
  readonly scriptVersionCreate?: (input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly fileName: string;
    readonly label: string | null;
    readonly traceId: string;
  }) => IpcResponse<BackupInfo>;
  readonly scriptVersionDelete?: (input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }) => IpcResponse<null>;
  readonly chooseDirectory?: (input: {
    readonly title: string;
    readonly traceId: string;
  }) => IpcResponse<{ path: string | null }> | Promise<IpcResponse<{ path: string | null }>>;
  readonly draftPick?: (input: {
    readonly traceId: string;
  }) => IpcResponse<DraftFilePayload | null> | Promise<IpcResponse<DraftFilePayload | null>>;
  readonly exportPdf?: (input: {
    readonly html: string;
    readonly suggestedFileName: string;
    readonly traceId: string;
  }) => IpcResponse<PdfExportPayload>;
  readonly exportDiagnostics?: (input: { traceId: string }) => IpcResponse<DiagnosticsExportPayload>;
  readonly updateSettings?: (patch: Partial<AppSettings>) => void;
  readonly agent?: Partial<ScreenplayBridge['agent']>;
  readonly clipboardReadText?: (input: {
    readonly traceId: string;
  }) => IpcResponse<{ readonly text: string }> | Promise<IpcResponse<{ readonly text: string }>>;
  readonly plugins?: Partial<ScreenplayBridge['plugins']>;
}

/** 构造记录型假 bridge；未覆盖的方法返回空成功响应。 */
export function createFakeBridge(overrides: FakeBridgeOverrides = {}): {
  readonly bridge: ScreenplayBridge;
  readonly calls: BridgeCalls;
  readonly emitAgentEvent: (event: AgentEvent) => void;
} {
  const calls: BridgeCalls = {};
  const listeners = new Set<(event: AgentEvent) => void>();
  const emitAgentEvent = (event: AgentEvent): void => {
    for (const listener of [...listeners]) listener(event);
  };
  const record = (key: string, input: unknown) => {
    (calls[key] ??= []).push([input]);
  };

  const bridge: ScreenplayBridge = {
    project: {
      create: async (input) => {
        record('project.create', input);
        return overrides.projectCreate
          ? overrides.projectCreate(input)
          : OK({ ...EMPTY_PROJECT, project: { ...EMPTY_PROJECT.project, name: input.name }, dir: input.parentDir });
      },
      open: async (input) => {
        record('project.open', input);
        return overrides.projectOpen ? overrides.projectOpen(input) : OK({ ...EMPTY_PROJECT, dir: input.dir });
      },
      list: async (input) => {
        record('project.list', input);
        return overrides.projectList ? overrides.projectList(input) : OK([]);
      },
      register: async (input) => {
        record('project.register', input);
        return overrides.projectRegister ? overrides.projectRegister(input) : OK(fakeSummary(input.dir));
      },
      rename: async (input) => {
        record('project.rename', input);
        return overrides.projectRename ? overrides.projectRename(input) : OK(fakeSummary(input.dir, input.name));
      },
      trash: async (input) => {
        record('project.trash', input);
        return overrides.projectTrash ? overrides.projectTrash(input) : OK({ trashed: true });
      },
      reveal: async (input) => {
        record('project.reveal', input);
        return overrides.projectReveal ? overrides.projectReveal(input) : OK(null);
      },
      listTrashed: async (input) => {
        record('project.listTrashed', input);
        return overrides.projectListTrashed ? overrides.projectListTrashed(input) : OK([]);
      },
      restoreTrashed: async (input) => {
        record('project.restoreTrashed', input);
        return overrides.projectRestoreTrashed
          ? overrides.projectRestoreTrashed(input)
          : OK(fakeSummary('', '已恢复项目'));
      },
    },
    script: {
      list: async (input) => {
        record('script.list', input);
        return overrides.scriptList ? overrides.scriptList(input) : OK([]);
      },
      listTrashed: async (input) => {
        record('script.listTrashed', input);
        return overrides.scriptListTrashed ? overrides.scriptListTrashed(input) : OK([]);
      },
      restoreTrashed: async (input) => {
        record('script.restoreTrashed', input);
        if (overrides.scriptRestoreTrashed) return overrides.scriptRestoreTrashed(input);
        return OK({
          fileName: 'restored.screenplay',
          scriptId: 'sp_fake',
          title: '已恢复剧本',
          sizeBytes: 1,
          modifiedAtMs: 0,
          createdAtMs: 0,
          parseOk: true,
        });
      },
      create: async (input) => {
        record('script.create', input);
        const fallback: ScriptSummary = {
          fileName: input.fileName,
          scriptId: 'sp_fake',
          title: input.fileName,
          sizeBytes: 1,
          modifiedAtMs: 0,
          createdAtMs: 0,
          parseOk: true,
        };
        return overrides.scriptCreate ? overrides.scriptCreate(input) : OK(fallback);
      },
      remove: async (input) => {
        record('script.remove', input);
        return overrides.scriptRemove ? overrides.scriptRemove(input) : OK(null);
      },
      rename: async (input) => {
        record('script.rename', input);
        if (overrides.scriptRename) return overrides.scriptRename(input);
        return OK({
          summary: {
            fileName: input.newFileName,
            scriptId: 'sp_fake',
            title: input.newFileName,
            sizeBytes: 1,
            modifiedAtMs: 0,
            createdAtMs: 0,
            parseOk: true,
          },
          text: '',
          stamp: { mtimeMs: 0, size: 1 },
        });
      },
      read: async (input) => {
        record('script.read', input);
        if (overrides.scriptRead) return overrides.scriptRead(input);
        return OK({ fileName: input.fileName, text: '', stamp: { mtimeMs: 0, size: 1 } });
      },
      save: async (input) => {
        record('script.save', input);
        if (overrides.scriptSave) return overrides.scriptSave(input);
        return OK({ fileName: input.fileName, stamp: { mtimeMs: 1, size: 2 }, backupFileName: null, savedAtMs: 0 });
      },
      backups: async (input) => {
        record('script.backups', input);
        return overrides.scriptBackups ? overrides.scriptBackups(input) : OK([]);
      },
      readBackup: async (input) => {
        record('script.readBackup', input);
        if (overrides.scriptReadBackup) return overrides.scriptReadBackup(input);
        return OK({ fileName: input.backupFileName, text: '', stamp: { mtimeMs: 0, size: 1 } });
      },
      versionCreate: async (input) => {
        record('script.versionCreate', input);
        if (overrides.scriptVersionCreate) return overrides.scriptVersionCreate(input);
        return OK<BackupInfo>({
          fileName: 'v-fake.screenplay',
          savedAtMs: 0,
          sizeBytes: 0,
          kind: 'manual',
          label: input.label,
        });
      },
      versionDelete: async (input) => {
        record('script.versionDelete', input);
        if (overrides.scriptVersionDelete) return overrides.scriptVersionDelete(input);
        return OK(null);
      },
    },
    log: {
      append: async (records: readonly LogRecord[]) => {
        record('log.append', records);
      },
    },
    export: {
      pdf: async (input) => {
        record('export.pdf', input);
        return overrides.exportPdf ? overrides.exportPdf(input) : OK({ filePath: null });
      },
      diagnostics: async (input) => {
        record('export.diagnostics', input);
        return overrides.exportDiagnostics ? overrides.exportDiagnostics(input) : OK({ filePath: null });
      },
    },
    app: {
      info: async () => OK(FAKE_APP_INFO),
      getSettings: async () => OK(EMPTY_SETTINGS),
      updateSettings: async (patch) => {
        record('app.updateSettings', patch);
        overrides.updateSettings?.(patch);
        return OK(EMPTY_SETTINGS);
      },
    },
    dialog: {
      chooseDirectory: async (input) => {
        record('dialog.chooseDirectory', input);
        return overrides.chooseDirectory ? overrides.chooseDirectory(input) : OK({ path: '/tmp/picked' });
      },
    },
    draft: {
      pick: async (input) => {
        record('draft.pick', input);
        return overrides.draftPick ? overrides.draftPick(input) : OK(null);
      },
    },
    storyboard: {
      read: async (input) => {
        record('storyboard.read', input);
        return OK<StoryboardFilePayload | null>(null);
      },
      save: async (input) => {
        record('storyboard.save', input);
        return OK<StoryboardSavePayload>({
          fileName: 'sb_fake.storyboard',
          stamp: { mtimeMs: 1, size: 2 },
          backupFileName: null,
          savedAtMs: 0,
        });
      },
      readAsset: async (input) => {
        record('storyboard.readAsset', input);
        return OK<StoryboardAssetPayload>({ mimeType: 'image/png', base64: '' });
      },
      pickImport: async (input) => {
        record('storyboard.pickImport', input);
        return OK<StoryboardImportPayload | null>(null);
      },
      pickImage: async (input) => {
        record('storyboard.pickImage', input);
        return OK<StoryboardImagePayload | null>(null);
      },
      export: async (input) => {
        record('storyboard.export', input);
        return OK<StoryboardExportPayload>({ filePath: null });
      },
      listVersions: async (input) => {
        record('storyboard.listVersions', input);
        return OK<readonly BackupInfo[]>([]);
      },
      readVersion: async (input) => {
        record('storyboard.readVersion', input);
        return OK<StoryboardFilePayload>({
          fileName: input.versionFileName,
          text: '{}',
          stamp: { mtimeMs: 1, size: 2 },
        });
      },
      createVersion: async (input) => {
        record('storyboard.createVersion', input);
        return OK<BackupInfo>({
          fileName: 'sb-v-fake.storyboard',
          savedAtMs: 0,
          sizeBytes: 2,
          kind: 'manual',
          label: input.label,
        });
      },
      deleteVersion: async (input) => {
        record('storyboard.deleteVersion', input);
        return OK<null>(null);
      },
      restoreVersion: async (input) => {
        record('storyboard.restoreVersion', input);
        return OK<StoryboardFilePayload>({
          fileName: `${input.scriptId}.storyboard`,
          text: '{}',
          stamp: { mtimeMs: 1, size: 2 },
        });
      },
    },
    agent: {
      configGet: async (input) => {
        record('agent.configGet', input);
        return overrides.agent?.configGet
          ? overrides.agent.configGet(input)
          : OK<AgentConfigPublic>({ ...DEFAULT_AGENT_CONFIG });
      },
      configUpdate: async (input) => {
        record('agent.configUpdate', input);
        return overrides.agent?.configUpdate
          ? overrides.agent.configUpdate(input)
          : OK<AgentConfigPublic>({ ...DEFAULT_AGENT_CONFIG, ...input.patch });
      },
      secretSet: async (input) => {
        record('agent.secretSet', input);
        return overrides.agent?.secretSet
          ? overrides.agent.secretSet(input)
          : OK<AgentConfigPublic>({ ...DEFAULT_AGENT_CONFIG, hasApiKey: true });
      },
      secretClear: async (input) => {
        record('agent.secretClear', input);
        return overrides.agent?.secretClear
          ? overrides.agent.secretClear(input)
          : OK<AgentConfigPublic>({ ...DEFAULT_AGENT_CONFIG, hasApiKey: false });
      },
      testConnection: async (input) => {
        record('agent.testConnection', input);
        return overrides.agent?.testConnection
          ? overrides.agent.testConnection(input)
          : OK({ ok: true, message: '连接成功', latencyMs: 12 });
      },
      doubaoCliProbe: async (input) => {
        record('agent.doubaoCliProbe', input);
        return overrides.agent?.doubaoCliProbe
          ? overrides.agent.doubaoCliProbe(input)
          : OK(DEFAULT_DOUBAO_PROBE);
      },
      sessionsList: async (input) => {
        record('agent.sessionsList', input);
        return overrides.agent?.sessionsList ? overrides.agent.sessionsList(input) : OK([]);
      },
      sessionGet: async (input) => {
        record('agent.sessionGet', input);
        if (overrides.agent?.sessionGet) return overrides.agent.sessionGet(input);
        return OK({
          schemaVersion: 1 as const,
          id: input.sessionId,
          projectId: input.projectId,
          title: '对话',
          createdAtMs: 0,
          updatedAtMs: 0,
          status: 'idle' as const,
          messages: [],
        });
      },
      sessionCreate: async (input) => {
        record('agent.sessionCreate', input);
        if (overrides.agent?.sessionCreate) return overrides.agent.sessionCreate(input);
        return OK({
          schemaVersion: 1 as const,
          id: 'sess_fake',
          projectId: input.projectId,
          title: input.title ?? '对话',
          createdAtMs: 0,
          updatedAtMs: 0,
          status: 'idle' as const,
          messages: [],
        });
      },
      sessionDelete: async (input) => {
        record('agent.sessionDelete', input);
        return overrides.agent?.sessionDelete ? overrides.agent.sessionDelete(input) : OK(null);
      },
      runStart: async (input) => {
        record('agent.runStart', input);
        return overrides.agent?.runStart
          ? overrides.agent.runStart(input)
          : OK({ runId: 'run_fake', sessionId: input.sessionId });
      },
      runCancel: async (input) => {
        record('agent.runCancel', input);
        return overrides.agent?.runCancel
          ? overrides.agent.runCancel(input)
          : OK({ cancelled: true });
      },
      approvalRespond: async (input) => {
        record('agent.approvalRespond', input);
        return overrides.agent?.approvalRespond
          ? overrides.agent.approvalRespond(input)
          : OK({ accepted: true });
      },
      onEvent: (listener) => {
        if (overrides.agent?.onEvent) return overrides.agent.onEvent(listener);
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    events: {
      onMenuCommand: () => () => undefined,
    },
    clipboard: {
      readText: async (input) => {
        record('clipboard.readText', input);
        return overrides.clipboardReadText
          ? overrides.clipboardReadText(input)
          : OK({ text: '' });
      },
    },
    plugins: {
      list: async (input) => {
        record('plugins.list', input);
        return overrides.plugins?.list ? overrides.plugins.list(input) : OK(DEFAULT_PLUGIN_LIST);
      },
      updateConfig: async (input) => {
        record('plugins.updateConfig', input);
        return overrides.plugins?.updateConfig
          ? overrides.plugins.updateConfig(input)
          : OK(DEFAULT_PLUGIN_LIST);
      },
      pickPackage: async (input) => {
        record('plugins.pickPackage', input);
        return overrides.plugins?.pickPackage
          ? overrides.plugins.pickPackage(input)
          : OK<PluginInstallPreview | null>(DEFAULT_PLUGIN_PREVIEW);
      },
      install: async (input) => {
        record('plugins.install', input);
        return overrides.plugins?.install
          ? overrides.plugins.install(input)
          : OK<PluginSummary>(DEFAULT_PLUGIN_SUMMARY);
      },
      setEnabled: async (input) => {
        record('plugins.setEnabled', input);
        return overrides.plugins?.setEnabled
          ? overrides.plugins.setEnabled(input)
          : OK<PluginSummary>(DEFAULT_PLUGIN_SUMMARY);
      },
      uninstall: async (input) => {
        record('plugins.uninstall', input);
        return overrides.plugins?.uninstall
          ? overrides.plugins.uninstall(input)
          : OK<null>(null);
      },
      rollback: async (input) => {
        record('plugins.rollback', input);
        return overrides.plugins?.rollback
          ? overrides.plugins.rollback(input)
          : OK<PluginSummary>(DEFAULT_PLUGIN_SUMMARY);
      },
      runReport: async (input) => {
        record('plugins.runReport', input);
        return overrides.plugins?.runReport
          ? overrides.plugins.runReport(input)
          : OK<PluginReportResult>(DEFAULT_PLUGIN_REPORT);
      },
    },
  };

  return { bridge, calls, emitAgentEvent };
}

import type { ScreenplayBridge } from '@shared/bridge';
import type { IpcResponse } from '@shared/ipc';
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
} from '@shared/types';

/** 记录到的调用：key 为方法路径，value 为每次调用的入参列表。 */
export type BridgeCalls = Record<string, unknown[][]>;

const OK = <T,>(value: T, traceId = 'tr_test'): IpcResponse<T> => ({ ok: true, value, traceId });

const EMPTY_SETTINGS: AppSettings = { remoteErrorReportingEnabled: false, debugLoggingEnabled: false };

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
  readonly scriptList?: (input: {
    readonly dir: string;
    readonly traceId: string;
  }) => IpcResponse<readonly ScriptSummary[]> | Promise<IpcResponse<readonly ScriptSummary[]>>;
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
  readonly clipboardReadText?: (input: {
    readonly traceId: string;
  }) => IpcResponse<{ readonly text: string }> | Promise<IpcResponse<{ readonly text: string }>>;
}

/** 构造记录型假 bridge；未覆盖的方法返回空成功响应。 */
export function createFakeBridge(overrides: FakeBridgeOverrides = {}): {
  readonly bridge: ScreenplayBridge;
  readonly calls: BridgeCalls;
} {
  const calls: BridgeCalls = {};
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
    },
    script: {
      list: async (input) => {
        record('script.list', input);
        return overrides.scriptList ? overrides.scriptList(input) : OK([]);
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
  };

  return { bridge, calls };
}

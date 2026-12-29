import type { IpcResponse } from './ipc';
import type {
  AgentActiveContext,
  AgentApprovalResult,
  AgentConfigPatch,
  AgentConfigPublic,
  AgentConnectionTestResult,
  AgentEvent,
  AgentRunHandle,
  AgentSession,
  AgentSessionSummary,
} from './agent';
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
} from './types';

/**
 * preload 通过 contextBridge 暴露给渲染进程的最小命名 API（挂在 `window.screenplay`）。
 * 禁止暴露通用 `invoke(channel, payload)`。
 */
export interface ScreenplayBridge {
  readonly project: {
    create(input: {
      parentDir: string;
      name: string;
      traceId: string;
    }): Promise<IpcResponse<OpenedProject>>;
    open(input: { dir: string; traceId: string }): Promise<IpcResponse<OpenedProject>>;
    list(input: { traceId: string }): Promise<IpcResponse<readonly ManagedProjectSummary[]>>;
    register(input: { dir: string; traceId: string }): Promise<IpcResponse<ManagedProjectSummary>>;
    rename(input: {
      dir: string;
      name: string;
      traceId: string;
    }): Promise<IpcResponse<ManagedProjectSummary>>;
    trash(input: { dir: string; traceId: string }): Promise<IpcResponse<TrashProjectPayload>>;
    reveal(input: { dir: string; traceId: string }): Promise<IpcResponse<null>>;
  };
  readonly script: {
    list(input: { dir: string; traceId: string }): Promise<IpcResponse<readonly ScriptSummary[]>>;
    create(input: {
      dir: string;
      fileName: string;
      text: string;
      traceId: string;
    }): Promise<IpcResponse<ScriptSummary>>;
    remove(input: { dir: string; fileName: string; traceId: string }): Promise<IpcResponse<null>>;
    rename(input: {
      dir: string;
      fileName: string;
      newFileName: string;
      text: string;
      expectedStamp: { mtimeMs: number; size: number };
      traceId: string;
    }): Promise<IpcResponse<RenameScriptPayload>>;
    read(input: {
      dir: string;
      fileName: string;
      traceId: string;
    }): Promise<IpcResponse<ScriptFilePayload>>;
    save(input: {
      dir: string;
      fileName: string;
      scriptId: string;
      text: string;
      expectedStamp: { mtimeMs: number; size: number } | null;
      allowOverwrite: boolean;
      traceId: string;
    }): Promise<IpcResponse<SaveScriptPayload>>;
    backups(input: {
      dir: string;
      scriptId: string;
      traceId: string;
    }): Promise<IpcResponse<readonly BackupInfo[]>>;
    readBackup(input: {
      dir: string;
      scriptId: string;
      backupFileName: string;
      traceId: string;
    }): Promise<IpcResponse<ScriptFilePayload>>;
    versionCreate(input: {
      dir: string;
      scriptId: string;
      fileName: string;
      label: string | null;
      traceId: string;
    }): Promise<IpcResponse<BackupInfo>>;
    versionDelete(input: {
      dir: string;
      scriptId: string;
      versionFileName: string;
      traceId: string;
    }): Promise<IpcResponse<null>>;
  };
  readonly log: {
    append(records: readonly LogRecord[]): Promise<void>;
  };
  readonly export: {
    pdf(input: {
      html: string;
      suggestedFileName: string;
      traceId: string;
    }): Promise<IpcResponse<PdfExportPayload>>;
    diagnostics(input: { traceId: string }): Promise<IpcResponse<DiagnosticsExportPayload>>;
  };
  readonly app: {
    info(): Promise<IpcResponse<AppInfo>>;
    getSettings(): Promise<IpcResponse<AppSettings>>;
    updateSettings(patch: Partial<AppSettings>): Promise<IpcResponse<AppSettings>>;
  };
  readonly dialog: {
    chooseDirectory(input: {
      title: string;
      traceId: string;
    }): Promise<IpcResponse<{ path: string | null }>>;
  };
  readonly draft: {
    /** 选择并读取粗稿文件；用户取消返回 null（取消不是错误）。 */
    pick(input: { traceId: string }): Promise<IpcResponse<DraftFilePayload | null>>;
  };
  readonly storyboard: {
    /** 读取分镜原生文件；不存在返回 null。 */
    read(input: {
      dir: string;
      scriptId: string;
      traceId: string;
    }): Promise<IpcResponse<StoryboardFilePayload | null>>;
    save(input: {
      dir: string;
      scriptId: string;
      text: string;
      expectedStamp: FileStamp | null;
      allowOverwrite: boolean;
      createBackup: boolean;
      assets: readonly StoryboardSaveAsset[];
      traceId: string;
    }): Promise<IpcResponse<StoryboardSavePayload>>;
    readAsset(input: {
      dir: string;
      scriptId: string;
      assetFileName: string;
      traceId: string;
    }): Promise<IpcResponse<StoryboardAssetPayload>>;
    /** 选择并读取外部分镜文件；用户取消返回 null（取消不是错误）。 */
    pickImport(input: { traceId: string }): Promise<IpcResponse<StoryboardImportPayload | null>>;
    pickImage(input: {
      dir: string;
      scriptId: string;
      shotId: string;
      traceId: string;
    }): Promise<IpcResponse<StoryboardImagePayload | null>>;
    export(input: {
      fileName: string;
      format: StoryboardExportFormat;
      text: string;
      traceId: string;
    }): Promise<IpcResponse<StoryboardExportPayload>>;
    /** 列出分镜历史版本（自动快照 + 历史安全备份 + 手动版本），按时间倒序。 */
    listVersions(input: {
      dir: string;
      scriptId: string;
      traceId: string;
    }): Promise<IpcResponse<readonly BackupInfo[]>>;
    /** 读取指定分镜版本文本（只读预览 / 校验）。 */
    readVersion(input: {
      dir: string;
      scriptId: string;
      versionFileName: string;
      traceId: string;
    }): Promise<IpcResponse<StoryboardFilePayload>>;
    /** 把当前已落盘的分镜复制为手动版本。 */
    createVersion(input: {
      dir: string;
      scriptId: string;
      label: string | null;
      traceId: string;
    }): Promise<IpcResponse<BackupInfo>>;
    /** 删除版本（手动版本连带删除 sidecar）。 */
    deleteVersion(input: {
      dir: string;
      scriptId: string;
      versionFileName: string;
      traceId: string;
    }): Promise<IpcResponse<null>>;
    /** 切换到此版本：覆盖当前分镜并写盘，同时刷新自动快照。 */
    restoreVersion(input: {
      dir: string;
      scriptId: string;
      versionFileName: string;
      traceId: string;
    }): Promise<IpcResponse<StoryboardFilePayload>>;
  };
  readonly agent: {
    configGet(input: { traceId: string }): Promise<IpcResponse<AgentConfigPublic>>;
    configUpdate(input: {
      patch: AgentConfigPatch;
      traceId: string;
    }): Promise<IpcResponse<AgentConfigPublic>>;
    secretSet(input: { apiKey: string; traceId: string }): Promise<IpcResponse<AgentConfigPublic>>;
    secretClear(input: { traceId: string }): Promise<IpcResponse<AgentConfigPublic>>;
    testConnection(input: { traceId: string }): Promise<IpcResponse<AgentConnectionTestResult>>;
    sessionsList(input: {
      projectId: string;
      traceId: string;
    }): Promise<IpcResponse<readonly AgentSessionSummary[]>>;
    sessionGet(input: {
      projectId: string;
      sessionId: string;
      traceId: string;
    }): Promise<IpcResponse<AgentSession>>;
    sessionCreate(input: {
      projectId: string;
      title: string | null;
      traceId: string;
    }): Promise<IpcResponse<AgentSession>>;
    sessionDelete(input: {
      projectId: string;
      sessionId: string;
      traceId: string;
    }): Promise<IpcResponse<null>>;
    runStart(input: {
      projectId: string;
      dir: string;
      sessionId: string;
      userMessage: string;
      activeContext: AgentActiveContext | null;
      traceId: string;
    }): Promise<IpcResponse<AgentRunHandle>>;
    runCancel(input: { runId: string; traceId: string }): Promise<IpcResponse<{ readonly cancelled: boolean }>>;
    approvalRespond(input: {
      runId: string;
      toolCallId: string;
      decision: 'approve' | 'reject';
      traceId: string;
    }): Promise<IpcResponse<AgentApprovalResult>>;
    /** 订阅主进程 Agent 流式事件；返回取消订阅函数。 */
    onEvent(listener: (event: AgentEvent) => void): () => void;
  };
  readonly events: {
    /** 订阅应用菜单/全局快捷键触发的命令 ID；返回取消订阅函数。 */
    onMenuCommand(listener: (commandId: string) => void): () => void;
  };
  readonly clipboard: {
    /** 读取系统剪贴板纯文本（E2E 可经 SCREENPLAY_E2E_CLIPBOARD_TEXT 覆盖）。 */
    readText(input: { traceId: string }): Promise<IpcResponse<{ text: string }>>;
  };
}

declare global {
  interface Window {
    readonly screenplay?: ScreenplayBridge;
  }
}

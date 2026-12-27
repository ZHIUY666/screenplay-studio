import type { IpcResponse } from './ipc';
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
  readonly events: {
    /** 订阅应用菜单/全局快捷键触发的命令 ID；返回取消订阅函数。 */
    onMenuCommand(listener: (commandId: string) => void): () => void;
  };
}

declare global {
  interface Window {
    readonly screenplay?: ScreenplayBridge;
  }
}

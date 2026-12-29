import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc';
import type { ScreenplayBridge } from '@shared/bridge';

/**
 * preload 最小桥接：只暴露命名方法，不提供通用 `invoke(channel, payload)`。
 * 业务规则与端口编排都在主进程 / 用例层；这里只做通道固定绑定与事件订阅转发。
 */

const bridge: ScreenplayBridge = {
  project: {
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectCreate, input),
    open: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectOpen, input),
    list: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectList, input),
    register: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectRegister, input),
    rename: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectRename, input),
    trash: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectTrash, input),
    reveal: (input) => ipcRenderer.invoke(IPC_CHANNELS.projectReveal, input),
  },
  script: {
    list: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptList, input),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptCreate, input),
    remove: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptDelete, input),
    rename: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptRename, input),
    read: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptRead, input),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptSave, input),
    backups: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptBackups, input),
    readBackup: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptReadBackup, input),
    versionCreate: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptVersionCreate, input),
    versionDelete: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptVersionDelete, input),
  },
  log: {
    append: (records) =>
      ipcRenderer.invoke(IPC_CHANNELS.logAppend, { records }).catch(() => undefined),
  },
  export: {
    pdf: (input) => ipcRenderer.invoke(IPC_CHANNELS.exportPdf, input),
    diagnostics: (input) => ipcRenderer.invoke(IPC_CHANNELS.exportDiagnostics, input),
  },
  app: {
    info: () => ipcRenderer.invoke(IPC_CHANNELS.appInfo, {}),
    getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGet, {}),
    updateSettings: (patch) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsUpdate, { patch, traceId: 'preload' }),
  },
  dialog: {
    chooseDirectory: (input) => ipcRenderer.invoke(IPC_CHANNELS.dialogChooseDirectory, input),
  },
  draft: {
    pick: (input) => ipcRenderer.invoke(IPC_CHANNELS.draftPick, input),
  },
  storyboard: {
    read: (input) => ipcRenderer.invoke(IPC_CHANNELS.storyboardRead, input),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.storyboardSave, input),
    readAsset: (input) => ipcRenderer.invoke(IPC_CHANNELS.storyboardReadAsset, input),
    pickImport: (input) => ipcRenderer.invoke(IPC_CHANNELS.storyboardPickImport, input),
    pickImage: (input) => ipcRenderer.invoke(IPC_CHANNELS.storyboardPickImage, input),
    export: (input) => ipcRenderer.invoke(IPC_CHANNELS.storyboardExport, input),
  },
  events: {
    onMenuCommand: (listener) => {
      const handler = (_event: IpcRendererEvent, commandId: unknown): void => {
        if (typeof commandId === 'string') listener(commandId);
      };
      ipcRenderer.on(IPC_CHANNELS.menuCommand, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.menuCommand, handler);
    },
  },
  clipboard: {
    readText: (input) => ipcRenderer.invoke(IPC_CHANNELS.clipboardReadText, input),
  },
};

contextBridge.exposeInMainWorld('screenplay', bridge);

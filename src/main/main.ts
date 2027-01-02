import { app, BrowserWindow, clipboard, dialog, Menu, net, safeStorage, shell } from 'electron';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { APP_NAME } from '@shared/constants';
import { IPC_CHANNELS } from '@shared/ipc';
import type { Platform } from '@shared/shortcut';
import { systemClock } from './system/clock';
import { createSystemIdGenerator } from './system/id-generator';
import { createFsProjectRepository } from './persistence/fs-project-repository';
import { createProjectRegistryStore } from './project-registry/project-registry-store';
import { createFsProjectCatalog } from './project-registry/fs-project-catalog';
import { createProjectTrashIndexStore } from './project-registry/project-trash-index';
import { createFileLogger, type FileLogger } from './logging/file-logger';
import { attachCrashHandlers } from './logging/crash-handlers';
import { createSettingsStore } from './settings/settings-store';
import { createPrintPdfExporter } from './export/print-pdf-exporter';
import { createDiagnosticsExporter } from './export/diagnostics-exporter';
import { registerIpcHandlers, type IpcDispatcherDeps } from './ipc/handlers';
import { createMainDraftPicker } from './import/main-draft-picker';
import { createFsStoryboardRepository } from './storyboard/fs-storyboard-repository';
import { buildAppMenu } from './menu/app-menu';
import { FileSystemProjectWorkspace } from './project-workspace/fs-project-workspace';
import { createAgentConfigStore } from './agent/config-store';
import { createAgentSecretStore } from './agent/secret-store';
import { createAgentSessionStore } from './agent/session-store';
import { createAgentEventBus } from './agent/event-bus';
import { createOpenAiCompatibleProvider } from './agent/providers/openai-compatible';
import { createAgentRuntime, type AgentRuntime } from './agent/runtime';
import { createDoubaoCliRunner } from './agent/doubao-cli';
import { createDoubaoCliBackup } from './agent/backup';
import { createPluginFacade } from './plugins/plugin-facade';
import { PLUGIN_KILL_SWITCH_ENV } from '@shared/plugins';

/**
 * 主进程组合根：初始化目录、日志、设置、仓库、导出器，注册 IPC 与应用菜单，创建主窗口。
 * 不承载剧本业务规则；所有特权 IO 经持久化层与端口适配器收口。
 */

let mainWindow: BrowserWindow | null = null;
let fileLogger: FileLogger | null = null;

// 测试/自动化可通过环境变量隔离用户数据目录（注册表、日志、设置），避免污染真实用户数据。
const userDataOverride = process.env.SCREENPLAY_USER_DATA_DIR;
if (userDataOverride !== undefined && userDataOverride.trim() !== '') {
  app.setPath('userData', path.resolve(userDataOverride));
} else {
  // 展示名称改为「纸游的工作站」后仍沿用原有内部目录名，避免已有项目注册表/设置/日志“丢失”。
  app.setPath('userData', path.join(app.getPath('appData'), 'screenplay-studio'));
}
app.setName(APP_NAME);

function platformFromNode(): Platform {
  if (process.platform === 'darwin') return 'darwin';
  if (process.platform === 'win32') return 'win32';
  return 'linux';
}

async function chooseDirectory(title: string): Promise<{ readonly path: string | null }> {
  const envDir = process.env.SCREENPLAY_E2E_CHOOSE_DIR;
  if (envDir !== undefined) return { path: envDir };
  const choice =
    mainWindow !== null
      ? await dialog.showOpenDialog(mainWindow, {
          properties: ['openDirectory', 'createDirectory'],
          title,
        })
      : await dialog.showOpenDialog({
          properties: ['openDirectory', 'createDirectory'],
          title,
        });
  return choice.canceled ? { path: null } : { path: choice.filePaths[0] ?? null };
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    backgroundColor: '#1e1e1e',
    title: APP_NAME,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl !== undefined) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = url.startsWith('file://') || (devUrl !== undefined && url.startsWith(devUrl));
    if (!allowed) event.preventDefault();
  });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    fileLogger?.log({
      level: 'error',
      event: 'renderer.crashed',
      traceId: 'main',
      err: { name: 'render-process-gone', message: String(details.reason) },
    });
  });
  mainWindow.webContents.on('will-prevent-unload', (event) => {
    const messageBox = {
      type: 'warning' as const,
      buttons: ['取消', '放弃更改并关闭'],
      defaultId: 0,
      cancelId: 0,
      title: '有未保存的更改',
      message: '当前剧本还有未保存的更改',
      detail: '放弃更改将丢失尚未保存的内容；选择“取消”返回应用后可再次保存。',
    };
    const choice =
      mainWindow !== null ? dialog.showMessageBoxSync(mainWindow, messageBox) : dialog.showMessageBoxSync(messageBox);
    // choice === 1：用户确认放弃，忽略渲染页的 beforeunload 阻止，允许关闭。
    if (choice === 1) event.preventDefault();
  });
}

async function bootstrap(): Promise<void> {
  const userDataDir = app.getPath('userData');
  const logsDir = path.join(userDataDir, 'logs');
  const settings = createSettingsStore(path.join(userDataDir, 'settings.json'));

  fileLogger = createFileLogger({
    dir: logsDir,
    appVersion: app.getVersion(),
    isDebugEnabled: () => settings.get().debugLoggingEnabled,
  });
  attachCrashHandlers(fileLogger);

  const projects = createFsProjectRepository({ clock: systemClock, ids: createSystemIdGenerator() });
  const storyboards = createFsStoryboardRepository({ clock: systemClock });
  const registry = createProjectRegistryStore(path.join(userDataDir, 'projects.json'));
  const trashIndex = createProjectTrashIndexStore(path.join(userDataDir, 'trash-index.json'));
  const catalog = createFsProjectCatalog({
    registry,
    clock: systemClock,
    revealDirectory: async (dir) => {
      const failure = await shell.openPath(dir);
      return failure === '' ? null : failure;
    },
    trashIndex,
  });
  const pdfExporter = createPrintPdfExporter({
    getMainWindow: () => mainWindow,
    userDataDir,
    logger: fileLogger,
  });
  const diagnosticsExporter = createDiagnosticsExporter({
    getMainWindow: () => mainWindow,
    logger: fileLogger,
    logsDir,
    userDataDir,
    appVersion: app.getVersion(),
    fileLogger,
  });

  const workspaceFactory = async (dir: string): Promise<FileSystemProjectWorkspace> => {
    const workspace = new FileSystemProjectWorkspace(dir, false);
    await workspace.loadProject();
    return workspace;
  };

  const pluginFacade = createPluginFacade({
    userDataDir,
    appVersion: app.getVersion(),
    logger: fileLogger,
    workspaceFactory,
    killSwitch: process.env[PLUGIN_KILL_SWITCH_ENV] === '1',
    choosePackagePath: async (kind: 'zip' | 'folder') => {
      const choice =
        mainWindow !== null
          ? kind === 'zip'
            ? await dialog.showOpenDialog(mainWindow, {
                properties: ['openFile'],
                filters: [{ name: '插件包', extensions: ['zip'] }],
              })
            : await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] })
          : kind === 'zip'
            ? await dialog.showOpenDialog({
                properties: ['openFile'],
                filters: [{ name: '插件包', extensions: ['zip'] }],
              })
            : await dialog.showOpenDialog({ properties: ['openDirectory'] });
      return choice.canceled ? null : choice.filePaths[0] ?? null;
    },
  });
  app.on('before-quit', () => {
    void pluginFacade.dispose();
  });

  const agentEvents = createAgentEventBus();
  const agentConfigStore = createAgentConfigStore(path.join(userDataDir, 'agent-config.json'));
  const agentSecretStore = createAgentSecretStore({
    filePath: path.join(userDataDir, 'agent-secrets.json'),
    safeStorage,
  });
  const agentSessionStore = createAgentSessionStore({
    rootDir: path.join(userDataDir, 'agent', 'sessions'),
    now: () => Date.now(),
    newId: () => randomBytes(8).toString('hex'),
  });
  const agentFetch = (input: string, init?: RequestInit): Promise<Response> =>
    net.fetch(input, init as never) as unknown as Promise<Response>;
  const agentProvider = createOpenAiCompatibleProvider({ fetchImpl: agentFetch });
  const doubaoRunner = createDoubaoCliRunner({ logger: fileLogger });
  const doubaoBackup = createDoubaoCliBackup({ userDataDir }).backup;
  const agent: AgentRuntime = createAgentRuntime({
    configStore: agentConfigStore,
    secretStore: agentSecretStore,
    sessionStore: agentSessionStore,
    workspaceFactory,
    pluginExtensions: pluginFacade,
    provider: agentProvider,
    fetchImpl: agentFetch,
    logger: fileLogger,
    events: agentEvents,
    now: () => Date.now(),
    newId: () => randomBytes(8).toString('hex'),
    doubao: {
      enabled: () => pluginFacade.isBuiltinPluginEnabled('paper.doubao-cli'),
      probe: (configPath) => doubaoRunner.probe(configPath),
      run: (input) => doubaoRunner.run(input),
      backup: doubaoBackup,
    },
  });
  agentEvents.subscribe((event) => {
    mainWindow?.webContents.send(IPC_CHANNELS.agentEvent, event);
  });

  const deps: IpcDispatcherDeps = {
    projects,
    catalog,
    logger: fileLogger,
    fileLogger,
    settings,
    pdfExporter,
    diagnosticsExporter,
    storyboards,
    chooseDirectory,
    readClipboardText: async () => {
      // 自动化测试可经环境变量注入剪贴板文本，避免依赖真实系统剪贴板。
      const e2eClipboard = process.env.SCREENPLAY_E2E_CLIPBOARD_TEXT;
      if (e2eClipboard !== undefined) return e2eClipboard;
      return clipboard.readText();
    },
    draftPicker: createMainDraftPicker({ dialog, getMainWindow: () => mainWindow }),
    appVersion: app.getVersion(),
    logsDir,
    userDataDir,
    agent,
    plugins: pluginFacade,
  };
  await registerIpcHandlers(deps);

  const menu = buildAppMenu({
    onCommand: (commandId) => mainWindow?.webContents.send(IPC_CHANNELS.menuCommand, commandId),
    platform: platformFromNode(),
  });
  Menu.setApplicationMenu(menu);

  createWindow();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow !== null) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
    }
  });

  void app.whenReady().then(() => void bootstrap());

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

import os from 'node:os';
import path from 'node:path';
import type { Logger } from '@application/ports/logger';
import type { ProjectRepository } from '@application/ports/project-repository';
import type { DraftPicker } from '@application/ports/draft-picker';
import type { ProjectCatalog } from '@application/ports/project-catalog';
import type { PdfExporter } from '@application/ports/pdf-exporter';
import type { DiagnosticsExporter } from '@application/ports/diagnostics-exporter';
import type { StoryboardRepository } from '@application/ports/storyboard-repository';
import type { PluginService } from '@application/plugins/plugin-contracts';
import { isAppError, toAppError } from '@application/errors/app-error';
import { USER_MESSAGES } from '@application/errors/user-messages';
import type { AppError } from '@shared/errors';
import {
  IPC_CHANNELS,
  type IpcInvokeChannel,
  type IpcRequestMap,
  type IpcResponse,
  type IpcResponseMap,
} from '@shared/ipc';
import type { AppInfo, Result } from '@shared/types';
import { DIAGNOSTIC_RECENT_ERROR_COUNT } from '@shared/constants';
import { assertNever } from '@shared/assert';
import type { SettingsStore } from '../settings/settings-store';
import type { FileLogger } from '../logging/file-logger';
import type { AgentRuntime } from '../agent/runtime';
import { IPC_REQUEST_SCHEMAS } from './contract';

/**
 * IPC 分发：纯函数 `createIpcDispatcher` 不依赖 Electron 运行时，可直接在集成测试中调用；
 * `registerIpcHandlers` 只负责把通道绑到 `ipcMain.handle`。
 * 统一封套不含 cause / 堆栈；意外异常收敛为 IPC_HANDLER_FAILED，消息取用户文案标题。
 */

export interface IpcDispatcherDeps {
  readonly projects: ProjectRepository;
  readonly catalog: ProjectCatalog;
  readonly logger: Logger;
  readonly fileLogger: FileLogger;
  readonly settings: SettingsStore;
  readonly pdfExporter: PdfExporter;
  readonly diagnosticsExporter: DiagnosticsExporter;
  readonly storyboards: StoryboardRepository;
  readonly chooseDirectory: (title: string) => Promise<{ readonly path: string | null }>;
  /** 读取系统剪贴板纯文本（主进程 IO；测试/E2E 可注入替身）。失败时抛异常由统一封套收敛。 */
  readonly readClipboardText: () => Promise<string>;
  readonly draftPicker: DraftPicker;
  readonly appVersion: string;
  readonly logsDir: string;
  readonly userDataDir: string;
  readonly agent: AgentRuntime;
  /** 插件管理 / 报告门面；方法按约定抛 AppError，由本分发器统一包装。 */
  readonly plugins: PluginService;
}

function extractTraceId(payload: unknown): string {
  if (typeof payload === 'object' && payload !== null) {
    const candidate = (payload as { traceId?: unknown }).traceId;
    if (typeof candidate === 'string' && candidate.length >= 1 && candidate.length <= 100) {
      return candidate;
    }
  }
  return 'unknown';
}

function traceIdFor(channel: IpcInvokeChannel, req: IpcRequestMap[IpcInvokeChannel]): string {
  if (channel === 'app:info' || channel === 'settings:get' || channel === 'log:append')
    return 'ipc';
  const withTrace = req as { traceId?: unknown };
  return typeof withTrace.traceId === 'string' && withTrace.traceId !== ''
    ? withTrace.traceId
    : 'ipc';
}

function errorEnvelope(error: AppError): IpcResponse<never> {
  return {
    ok: false,
    traceId: error.traceId,
    error: {
      code: error.code,
      message: error.message,
      traceId: error.traceId,
      retryable: error.retryable,
    },
  };
}

function invalidPayloadEnvelope(traceId: string): IpcResponse<never> {
  return {
    ok: false,
    traceId,
    error: {
      code: 'IPC_INVALID_PAYLOAD',
      message: USER_MESSAGES.IPC_INVALID_PAYLOAD.title,
      traceId,
      retryable: false,
    },
  };
}

export function createIpcDispatcher(deps: IpcDispatcherDeps) {
  function assembleAppInfo(): AppInfo {
    const initialProjectDir = process.env.SCREENPLAY_OPEN_PROJECT_DIR;
    return {
      appVersion: deps.appVersion,
      platform: process.platform,
      osVersion: os.release(),
      logsDir: deps.logsDir,
      userDataDir: deps.userDataDir,
      settings: deps.settings.get(),
      initialProjectDir: initialProjectDir !== undefined ? path.resolve(initialProjectDir) : null,
      recentErrors: deps.fileLogger.readRecentErrors(DIAGNOSTIC_RECENT_ERROR_COUNT),
    };
  }

  async function route(
    channel: IpcInvokeChannel,
    req: IpcRequestMap[IpcInvokeChannel],
  ): Promise<Result<unknown, AppError>> {
    switch (channel) {
      case 'project:create':
        return deps.projects.createProject(req as IpcRequestMap['project:create']);
      case 'project:open':
        return deps.projects.openProject(req as IpcRequestMap['project:open']);
      case 'project:list':
        return deps.catalog.listProjects(req as IpcRequestMap['project:list']);
      case 'project:register':
        return deps.catalog.registerProject(req as IpcRequestMap['project:register']);
      case 'project:rename':
        return deps.catalog.renameProject(req as IpcRequestMap['project:rename']);
      case 'project:trash':
        return deps.catalog.trashProject(req as IpcRequestMap['project:trash']);
      case 'project:reveal':
        return deps.catalog.revealProject(req as IpcRequestMap['project:reveal']);
      case 'project:list-trashed':
        return deps.catalog.listTrashedProjects(req as IpcRequestMap['project:list-trashed']);
      case 'project:restore-trashed':
        return deps.catalog.restoreTrashedProject(req as IpcRequestMap['project:restore-trashed']);
      case 'script:list':
        return deps.projects.listScripts(req as IpcRequestMap['script:list']);
      case 'script:list-trashed':
        return deps.projects.listTrashedScripts(req as IpcRequestMap['script:list-trashed']);
      case 'script:restore-trashed':
        return deps.projects.restoreTrashedScript(req as IpcRequestMap['script:restore-trashed']);
      case 'script:create':
        return deps.projects.createScript(req as IpcRequestMap['script:create']);
      case 'script:delete':
        return deps.projects.deleteScript(req as IpcRequestMap['script:delete']);
      case 'script:rename':
        return deps.projects.renameScript(req as IpcRequestMap['script:rename']);
      case 'script:read':
        return deps.projects.readScript(req as IpcRequestMap['script:read']);
      case 'script:save':
        return deps.projects.saveScript(req as IpcRequestMap['script:save']);
      case 'script:backups':
        return deps.projects.listBackups(req as IpcRequestMap['script:backups']);
      case 'script:read-backup':
        return deps.projects.readBackup(req as IpcRequestMap['script:read-backup']);
      case 'script:version-create':
        return deps.projects.createVersion(req as IpcRequestMap['script:version-create']);
      case 'script:version-delete':
        return deps.projects.deleteVersion(req as IpcRequestMap['script:version-delete']);
      case 'log:append': {
        const input = req as IpcRequestMap['log:append'];
        deps.fileLogger.appendRecords(input.records);
        return { ok: true, value: null };
      }
      case 'export:pdf':
        return deps.pdfExporter.exportPdf(req as IpcRequestMap['export:pdf']);
      case 'export:diagnostics':
        return deps.diagnosticsExporter.exportDiagnostics(
          req as IpcRequestMap['export:diagnostics'],
        );
      case 'app:info':
        return { ok: true, value: assembleAppInfo() };
      case 'settings:get':
        return { ok: true, value: deps.settings.get() };
      case 'settings:update':
        return {
          ok: true,
          value: deps.settings.update((req as IpcRequestMap['settings:update']).patch),
        };
      case 'dialog:choose-directory':
        return {
          ok: true,
          value: await deps.chooseDirectory(
            (req as IpcRequestMap['dialog:choose-directory']).title,
          ),
        };
      case 'draft:pick':
        return deps.draftPicker.pickDraft({
          traceId: (req as IpcRequestMap['draft:pick']).traceId,
        });
      case 'storyboard:read':
        return deps.storyboards.readStoryboard(req as IpcRequestMap['storyboard:read']);
      case 'storyboard:save':
        return deps.storyboards.saveStoryboard(req as IpcRequestMap['storyboard:save']);
      case 'storyboard:read-asset':
        return deps.storyboards.readAsset(req as IpcRequestMap['storyboard:read-asset']);
      case 'storyboard:pick-import':
        return deps.storyboards.pickImport(req as IpcRequestMap['storyboard:pick-import']);
      case 'storyboard:pick-image':
        return deps.storyboards.pickImage(req as IpcRequestMap['storyboard:pick-image']);
      case 'storyboard:export':
        return deps.storyboards.exportStoryboard(req as IpcRequestMap['storyboard:export']);
      case 'storyboard:versions':
        return deps.storyboards.listVersions(req as IpcRequestMap['storyboard:versions']);
      case 'storyboard:read-version':
        return deps.storyboards.readVersion(req as IpcRequestMap['storyboard:read-version']);
      case 'storyboard:version-create':
        return deps.storyboards.createVersion(req as IpcRequestMap['storyboard:version-create']);
      case 'storyboard:version-delete':
        return deps.storyboards.deleteVersion(req as IpcRequestMap['storyboard:version-delete']);
      case 'storyboard:version-restore':
        return deps.storyboards.restoreVersion(req as IpcRequestMap['storyboard:version-restore']);
      case 'agent:config-get':
        return { ok: true, value: deps.agent.getPublicConfig() };
      case 'agent:config-update': {
        const input = req as IpcRequestMap['agent:config-update'];
        return { ok: true, value: await deps.agent.updateConfig(input.patch, input.traceId) };
      }
      case 'agent:secret-set': {
        const input = req as IpcRequestMap['agent:secret-set'];
        return { ok: true, value: await deps.agent.setApiKey(input.apiKey, input.traceId) };
      }
      case 'agent:secret-clear':
        return { ok: true, value: await deps.agent.clearApiKey() };
      case 'agent:test-connection': {
        const input = req as IpcRequestMap['agent:test-connection'];
        return { ok: true, value: await deps.agent.testConnection(input.traceId) };
      }
      case 'agent:doubao-cli-probe': {
        const input = req as IpcRequestMap['agent:doubao-cli-probe'];
        return { ok: true, value: await deps.agent.probeDoubao(input.traceId) };
      }
      case 'agent:sessions-list': {
        const input = req as IpcRequestMap['agent:sessions-list'];
        return { ok: true, value: await deps.agent.listSessions(input.projectId) };
      }
      case 'agent:session-get': {
        const input = req as IpcRequestMap['agent:session-get'];
        return { ok: true, value: await deps.agent.getSession(input.projectId, input.sessionId, input.traceId) };
      }
      case 'agent:session-create': {
        const input = req as IpcRequestMap['agent:session-create'];
        return { ok: true, value: await deps.agent.createSession(input.projectId, input.title, input.traceId) };
      }
      case 'agent:session-delete': {
        const input = req as IpcRequestMap['agent:session-delete'];
        await deps.agent.deleteSession(input.projectId, input.sessionId, input.traceId);
        return { ok: true, value: null };
      }
      case 'agent:run-start': {
        const input = req as IpcRequestMap['agent:run-start'];
        return { ok: true, value: await deps.agent.startRun(input) };
      }
      case 'agent:run-cancel': {
        const input = req as IpcRequestMap['agent:run-cancel'];
        return { ok: true, value: await deps.agent.cancelRun(input.runId) };
      }
      case 'agent:approval-respond': {
        const input = req as IpcRequestMap['agent:approval-respond'];
        return { ok: true, value: await deps.agent.respondApproval(input) };
      }
      case 'clipboard:read-text':
        return { ok: true, value: { text: await deps.readClipboardText() } };
      case 'plugins:list':
        return { ok: true, value: await deps.plugins.list() };
      case 'plugins:update-config': {
        const input = req as IpcRequestMap['plugins:update-config'];
        return {
          ok: true,
          value: await deps.plugins.updateConfig(input.patch, input.traceId),
        };
      }
      case 'plugins:pick-package': {
        const input = req as IpcRequestMap['plugins:pick-package'];
        return {
          ok: true,
          value: await deps.plugins.pickPackage({ kind: input.kind, traceId: input.traceId }),
        };
      }
      case 'plugins:install': {
        const input = req as IpcRequestMap['plugins:install'];
        return {
          ok: true,
          value: await deps.plugins.install({
            installToken: input.installToken,
            confirmPermissions: input.confirmPermissions,
            traceId: input.traceId,
          }),
        };
      }
      case 'plugins:set-enabled': {
        const input = req as IpcRequestMap['plugins:set-enabled'];
        return {
          ok: true,
          value: await deps.plugins.setEnabled({
            pluginId: input.pluginId,
            enabled: input.enabled,
            confirmPermissions: input.confirmPermissions,
            traceId: input.traceId,
          }),
        };
      }
      case 'plugins:uninstall': {
        const input = req as IpcRequestMap['plugins:uninstall'];
        await deps.plugins.uninstall({
          pluginId: input.pluginId,
          deleteData: input.deleteData,
          traceId: input.traceId,
        });
        return { ok: true, value: null };
      }
      case 'plugins:rollback': {
        const input = req as IpcRequestMap['plugins:rollback'];
        return {
          ok: true,
          value: await deps.plugins.rollback({ pluginId: input.pluginId, traceId: input.traceId }),
        };
      }
      case 'plugins:run-report': {
        const input = req as IpcRequestMap['plugins:run-report'];
        return {
          ok: true,
          value: await deps.plugins.runReport({
            pluginId: input.pluginId,
            reportId: input.reportId,
            dir: input.dir,
            scriptId: input.scriptId,
            traceId: input.traceId,
          }),
        };
      }
      default:
        return assertNever(channel);
    }
  }

  async function dispatch<K extends IpcInvokeChannel>(
    channel: K,
    payload: unknown,
  ): Promise<IpcResponse<IpcResponseMap[K]>> {
    const parsed = IPC_REQUEST_SCHEMAS[channel].safeParse(payload);
    if (!parsed.success) {
      const traceId = extractTraceId(payload);
      deps.logger.log({
        level: 'warn',
        event: 'ipc.invalid_payload',
        traceId,
        err: { name: 'ZodError', message: `${parsed.error.issues.length} issue(s) in ${channel}` },
      });
      return invalidPayloadEnvelope(traceId) as IpcResponse<IpcResponseMap[K]>;
    }
    const req = parsed.data;
    const traceId = traceIdFor(channel, req);
    try {
      const routed = await route(channel, req);
      if (routed.ok) {
        return { ok: true, value: routed.value as IpcResponseMap[K], traceId };
      }
      return errorEnvelope(routed.error);
    } catch (error) {
      const base = isAppError(error) ? error : toAppError(error, traceId, 'IPC_HANDLER_FAILED');
      const cause = base.cause;
      deps.logger.log({
        level: 'error',
        event: 'ipc.handler_failed',
        traceId: base.traceId,
        errorCode: base.code,
        err:
          cause instanceof Error && cause.stack !== undefined
            ? { name: base.code, message: base.message, stack: cause.stack }
            : { name: base.code, message: base.message },
      });
      return errorEnvelope({ ...base, message: USER_MESSAGES[base.code].title });
    }
  }

  return { dispatch };
}

/** 分发器类型：`dispatch` 返回响应封套的 Promise。 */
export type IpcDispatcher = ReturnType<typeof createIpcDispatcher>;

/** 与 Electron `ipcMain` 形状对齐的最小接口；listener 必须直接返回 dispatch 的 Promise，不能 `void` 掉。 */
export interface IpcMainLike {
  readonly handle: (
    channel: string,
    listener: (event: unknown, payload: unknown) => Promise<unknown>,
  ) => void;
}

/**
 * 把全部 invoke 通道注册到 ipcMain-like 对象；menu:command 是主→渲染单向通道，不注册 invoke。
 * 抽出绑定逻辑便于在不启动 Electron 运行时的情况下校验：listener 已注册、返回 Promise、resolve 为合法封套。
 */
export function registerIpcListeners(ipcMainLike: IpcMainLike, dispatcher: IpcDispatcher): void {
  for (const channel of Object.values(IPC_CHANNELS)) {
    if (channel === IPC_CHANNELS.menuCommand || channel === IPC_CHANNELS.agentEvent) continue;
    ipcMainLike.handle(channel, (_event: unknown, payload: unknown) =>
      dispatcher.dispatch(channel, payload),
    );
  }
}

/** 把全部 invoke 通道绑定到真实 `ipcMain`；Electron 动态导入，便于纯 Node 环境测试分发逻辑。 */
export async function registerIpcHandlers(deps: IpcDispatcherDeps): Promise<void> {
  const { ipcMain } = await import('electron');
  const dispatcher = createIpcDispatcher(deps);
  registerIpcListeners(ipcMain, dispatcher);
}

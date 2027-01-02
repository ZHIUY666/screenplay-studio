import { afterEach, expect, it, describe } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import type { Logger } from '@application/ports/logger';
import type { ProjectRepository } from '@application/ports/project-repository';
import type { ProjectCatalog } from '@application/ports/project-catalog';
import type { DraftPicker } from '@application/ports/draft-picker';
import type { PdfExporter } from '@application/ports/pdf-exporter';
import type { DiagnosticsExporter } from '@application/ports/diagnostics-exporter';
import type { StoryboardRepository } from '@application/ports/storyboard-repository';
import type { PluginService } from '@application/plugins/plugin-contracts';
import { createAppError } from '@application/errors/app-error';
import { IPC_CHANNELS, type IpcInvokeChannel, type IpcRequestMap } from '@shared/ipc';
import type { AppSettings, LogEventInput, LogRecord } from '@shared/types';
import { err, ok } from '@shared/types';
import { createIpcDispatcher, registerIpcListeners } from '../../src/main/ipc/handlers';
import { IPC_REQUEST_SCHEMAS } from '../../src/main/ipc/contract';
import type { FileLogger } from '../../src/main/logging/file-logger';
import type { AgentRuntime } from '../../src/main/agent/runtime';

const TRACE = 'tr-contract-1';

const validRecord: LogRecord = {
  ts: '2026-01-01T00:00:00.000Z',
  level: 'info',
  event: 'script.saved',
  appVersion: '0.1.0',
  traceId: TRACE,
};

const VALID_PAYLOADS: { [K in IpcInvokeChannel]: IpcRequestMap[K] } = {
  'project:create': { parentDir: '/tmp/proj', name: '夜班', traceId: TRACE },
  'project:open': { dir: '/tmp/proj', traceId: TRACE },
  'project:list': { traceId: TRACE },
  'project:register': { dir: '/tmp/proj', traceId: TRACE },
  'project:rename': { dir: '/tmp/proj', name: '夜班', traceId: TRACE },
  'project:trash': { dir: '/tmp/proj', traceId: TRACE },
  'project:reveal': { dir: '/tmp/proj', traceId: TRACE },
  'project:list-trashed': { traceId: TRACE },
  'project:restore-trashed': { trashedId: 'trp_abc123', traceId: TRACE },
  'script:list': { dir: '/tmp/proj', traceId: TRACE },
  'script:list-trashed': { dir: '/tmp/proj', traceId: TRACE },
  'script:restore-trashed': {
    dir: '/tmp/proj',
    trashName: 'abc123__a.screenplay',
    traceId: TRACE,
  },
  'script:create': { dir: '/tmp/proj', fileName: 'a.screenplay', text: 'x', traceId: TRACE },
  'script:delete': { dir: '/tmp/proj', fileName: 'a.screenplay', traceId: TRACE },
  'script:rename': {
    dir: '/tmp/proj',
    fileName: 'a.screenplay',
    newFileName: 'b.screenplay',
    text: 'x',
    expectedStamp: { mtimeMs: 1, size: 2 },
    traceId: TRACE,
  },
  'script:read': { dir: '/tmp/proj', fileName: 'a.screenplay', traceId: TRACE },
  'script:save': {
    dir: '/tmp/proj',
    fileName: 'a.screenplay',
    scriptId: 'sp_x',
    text: 'x',
    expectedStamp: null,
    allowOverwrite: false,
    traceId: TRACE,
  },
  'script:backups': { dir: '/tmp/proj', scriptId: 'sp_x', traceId: TRACE },
  'script:read-backup': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    backupFileName: '2026-01-01T00-00-00-000Z.screenplay',
    traceId: TRACE,
  },
  'script:version-create': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    fileName: 'a.screenplay',
    label: '第二稿',
    traceId: TRACE,
  },
  'script:version-delete': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    versionFileName: 'v-2026-01-01T00-00-00-000Z.screenplay',
    traceId: TRACE,
  },
  'log:append': { records: [validRecord] },
  'export:pdf': { html: '<p>x</p>', suggestedFileName: '剧本.pdf', traceId: TRACE },
  'export:diagnostics': { traceId: TRACE },
  'app:info': {},
  'settings:get': {},
  'settings:update': { patch: { debugLoggingEnabled: true }, traceId: TRACE },
  'dialog:choose-directory': { title: '选择目录', traceId: TRACE },
  'draft:pick': { traceId: TRACE },
  'storyboard:read': { dir: '/tmp/proj', scriptId: 'sp_x', traceId: TRACE },
  'storyboard:save': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    text: 'x',
    expectedStamp: null,
    allowOverwrite: false,
    createBackup: false,
    assets: [],
    traceId: TRACE,
  },
  'storyboard:read-asset': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    assetFileName: 'sh_x.png',
    traceId: TRACE,
  },
  'storyboard:pick-import': { traceId: TRACE },
  'storyboard:pick-image': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    shotId: 'sh_x',
    traceId: TRACE,
  },
  'storyboard:export': {
    fileName: '夜班.storyboard',
    format: 'storyboard',
    text: 'x',
    traceId: TRACE,
  },
  'storyboard:versions': { dir: '/tmp/proj', scriptId: 'sp_x', traceId: TRACE },
  'storyboard:read-version': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    versionFileName: 'autosave.storyboard',
    traceId: TRACE,
  },
  'storyboard:version-create': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    label: '第二稿',
    traceId: TRACE,
  },
  'storyboard:version-delete': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    versionFileName: 'sb-v-2026-01-01T00-00-00-000Z.storyboard',
    traceId: TRACE,
  },
  'storyboard:version-restore': {
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    versionFileName: 'storyboard-v-2026-01-01T00-00-00-000Z.storyboard',
    traceId: TRACE,
  },
  'clipboard:read-text': { traceId: TRACE },
  'agent:config-get': { traceId: TRACE },
  'agent:config-update': { patch: { enabled: true, baseUrl: 'http://127.0.0.1:11434/v1', model: 'mock', maxSteps: 8, privacyAccepted: true }, traceId: TRACE },
  'agent:secret-set': { apiKey: 'sk-test-secret', traceId: TRACE },
  'agent:secret-clear': { traceId: TRACE },
  'agent:test-connection': { traceId: TRACE },
  'agent:doubao-cli-probe': { traceId: TRACE },
  'agent:sessions-list': { projectId: 'prj_test', traceId: TRACE },
  'agent:session-get': { projectId: 'prj_test', sessionId: 'sess_1', traceId: TRACE },
  'agent:session-create': { projectId: 'prj_test', title: null, traceId: TRACE },
  'agent:session-delete': { projectId: 'prj_test', sessionId: 'sess_1', traceId: TRACE },
  'agent:run-start': {
    projectId: 'prj_test',
    dir: '/tmp/proj',
    sessionId: 'sess_1',
    userMessage: '你好',
    activeContext: {
      view: 'storyboard',
      scriptFileName: 'a.screenplay',
      scriptId: 'sp_x',
      scriptTitle: '测试',
      sceneId: 's01',
      sceneHeading: 'INT. 便利店 - 夜',
      storyboardTitle: '分镜',
      storyboardExists: true,
      selectionText: null,
    },
    traceId: TRACE,
  },
  'agent:run-cancel': { runId: 'run_1', traceId: TRACE },
  'agent:approval-respond': { runId: 'run_1', toolCallId: 'call_1', decision: 'approve', traceId: TRACE },
  'plugins:list': { traceId: TRACE },
  'plugins:update-config': { patch: { enabled: true }, traceId: TRACE },
  'plugins:pick-package': { kind: 'zip', traceId: TRACE },
  'plugins:install': {
    installToken: 'abcdef123456',
    confirmPermissions: true,
    traceId: TRACE,
  },
  'plugins:set-enabled': {
    pluginId: 'plugin.fake',
    enabled: true,
    confirmPermissions: true,
    traceId: TRACE,
  },
  'plugins:uninstall': { pluginId: 'plugin.fake', deleteData: false, traceId: TRACE },
  'plugins:rollback': { pluginId: 'plugin.fake', traceId: TRACE },
  'plugins:run-report': {
    pluginId: 'plugin.fake',
    reportId: 'scene-overview',
    dir: '/tmp/proj',
    scriptId: 'sp_x',
    traceId: TRACE,
  },
};

interface FakeContext {
  deps: Parameters<typeof createIpcDispatcher>[0];
  repoCalls: Record<string, unknown[]>;
  catalogCalls: Record<string, unknown[]>;
  draftCalls: Array<{ traceId: string }>;
  loggerRecords: LogEventInput[];
  appended: LogRecord[][];
  storyboardCalls: Record<string, unknown[]>;
  agentCalls: Record<string, unknown[]>;
  pluginCalls: Record<string, unknown[]>;
}

function makeContext(): FakeContext {
  const repoCalls: Record<string, unknown[]> = {};
  const draftCalls: Array<{ traceId: string }> = [];
  const handler = (name: string) => async (input: unknown) => {
    repoCalls[name] = [input];
    return ok({ marker: name });
  };
  const projects = {
    createProject: handler('createProject'),
    openProject: handler('openProject'),
    listScripts: handler('listScripts'),
    listTrashedScripts: handler('listTrashedScripts'),
    restoreTrashedScript: handler('restoreTrashedScript'),
    createScript: handler('createScript'),
    deleteScript: handler('deleteScript'),
    renameScript: handler('renameScript'),
    readScript: handler('readScript'),
    saveScript: handler('saveScript'),
    listBackups: handler('listBackups'),
    readBackup: handler('readBackup'),
    createVersion: handler('createVersion'),
    deleteVersion: handler('deleteVersion'),
  } as unknown as ProjectRepository;

  const catalogCalls: Record<string, unknown[]> = {};
  const catalogHandler = (name: string) => async (input: unknown) => {
    catalogCalls[name] = [input];
    return ok({ marker: name });
  };
  const catalog = {
    listProjects: catalogHandler('listProjects'),
    registerProject: catalogHandler('registerProject'),
    renameProject: catalogHandler('renameProject'),
    trashProject: catalogHandler('trashProject'),
    revealProject: catalogHandler('revealProject'),
    listTrashedProjects: catalogHandler('listTrashedProjects'),
    restoreTrashedProject: catalogHandler('restoreTrashedProject'),
  } as unknown as ProjectCatalog;

  const loggerRecords: LogEventInput[] = [];
  const logger: Logger = { log: (event) => loggerRecords.push(event) };

  const appended: LogRecord[][] = [];
  const fileLogger = {
    appendRecords: (records: LogRecord[]) => appended.push(records),
    readRecentErrors: () => [],
    readAllLogs: () => [],
  } as unknown as FileLogger;

  const settingsState: AppSettings = {
    remoteErrorReportingEnabled: false,
    debugLoggingEnabled: false,
  };
  const settings = {
    get: () => settingsState,
    update: (patch: Partial<AppSettings>) => Object.assign(settingsState, patch),
    flush: async () => undefined,
  };

  const pdfExporter = {
    exportPdf: async () => ok({ filePath: null }),
  } as unknown as PdfExporter;
  const diagnosticsExporter = {
    exportDiagnostics: async () => ok({ filePath: null }),
  } as unknown as DiagnosticsExporter;

  const draftPicker: DraftPicker = {
    pickDraft: async (input) => {
      draftCalls.push({ traceId: input.traceId });
      return ok({
        fileName: '粗稿.txt',
        format: 'txt',
        text: '内容',
        sizeBytes: 2,
        encoding: 'utf-8',
      });
    },
  };

  const storyboardCalls: Record<string, unknown[]> = {};
  const storyboardHandler = (name: string) => async (input: unknown) => {
    storyboardCalls[name] = [input];
    return ok({ marker: name });
  };
  const storyboards = {
    readStoryboard: storyboardHandler('readStoryboard'),
    saveStoryboard: storyboardHandler('saveStoryboard'),
    readAsset: storyboardHandler('readAsset'),
    pickImport: storyboardHandler('pickImport'),
    pickImage: storyboardHandler('pickImage'),
    exportStoryboard: storyboardHandler('exportStoryboard'),
    listVersions: storyboardHandler('listVersions'),
    readVersion: storyboardHandler('readVersion'),
    createVersion: storyboardHandler('createVersion'),
    deleteVersion: storyboardHandler('deleteVersion'),
    restoreVersion: storyboardHandler('restoreVersion'),
  } as unknown as StoryboardRepository;

  const agentCalls: Record<string, unknown[]> = {};
  const agentAsync = (name: string) => async (...args: unknown[]) => {
    agentCalls[name] = args;
    return { marker: name };
  };
  const agent = {
    getPublicConfig: () => {
      agentCalls.getPublicConfig = [];
      return { marker: 'getPublicConfig' };
    },
    updateConfig: agentAsync('updateConfig'),
    setApiKey: agentAsync('setApiKey'),
    clearApiKey: agentAsync('clearApiKey'),
    testConnection: agentAsync('testConnection'),
    listSessions: agentAsync('listSessions'),
    getSession: agentAsync('getSession'),
    createSession: agentAsync('createSession'),
    deleteSession: agentAsync('deleteSession'),
    startRun: agentAsync('startRun'),
    probeDoubao: agentAsync('probeDoubao'),
    cancelRun: agentAsync('cancelRun'),
    respondApproval: agentAsync('respondApproval'),
    subscribe: () => () => undefined,
    dispose: () => undefined,
  } as unknown as AgentRuntime;

  const pluginCalls: Record<string, unknown[]> = {};
  const pluginAsync = (name: string) => async (input: unknown) => {
    pluginCalls[name] = [input];
    return { marker: name };
  };
  const plugins = {
    list: async () => {
      pluginCalls.list = [{ traceId: TRACE }];
      return { systemEnabled: true, killSwitch: false, plugins: [] };
    },
    updateConfig: async (patch: unknown, traceId: string) => {
      pluginCalls.updateConfig = [{ patch, traceId }];
      return { marker: 'updateConfig' };
    },
    pickPackage: pluginAsync('pickPackage'),
    install: pluginAsync('install'),
    setEnabled: pluginAsync('setEnabled'),
    uninstall: pluginAsync('uninstall'),
    rollback: pluginAsync('rollback'),
    runReport: pluginAsync('runReport'),
    getRuntimeRecords: async () => [],
    getRuntimeRecord: async () => null,
    readSkillContent: async () => null,
    reportRuntimeFailure: async () => undefined,
    reportRuntimeSuccess: async () => undefined,
  } as unknown as PluginService;

  const deps = {
    projects,
    catalog,
    logger,
    fileLogger,
    settings,
    pdfExporter,
    diagnosticsExporter,
    storyboards,
    chooseDirectory: async () => ({ path: '/picked/dir' }),
    readClipboardText: async () => 'clipboard-text',
    draftPicker,
    appVersion: '0.1.0',
    logsDir: '/tmp/logs',
    userDataDir: '/tmp/userdata',
    agent,
    plugins,
  };
  return {
    deps,
    repoCalls,
    catalogCalls,
    draftCalls,
    loggerRecords,
    appended,
    storyboardCalls,
    agentCalls,
    pluginCalls,
  };
}

describe('IPC contract / dispatcher', () => {
  afterEach(() => {
    delete process.env.SCREENPLAY_OPEN_PROJECT_DIR;
  });

  it('每个通道合法样例通过封套，且入参原样到达端口', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher(ctx.deps);
    for (const channel of Object.keys(VALID_PAYLOADS) as IpcInvokeChannel[]) {
      const response = await dispatcher.dispatch(channel, VALID_PAYLOADS[channel]);
      expect(response.ok).toBe(true);
      if (response.ok) {
        expect(response.traceId).toBe(
          channel === 'app:info' || channel === 'settings:get' || channel === 'log:append'
            ? 'ipc'
            : TRACE,
        );
      }
    }
    expect(ctx.repoCalls['createProject']?.[0]).toEqual(VALID_PAYLOADS['project:create']);
    expect(ctx.catalogCalls['listProjects']?.[0]).toEqual(VALID_PAYLOADS['project:list']);
    expect(ctx.catalogCalls['registerProject']?.[0]).toEqual(VALID_PAYLOADS['project:register']);
    expect(ctx.catalogCalls['renameProject']?.[0]).toEqual(VALID_PAYLOADS['project:rename']);
    expect(ctx.catalogCalls['trashProject']?.[0]).toEqual(VALID_PAYLOADS['project:trash']);
    expect(ctx.catalogCalls['revealProject']?.[0]).toEqual(VALID_PAYLOADS['project:reveal']);
    expect(ctx.catalogCalls['listTrashedProjects']?.[0]).toEqual({
      traceId: TRACE,
    });
    expect(ctx.catalogCalls['restoreTrashedProject']?.[0]).toEqual({
      trashedId: 'trp_abc123',
      traceId: TRACE,
    });
    expect(ctx.repoCalls['listTrashedScripts']?.[0]).toEqual(VALID_PAYLOADS['script:list-trashed']);
    expect(ctx.repoCalls['restoreTrashedScript']?.[0]).toEqual(
      VALID_PAYLOADS['script:restore-trashed'],
    );
    expect(ctx.appended[0]?.[0]).toEqual(validRecord);
    expect(ctx.repoCalls['createVersion']?.[0]).toEqual(VALID_PAYLOADS['script:version-create']);
    expect(ctx.repoCalls['deleteVersion']?.[0]).toEqual(VALID_PAYLOADS['script:version-delete']);
    expect(ctx.agentCalls['updateConfig']?.[0]).toEqual(VALID_PAYLOADS['agent:config-update'].patch);
    expect(ctx.agentCalls['startRun']?.[0]).toEqual(VALID_PAYLOADS['agent:run-start']);
    expect(ctx.agentCalls['respondApproval']?.[0]).toEqual(VALID_PAYLOADS['agent:approval-respond']);
    expect(ctx.pluginCalls.list?.[0]).toEqual({ traceId: TRACE });
    expect(ctx.pluginCalls['updateConfig']?.[0]).toEqual(VALID_PAYLOADS['plugins:update-config']);
    expect(ctx.pluginCalls['pickPackage']?.[0]).toEqual(VALID_PAYLOADS['plugins:pick-package']);
    expect(ctx.pluginCalls['install']?.[0]).toEqual(VALID_PAYLOADS['plugins:install']);
    expect(ctx.pluginCalls['setEnabled']?.[0]).toEqual(VALID_PAYLOADS['plugins:set-enabled']);
    expect(ctx.pluginCalls['uninstall']?.[0]).toEqual(VALID_PAYLOADS['plugins:uninstall']);
    expect(ctx.pluginCalls['rollback']?.[0]).toEqual(VALID_PAYLOADS['plugins:rollback']);
    expect(ctx.pluginCalls['runReport']?.[0]).toEqual(VALID_PAYLOADS['plugins:run-report']);
  });

  it('script:version-delete 接受唯一自动快照名 autosave.screenplay 与历史自动备份名', async () => {
    const acceptedNames = [
      'autosave.screenplay',
      '2026-01-01T00-00-00-000Z.screenplay',
      'auto-1.screenplay',
      'v-2026-01-01T00-00-00-000Z.screenplay',
    ];
    for (const versionFileName of acceptedNames) {
      const ctx = makeContext();
      const dispatcher = createIpcDispatcher(ctx.deps);
      const payload = {
        dir: '/tmp/proj',
        scriptId: 'sp_x',
        versionFileName,
        traceId: TRACE,
      };
      const response = await dispatcher.dispatch('script:version-delete', payload);
      expect(response.ok, versionFileName).toBe(true);
      expect(ctx.repoCalls['deleteVersion']?.[0]).toEqual(payload);
    }
  });

  it('非法样例被拒：IPC_INVALID_PAYLOAD，不泄漏堆栈', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher(ctx.deps);
    const badRecord = { ...validRecord, errorCode: 'NOT_A_CODE' } as unknown as LogRecord;
    const invalidCases: Array<[IpcInvokeChannel, unknown, string]> = [
      ['project:create', { parentDir: '/p', name: 'x' }, '缺 traceId'],
      ['project:create', { parentDir: '/p', name: 'x', traceId: 't', extra: 1 }, '未知字段'],
      ['project:create', { parentDir: '/p', name: '', traceId: 't' }, '空名称'],
      ['project:open', { dir: '', traceId: 't' }, '空目录'],
      ['project:rename', { dir: '/p', name: '', traceId: 't' }, '空项目名'],
      ['project:register', { dir: '', traceId: 't' }, '空目录'],
      ['project:trash', { traceId: 't' }, '缺 dir'],
      ['project:reveal', { dir: '/p', name: 'x', traceId: 't' }, '未知字段'],
      ['project:list-trashed', { traceId: 't', extra: 1 }, '回收站列表未知字段'],
      [
        'project:restore-trashed',
        { trashedId: '../escape', traceId: 't' },
        '非法回收站项目 ID',
      ],
      [
        'script:restore-trashed',
        { dir: '/p', trashName: '../x.screenplay', traceId: 't' },
        '非法回收站剧本名',
      ],
      [
        'script:create',
        { dir: '/p', fileName: '../x.screenplay', text: 'x', traceId: 't' },
        '非法文件名',
      ],
      [
        'script:save',
        {
          dir: '/p',
          fileName: 'a.screenplay',
          scriptId: 'bad id!',
          text: 'x',
          expectedStamp: null,
          allowOverwrite: false,
          traceId: 't',
        },
        '非法 scriptId',
      ],
      [
        'script:read-backup',
        { dir: '/p', scriptId: 'sp_x', backupFileName: '../x.screenplay', traceId: 't' },
        '非法备份名',
      ],
      [
        'script:version-delete',
        { dir: '/p', scriptId: 'sp_x', versionFileName: '../escape.screenplay', traceId: 't' },
        '路径穿越名',
      ],
      [
        'script:version-delete',
        {
          dir: '/p',
          scriptId: 'sp_x',
          versionFileName: 'v-2026.screenplay.meta.json',
          traceId: 't',
        },
        '拒绝 sidecar 名',
      ],
      [
        'script:version-delete',
        {
          dir: '/p',
          scriptId: 'sp_x',
          versionFileName: 'autosave.screenplay.meta.json',
          traceId: 't',
        },
        '拒绝自动版本 sidecar 名',
      ],
      [
        'script:version-delete',
        { dir: '/p', scriptId: 'sp_x', versionFileName: '.hidden.screenplay', traceId: 't' },
        '拒绝点号开头文件名',
      ],
      [
        'script:version-create',
        { dir: '/p', scriptId: 'sp_x', fileName: 'a.screenplay', label: 42, traceId: 't' },
        '标签非字符串',
      ],
      [
        'script:rename',
        {
          dir: '/p',
          fileName: 'a.screenplay',
          newFileName: 'b.screenplay',
          text: 'x',
          expectedStamp: { mtimeMs: -1, size: 2 },
          traceId: 't',
        },
        '戳 mtime 为负',
      ],
      ['log:append', { records: [badRecord] }, '错误码非法'],
      ['log:append', { records: Array.from({ length: 101 }, () => validRecord) }, '超过 100 条'],
      ['export:pdf', { html: 123, suggestedFileName: 'x.pdf', traceId: 't' }, 'html 非字符串'],
      ['settings:update', { patch: { debugLoggingEnabled: 'yes' }, traceId: 't' }, 'patch 非布尔'],
      ['dialog:choose-directory', { title: '', traceId: 't' }, '空标题'],
      ['draft:pick', {}, '缺 traceId'],
      ['draft:pick', { traceId: 't', extra: 1 }, '未知字段'],
      ['storyboard:read', { dir: '/p', scriptId: 'bad id!', traceId: 't' }, '非法 scriptId'],
      ['storyboard:read', { dir: '/p', scriptId: 'sp_x', traceId: 't', extra: 1 }, '未知字段'],
      [
        'storyboard:save',
        {
          dir: '/p',
          scriptId: 'sp_x',
          text: 'x',
          expectedStamp: null,
          allowOverwrite: false,
          createBackup: false,
          assets: [{ fileName: '../escape.png', base64: 'AAA' }],
          traceId: 't',
        },
        '非法资产文件名',
      ],
      [
        'storyboard:save',
        {
          dir: '/p',
          scriptId: 'sp_x',
          text: 'x',
          expectedStamp: null,
          allowOverwrite: false,
          createBackup: false,
          assets: [{ fileName: 'sh_x.png', base64: '' }],
          traceId: 't',
        },
        '空 base64',
      ],
      [
        'storyboard:save',
        {
          dir: '/p',
          scriptId: 'sp_x',
          text: 'x',
          expectedStamp: null,
          allowOverwrite: false,
          createBackup: false,
          assets: Array.from({ length: 41 }, (_, i) => ({
            fileName: `sh_${i}.png`,
            base64: 'AAA',
          })),
          traceId: 't',
        },
        '超过 40 张资产',
      ],
      [
        'storyboard:read-asset',
        { dir: '/p', scriptId: 'sp_x', assetFileName: '../escape.png', traceId: 't' },
        '穿越资产文件名',
      ],
      [
        'storyboard:pick-image',
        { dir: '/p', scriptId: 'sp_x', shotId: '../x', traceId: 't' },
        '非法 shotId',
      ],
      [
        'storyboard:export',
        { fileName: 'x', format: 'pdf', text: 'x', traceId: 't' },
        '非法导出格式',
      ],
      ['storyboard:export', { fileName: 'x', format: 'csv', text: '', traceId: 't' }, '空导出文本'],
      [
        'storyboard:read-version',
        { dir: '/p', scriptId: 'sp_x', versionFileName: '../escape.storyboard', traceId: 't' },
        '穿越版本文件名',
      ],
      [
        'storyboard:read-version',
        { dir: '/p', scriptId: 'sp_x', versionFileName: 'evil.meta.json', traceId: 't' },
        '非法扩展名版本文件',
      ],
      [
        'storyboard:version-delete',
        { dir: '/p', scriptId: 'sp_x', versionFileName: 'random.storyboard', traceId: 't' },
        '未登记前缀的版本文件',
      ],
      [
        'storyboard:version-create',
        { dir: '/p', scriptId: 'sp_x', label: '第二稿', traceId: 't', extra: 1 },
        '版本创建未知字段',
      ],
      [
        'storyboard:version-restore',
        { dir: '/p', scriptId: 'sp_x', versionFileName: 'autosave.storyboard', traceId: 't', extra: 1 },
        '版本恢复未知字段',
      ],
      ['agent:config-get', { traceId: 't', extra: 1 }, 'agent 配置查询未知字段'],
      ['agent:secret-set', { apiKey: '', traceId: 't' }, 'agent 空 API Key'],
      ['agent:session-get', { projectId: '../escape', sessionId: 'sess_1', traceId: 't' }, 'agent 非法 projectId'],
      ['agent:run-start', { projectId: 'prj_test', dir: '/p', sessionId: 'sess_1', userMessage: '', activeContext: null, traceId: 't' }, 'agent 空消息'],
      ['agent:approval-respond', { runId: 'run_1', toolCallId: 'call_1', decision: 'always', traceId: 't' }, 'agent 非法审批决定'],
      ['plugins:list', { traceId: 't', extra: 1 }, '插件列表未知字段'],
      ['plugins:pick-package', { kind: 'rar', traceId: 't' }, '非法包类型'],
      ['plugins:update-config', { patch: { enabled: true, extra: 1 }, traceId: 't' }, 'patch 未知字段'],
      ['plugins:update-config', { patch: { enabled: 'yes' }, traceId: 't' }, 'patch enabled 非布尔'],
      ['plugins:install', { installToken: 'short', confirmPermissions: true, traceId: 't' }, '安装令牌过短'],
      ['plugins:install', { installToken: 'abcdef123456', traceId: 't' }, '缺少 confirmPermissions'],
      ['plugins:set-enabled', { pluginId: 'Bad Id!', enabled: true, confirmPermissions: true, traceId: 't' }, '非法 pluginId'],
      ['plugins:uninstall', { pluginId: 'plugin.fake', traceId: 't' }, '缺少 deleteData'],
      ['plugins:rollback', { pluginId: '', traceId: 't' }, '空 pluginId'],
      [
        'plugins:run-report',
        { pluginId: 'plugin.fake', reportId: 'Bad ID!', dir: '/p', scriptId: null, traceId: 't' },
        '非法 reportId',
      ],
      [
        'plugins:run-report',
        { pluginId: 'plugin.fake', reportId: 'scene-overview', dir: '', scriptId: null, traceId: 't' },
        '空目录',
      ],
    ];
    for (const [channel, payload, label] of invalidCases) {
      const response = await dispatcher.dispatch(channel, payload);
      expect(response.ok, label).toBe(false);
      if (!response.ok) {
        expect(response.error.code, label).toBe('IPC_INVALID_PAYLOAD');
        expect(JSON.stringify(response)).not.toContain('stack');
      }
    }
    expect(ctx.loggerRecords.some((e) => e.event === 'ipc.invalid_payload')).toBe(true);
  });

  it('端口返回错误时封套透传 code / traceId / retryable', async () => {
    const ctx = makeContext();
    const repo = ctx.deps.projects;
    repo.createProject = async () =>
      err(
        createAppError({
          code: 'FS_NOT_FOUND',
          traceId: 'tr-err',
          message: '目录缺失',
          retryable: true,
        }),
      );
    const dispatcher = createIpcDispatcher(ctx.deps);
    const response = await dispatcher.dispatch('project:create', VALID_PAYLOADS['project:create']);
    expect(response.ok).toBe(false);
    if (!response.ok) {
      expect(response.error.code).toBe('FS_NOT_FOUND');
      expect(response.error.traceId).toBe('tr-err');
      expect(response.error.retryable).toBe(true);
      expect(response.error.message).not.toContain('ENOENT');
    }
  });

  it('处理器抛异常 → IPC_HANDLER_FAILED，封套不含异常消息与绝对路径', async () => {
    const ctx = makeContext();
    ctx.deps.projects.listScripts = async () => {
      throw new Error('boom at C:\\secret\\path\\file');
    };
    const dispatcher = createIpcDispatcher(ctx.deps);
    const response = await dispatcher.dispatch('script:list', VALID_PAYLOADS['script:list']);
    expect(response.ok).toBe(false);
    if (!response.ok) {
      expect(response.error.code).toBe('IPC_HANDLER_FAILED');
      const serialized = JSON.stringify(response);
      expect(serialized).not.toContain('boom');
      expect(serialized).not.toContain('C:\\');
      expect(serialized).not.toContain('stack');
    }
    expect(ctx.loggerRecords.some((e) => e.event === 'ipc.handler_failed')).toBe(true);
  });

  it('app:info 的 initialProjectDir 受环境变量控制', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher(ctx.deps);
    const withoutEnv = await dispatcher.dispatch('app:info', {});
    expect(withoutEnv.ok).toBe(true);
    if (withoutEnv.ok) expect(withoutEnv.value.initialProjectDir).toBeNull();

    const target = path.join(os.tmpdir(), 'proj-env');
    process.env.SCREENPLAY_OPEN_PROJECT_DIR = target;
    const withEnv = await dispatcher.dispatch('app:info', {});
    expect(withEnv.ok).toBe(true);
    if (withEnv.ok) expect(withEnv.value.initialProjectDir).toBe(path.resolve(target));
  });

  it('非法 payload 的 traceId 回填：取请求 traceId，缺失时为 unknown', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher(ctx.deps);
    const withTrace = await dispatcher.dispatch('project:open', {
      dir: '/p',
      traceId: 'tr-bad',
      extra: 1,
    });
    expect(withTrace.ok).toBe(false);
    if (!withTrace.ok) expect(withTrace.traceId).toBe('tr-bad');

    const unknown = await dispatcher.dispatch('project:open', null);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.traceId).toBe('unknown');
  });

  it('registerIpcListeners：每个 invoke 通道注册 listener，listener 直接返回 dispatch 的 Promise 封套', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher(ctx.deps);
    const captured = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();
    const fakeIpcMain = {
      handle: (
        channel: string,
        listener: (event: unknown, payload: unknown) => Promise<unknown>,
      ) => {
        captured.set(channel, listener);
      },
    };

    registerIpcListeners(fakeIpcMain, dispatcher);

    const invokeChannels = Object.values(IPC_CHANNELS).filter(
      (c) => c !== IPC_CHANNELS.menuCommand && c !== IPC_CHANNELS.agentEvent,
    );
    expect(captured.size).toBe(invokeChannels.length);
    for (const channel of invokeChannels) {
      expect(captured.has(channel)).toBe(true);
    }
    // menu:command 是主→渲染单向通道，不应注册 invoke listener。
    expect(captured.has(IPC_CHANNELS.menuCommand)).toBe(false);
    expect(captured.has(IPC_CHANNELS.agentEvent)).toBe(false);

    for (const channel of invokeChannels as IpcInvokeChannel[]) {
      const listener = captured.get(channel);
      expect(listener).toBeTypeOf('function');
      if (!listener) continue;
      // 回归点：listener 必须直接返回 dispatch 的 Promise；若被 `void` 掉，这里会拿到 undefined。
      const result = listener(undefined, VALID_PAYLOADS[channel]);
      expect(result).toBeInstanceOf(Promise);
      const envelope = await result;
      expect(envelope).toBeTypeOf('object');
      if ((envelope as { ok: boolean }).ok) {
        expect((envelope as { ok: true; traceId: string }).traceId).toBeTypeOf('string');
      } else {
        expect((envelope as { ok: false; error: { code: string } }).error.code).toBeTypeOf(
          'string',
        );
      }
    }

    // 非法 payload 经注册的 listener 仍返回失败封套。
    const badListener = captured.get('project:create');
    expect(badListener).toBeTypeOf('function');
    const badResult = badListener!(undefined, { parentDir: '/p' });
    expect(badResult).toBeInstanceOf(Promise);
    const badEnvelope = await badResult;
    expect(badEnvelope).toEqual(
      expect.objectContaining({
        ok: false,
        error: expect.objectContaining({ code: 'IPC_INVALID_PAYLOAD' }),
      }),
    );
  });

  it('draft:pick 路由：把 traceId 交给 draftPicker 并回传载荷', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher(ctx.deps);
    const response = await dispatcher.dispatch('draft:pick', VALID_PAYLOADS['draft:pick']);
    expect(response.ok).toBe(true);
    if (response.ok) {
      expect(response.value).toEqual({
        fileName: '粗稿.txt',
        format: 'txt',
        text: '内容',
        sizeBytes: 2,
        encoding: 'utf-8',
      });
      expect(ctx.draftCalls[0]).toEqual({ traceId: TRACE });
    }
  });

  it('storyboard:* 通道路由：入参原样到达假 storyboards 端口', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher(ctx.deps);
    const storyboardChannels = [
      'storyboard:read',
      'storyboard:save',
      'storyboard:read-asset',
      'storyboard:pick-import',
      'storyboard:pick-image',
      'storyboard:export',
      'storyboard:versions',
      'storyboard:read-version',
      'storyboard:version-create',
      'storyboard:version-delete',
      'storyboard:version-restore',
    ] as IpcInvokeChannel[];
    for (const channel of storyboardChannels) {
      const response = await dispatcher.dispatch(channel, VALID_PAYLOADS[channel]);
      expect(response.ok).toBe(true);
    }
    expect(ctx.storyboardCalls['readStoryboard']?.[0]).toEqual(VALID_PAYLOADS['storyboard:read']);
    expect(ctx.storyboardCalls['saveStoryboard']?.[0]).toEqual(VALID_PAYLOADS['storyboard:save']);
    expect(ctx.storyboardCalls['readAsset']?.[0]).toEqual(VALID_PAYLOADS['storyboard:read-asset']);
    expect(ctx.storyboardCalls['pickImport']?.[0]).toEqual(
      VALID_PAYLOADS['storyboard:pick-import'],
    );
    expect(ctx.storyboardCalls['pickImage']?.[0]).toEqual(VALID_PAYLOADS['storyboard:pick-image']);
    expect(ctx.storyboardCalls['exportStoryboard']?.[0]).toEqual(
      VALID_PAYLOADS['storyboard:export'],
    );
    expect(ctx.storyboardCalls['listVersions']?.[0]).toEqual(VALID_PAYLOADS['storyboard:versions']);
    expect(ctx.storyboardCalls['readVersion']?.[0]).toEqual(
      VALID_PAYLOADS['storyboard:read-version'],
    );
    expect(ctx.storyboardCalls['createVersion']?.[0]).toEqual(
      VALID_PAYLOADS['storyboard:version-create'],
    );
    expect(ctx.storyboardCalls['deleteVersion']?.[0]).toEqual(
      VALID_PAYLOADS['storyboard:version-delete'],
    );
    expect(ctx.storyboardCalls['restoreVersion']?.[0]).toEqual(
      VALID_PAYLOADS['storyboard:version-restore'],
    );
  });

  it('storyboard:export 契约接受 csv / xlsx 格式，xlsx 入参原样到达端口；非法 format 被拒', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher(ctx.deps);
    const schema = IPC_REQUEST_SCHEMAS['storyboard:export'];

    for (const format of ['storyboard', 'csv', 'xlsx'] as const) {
      const payload = { fileName: '夜班.xlsx', format, text: 'x', traceId: TRACE };
      const parsed = schema.safeParse(payload);
      expect(parsed.success, format).toBe(true);
      const response = await dispatcher.dispatch('storyboard:export', payload);
      expect(response.ok, format).toBe(true);
    }
    expect(ctx.storyboardCalls['exportStoryboard']?.at(-1)).toEqual({
      fileName: '夜班.xlsx',
      format: 'xlsx',
      text: 'x',
      traceId: TRACE,
    });

    const bad = schema.safeParse({ fileName: 'x', format: 'pdf', text: 'x', traceId: TRACE });
    expect(bad.success).toBe(false);
  });

  it('clipboard:read-text 路由：经封套返回主进程读取的剪贴板文本', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher({
      ...ctx.deps,
      readClipboardText: async () => '第一行\t第二行',
    });
    const response = await dispatcher.dispatch('clipboard:read-text', VALID_PAYLOADS['clipboard:read-text']);
    expect(response.ok).toBe(true);
    if (response.ok) {
      expect(response.value).toEqual({ text: '第一行\t第二行' });
      expect(response.traceId).toBe(TRACE);
    }
    const rejected = await dispatcher.dispatch('clipboard:read-text', { traceId: TRACE, extra: 1 });
    expect(rejected.ok).toBe(false);
  });

  it('draft:pick 用户取消：返回 ok null（取消不是错误）', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher({
      ...ctx.deps,
      draftPicker: { pickDraft: async () => ok(null) },
    });
    const response = await dispatcher.dispatch('draft:pick', VALID_PAYLOADS['draft:pick']);
    expect(response.ok).toBe(true);
    if (response.ok) expect(response.value).toBeNull();
  });

  it('draft:pick 端口错误：封套透传 code / traceId / retryable', async () => {
    const ctx = makeContext();
    const draftError = createAppError({
      code: 'IMPORT_READ_FAILED',
      traceId: 'tr-draft',
      message: '读取失败',
      retryable: true,
    });
    const dispatcher = createIpcDispatcher({
      ...ctx.deps,
      draftPicker: { pickDraft: async () => err(draftError) },
    });
    const response = await dispatcher.dispatch('draft:pick', VALID_PAYLOADS['draft:pick']);
    expect(response.ok).toBe(false);
    if (!response.ok) {
      expect(response.error.code).toBe('IMPORT_READ_FAILED');
      expect(response.error.traceId).toBe('tr-draft');
      expect(response.error.retryable).toBe(true);
    }
  });

  it('script:version-create 接受 label:null 并原样透传端口', async () => {
    const ctx = makeContext();
    const dispatcher = createIpcDispatcher(ctx.deps);
    const response = await dispatcher.dispatch('script:version-create', {
      dir: '/tmp/proj',
      scriptId: 'sp_x',
      fileName: 'a.screenplay',
      label: null,
      traceId: TRACE,
    });
    expect(response.ok).toBe(true);
    expect(ctx.repoCalls['createVersion']?.[0]).toEqual({
      dir: '/tmp/proj',
      scriptId: 'sp_x',
      fileName: 'a.screenplay',
      label: null,
      traceId: TRACE,
    });
  });

  it('stamp：非整数 mtimeMs 被接受；负数 / NaN 被拒绝', () => {
    const saveSchema = IPC_REQUEST_SCHEMAS['script:save'];
    const base = {
      dir: '/p',
      fileName: 'a.screenplay',
      scriptId: 'sp_x',
      text: 'x',
      allowOverwrite: false,
      traceId: 't',
    };

    const float = saveSchema.safeParse({ ...base, expectedStamp: { mtimeMs: 1234.56, size: 2 } });
    expect(float.success).toBe(true);

    const negative = saveSchema.safeParse({ ...base, expectedStamp: { mtimeMs: -1, size: 2 } });
    expect(negative.success).toBe(false);

    const nan = saveSchema.safeParse({ ...base, expectedStamp: { mtimeMs: Number.NaN, size: 2 } });
    expect(nan.success).toBe(false);
  });
});

import { z } from 'zod';
import type { IpcInvokeChannel, IpcRequestMap } from '@shared/ipc';
import { ERROR_CODES } from '@shared/errors';
import { PLUGIN_ID_PATTERN } from '@shared/plugins';
import { LOG_BATCH_MAX } from '@shared/constants';
import {
  isSafeBackupFileName,
  isSafeOpaqueId,
  isSafeScriptFileName,
  isSafeScriptTrashFileName,
  isSafeStoryboardAssetFileName,
  isSafeTrashedProjectId,
  isStoryboardVersionFileName,
} from '@shared/file-name';

/**
 * IPC 入参 Zod 契约：与 `@shared/ipc` 的请求类型同源，编译期覆盖全部 invoke 通道。
 * `strictObject` 拒绝未知字段；文件名 / ID / 备份名复用 shared 安全校验，两端规则一致。
 */

const traceId = z.string().min(1).max(100);
const agentId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'ID 不合法');
const dirString = z.string().min(1).max(4096);
const nameString = z.string().min(1).max(200);
const scriptFileName = z.string().refine(isSafeScriptFileName, { message: '文件名不合法' });
const scriptTrashName = z.string().refine(isSafeScriptTrashFileName, { message: '回收站文件名不合法' });
const trashedProjectId = z.string().refine(isSafeTrashedProjectId, { message: '回收站项目 ID 不合法' });
const opaqueId = z.string().refine(isSafeOpaqueId, { message: 'ID 不合法' });
const backupFileName = z.string().refine(isSafeBackupFileName, { message: '备份文件名不合法' });
const versionFileName = z.string().refine(isSafeBackupFileName, { message: '版本文件名不合法' });
const storyboardAssetFileName = z.string().refine(isSafeStoryboardAssetFileName, {
  message: '分镜图片文件名不合法',
});
const storyboardVersionFileName = z.string().refine(isStoryboardVersionFileName, {
  message: '分镜版本文件名不合法',
});
const pluginId = z.string().regex(PLUGIN_ID_PATTERN, '插件 id 不合法');
const pluginReportId = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,47}$/, '报告 id 不合法');
const installToken = z.string().regex(/^[A-Za-z0-9_-]{8,100}$/, '安装令牌不合法');
const pluginPackageKind = z.enum(['zip', 'folder']);
const pluginScriptId = z.string().min(1).max(100).nullable();

const stamp = z.strictObject({
  // 非负有限数即可（仓库层已归一化为整数毫秒）；仍拒绝负数 / NaN / Infinity。
  mtimeMs: z.number().finite().min(0),
  size: z.number().int().min(0),
});

const logErrorInfo = z.strictObject({
  name: z.string().min(1),
  message: z.string(),
  stack: z.string().optional(),
});

const logRecord = z.strictObject({
  ts: z.string().min(1),
  level: z.enum(['debug', 'info', 'warn', 'error']),
  event: z.string().min(1).max(100),
  appVersion: z.string().min(1),
  traceId: z.string().min(1),
  projectId: z.string().optional(),
  scriptId: z.string().optional(),
  durationMs: z.number().optional(),
  errorCode: z.enum(ERROR_CODES).optional(),
  err: logErrorInfo.optional(),
  runId: z.string().optional(),
  sessionId: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  promptVersion: z.string().optional(),
  toolName: z.string().optional(),
  risk: z.string().optional(),
  exposure: z.string().optional(),
  steps: z.number().optional(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  pluginId: z.string().optional(),
  pluginVersion: z.string().optional(),
  contributionType: z.string().optional(),
  contributionId: z.string().optional(),
});

const rawSchemas: Record<IpcInvokeChannel, z.ZodType<unknown>> = {
  'project:create': z.strictObject({ parentDir: dirString, name: nameString, traceId }),
  'project:open': z.strictObject({ dir: dirString, traceId }),
  'project:list': z.strictObject({ traceId }),
  'project:register': z.strictObject({ dir: dirString, traceId }),
  'project:rename': z.strictObject({ dir: dirString, name: nameString, traceId }),
  'project:trash': z.strictObject({ dir: dirString, traceId }),
  'project:reveal': z.strictObject({ dir: dirString, traceId }),
  'project:list-trashed': z.strictObject({ traceId }),
  'project:restore-trashed': z.strictObject({ trashedId: trashedProjectId, traceId }),
  'script:list': z.strictObject({ dir: dirString, traceId }),
  'script:list-trashed': z.strictObject({ dir: dirString, traceId }),
  'script:restore-trashed': z.strictObject({
    dir: dirString,
    trashName: scriptTrashName,
    traceId,
  }),
  'script:create': z.strictObject({
    dir: dirString,
    fileName: scriptFileName,
    text: z.string(),
    traceId,
  }),
  'script:delete': z.strictObject({ dir: dirString, fileName: scriptFileName, traceId }),
  'script:rename': z.strictObject({
    dir: dirString,
    fileName: scriptFileName,
    newFileName: scriptFileName,
    text: z.string(),
    expectedStamp: stamp,
    traceId,
  }),
  'script:read': z.strictObject({ dir: dirString, fileName: scriptFileName, traceId }),
  'script:save': z.strictObject({
    dir: dirString,
    fileName: scriptFileName,
    scriptId: opaqueId,
    text: z.string(),
    expectedStamp: stamp.nullable(),
    allowOverwrite: z.boolean(),
    traceId,
  }),
  'script:backups': z.strictObject({ dir: dirString, scriptId: opaqueId, traceId }),
  'script:read-backup': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    backupFileName,
    traceId,
  }),
  'script:version-create': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    fileName: scriptFileName,
    label: z.string().nullable(),
    traceId,
  }),
  'script:version-delete': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    versionFileName,
    traceId,
  }),
  'log:append': z.strictObject({ records: z.array(logRecord).max(LOG_BATCH_MAX) }),
  'export:pdf': z.strictObject({
    html: z.string().min(1).max(30_000_000),
    suggestedFileName: z.string().min(1).max(255),
    traceId,
  }),
  'export:diagnostics': z.strictObject({ traceId }),
  'app:info': z.strictObject({}),
  'settings:get': z.strictObject({}),
  'settings:update': z.strictObject({
    patch: z.strictObject({
      remoteErrorReportingEnabled: z.boolean().optional(),
      debugLoggingEnabled: z.boolean().optional(),
    }),
    traceId,
  }),
  'dialog:choose-directory': z.strictObject({ title: z.string().min(1).max(100), traceId }),
  'draft:pick': z.strictObject({ traceId }),
  'storyboard:read': z.strictObject({ dir: dirString, scriptId: opaqueId, traceId }),
  'storyboard:save': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    text: z.string().max(8_000_000),
    expectedStamp: stamp.nullable(),
    allowOverwrite: z.boolean(),
    createBackup: z.boolean(),
    assets: z
      .array(
        z.strictObject({
          fileName: storyboardAssetFileName,
          base64: z.string().min(1).max(7_000_000),
        }),
      )
      .max(40),
    traceId,
  }),
  'storyboard:read-asset': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    assetFileName: storyboardAssetFileName,
    traceId,
  }),
  'storyboard:pick-import': z.strictObject({ traceId }),
  'storyboard:pick-image': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    shotId: opaqueId,
    traceId,
  }),
  'storyboard:export': z.strictObject({
    fileName: z.string().min(1).max(255),
    format: z.enum(['storyboard', 'csv', 'xlsx']),
    text: z.string().min(1).max(8_000_000),
    traceId,
  }),
  'storyboard:versions': z.strictObject({ dir: dirString, scriptId: opaqueId, traceId }),
  'storyboard:read-version': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    versionFileName: storyboardVersionFileName,
    traceId,
  }),
  'storyboard:version-create': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    label: z.string().nullable(),
    traceId,
  }),
  'storyboard:version-delete': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    versionFileName: storyboardVersionFileName,
    traceId,
  }),
  'storyboard:version-restore': z.strictObject({
    dir: dirString,
    scriptId: opaqueId,
    versionFileName: storyboardVersionFileName,
    traceId,
  }),
  'agent:config-get': z.strictObject({ traceId }),
  'agent:config-update': z.strictObject({
    patch: z.strictObject({
      enabled: z.boolean().optional(),
      baseUrl: z.string().max(2048).optional(),
      model: z.string().max(120).optional(),
      maxSteps: z.number().int().min(1).max(24).optional(),
      privacyAccepted: z.boolean().optional(),
      doubaoCliPath: z.string().max(1024).optional(),
    }),
    traceId,
  }),
  'agent:secret-set': z.strictObject({ apiKey: z.string().min(1).max(4096), traceId }),
  'agent:secret-clear': z.strictObject({ traceId }),
  'agent:test-connection': z.strictObject({ traceId }),
  'agent:doubao-cli-probe': z.strictObject({ traceId }),
  'agent:sessions-list': z.strictObject({ projectId: agentId, traceId }),
  'agent:session-get': z.strictObject({ projectId: agentId, sessionId: agentId, traceId }),
  'agent:session-create': z.strictObject({
    projectId: agentId,
    title: z.string().max(80).nullable(),
    traceId,
  }),
  'agent:session-delete': z.strictObject({ projectId: agentId, sessionId: agentId, traceId }),
  'agent:run-start': z.strictObject({
    projectId: agentId,
    dir: dirString,
    sessionId: agentId,
    userMessage: z.string().min(1).max(8000),
    activeContext: z
      .strictObject({
        view: z.enum(['script', 'storyboard']),
        scriptFileName: z.string().nullable(),
        scriptId: z.string().nullable(),
        scriptTitle: z.string().nullable(),
        sceneId: z.string().nullable(),
        sceneHeading: z.string().nullable(),
        storyboardTitle: z.string().nullable(),
        storyboardExists: z.boolean(),
        selectionText: z.string().nullable(),
      })
      .nullable(),
    engine: z.enum(['builtin', 'doubao-cli-readonly', 'doubao-cli-modify']).optional(),
    traceId,
  }),
  'agent:run-cancel': z.strictObject({ runId: agentId, traceId }),
  'agent:approval-respond': z.strictObject({
    runId: agentId,
    toolCallId: z.string().min(1).max(200),
    decision: z.enum(['approve', 'reject']),
    traceId,
  }),
  'clipboard:read-text': z.strictObject({ traceId }),
  'plugins:list': z.strictObject({ traceId }),
  'plugins:update-config': z.strictObject({
    patch: z.strictObject({ enabled: z.boolean() }),
    traceId,
  }),
  'plugins:pick-package': z.strictObject({ kind: pluginPackageKind, traceId }),
  'plugins:install': z.strictObject({
    installToken,
    confirmPermissions: z.boolean(),
    traceId,
  }),
  'plugins:set-enabled': z.strictObject({
    pluginId,
    enabled: z.boolean(),
    confirmPermissions: z.boolean(),
    traceId,
  }),
  'plugins:uninstall': z.strictObject({
    pluginId,
    deleteData: z.boolean(),
    traceId,
  }),
  'plugins:rollback': z.strictObject({ pluginId, traceId }),
  'plugins:run-report': z.strictObject({
    pluginId,
    reportId: pluginReportId,
    dir: dirString,
    scriptId: pluginScriptId,
    traceId,
  }),
};

/** 编译期覆盖全部 invoke 通道；Zod 可选字段的输出类型与 exactOptional 目标类型存在方差差异，这里统一收敛。 */
export const IPC_REQUEST_SCHEMAS = rawSchemas as {
  [K in IpcInvokeChannel]: z.ZodType<IpcRequestMap[K]>;
};

/** 单通道安全解析；失败时 `success` 为 false，issue 数量供日志记录（不记 payload 原文）。 */
export function parseIpcRequest<K extends IpcInvokeChannel>(
  channel: K,
  payload: unknown,
): z.ZodSafeParseResult<IpcRequestMap[K]> {
  return IPC_REQUEST_SCHEMAS[channel].safeParse(payload);
}

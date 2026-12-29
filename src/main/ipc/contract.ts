import { z } from 'zod';
import type { IpcInvokeChannel, IpcRequestMap } from '@shared/ipc';
import { ERROR_CODES } from '@shared/errors';
import { LOG_BATCH_MAX } from '@shared/constants';
import {
  isSafeBackupFileName,
  isSafeOpaqueId,
  isSafeScriptFileName,
  isSafeStoryboardAssetFileName,
} from '@shared/file-name';

/**
 * IPC 入参 Zod 契约：与 `@shared/ipc` 的请求类型同源，编译期覆盖全部 invoke 通道。
 * `strictObject` 拒绝未知字段；文件名 / ID / 备份名复用 shared 安全校验，两端规则一致。
 */

const traceId = z.string().min(1).max(100);
const dirString = z.string().min(1).max(4096);
const nameString = z.string().min(1).max(200);
const scriptFileName = z.string().refine(isSafeScriptFileName, { message: '文件名不合法' });
const opaqueId = z.string().refine(isSafeOpaqueId, { message: 'ID 不合法' });
const backupFileName = z.string().refine(isSafeBackupFileName, { message: '备份文件名不合法' });
const versionFileName = z.string().refine(isSafeBackupFileName, { message: '版本文件名不合法' });
const storyboardAssetFileName = z.string().refine(isSafeStoryboardAssetFileName, {
  message: '分镜图片文件名不合法',
});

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
});

const rawSchemas: Record<IpcInvokeChannel, z.ZodType<unknown>> = {
  'project:create': z.strictObject({ parentDir: dirString, name: nameString, traceId }),
  'project:open': z.strictObject({ dir: dirString, traceId }),
  'project:list': z.strictObject({ traceId }),
  'project:register': z.strictObject({ dir: dirString, traceId }),
  'project:rename': z.strictObject({ dir: dirString, name: nameString, traceId }),
  'project:trash': z.strictObject({ dir: dirString, traceId }),
  'project:reveal': z.strictObject({ dir: dirString, traceId }),
  'script:list': z.strictObject({ dir: dirString, traceId }),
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
  'clipboard:read-text': z.strictObject({ traceId }),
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

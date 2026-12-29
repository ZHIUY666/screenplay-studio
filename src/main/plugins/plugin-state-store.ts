import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { atomicWriteFile } from '../persistence/atomic-writer';
import { createPluginError } from '@application/plugins/plugin-errors';
import { PLUGIN_ID_PATTERN } from '@shared/plugins';

/**
 * 插件状态索引：`<userDataDir>/plugins-state.json`。
 * 缺失 / 损坏 / 未知高版本 schema 一律安全回退默认状态，不清空用户文件、不抛出崩溃；
 * 落盘走 tmp + rename 原子写，IO 失败映射 PLUGIN_IO_FAILED。
 */

export const PLUGIN_STATE_SCHEMA_VERSION = 1 as const;

const permissionSchema = z.enum(['project:read']);

const storedPluginSchema = z.strictObject({
  id: z.string().regex(PLUGIN_ID_PATTERN),
  version: z.string().min(1).max(40),
  enabled: z.boolean(),
  manifestSha256: z.string().min(1).max(128),
  installedAtMs: z.number().int().nonnegative(),
  updatedAtMs: z.number().int().nonnegative(),
  previousVersion: z.string().nullable(),
  previousManifestSha256: z.string().nullable(),
  pendingPermissions: z.array(permissionSchema).default([]),
  errorCode: z.string().nullable(),
});

const stateFileSchema = z.strictObject({
  schemaVersion: z.literal(PLUGIN_STATE_SCHEMA_VERSION),
  enabled: z.boolean(),
  builtinDisabled: z.array(z.string().min(1).max(64)).default([]),
  plugins: z.array(storedPluginSchema).default([]),
});

export type StoredLocalPlugin = z.infer<typeof storedPluginSchema>;
export type PluginStateFile = z.infer<typeof stateFileSchema>;

export const DEFAULT_PLUGIN_STATE: PluginStateFile = {
  schemaVersion: PLUGIN_STATE_SCHEMA_VERSION,
  enabled: true,
  builtinDisabled: [],
  plugins: [],
};

/** 纯函数：把未知输入迁移/归一化为合法状态；不合法或版本不支持时回退默认。 */
export function migratePluginState(raw: unknown): PluginStateFile {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_PLUGIN_STATE };
  const candidate = raw as Record<string, unknown>;
  if (candidate.schemaVersion !== PLUGIN_STATE_SCHEMA_VERSION) {
    // 未知更高版本：不强行解析，安全回退默认，避免半写状态污染后续安装。
    return { ...DEFAULT_PLUGIN_STATE };
  }
  const parsed = stateFileSchema.safeParse(candidate);
  if (!parsed.success) return { ...DEFAULT_PLUGIN_STATE };
  return parsed.data;
}

/** 纯函数：解析状态文件文本；JSON 损坏 / 结构不合法时回退默认状态。 */
export function parsePluginState(text: string): PluginStateFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { ...DEFAULT_PLUGIN_STATE };
  }
  return migratePluginState(parsed);
}

/** 读取状态文件；文件缺失或内容损坏时返回默认状态（不抛异常）。 */
export async function readPluginState(filePath: string): Promise<PluginStateFile> {
  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch {
    return { ...DEFAULT_PLUGIN_STATE };
  }
  return parsePluginState(text);
}

/** 原子写状态文件；IO 失败映射 PLUGIN_IO_FAILED（不携带原始系统消息给 UI）。 */
export async function writePluginState(filePath: string, state: PluginStateFile): Promise<void> {
  const body = `${JSON.stringify(state, null, 2)}\n`;
  try {
    await atomicWriteFile(filePath, body);
  } catch {
    throw createPluginError('PLUGIN_IO_FAILED', '插件状态写入失败，请检查用户数据目录权限与磁盘空间后重试。', 'plugin-state');
  }
}

/** 供测试/内存兜底：同步读默认状态的快捷副本。 */
export function defaultPluginState(): PluginStateFile {
  return { ...DEFAULT_PLUGIN_STATE, builtinDisabled: [], plugins: [] };
}

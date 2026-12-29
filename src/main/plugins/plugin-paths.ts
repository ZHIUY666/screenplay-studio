import { join } from 'node:path';

/**
 * 插件用户数据布局（冻结契约，不得写入项目目录）：
 * - 安装副本：`<userDataDir>/plugins/<id>/<version>/`（plugin.json 在包根）
 * - 状态索引：`<userDataDirDir>/plugins-state.json`
 * - 插件私有数据：`<userDataDir>/plugin-data/<id>/`
 * - 暂存区：`<userDataDir>/plugins/.staging/<token>/`
 */

export const PLUGINS_DIR_NAME = 'plugins';
export const PLUGIN_DATA_DIR_NAME = 'plugin-data';
export const STATE_FILE_NAME = 'plugins-state.json';
export const STAGING_DIR_NAME = '.staging';

export function pluginsRoot(userDataDir: string): string {
  return join(userDataDir, PLUGINS_DIR_NAME);
}

export function stateFilePath(userDataDir: string): string {
  return join(userDataDir, STATE_FILE_NAME);
}

export function pluginDataDir(userDataDir: string, pluginId: string): string {
  return join(userDataDir, PLUGIN_DATA_DIR_NAME, pluginId);
}

export function stagingRoot(userDataDir: string): string {
  return join(pluginsRoot(userDataDir), STAGING_DIR_NAME);
}

export function stagingDir(userDataDir: string, token: string): string {
  return join(stagingRoot(userDataDir), token);
}

export function pluginVersionsDir(userDataDir: string, pluginId: string): string {
  return join(pluginsRoot(userDataDir), pluginId);
}

export function installDir(userDataDir: string, pluginId: string, version: string): string {
  return join(pluginVersionsDir(userDataDir, pluginId), version);
}

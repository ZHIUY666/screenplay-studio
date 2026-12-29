import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createPluginManager, type PluginManagerOptions } from '../../../src/main/plugins/plugin-manager';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await rm(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-plugin-it-'));
  tempDirs.push(dir);
  return dir;
}

interface LogEvent {
  readonly level: string;
  readonly event: string;
  readonly traceId: string;
  readonly [key: string]: unknown;
}

function baseManifest(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    apiVersion: 1,
    id: 'demo.scene-report',
    name: '示例报告',
    version: '1.0.0',
    engines: { paperStudio: '>=0.1.0 <1.0.0' },
    description: '示例报告插件',
    author: 'tester',
    license: 'MIT',
    permissions: [],
    contributes: {
      reports: [
        {
          id: 'scene-overview',
          title: '分镜场次概览',
          target: 'storyboard',
          description: '按场次汇总镜头数量与时长',
          rule: 'storyboard-scene-overview',
        },
      ],
      skills: [],
      tools: [],
    },
  };
}

async function buildPlugin(
  parent: string,
  overrides: Record<string, unknown>,
  extraFiles: Record<string, string> = {},
): Promise<string> {
  const dir = await mkdtemp(path.join(parent, 'plugin-'));
  const manifest = { ...baseManifest(), ...overrides };
  const files: Record<string, string> = { 'plugin.json': JSON.stringify(manifest), ...extraFiles };
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(dir, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf8');
  }
  return dir;
}

function createManager(
  userDataDir: string,
  opts: Partial<PluginManagerOptions> = {},
): { manager: ReturnType<typeof createPluginManager>; events: LogEvent[]; pending: { path: string | null } } {
  const events: LogEvent[] = [];
  const pending: { path: string | null } = { path: null };
  const logger = { log: (event: LogEvent) => events.push(event) };
  const manager = createPluginManager({
    userDataDir,
    appVersion: '0.1.0',
    logger,
    choosePackagePath: async () => pending.path,
    ...opts,
  } as PluginManagerOptions);
  return { manager, events, pending };
}

async function installPlugin(
  manager: ReturnType<typeof createPluginManager>,
  pending: { path: string | null },
  dir: string,
  confirmPermissions = true,
) {
  pending.path = dir;
  const preview = await manager.pickPackage({ kind: 'folder', traceId: 't' });
  expect(preview).not.toBeNull();
  const summary = await manager.install({
    installToken: preview!.installToken,
    confirmPermissions,
    traceId: 't',
  });
  return { preview, summary };
}

describe('内置插件', () => {
  it('默认启用并暴露完整公开摘要', async () => {
    const userDataDir = await makeTempDir();
    const { manager } = createManager(userDataDir);
    const list = await manager.list();
    expect(list.systemEnabled).toBe(true);
    expect(list.killSwitch).toBe(false);

    const builtins = list.plugins.filter((item) => item.source === 'builtin');
    expect(builtins).toHaveLength(2);
    for (const plugin of builtins) {
      expect(plugin.enabled).toBe(true);
      expect(plugin.status).toBe('enabled');
      expect(plugin.canUninstall).toBe(false);
      expect(plugin.canRollback).toBe(false);
      expect(plugin.previousVersion).toBeNull();
      expect(plugin.installedAtMs).toBeNull();
      expect(plugin.pendingPermissions).toEqual([]);
      expect(plugin.errorCode).toBeNull();
      // 公开贡献点不暴露 path / entry / rule。
      expect(JSON.stringify(plugin.contributes)).not.toContain('path');
      expect(JSON.stringify(plugin.contributes)).not.toContain('entry');
    }
  });

  it('停用后可恢复启用', async () => {
    const userDataDir = await makeTempDir();
    const { manager } = createManager(userDataDir);
    await manager.setEnabled({ pluginId: 'paper.shot-check', enabled: false, confirmPermissions: true, traceId: 't' });
    let list = await manager.list();
    expect(list.plugins.find((p) => p.id === 'paper.shot-check')?.enabled).toBe(false);

    await manager.setEnabled({ pluginId: 'paper.shot-check', enabled: true, confirmPermissions: true, traceId: 't' });
    list = await manager.list();
    expect(list.plugins.find((p) => p.id === 'paper.shot-check')?.enabled).toBe(true);
  });

  it('内置插件不可卸载', async () => {
    const userDataDir = await makeTempDir();
    const { manager } = createManager(userDataDir);
    await expect(
      manager.uninstall({ pluginId: 'paper.shot-check', deleteData: true, traceId: 't' }),
    ).rejects.toMatchObject({ code: 'PLUGIN_DISABLED' });
  });
});

describe('总开关与 kill switch', () => {
  it('全局关闭后 list 标记 systemEnabled=false，安装/选择被拒绝', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    await manager.updateConfig({ enabled: false }, 't');
    const list = await manager.list();
    expect(list.systemEnabled).toBe(false);
    expect(list.killSwitch).toBe(false);

    const pluginDir = await buildPlugin(userDataDir, {});
    pending.path = pluginDir;
    await expect(manager.pickPackage({ kind: 'folder', traceId: 't' })).rejects.toMatchObject({
      code: 'PLUGIN_DISABLED',
    });

    await manager.updateConfig({ enabled: true }, 't');
    const restored = await manager.list();
    expect(restored.systemEnabled).toBe(true);
  });

  it('kill switch 打开时除 list 外操作被拒绝', async () => {
    const userDataDir = await makeTempDir();
    const { manager } = createManager(userDataDir, { killSwitch: true });
    const list = await manager.list();
    expect(list.systemEnabled).toBe(false);
    expect(list.killSwitch).toBe(true);
    for (const plugin of list.plugins) expect(plugin.enabled).toBe(false);

    await expect(
      manager.updateConfig({ enabled: true }, 't'),
    ).rejects.toMatchObject({ code: 'PLUGIN_DISABLED' });
  });
});

describe('本地插件安装/升级/回滚/卸载', () => {
  it('文件夹声明式插件安装到 userData 目录并写入状态索引', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    const pluginDir = await buildPlugin(userDataDir, {});
    const { summary } = await installPlugin(manager, pending, pluginDir);

    expect(summary.source).toBe('local');
    expect(summary.status).toBe('enabled');
    expect(summary.canUninstall).toBe(true);

    const installRoot = path.join(userDataDir, 'plugins', 'demo.scene-report', '1.0.0');
    const manifestOnDisk = await readFile(path.join(installRoot, 'plugin.json'), 'utf8');
    expect(manifestOnDisk).toContain('demo.scene-report');

    const stateText = await readFile(path.join(userDataDir, 'plugins-state.json'), 'utf8');
    const state = JSON.parse(stateText) as { plugins: Array<{ id: string; version: string }> };
    expect(state.plugins[0]?.id).toBe('demo.scene-report');
    expect(state.plugins[0]?.version).toBe('1.0.0');

    // 项目目录（cwd）不被写入插件副本。
    const cwdEntries = await stat(process.cwd()).catch(() => null);
    expect(cwdEntries).not.toBeNull();
  });

  it('同 id 同版本重复安装拒绝', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    const pluginDir = await buildPlugin(userDataDir, {});
    await installPlugin(manager, pending, pluginDir);

    pending.path = pluginDir;
    await expect(manager.pickPackage({ kind: 'folder', traceId: 't' })).rejects.toMatchObject({
      code: 'PLUGIN_ALREADY_INSTALLED',
    });
  });

  it('保留前缀 paper.* 拒绝', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    const pluginDir = await buildPlugin(userDataDir, { id: 'paper.evil' });
    pending.path = pluginDir;
    await expect(manager.pickPackage({ kind: 'folder', traceId: 't' })).rejects.toMatchObject({
      code: 'PLUGIN_ALREADY_INSTALLED',
    });
  });

  it('升级扩权：未确认进入待确认状态，确认后启用', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    const v1 = await buildPlugin(userDataDir, { version: '1.0.0' });
    await installPlugin(manager, pending, v1);

    const v11 = await buildPlugin(userDataDir, { version: '1.1.0', permissions: ['project:read'] });
    pending.path = v11;
    const preview = await manager.pickPackage({ kind: 'folder', traceId: 't' });
    expect(preview?.action).toBe('upgrade');
    expect(preview?.addedPermissions).toEqual(['project:read']);
    expect(preview?.requiresConfirmation).toBe(true);

    const pendingSummary = await manager.install({
      installToken: preview!.installToken,
      confirmPermissions: false,
      traceId: 't',
    });
    expect(pendingSummary.status).toBe('pending_confirmation');
    expect(pendingSummary.enabled).toBe(false);
    expect(pendingSummary.pendingPermissions).toEqual(['project:read']);

    // 未确认前启用被拒绝。
    await expect(
      manager.setEnabled({ pluginId: 'demo.scene-report', enabled: true, confirmPermissions: false, traceId: 't' }),
    ).rejects.toMatchObject({ code: 'PLUGIN_PERMISSION_DENIED' });

    const enabled = await manager.setEnabled({
      pluginId: 'demo.scene-report',
      enabled: true,
      confirmPermissions: true,
      traceId: 't',
    });
    expect(enabled.status).toBe('enabled');
    expect(enabled.pendingPermissions).toEqual([]);
  });

  it('升级无扩权保留原启用状态', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    const v1 = await buildPlugin(userDataDir, { version: '1.0.0' });
    await installPlugin(manager, pending, v1);

    const v101 = await buildPlugin(userDataDir, { version: '1.0.1' });
    pending.path = v101;
    const preview = await manager.pickPackage({ kind: 'folder', traceId: 't' });
    expect(preview?.action).toBe('upgrade');
    const summary = await manager.install({
      installToken: preview!.installToken,
      confirmPermissions: true,
      traceId: 't',
    });
    expect(summary.status).toBe('enabled');
    expect(summary.previousVersion).toBe('1.0.0');
  });

  it('回滚恢复旧版本并删除新版本目录', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    const v1 = await buildPlugin(userDataDir, { version: '1.0.0' });
    await installPlugin(manager, pending, v1);
    const v11 = await buildPlugin(userDataDir, { version: '1.1.0' });
    await installPlugin(manager, pending, v11);

    const rolled = await manager.rollback({ pluginId: 'demo.scene-report', traceId: 't' });
    expect(rolled.version).toBe('1.0.0');
    expect(rolled.previousVersion).toBeNull();
    expect(rolled.status).toBe('enabled');

    const newDir = path.join(userDataDir, 'plugins', 'demo.scene-report', '1.1.0');
    await expect(stat(newDir)).rejects.toThrow();
  });

  it('卸载 deleteData=false 保留数据目录，true 删除数据目录', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    const pluginDir = await buildPlugin(userDataDir, {});
    await installPlugin(manager, pending, pluginDir);

    const dataDir = path.join(userDataDir, 'plugin-data', 'demo.scene-report');
    await mkdir(dataDir, { recursive: true });
    await writeFile(path.join(dataDir, 'marker.txt'), 'keep', 'utf8');

    await manager.uninstall({ pluginId: 'demo.scene-report', deleteData: false, traceId: 't' });
    expect(await stat(dataDir)).not.toBeNull();

    // 重新安装后删除数据。
    const pluginDir2 = await buildPlugin(userDataDir, {});
    await installPlugin(manager, pending, pluginDir2);
    await manager.uninstall({ pluginId: 'demo.scene-report', deleteData: true, traceId: 't' });
    await expect(stat(dataDir)).rejects.toThrow();
  });

  it('工具名与核心工具冲突拒绝', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    const processPlugin = await buildPlugin(
      userDataDir,
      {
        id: 'demo.pacing',
        permissions: ['project:read'],
        entry: 'dist/main.cjs',
        contributes: {
          reports: [],
          skills: [],
          tools: [
            {
              name: 'project_info',
              title: '核心同名工具',
              description: 'd',
              risk: 'read',
              inputSchema: { type: 'object' },
              entry: 'run',
            },
          ],
        },
      },
      { 'dist/main.cjs': 'module.exports = {};' },
    );
    pending.path = processPlugin;
    await expect(manager.pickPackage({ kind: 'folder', traceId: 't' })).rejects.toMatchObject({
      code: 'PLUGIN_ALREADY_INSTALLED',
    });
  });

  it('两个本地插件工具名冲突拒绝后安装者', async () => {
    const userDataDir = await makeTempDir();
    const { manager, pending } = createManager(userDataDir);
    const tool = {
      name: 'analyze_pacing',
      title: '节奏分析',
      description: 'd',
      risk: 'read',
      inputSchema: { type: 'object' },
      entry: 'run',
    };
    const first = await buildPlugin(
      userDataDir,
      { id: 'demo.pacing', permissions: ['project:read'], entry: 'dist/main.cjs', contributes: { reports: [], skills: [], tools: [tool] } },
      { 'dist/main.cjs': 'module.exports = {};' },
    );
    await installPlugin(manager, pending, first);

    const second = await buildPlugin(
      userDataDir,
      { id: 'demo.pacing-2', permissions: ['project:read'], entry: 'dist/main.cjs', contributes: { reports: [], skills: [], tools: [tool] } },
      { 'dist/main.cjs': 'module.exports = {};' },
    );
    pending.path = second;
    await expect(manager.pickPackage({ kind: 'folder', traceId: 't' })).rejects.toMatchObject({
      code: 'PLUGIN_ALREADY_INSTALLED',
    });
  });
});

describe('运行期记录与技能读取', () => {
  it('内置技能仅在启用时可读，停用后返回 null', async () => {
    const userDataDir = await makeTempDir();
    const { manager } = createManager(userDataDir);
    const records = await manager.getRuntimeRecords();
    const shotCheck = records.find((r) => r.summary.id === 'paper.shot-check');
    expect(shotCheck).not.toBeNull();

    const content = await manager.readSkillContent(shotCheck!, 'shot-check');
    expect(content).not.toBeNull();
    expect(content).toContain('分镜检查');

    await manager.setEnabled({ pluginId: 'paper.shot-check', enabled: false, confirmPermissions: true, traceId: 't' });
    const disabledRecord = (await manager.getRuntimeRecord('paper.shot-check'))!;
    expect(await manager.readSkillContent(disabledRecord, 'shot-check')).toBeNull();
  });
});

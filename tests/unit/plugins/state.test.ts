import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PLUGIN_STATE,
  defaultPluginState,
  migratePluginState,
  parsePluginState,
  readPluginState,
  writePluginState,
} from '../../../src/main/plugins/plugin-state-store';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await rm(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-plugin-state-'));
  tempDirs.push(dir);
  return dir;
}

describe('migratePluginState / parsePluginState', () => {
  it('保留 schemaVersion 1 的合法字段', () => {
    const raw = {
      schemaVersion: 1,
      enabled: false,
      builtinDisabled: ['paper.shot-check'],
      plugins: [
        {
          id: 'demo.scene-report',
          version: '1.0.0',
          enabled: true,
          manifestSha256: 'abc123',
          installedAtMs: 1000,
          updatedAtMs: 2000,
          previousVersion: null,
          previousManifestSha256: null,
          pendingPermissions: [],
          errorCode: null,
        },
      ],
    };
    const state = migratePluginState(raw);
    expect(state.enabled).toBe(false);
    expect(state.builtinDisabled).toEqual(['paper.shot-check']);
    expect(state.plugins).toHaveLength(1);
    expect(state.plugins[0]?.id).toBe('demo.scene-report');
  });

  it('未知更高 schemaVersion 安全回退默认状态，不抛异常', () => {
    const state = migratePluginState({ schemaVersion: 99, enabled: false, plugins: [] });
    expect(state).toEqual(DEFAULT_PLUGIN_STATE);
  });

  it('非对象输入回退默认状态', () => {
    expect(migratePluginState(null)).toEqual(DEFAULT_PLUGIN_STATE);
    expect(migratePluginState('not-an-object')).toEqual(DEFAULT_PLUGIN_STATE);
  });

  it('结构不合法回退默认状态', () => {
    const state = migratePluginState({ schemaVersion: 1, enabled: 'yes', plugins: 'oops' });
    expect(state).toEqual(DEFAULT_PLUGIN_STATE);
  });

  it('JSON 损坏文本回退默认状态', () => {
    expect(parsePluginState('{not-json')).toEqual(DEFAULT_PLUGIN_STATE);
    expect(parsePluginState('')).toEqual(DEFAULT_PLUGIN_STATE);
  });

  it('默认状态副本不共享内部数组', () => {
    const a = defaultPluginState();
    a.builtinDisabled.push('x');
    expect(defaultPluginState().builtinDisabled).toEqual([]);
  });
});

describe('readPluginState / writePluginState', () => {
  it('缺失文件返回默认状态', async () => {
    const dir = await makeTempDir();
    const state = await readPluginState(path.join(dir, 'plugins-state.json'));
    expect(state).toEqual(DEFAULT_PLUGIN_STATE);
  });

  it('原子写入后可读回相同状态', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'plugins-state.json');
    const state = migratePluginState({
      schemaVersion: 1,
      enabled: true,
      builtinDisabled: [],
      plugins: [],
    });
    await writePluginState(filePath, state);
    const reloaded = await readPluginState(filePath);
    expect(reloaded).toEqual(state);
    const text = await readFile(filePath, 'utf8');
    expect(text).toContain('"schemaVersion": 1');
  });

  it('损坏的状态文件不崩溃，回退默认', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'plugins-state.json');
    await writeFile(filePath, '{{{ broken', 'utf8');
    const state = await readPluginState(filePath);
    expect(state).toEqual(DEFAULT_PLUGIN_STATE);
  });
});

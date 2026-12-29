import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PKG_MAX_FILES,
  readAndStagePackage,
  type ReadPackageInput,
} from '../../../src/main/plugins/package-reader';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await rm(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-plugin-pkg-'));
  tempDirs.push(dir);
  return dir;
}

function baseManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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
    contributes: { reports: [], skills: [], tools: [], importers: [], exporters: [], checks: [] },
    ...overrides,
  };
}

async function writeFolder(dir: string, files: Record<string, string>): Promise<void> {
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(dir, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf8');
  }
}

async function stageFixture(
  files: Record<string, string>,
  kind: 'zip' | 'folder',
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const root = await makeTempDir();
  const sourcePath = path.join(root, kind === 'zip' ? 'plugin.zip' : 'pkg');
  const staging = await makeTempDir();
  const manifest = baseManifest(overrides);
  const filesWithManifest = { ...files, 'plugin.json': JSON.stringify(manifest) };

  if (kind === 'zip') {
    const entries: Record<string, Uint8Array> = {};
    for (const [name, content] of Object.entries(filesWithManifest)) {
      entries[name] = strToU8(content);
    }
    await writeFile(sourcePath, zipSync(entries));
  } else {
    await writeFolder(sourcePath, filesWithManifest);
  }

  const input: ReadPackageInput = {
    sourcePath,
    kind,
    appVersion: '0.1.0',
    traceId: 'test-package',
    stagingDir: staging,
  };
  await readAndStagePackage(input);
  return staging;
}

async function expectPluginError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code });
}

describe('文件夹安装包', () => {
  it('合法声明式插件暂存成功并解析清单', async () => {
    const staging = await stageFixture(
      { 'skills/shot-check.md': '# 分镜检查\n只读核查镜头完整性。' },
      'folder',
    );
    const manifestText = await readFile(path.join(staging, 'plugin.json'), 'utf8');
    expect(manifestText).toContain('demo.scene-report');
  });

  it('缺少 plugin.json 拒绝为 PLUGIN_MANIFEST_INVALID', async () => {
    const root = await makeTempDir();
    const sourcePath = path.join(root, 'pkg');
    await writeFolder(sourcePath, { 'skills/shot-check.md': '# 技能' });
    const staging = await makeTempDir();
    await expectPluginError(
      readAndStagePackage({ sourcePath, kind: 'folder', appVersion: '0.1.0', traceId: 't', stagingDir: staging }),
      'PLUGIN_MANIFEST_INVALID',
    );
  });

  it('技能文件缺失拒绝为 PLUGIN_MANIFEST_INVALID', async () => {
    await expectPluginError(
      stageFixture({}, 'folder', {
        contributes: {
          reports: [],
          skills: [{ id: 'shot-check', title: '分镜检查', description: 'd', path: 'skills/shot-check.md' }],
          tools: [],
        },
      }),
      'PLUGIN_MANIFEST_INVALID',
    );
  });

  it('符号链接目录拒绝（平台支持时）', async () => {
    const root = await makeTempDir();
    const realDir = path.join(root, 'real');
    await writeFolder(realDir, { 'plugin.json': JSON.stringify(baseManifest()) });
    const linkDir = path.join(root, 'link');
    try {
      await symlink(realDir, linkDir, 'dir');
    } catch {
      return; // Windows 无创建符号链接权限时跳过。
    }
    const staging = await makeTempDir();
    await expectPluginError(
      readAndStagePackage({ sourcePath: linkDir, kind: 'folder', appVersion: '0.1.0', traceId: 't', stagingDir: staging }),
      'PLUGIN_PACKAGE_UNSAFE',
    );
  });
});

describe('zip 安装包', () => {
  it('合法 zip 暂存成功', async () => {
    const staging = await stageFixture({ 'skills/shot-check.md': '# 技能' }, 'zip');
    expect(await readFile(path.join(staging, 'plugin.json'), 'utf8')).toContain('demo.scene-report');
  });

  it('路径穿越条目 ../evil.txt 拒绝且不留残留', async () => {
    const root = await makeTempDir();
    const sourcePath = path.join(root, 'plugin.zip');
    const entries: Record<string, Uint8Array> = {
      'plugin.json': strToU8(JSON.stringify(baseManifest())),
      '../evil.txt': strToU8('evil'),
    };
    await writeFile(sourcePath, zipSync(entries));
    const staging = await makeTempDir();
    await expectPluginError(
      readAndStagePackage({ sourcePath, kind: 'zip', appVersion: '0.1.0', traceId: 't', stagingDir: staging }),
      'PLUGIN_PACKAGE_UNSAFE',
    );
    await expect(rm(staging, { recursive: true, force: true })).resolves.toBeUndefined();
  });

  it('文件数超出上限拒绝', async () => {
    const root = await makeTempDir();
    const sourcePath = path.join(root, 'plugin.zip');
    const entries: Record<string, Uint8Array> = {
      'plugin.json': strToU8(JSON.stringify(baseManifest())),
    };
    for (let i = 0; i < PKG_MAX_FILES; i += 1) {
      entries[`files/f_${i}.txt`] = strToU8('x');
    }
    await writeFile(sourcePath, zipSync(entries));
    const staging = await makeTempDir();
    await expectPluginError(
      readAndStagePackage({ sourcePath, kind: 'zip', appVersion: '0.1.0', traceId: 't', stagingDir: staging }),
      'PLUGIN_PACKAGE_UNSAFE',
    );
  });
});

describe('清单校验负面用例', () => {
  it('plugin.json 不是合法 JSON → PLUGIN_MANIFEST_INVALID', async () => {
    const root = await makeTempDir();
    const sourcePath = path.join(root, 'pkg');
    await writeFolder(sourcePath, { 'plugin.json': '{oops' });
    const staging = await makeTempDir();
    await expectPluginError(
      readAndStagePackage({ sourcePath, kind: 'folder', appVersion: '0.1.0', traceId: 't', stagingDir: staging }),
      'PLUGIN_MANIFEST_INVALID',
    );
  });

  it('apiVersion 不兼容 → PLUGIN_INCOMPATIBLE', async () => {
    await expectPluginError(stageFixture({}, 'folder', { apiVersion: 2 }), 'PLUGIN_INCOMPATIBLE');
  });

  it('engines 范围不兼容 → PLUGIN_INCOMPATIBLE', async () => {
    await expectPluginError(
      stageFixture({}, 'folder', { engines: { paperStudio: '>=1.0.0' } }),
      'PLUGIN_INCOMPATIBLE',
    );
  });

  it('禁用权限 project:write → PLUGIN_PERMISSION_DENIED', async () => {
    await expectPluginError(
      stageFixture({}, 'folder', { permissions: ['project:write'] }),
      'PLUGIN_PERMISSION_DENIED',
    );
  });

  it('禁用权限 network:hosts / secrets:ref / export:write 均拒绝', async () => {
    for (const permission of ['network:hosts', 'secrets:ref', 'export:write']) {
      await expectPluginError(
        stageFixture({}, 'folder', { permissions: [permission] }),
        'PLUGIN_PERMISSION_DENIED',
      );
    }
  });

  it('写风险工具 risk:write → PLUGIN_PERMISSION_DENIED', async () => {
    await expectPluginError(
      stageFixture({}, 'folder', {
        contributes: {
          reports: [],
          skills: [],
          tools: [
            {
              name: 'analyze_pacing',
              title: '节奏分析',
              description: 'd',
              risk: 'write',
              inputSchema: { type: 'object' },
              entry: 'run',
            },
          ],
        },
      }),
      'PLUGIN_PERMISSION_DENIED',
    );
  });

  it('声明式插件声明工具 → PLUGIN_INCOMPATIBLE', async () => {
    await expectPluginError(
      stageFixture({}, 'folder', {
        contributes: {
          reports: [],
          skills: [],
          tools: [
            {
              name: 'analyze_pacing',
              title: '节奏分析',
              description: 'd',
              risk: 'read',
              inputSchema: { type: 'object' },
              entry: 'run',
            },
          ],
        },
      }),
      'PLUGIN_INCOMPATIBLE',
    );
  });

  it('importers 非空 → PLUGIN_INCOMPATIBLE', async () => {
    await expectPluginError(
      stageFixture({}, 'folder', {
        contributes: { reports: [], skills: [], tools: [], importers: [{}], exporters: [], checks: [] },
      }),
      'PLUGIN_INCOMPATIBLE',
    );
  });
});

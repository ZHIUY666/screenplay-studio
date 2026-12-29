import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validatePluginManifest, type PluginManifest } from '@core/plugins/manifest';
import type {
  PluginManagerPort,
  PluginRuntimeRecord,
} from '@application/plugins/plugin-contracts';
import type { PluginSummary } from '@shared/plugins';
import { RecordingLogger } from '../fixtures/application-fakes';
import { FileSystemProjectWorkspace } from '../../src/main/project-workspace/fs-project-workspace';
import { createPluginProcessHost } from '../../src/main/plugins/process-host';
import { createPluginReportService } from '../../src/main/plugins/report-service';
import { createPluginToolAdapter } from '../../src/main/plugins/plugin-tool-adapter';
import { buildPluginSnapshot } from '../../src/main/plugins/plugin-snapshot';
import { cleanup, makeTempDir } from './helpers';

const EXAMPLES_DIR = path.resolve(__dirname, '../../examples/plugins');
const PROCESS_PLUGIN_DIR = path.join(EXAMPLES_DIR, 'process-pacing');
const DECLARATIVE_PLUGIN_DIR = path.join(EXAMPLES_DIR, 'declarative-scene-report');

const SCRIPT = `%screenplay 1
%id sp_demo
%title 测试剧本

@scene{id=s_a, number=1} 内景 房间 夜

@action{id=a1} 他看向窗外
`;

const STORYBOARD = {
  format: 'storyboard',
  version: 1,
  id: 'sb_test1',
  scriptId: 'sp_demo',
  scriptTitle: '测试剧本',
  title: '测试分镜',
  updatedAtMs: 1_700_000_000_000,
  shots: [
    {
      id: 'sh_1',
      sceneRef: 's_a',
      sceneTitle: '内景 房间 夜',
      sceneOrdinal: 1,
      shotNo: '1',
      title: '开场',
      shotSize: 'medium',
      cameraMove: 'static',
      durationSec: 3,
      description: '他看向窗外',
      dialogue: '',
      note: '',
      image: null,
    },
    {
      id: 'sh_2',
      sceneRef: 's_a',
      sceneTitle: '内景 房间 夜',
      sceneOrdinal: 1,
      shotNo: '2',
      title: '特写',
      shotSize: 'closeUp',
      cameraMove: 'push',
      durationSec: 2,
      description: '桌面特写',
      dialogue: '',
      note: '',
      image: null,
    },
  ],
};

const tempDirs: string[] = [];
const hosts: ReturnType<typeof createPluginProcessHost>[] = [];

async function expectPidDead(pid: number): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`进程 ${pid} 未在预期时间内退出`);
}

afterEach(async () => {
  for (const host of hosts) await host.disposeAll();
  hosts.length = 0;
  // Windows 上被终止 / 自行退出的子进程释放 cwd 句柄略有延迟，重试后再清理临时目录。
  await new Promise((resolve) => setTimeout(resolve, 300));
  for (const dir of tempDirs) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        await cleanup(dir);
        break;
      } catch (error) {
        if (attempt === 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  }
  tempDirs.length = 0;
});

async function makeProjectDir(): Promise<string> {
  const dir = await makeTempDir();
  tempDirs.push(dir);
  await mkdir(path.join(dir, 'scripts'), { recursive: true });
  await mkdir(path.join(dir, 'storyboards'), { recursive: true });
  await writeFile(
    path.join(dir, 'project.json'),
    JSON.stringify({ schemaVersion: 1, id: 'prj_test', name: '测试项目', preset: 'us-feature' }),
    'utf8',
  );
  await writeFile(path.join(dir, 'scripts', 'demo.screenplay'), SCRIPT, 'utf8');
  await writeFile(
    path.join(dir, 'storyboards', 'sp_demo.storyboard'),
    JSON.stringify(STORYBOARD),
    'utf8',
  );
  return dir;
}

async function loadManifest(dir: string): Promise<PluginManifest> {
  const raw = JSON.parse(await readFile(path.join(dir, 'plugin.json'), 'utf8')) as unknown;
  const validation = validatePluginManifest(raw, { appVersion: '0.1.0' });
  if (!validation.ok) throw new Error(validation.message);
  return validation.manifest;
}

function makeSummary(manifest: PluginManifest, overrides: Partial<PluginSummary> = {}): PluginSummary {
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    apiVersion: 1,
    description: manifest.description,
    author: manifest.author,
    license: manifest.license,
    source: 'local',
    tier: manifest.kind,
    builtin: false,
    enabled: true,
    canDisable: true,
    canUninstall: true,
    canRollback: false,
    previousVersion: null,
    status: 'enabled',
    errorCode: null,
    permissions: manifest.permissions,
    pendingPermissions: [],
    contributes: { reports: [], skills: [], tools: [] },
    installedAtMs: 0,
    updatedAtMs: 0,
    ...overrides,
  };
}

function makeRecord(
  manifest: PluginManifest,
  installDir: string,
  overrides: Partial<PluginSummary> = {},
): PluginRuntimeRecord {
  return {
    summary: makeSummary(manifest, overrides),
    manifest,
    installDir,
    dataDir: path.join(os.tmpdir(), 'plugin-data', manifest.id),
  };
}

function makeFakeManager(records: PluginRuntimeRecord[]): PluginManagerPort & { failures: Map<string, number> } {
  const failures = new Map<string, number>();
  return {
    failures,
    async list() {
      return { systemEnabled: true, killSwitch: false, plugins: records.map((r) => r.summary) };
    },
    async getRuntimeRecord(pluginId: string) {
      return records.find((r) => r.summary.id === pluginId) ?? null;
    },
    async getRuntimeRecords() {
      return records;
    },
    async reportRuntimeSuccess(pluginId: string) {
      failures.set(pluginId, 0);
    },
    async reportRuntimeFailure(pluginId: string) {
      failures.set(pluginId, (failures.get(pluginId) ?? 0) + 1);
    },
    async updateConfig() {
      return { systemEnabled: true, killSwitch: false, plugins: records.map((r) => r.summary) };
    },
    async pickPackage() {
      return null;
    },
    async install() {
      return records[0]!.summary;
    },
    async setEnabled() {
      return records[0]!.summary;
    },
    async uninstall() {},
    async rollback() {
      return records[0]!.summary;
    },
    async readSkillContent(record, skillId) {
      const skill = record.manifest.contributes.skills.find((item) => item.id === skillId);
      if (skill === undefined) return null;
      try {
        return await readFile(path.join(record.installDir, skill.path), 'utf8');
      } catch {
        return null;
      }
    },
  };
}

function makeHost(options: Parameters<typeof createPluginProcessHost>[0] = {}) {
  const host = createPluginProcessHost(options);
  hosts.push(host);
  return host;
}

async function makePluginScript(scriptBody: string, entry = 'main.cjs'): Promise<string> {
  const dir = await makeTempDir();
  tempDirs.push(dir);
  await mkdir(path.join(dir, path.dirname(entry)), { recursive: true });
  await writeFile(path.join(dir, entry), scriptBody, 'utf8');
  return dir;
}

const INIT_REPLY = `
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, apiVersion: 1, capabilities: ['tools', 'reports'] } }) + '\\n');
    return;
  }
`;

describe('插件进程宿主与报告/工具适配（Tier C）', () => {
  it('进程报告：节奏报告返回标题/键值/表格，快照镜头数正确', async () => {
    const manifest = await loadManifest(PROCESS_PLUGIN_DIR);
    const record = makeRecord(manifest, PROCESS_PLUGIN_DIR);
    const manager = makeFakeManager([record]);
    const projectDir = await makeProjectDir();
    const logger = new RecordingLogger();

    const service = createPluginReportService({
      manager,
      processHost: makeHost({ logger }),
      workspaceFactory: async (dir) => new FileSystemProjectWorkspace(dir, true),
      logger,
    });

    const result = await service.runReport({
      pluginId: manifest.id,
      reportId: 'pacing-report',
      dir: projectDir,
      scriptId: null,
      traceId: 'tr_pacing',
    });

    expect(result.pluginId).toBe(manifest.id);
    expect(result.blocks).toHaveLength(3);
    expect(result.blocks[0]).toMatchObject({ type: 'heading', text: '节奏报告' });
    const table = result.blocks.find((block) => block.type === 'table');
    expect(table).toBeDefined();
    if (table?.type === 'table') {
      expect(table.rows).toHaveLength(1);
      expect(table.rows[0]?.[1]).toBe('2');
    }
    expect(manager.failures.get(manifest.id)).toBe(0);
  });

  it('进程工具：analyze_pacing 风险只读、带来源信息，调用返回统计摘要', async () => {
    const manifest = await loadManifest(PROCESS_PLUGIN_DIR);
    const record = makeRecord(manifest, PROCESS_PLUGIN_DIR);
    const manager = makeFakeManager([record]);
    const projectDir = await makeProjectDir();
    const workspace = new FileSystemProjectWorkspace(projectDir, true);
    await workspace.loadProject();

    const adapter = createPluginToolAdapter({
      manager,
      processHost: makeHost(),
      snapshotBuilder: buildPluginSnapshot,
    });

    const tools = await adapter.getAgentTools();
    const tool = tools.find((item) => item.name === 'analyze_pacing');
    expect(tool).toBeDefined();
    expect(tool?.risk).toBe('read');
    expect(tool?.exposure).toBe('in-app');
    expect(tool?.description).toContain('来源插件：示例 · 节奏分析（进程）');
    const source = (tool as { source?: { pluginId: string; pluginVersion: string } }).source;
    expect(source?.pluginId).toBe(manifest.id);
    expect(source?.pluginVersion).toBe(manifest.version);

    const result = (await tool!.run({ project: workspace, readOnly: false, activeContext: null }, {})) as {
      shots: number;
      totalDurationSec: number;
    };
    expect(result.shots).toBe(2);
    expect(result.totalDurationSec).toBe(5);
  });

  it('声明式报告：shot-completeness 正常出报告；技能文本可读', async () => {
    const manifest = await loadManifest(DECLARATIVE_PLUGIN_DIR);
    const record = makeRecord(manifest, DECLARATIVE_PLUGIN_DIR);
    const manager = makeFakeManager([record]);
    const projectDir = await makeProjectDir();

    const service = createPluginReportService({
      manager,
      processHost: makeHost(),
      workspaceFactory: async (dir) => new FileSystemProjectWorkspace(dir, true),
    });

    const result = await service.runReport({
      pluginId: manifest.id,
      reportId: 'shot-completeness',
      dir: projectDir,
      scriptId: null,
      traceId: 'tr_decl',
    });
    expect(result.blocks.length).toBeGreaterThan(0);

    const skillContent = await manager.readSkillContent(record, 'scene-report-tips');
    expect(skillContent).toContain('分镜报告提示');
  });

  it('握手失败（协议版本 2 / 进程直接退出）→ PLUGIN_CRASHED', async () => {
    const badVersion = await makePluginScript(`
'use strict';
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 2, apiVersion: 1, capabilities: ['tools'] } }) + '\\n');
  }
});
rl.on('close', () => process.exit(0));
`);
    const exited = await makePluginScript(`'use strict'; process.exit(0);`);

    const snapshot = { project: { id: 'p', name: 'p' }, scripts: [], activeScript: null, storyboard: null };
    for (const dir of [badVersion, exited]) {
      await expect(
        makeHost().invoke({
          pluginId: 'example.bad',
          pluginVersion: '1.0.0',
          installDir: dir,
          entry: 'main.cjs',
          contributionType: 'report',
          contributionId: 'x',
          method: 'x',
          input: {},
          snapshot,
          traceId: 'tr_handshake',
        }),
      ).rejects.toMatchObject({ code: 'PLUGIN_CRASHED' });
    }
  });

  it('调用时进程崩溃 → PLUGIN_CRASHED', async () => {
    const dir = await makePluginScript(`
'use strict';
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
${INIT_REPLY}
  if (msg.method === 'invoke') process.exit(1);
});
rl.on('close', () => process.exit(0));
`);
    const snapshot = { project: { id: 'p', name: 'p' }, scripts: [], activeScript: null, storyboard: null };
    await expect(
      makeHost().invoke({
        pluginId: 'example.crash',
        pluginVersion: '1.0.0',
        installDir: dir,
        entry: 'main.cjs',
        contributionType: 'report',
        contributionId: 'x',
        method: 'x',
        input: {},
        snapshot,
        traceId: 'tr_crash',
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_CRASHED' });
  });

  it('超时不响应 → PLUGIN_TIMEOUT，子进程树终止', async () => {
    const dir = await makePluginScript(`
'use strict';
const readline = require('node:readline');
const fs = require('node:fs');
fs.writeFileSync(require('node:path').join(__dirname, 'pid.txt'), String(process.pid));
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
${INIT_REPLY}
  if (msg.method === 'invoke') { /* 挂起不响应 */ }
});
rl.on('close', () => process.exit(0));
`);
    const snapshot = { project: { id: 'p', name: 'p' }, scripts: [], activeScript: null, storyboard: null };
    const host = makeHost({ processTimeoutMs: 300, initializeTimeoutMs: 1000 });

    await expect(
      host.invoke({
        pluginId: 'example.hang',
        pluginVersion: '1.0.0',
        installDir: dir,
        entry: 'main.cjs',
        contributionType: 'report',
        contributionId: 'x',
        method: 'x',
        input: {},
        snapshot,
        traceId: 'tr_timeout',
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_TIMEOUT' });

    const pidText = await readFile(path.join(dir, 'pid.txt'), 'utf8');
    const pid = Number(pidText.trim());
    await expectPidDead(pid);
  });

  it('取消：挂起请求被拒绝且进程树终止', async () => {
    const dir = await makePluginScript(`
'use strict';
const readline = require('node:readline');
const fs = require('node:fs');
fs.writeFileSync(require('node:path').join(__dirname, 'pid.txt'), String(process.pid));
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
${INIT_REPLY}
  if (msg.method === 'cancel') process.exit(0);
});
rl.on('close', () => process.exit(0));
`);
    const snapshot = { project: { id: 'p', name: 'p' }, scripts: [], activeScript: null, storyboard: null };
    const host = makeHost({ cancelGraceMs: 200 });

    const pending = host.invoke({
      pluginId: 'example.cancel',
      pluginVersion: '1.0.0',
      installDir: dir,
      entry: 'main.cjs',
      contributionType: 'report',
      contributionId: 'x',
      method: 'x',
      input: {},
      snapshot,
      traceId: 'tr_cancel',
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    host.cancel('example.cancel');

    await expect(pending).rejects.toMatchObject({ code: 'PLUGIN_CRASHED' });
    const pid = Number((await readFile(path.join(dir, 'pid.txt'), 'utf8')).trim());
    await expectPidDead(pid);
  });

  it('非法报告节点（原始 HTML）→ 报告服务校验为 PLUGIN_INVALID_OUTPUT', async () => {
    const htmlDir = await makePluginScript(`
'use strict';
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
${INIT_REPLY}
  if (msg.method === 'invoke') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { blocks: [{ type: 'html', html: '<script>' }] } }) + '\\n');
  }
});
rl.on('close', () => process.exit(0));
`, 'dist/main.cjs');
    const manifest = await loadManifest(PROCESS_PLUGIN_DIR);
    const record = makeRecord(manifest, htmlDir);
    const manager = makeFakeManager([record]);
    const projectDir = await makeProjectDir();

    const service = createPluginReportService({
      manager,
      processHost: makeHost(),
      workspaceFactory: async (dir) => new FileSystemProjectWorkspace(dir, true),
    });

    await expect(
      service.runReport({
        pluginId: manifest.id,
        reportId: 'pacing-report',
        dir: projectDir,
        scriptId: null,
        traceId: 'tr_html',
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_INVALID_OUTPUT' });
  });

  it('超大输出（超过 10MB）→ 宿主拒绝 PLUGIN_INVALID_OUTPUT', async () => {
    const bigDir = await makePluginScript(`
'use strict';
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
${INIT_REPLY}
  if (msg.method === 'invoke') {
    const payload = { big: 'x'.repeat(20 * 1024 * 1024) };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: payload }) + '\\n');
  }
});
rl.on('close', () => process.exit(0));
`);
    const snapshot = { project: { id: 'p', name: 'p' }, scripts: [], activeScript: null, storyboard: null };

    await expect(
      makeHost().invoke({
        pluginId: 'example.big',
        pluginVersion: '1.0.0',
        installDir: bigDir,
        entry: 'main.cjs',
        contributionType: 'report',
        contributionId: 'x',
        method: 'x',
        input: {},
        snapshot,
        traceId: 'tr_big',
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_INVALID_OUTPUT' });
  });

  it('最小环境变量：不泄露项目路径 / 密钥 / NODE_ENV，cwd 位于安装目录内', async () => {
    const dir = await makePluginScript(`
'use strict';
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
${INIT_REPLY}
  if (msg.method === 'invoke') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { envKeys: Object.keys(process.env), env: process.env, cwd: process.cwd() } }) + '\\n');
  }
});
rl.on('close', () => process.exit(0));
`);
    const projectDir = await makeProjectDir();
    const snapshot = { project: { id: 'p', name: 'p' }, scripts: [], activeScript: null, storyboard: null };
    const result = (await makeHost().invoke({
      pluginId: 'example.env',
      pluginVersion: '1.0.0',
      installDir: dir,
      entry: 'main.cjs',
      contributionType: 'report',
      contributionId: 'x',
      method: 'x',
      input: {},
      snapshot,
      traceId: 'tr_env',
    })) as { envKeys: string[]; env: Record<string, string>; cwd: string };

    expect(result.envKeys.some((key) => key.startsWith('SCREENPLAY_'))).toBe(false);
    expect(result.envKeys.some((key) => /AGENT|API|SECRET|TOKEN|KEY/i.test(key))).toBe(false);
    expect(result.envKeys).not.toContain('NODE_ENV');
    const leaked = Object.values(result.env).some((value) => value.includes(projectDir));
    expect(leaked).toBe(false);
    expect(result.cwd.startsWith(dir)).toBe(true);
  });

  it('握手能力缺失（声明工具但 capabilities 仅 reports）→ PLUGIN_CRASHED', async () => {
    const dir = await makePluginScript(`
'use strict';
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, apiVersion: 1, capabilities: ['reports'] } }) + '\\n');
  }
});
rl.on('close', () => process.exit(0));
`);
    const snapshot = { project: { id: 'p', name: 'p' }, scripts: [], activeScript: null, storyboard: null };
    await expect(
      makeHost().invoke({
        pluginId: 'example.cap',
        pluginVersion: '1.0.0',
        installDir: dir,
        entry: 'main.cjs',
        contributionType: 'tool',
        contributionId: 'analyze_pacing',
        method: 'analyze_pacing',
        input: {},
        snapshot,
        traceId: 'tr_cap',
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_CRASHED' });
  });

  it('停用插件：报告抛 PLUGIN_DISABLED，工具列表为空', async () => {
    const manifest = await loadManifest(PROCESS_PLUGIN_DIR);
    const record = makeRecord(manifest, PROCESS_PLUGIN_DIR, { enabled: false, status: 'disabled' });
    const manager = makeFakeManager([record]);
    const projectDir = await makeProjectDir();

    const service = createPluginReportService({
      manager,
      processHost: makeHost(),
      workspaceFactory: async (dir) => new FileSystemProjectWorkspace(dir, true),
    });
    await expect(
      service.runReport({
        pluginId: manifest.id,
        reportId: 'pacing-report',
        dir: projectDir,
        scriptId: null,
        traceId: 'tr_disabled',
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_DISABLED' });

    const adapter = createPluginToolAdapter({
      manager,
      processHost: makeHost(),
      snapshotBuilder: buildPluginSnapshot,
    });
    await expect(adapter.getAgentTools()).resolves.toHaveLength(0);
  });

  it('日志只携带白名单字段，不含路径或正文', async () => {
    const manifest = await loadManifest(PROCESS_PLUGIN_DIR);
    const record = makeRecord(manifest, PROCESS_PLUGIN_DIR);
    const manager = makeFakeManager([record]);
    const projectDir = await makeProjectDir();
    const logger = new RecordingLogger();

    const service = createPluginReportService({
      manager,
      processHost: makeHost({ logger }),
      workspaceFactory: async (dir) => new FileSystemProjectWorkspace(dir, true),
      logger,
    });
    await service.runReport({
      pluginId: manifest.id,
      reportId: 'pacing-report',
      dir: projectDir,
      scriptId: null,
      traceId: 'tr_log',
    });

    expect(logger.serialized).not.toContain(projectDir);
    expect(logger.records.every((event) => event.pluginId === undefined || typeof event.pluginId === 'string')).toBe(true);
  });
});

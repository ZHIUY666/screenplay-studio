import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from 'playwright/test';
import { serializeStoryboard, type Storyboard } from '@core/storyboard';
import { cleanupDir, closeApp, getWorkspacePage, launchApp, repoRoot } from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];
const mockServers: Array<{ close: () => Promise<void> }> = [];

const SCRIPT_ID = 'sp_e2e_plugin';
const SCRIPT_FILE = '夜班.screenplay';

const SEED_SCREENPLAY = `%screenplay 1
%id ${SCRIPT_ID}
%title 夜班
%author 测试

@scene{id=s01, number=1} INT. 便利店 - 夜

@action{id=a01} 白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。

@character{id=c01} 店员

@dialogue{id=d01} 欢迎光临。
`;

const DECLARATIVE_DIR = path.join(repoRoot, 'examples', 'plugins', 'declarative-scene-report');
const PROCESS_DIR = path.join(repoRoot, 'examples', 'plugins', 'process-pacing');

function seedStoryboard(title: string): string {
  const storyboard: Storyboard = {
    format: 'storyboard',
    version: 1,
    id: 'sb_plugin_1',
    scriptId: SCRIPT_ID,
    scriptTitle: '夜班',
    title,
    updatedAtMs: 1_700_000_000_000,
    shots: [
      {
        id: 'sh_1',
        sceneRef: null,
        sceneTitle: '',
        sceneOrdinal: 0,
        shotNo: '1',
        title: '开场镜头',
        shotSize: 'unspecified',
        cameraMove: 'unspecified',
        durationSec: 5,
        description: '画面描述',
        dialogue: '',
        note: '',
        image: null,
      },
    ],
  };
  return serializeStoryboard(storyboard);
}

async function createPluginProject(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-e2e-plugin-'));
  await mkdir(path.join(dir, 'scripts'), { recursive: true });
  await mkdir(path.join(dir, 'storyboards'), { recursive: true });
  await writeFile(
    path.join(dir, 'project.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        id: 'prj_e2e_plugin',
        name: '插件 E2E',
        preset: 'us-feature',
        autosaveMs: 500,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  await writeFile(path.join(dir, 'scripts', SCRIPT_FILE), SEED_SCREENPLAY, 'utf8');
  await writeFile(path.join(dir, 'storyboards', `${SCRIPT_ID}.storyboard`), seedStoryboard('初始分镜标题'), 'utf8');
  return dir;
}

/** 进入独立分镜创作台。 */
async function openStoryboard(page: Page): Promise<void> {
  await page.locator(`[data-testid="script-list-item"][data-script-file="${SCRIPT_FILE}"]`).click();
  await page.waitForSelector('[data-testid="storyboard-entry-button"]', { timeout: 10_000 });
  await page.locator('[data-testid="storyboard-entry-button"]').click();
  await page.waitForSelector('[data-testid="storyboard-page"]', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="storyboard-workbench"]', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="sb-save-status"][data-status="saved"]', { timeout: 10_000 });
}

async function openPluginsDialog(page: Page): Promise<void> {
  await page.locator('[data-testid="plugins-button"]').click();
  await page.waitForSelector('[data-testid="plugins-dialog"]', { timeout: 10_000 });
}

async function closePluginsDialog(page: Page): Promise<void> {
  await page.locator('[data-testid="plugins-close-button"]').click();
  await page.waitForSelector('[data-testid="plugins-dialog"]', { state: 'detached', timeout: 10_000 });
}

type Queued = {
  readonly status?: number;
  readonly body?: string;
  readonly sse?: string;
};

interface AgentMock {
  readonly baseUrl: string;
  readonly requests: Array<{ readonly body: unknown }>;
  readonly queue: Queued[];
  readonly close: () => Promise<void>;
}

async function startAgentMock(): Promise<AgentMock> {
  let server!: Server;
  const requests: Array<{ readonly body: unknown }> = [];
  const queue: Queued[] = [];
  await new Promise<void>((resolve) => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        let body: unknown;
        try {
          body = JSON.parse(raw) as unknown;
        } catch {
          body = raw;
        }
        requests.push({ body });
        const next = queue.shift();
        if (!next) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end('{"error":"no queued response"}');
          return;
        }
        if (next.status !== undefined) {
          res.writeHead(next.status, { 'Content-Type': 'application/json' });
          res.end(next.body ?? '{}');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end(next.sse ?? '{}');
      });
    });
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    requests,
    queue,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

function sseFrame(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

function finalTextSse(text: string): string {
  return sseFrame({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n';
}

function toolCallSse(id: string, name: string, args: Record<string, unknown>): string {
  return (
    sseFrame({
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, id, function: { name, arguments: JSON.stringify(args) } },
            ],
          },
        },
      ],
    }) + 'data: [DONE]\n\n'
  );
}

async function configureAgent(page: Page, mock: AgentMock): Promise<void> {
  await page.locator('[data-testid="agent-settings-button"]').click();
  await page.waitForSelector('[data-testid="agent-settings-dialog"]', { timeout: 10_000 });
  await page.locator('[data-testid="agent-base-url-input"]').fill(mock.baseUrl);
  await page.locator('[data-testid="agent-model-input"]').fill('mock-model');
  await page.locator('[data-testid="agent-api-key-input"]').fill('test-key');
  await page.locator('[data-testid="agent-save-key-button"]').click();
  await page.locator('[data-testid="agent-save-settings-button"]').click();
  await page.waitForSelector('[data-testid="agent-settings-dialog"]', { state: 'detached', timeout: 10_000 });

  await page.locator('[data-testid="agent-settings-button"]').click();
  await page.waitForSelector('[data-testid="agent-settings-dialog"]', { timeout: 10_000 });
  mock.queue.push({ status: 200, body: JSON.stringify({ choices: [{ index: 0, message: { content: 'ok' } }] }) });
  await page.locator('[data-testid="agent-test-connection-button"]').click();
  await expect(page.locator('[data-testid="agent-test-result"]')).toContainText('成功', { timeout: 10_000 });
  await page.locator('[data-testid="agent-save-settings-button"]').click();
  await page.waitForSelector('[data-testid="agent-settings-dialog"]', { state: 'detached', timeout: 10_000 });
}

async function acceptPrivacy(page: Page): Promise<void> {
  await page.waitForSelector('[data-testid="agent-privacy-dialog"]', { timeout: 10_000 });
  await page.locator('[data-testid="agent-privacy-accept-button"]').click();
  await page.waitForSelector('[data-testid="agent-privacy-dialog"]', { state: 'detached', timeout: 10_000 });
}

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
  for (const mock of mockServers) await mock.close();
  mockServers.length = 0;
});

test('插件：内置插件可见并运行分镜概览报告；停用技能插件后面板不渲染技能徽标', async () => {
  const projectDir = await createPluginProject();
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await openPluginsDialog(page);
  // 内置概览插件随应用内置。
  await expect(page.locator('[data-testid="plugin-item"][data-plugin-id="paper.storyboard-overview"]')).toHaveCount(1);

  // 运行内置概览报告。
  await page
    .locator('[data-testid="plugin-report-run-button"][data-plugin-id="paper.storyboard-overview"][data-report-id="scene-overview"]')
    .click();
  await page.waitForSelector('[data-testid="plugin-report-dialog"]', { timeout: 10_000 });
  await expect(page.locator('[data-testid="plugin-report-heading"]').first()).toContainText('分镜场次概览');
  await expect(page.locator('[data-testid="plugin-report-kv"]')).toContainText('镜头总数');
  await page.locator('[data-testid="plugin-report-close-button"]').click();
  await page.waitForSelector('[data-testid="plugin-report-dialog"]', { state: 'detached', timeout: 10_000 });

  // 停用内置「分镜检查」技能插件；插件管理列表中条目保留（仅停用），Agent 面板不再渲染技能徽标。
  await expect(page.locator('[data-testid="plugin-item"][data-plugin-id="paper.shot-check"]')).toHaveCount(1);
  await page.locator('[data-testid="plugin-toggle-button"][data-plugin-id="paper.shot-check"]').click();
  await closePluginsDialog(page);
  await page.locator('[data-testid="agent-toggle-button"]').click();
  await page.waitForSelector('[data-testid="agent-panel"]', { timeout: 10_000 });
  await acceptPrivacy(page);
  await expect(page.locator('[data-testid="agent-plugin-skill-badge"]')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('[data-testid="agent-plugin-skills"]')).toHaveCount(0, { timeout: 10_000 });
});

test('插件：安装声明式示例，运行检查报告后卸载且项目文件未变', async () => {
  const projectDir = await createPluginProject();
  dirs.push(projectDir);

  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_PICK_PLUGIN: DECLARATIVE_DIR },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await openPluginsDialog(page);
  await page.locator('[data-testid="plugin-install-folder-button"]').click();
  await page.waitForSelector('[data-testid="plugin-install-preview-dialog"]', { timeout: 10_000 });
  await expect(page.locator('[data-testid="plugin-install-preview-dialog"]')).toContainText('示例 · 分镜检查报告');
  await page.locator('[data-testid="plugin-install-preview-confirm-button"]').click();
  await expect(
    page.locator('[data-testid="plugin-item"][data-plugin-id="example.scene-report"]'),
  ).toHaveCount(1, { timeout: 10_000 });

  // 运行声明式检查报告。
  await page
    .locator('[data-testid="plugin-report-run-button"][data-plugin-id="example.scene-report"][data-report-id="shot-completeness"]')
    .click();
  await page.waitForSelector('[data-testid="plugin-report-dialog"]', { timeout: 10_000 });
  await expect(page.locator('[data-testid="plugin-report-heading"]').first()).toContainText('分镜检查');
  await page.locator('[data-testid="plugin-report-close-button"]').click();
  await page.waitForSelector('[data-testid="plugin-report-dialog"]', { state: 'detached', timeout: 10_000 });

  // 卸载（保留数据），列表中不再出现。
  await page.locator('[data-testid="plugin-uninstall-button"][data-plugin-id="example.scene-report"]').click();
  await page.waitForSelector('[data-testid="plugin-uninstall-dialog"]', { timeout: 10_000 });
  await page.locator('[data-testid="plugin-uninstall-confirm-button"]').click();
  await expect(
    page.locator('[data-testid="plugin-item"][data-plugin-id="example.scene-report"]'),
  ).toHaveCount(0, { timeout: 10_000 });

  // 项目剧本与分镜文件保持原样。
  const script = await readFile(path.join(projectDir, 'scripts', SCRIPT_FILE), 'utf8');
  expect(script).toBe(SEED_SCREENPLAY);
});

test('插件：进程示例工具注入 Agent 目录，停用后从请求工具目录移除', async () => {
  const projectDir = await createPluginProject();
  dirs.push(projectDir);
  const mock = await startAgentMock();
  mockServers.push(mock);

  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_PICK_PLUGIN: PROCESS_DIR },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  // 安装进程示例。
  await openPluginsDialog(page);
  await page.locator('[data-testid="plugin-install-folder-button"]').click();
  await page.waitForSelector('[data-testid="plugin-install-preview-dialog"]', { timeout: 10_000 });
  await page.locator('[data-testid="plugin-install-preview-confirm-button"]').click();
  await expect(
    page.locator('[data-testid="plugin-item"][data-plugin-id="example.process-pacing"]'),
  ).toHaveCount(1, { timeout: 10_000 });
  await closePluginsDialog(page);

  // 配置 Agent 并发起一次带工具调用的对话。
  await page.locator('[data-testid="agent-toggle-button"]').click();
  await page.waitForSelector('[data-testid="agent-panel"]', { timeout: 10_000 });
  await acceptPrivacy(page);
  await configureAgent(page, mock);

  mock.queue.push({ sse: toolCallSse('call_pace', 'analyze_pacing', {}) });
  mock.queue.push({ sse: finalTextSse('节奏分析完成。') });
  await page.locator('[data-testid="agent-input"]').fill('分析一下分镜节奏');
  await page.locator('[data-testid="agent-send-button"]').click();
  await expect(page.locator('[data-testid="agent-message-markdown"]').last()).toContainText('节奏分析完成', { timeout: 15_000 });

  // 模型请求工具目录包含插件工具 analyze_pacing。
  const toolRequests = mock.requests
    .map((entry) => entry.body as { tools?: Array<{ function?: { name?: string } }> })
    .filter((body) => Array.isArray(body.tools));
  const firstToolRequest = toolRequests[0];
  const toolNames = (firstToolRequest?.tools ?? []).map((tool) => tool.function?.name);
  expect(toolNames).toContain('analyze_pacing');

  // 停用进程插件后，下一次请求工具目录不再包含该工具。
  await openPluginsDialog(page);
  await page.locator('[data-testid="plugin-toggle-button"][data-plugin-id="example.process-pacing"]').click();
  await closePluginsDialog(page);

  mock.queue.push({ sse: finalTextSse('已无插件工具可用。') });
  await page.locator('[data-testid="agent-input"]').fill('再看一下节奏');
  await page.locator('[data-testid="agent-send-button"]').click();
  await expect(page.locator('[data-testid="agent-message-markdown"]').last()).toContainText('已无插件工具可用', { timeout: 15_000 });
  const secondToolRequests = mock.requests
    .map((entry) => entry.body as { tools?: Array<{ function?: { name?: string } }> })
    .filter((body) => Array.isArray(body.tools));
  const secondToolNames = (secondToolRequests[secondToolRequests.length - 1]?.tools ?? []).map(
    (tool) => tool.function?.name,
  );
  expect(secondToolNames).not.toContain('analyze_pacing');
});

test('插件：killSwitch 环境变量关闭后隐藏入口，主界面可正常编辑', async () => {
  const projectDir = await createPluginProject();
  dirs.push(projectDir);

  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_DISABLE_PLUGINS: '1' },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await expect(page.locator('[data-testid="plugins-button"]')).toHaveCount(0);
  // 既有主界面元素与剧本读取不受影响。
  await page.waitForSelector('[data-testid="script-list-item"]', { timeout: 10_000 });
});

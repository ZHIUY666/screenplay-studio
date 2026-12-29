import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from 'playwright/test';
import { serializeStoryboard, type Storyboard } from '@core/storyboard';
import { cleanupDir, closeApp, getWorkspacePage, launchApp } from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];
const mockServers: Array<{ close: () => Promise<void> }> = [];

const SCRIPT_ID = 'sp_e2e_agent';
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

function seedStoryboard(title: string): string {
  const storyboard: Storyboard = {
    format: 'storyboard',
    version: 1,
    id: 'sb_agent_1',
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

type Queued = {
  readonly hold?: boolean;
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
        if (next.hold) return;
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
  return (
    sseFrame({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n'
  );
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

/** 构建种子项目：project.json + 剧本 + 初始分镜。 */
async function createAgentProject(storyboardTitle: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-e2e-agent-'));
  await mkdir(path.join(dir, 'scripts'), { recursive: true });
  await mkdir(path.join(dir, 'storyboards'), { recursive: true });
  await writeFile(
    path.join(dir, 'project.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        id: 'prj_e2e_agent',
        name: 'Agent E2E',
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
  await writeFile(path.join(dir, 'storyboards', `${SCRIPT_ID}.storyboard`), seedStoryboard(storyboardTitle), 'utf8');
  return dir;
}

async function openAgentPanel(page: Page): Promise<void> {
  await page.locator('[data-testid="agent-toggle-button"]').click();
  await page.waitForSelector('[data-testid="agent-panel"]', { timeout: 10_000 });
}

/** 在设置对话框中填入本地 mock 配置、保存密钥、跑连接测试并保存。 */
async function configureAgent(page: Page, mock: AgentMock): Promise<void> {
  // 连接测试读取的是已落盘配置，因此先保存 Base URL / 模型与密钥，再进入设置跑测试。
  await page.locator('[data-testid="agent-settings-button"]').click();
  await page.waitForSelector('[data-testid="agent-settings-dialog"]', { timeout: 10_000 });

  await page.locator('[data-testid="agent-base-url-input"]').fill(mock.baseUrl);
  await page.locator('[data-testid="agent-model-input"]').fill('mock-model');
  await page.locator('[data-testid="agent-api-key-input"]').fill('test-key');
  await page.locator('[data-testid="agent-save-key-button"]').click();
  await page.locator('[data-testid="agent-save-settings-button"]').click();
  await page.waitForSelector('[data-testid="agent-settings-dialog"]', { state: 'detached', timeout: 10_000 });

  // 重开设置跑连接测试：mock 返回一个合法 choices。
  await page.locator('[data-testid="agent-settings-button"]').click();
  await page.waitForSelector('[data-testid="agent-settings-dialog"]', { timeout: 10_000 });
  mock.queue.push({ status: 200, body: JSON.stringify({ choices: [{ index: 0, message: { content: 'ok' } }] }) });
  await page.locator('[data-testid="agent-test-connection-button"]').click();
  await expect(page.locator('[data-testid="agent-test-result"]')).toContainText('成功', { timeout: 10_000 });

  await page.locator('[data-testid="agent-save-settings-button"]').click();
  await page.waitForSelector('[data-testid="agent-settings-dialog"]', { state: 'detached', timeout: 10_000 });
}

async function acceptPrivacy(page: Page): Promise<void> {
  // 面板打开且尚未同意时，隐私对话框会在配置加载后自动弹出；等待它出现后再同意。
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

test('Agent：配置本地 mock → 接受隐私 → 只读问答返回最终回答，剧本未改', async () => {
  const projectDir = await createAgentProject('初始分镜标题');
  dirs.push(projectDir);
  const mock = await startAgentMock();
  mockServers.push(mock);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await openAgentPanel(page);
  await acceptPrivacy(page);
  await configureAgent(page, mock);

  // 模型第一轮直接返回最终文本（不调用工具）。
  mock.queue.push({ sse: finalTextSse('我已看完剧本，场次清晰。') });

  await page.locator('[data-testid="agent-input"]').fill('总结一下这个剧本');
  await page.locator('[data-testid="agent-send-button"]').click();

  await expect(page.locator('[data-testid="agent-message-markdown"]')).toContainText('我已看完剧本', { timeout: 15_000 });
  await page.waitForSelector('[data-testid="agent-send-button"]', { timeout: 10_000 });

  // 剧本正文未被 Agent 改动。
  const script = await readFile(path.join(projectDir, 'scripts', SCRIPT_FILE), 'utf8');
  expect(script).toBe(SEED_SCREENPLAY);
});

test('Agent：写工具提议出现审批卡片，拒绝后分镜磁盘不变', async () => {
  const projectDir = await createAgentProject('初始分镜标题');
  dirs.push(projectDir);
  const mock = await startAgentMock();
  mockServers.push(mock);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await openAgentPanel(page);
  await acceptPrivacy(page);
  await configureAgent(page, mock);

  // 模型请求一个改标题的写工具；随后再给一条收尾文本（拒绝后回填）。
  // 写工具 dry-run 做 stamp 乐观锁校验：expectedStamp 为 null 会被判为冲突，
  // 这里取当前分镜文件的真实 stamp。
  const storyboardStat = await stat(path.join(projectDir, 'storyboards', `${SCRIPT_ID}.storyboard`));
  const expectedStamp = { mtimeMs: Math.floor(storyboardStat.mtimeMs), size: storyboardStat.size };
  mock.queue.push({
    sse: toolCallSse('call_1', 'set_storyboard_title', { scriptId: SCRIPT_ID, title: '提议的新标题', expectedStamp }),
  });
  mock.queue.push({ sse: finalTextSse('已按你的意思处理。') });

  await page.locator('[data-testid="agent-input"]').fill('把分标题改成提议的新标题');
  await page.locator('[data-testid="agent-send-button"]').click();

  // 审批卡片出现（消息流里的工具卡片与底部待审批卡片可能各渲染一张，取底部最后一张待审批卡片）。
  const approvalCard = page.locator('[data-testid="agent-diff-card"]').last();
  await approvalCard.waitFor({ timeout: 15_000 });
  await expect(approvalCard.locator('[data-testid="agent-risk-badge"]')).toHaveAttribute('data-risk', 'write');

  // 拒绝：磁盘保持原样。
  await approvalCard.locator('[data-testid="agent-reject-button"]').click();
  await expect(approvalCard.locator('[data-testid="agent-diff-status"]')).toContainText('已拒绝', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="agent-send-button"]', { timeout: 10_000 });

  const storyboard = await readFile(path.join(projectDir, 'storyboards', `${SCRIPT_ID}.storyboard`), 'utf8');
  expect(storyboard).toContain('初始分镜标题');
  expect(storyboard).not.toContain('提议的新标题');
});

test('Agent：运行中点击停止，运行结束并回到可发送状态', async () => {
  const projectDir = await createAgentProject('初始分镜标题');
  dirs.push(projectDir);
  const mock = await startAgentMock();
  mockServers.push(mock);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await openAgentPanel(page);
  await acceptPrivacy(page);
  await configureAgent(page, mock);

  // 模型请求挂起（不返回）。
  mock.queue.push({ hold: true });

  await page.locator('[data-testid="agent-input"]').fill('卡住的任务');
  await page.locator('[data-testid="agent-send-button"]').click();

  await page.waitForSelector('[data-testid="agent-stop-button"]', { timeout: 10_000 });
  await page.locator('[data-testid="agent-stop-button"]').click();

  // 传输层中止挂起请求可能需要一点时间，等待回到发送态。
  await page.waitForSelector('[data-testid="agent-send-button"]', { timeout: 15_000 });
});

/** 进入目标剧本的独立分镜创作台。 */
async function openStoryboardForAgent(page: Page): Promise<void> {
  await page.locator(`[data-testid="script-list-item"][data-script-file="${SCRIPT_FILE}"]`).click();
  await page.waitForSelector('[data-testid="storyboard-entry-button"]', { timeout: 10_000 });
  await page.locator('[data-testid="storyboard-entry-button"]').click();
  await page.waitForSelector('[data-testid="storyboard-page"]', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="storyboard-workbench"]', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="sb-save-status"][data-status="saved"]', { timeout: 10_000 });
}

test('Agent：批准写工具后落盘、生成备份并触发分镜 UI 重载', async () => {
  const projectDir = await createAgentProject('初始分镜标题');
  dirs.push(projectDir);
  const mock = await startAgentMock();
  mockServers.push(mock);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await openStoryboardForAgent(page);
  await expect(page.locator('[data-testid="sb-title-input"]')).toHaveValue('初始分镜标题');

  await page.locator('[data-testid="agent-toggle-button"]').click();
  await page.waitForSelector('[data-testid="agent-panel"]', { timeout: 10_000 });
  await acceptPrivacy(page);
  await configureAgent(page, mock);

  const storyboardPath = path.join(projectDir, 'storyboards', `${SCRIPT_ID}.storyboard`);
  const storyboardStat = await stat(storyboardPath);
  const expectedStamp = { mtimeMs: Math.floor(storyboardStat.mtimeMs), size: storyboardStat.size };
  mock.queue.push({
    sse: toolCallSse('call_approve', 'set_storyboard_title', {
      scriptId: SCRIPT_ID,
      title: '批准后的新标题',
      expectedStamp,
    }),
  });
  mock.queue.push({ sse: finalTextSse('标题已更新。') });

  await page.locator('[data-testid="agent-input"]').fill('把分标题改成批准后的新标题');
  await page.locator('[data-testid="agent-send-button"]').click();

  const approvalCard = page.locator('[data-testid="agent-diff-card"]').last();
  await approvalCard.waitFor({ timeout: 15_000 });
  // 批准前磁盘未变。
  expect(await readFile(storyboardPath, 'utf8')).toContain('初始分镜标题');
  await approvalCard.locator('[data-testid="agent-approve-button"]').click();

  await expect(approvalCard.locator('[data-testid="agent-diff-status"]')).toContainText('已应用', { timeout: 15_000 });
  await expect(page.locator('[data-testid="agent-message-markdown"]').last()).toContainText('标题已更新', { timeout: 15_000 });
  await page.waitForSelector('[data-testid="agent-send-button"]', { timeout: 10_000 });

  const onDisk = JSON.parse(await readFile(storyboardPath, 'utf8')) as { title: string };
  expect(onDisk.title).toBe('批准后的新标题');

  const backups = await readdir(path.join(projectDir, '.backup', SCRIPT_ID, 'storyboards'));
  expect(backups.some((name) => name.startsWith('storyboard-v-'))).toBe(true);

  // document-changed 触发分镜页重挂载并读回新标题，无需手动刷新。
  await expect(page.locator('[data-testid="sb-title-input"]')).toHaveValue('批准后的新标题', { timeout: 10_000 });
});

test('Agent：审批卡片挂起期间文件被外部改动，批准判 stale 且不覆盖', async () => {
  const projectDir = await createAgentProject('初始分镜标题');
  dirs.push(projectDir);
  const mock = await startAgentMock();
  mockServers.push(mock);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await openAgentPanel(page);
  await acceptPrivacy(page);
  await configureAgent(page, mock);

  const storyboardPath = path.join(projectDir, 'storyboards', `${SCRIPT_ID}.storyboard`);
  const storyboardStat = await stat(storyboardPath);
  const expectedStamp = { mtimeMs: Math.floor(storyboardStat.mtimeMs), size: storyboardStat.size };
  mock.queue.push({
    sse: toolCallSse('call_stale', 'set_storyboard_title', {
      scriptId: SCRIPT_ID,
      title: '提议的新标题',
      expectedStamp,
    }),
  });
  mock.queue.push({ sse: finalTextSse('文件已变化，未写入。') });

  await page.locator('[data-testid="agent-input"]').fill('把分标题改成提议的新标题');
  await page.locator('[data-testid="agent-send-button"]').click();

  const approvalCard = page.locator('[data-testid="agent-diff-card"]').last();
  await approvalCard.waitFor({ timeout: 15_000 });

  // 外部修改磁盘文件（改变大小与 mtime）。
  const original = JSON.parse(await readFile(storyboardPath, 'utf8')) as Record<string, unknown>;
  await writeFile(storyboardPath, JSON.stringify({ ...original, title: '外部修改后的超长标题' }, null, 2), 'utf8');

  await approvalCard.locator('[data-testid="agent-approve-button"]').click();
  await expect(approvalCard.locator('[data-testid="agent-diff-status"]')).toContainText('已过期', { timeout: 15_000 });
  await page.waitForSelector('[data-testid="agent-send-button"]', { timeout: 15_000 });

  const onDisk = JSON.parse(await readFile(storyboardPath, 'utf8')) as { title: string };
  expect(onDisk.title).toBe('外部修改后的超长标题');
});

import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication } from 'playwright/test';
import { cleanupDir, closeApp, createProject, getWorkspacePage, launchApp } from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

/** 模拟官方 classic CLI 的最小 Node 入口（经 .cmd 垫片或 shebang 脚本执行）。 */
const MOCK_CLI_SOURCE = `const args = process.argv.slice(2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const out = (value) => process.stdout.write(JSON.stringify(value) + '\\n');
async function main() {
  if (args.includes('--help')) {
    process.stdout.write('用法：doubao [选项]\\n  -C <目录>  -p <提示词>\\n  --permission-mode ask_always|ask_risky|always_allow\\n  --output-format text|json|stream-json\\n');
    return;
  }
  if (args[0] === 'auth' && args[1] === 'status') {
    if (args.length > 2) {
      process.stderr.write('invalid_arguments: 账号命令中有不支持的选项或多余参数\\n');
      process.exitCode = 2;
      return;
    }
    process.stderr.write('已登录：mock\\n');
    return;
  }
  const promptIndex = args.indexOf('-p');
  const prompt = promptIndex >= 0 ? String(args[promptIndex + 1] || '') : '';
  const mode = prompt.includes('触发失败') ? 'fail' : prompt.includes('触发拒绝') ? 'denied' : 'success';
  await sleep(150);
  out({ type: 'system', subtype: 'init', session_id: 'mock_session' });
  if (mode === 'fail') {
    const error = 'login_required: 当前未登录，请运行 doubao login 登录';
    out({ type: 'result', subtype: 'error_during_execution', is_error: true, ok: false, code: 'login_required', errors: [error] });
    process.stderr.write(error + '\\n');
    await sleep(80);
    process.exitCode = 4;
    return;
  }
  const parts = mode === 'denied'
    ? ['无法修改：', '非交互模式自动拒绝了写入操作。']
    : ['分析结论：', '第一场节奏偏慢，建议压缩对话。'];
  for (const part of parts) {
    await sleep(300);
    out({ type: 'stream_event', session_id: 'mock_session', message_id: 'mock_msg', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } } });
  }
  await sleep(250);
  const text = parts.join('');
  out({ type: 'assistant', session_id: 'mock_session', message: { id: 'mock_msg', role: 'assistant', content: [{ type: 'text', text }] } });
  if (mode === 'denied') {
    out({ type: 'result', subtype: 'error_during_execution', is_error: true, ok: false, code: 'interaction_required', errors: ['User input is required.'] });
    process.stderr.write('· Automatically rejected: file edit execution approval (approvals are unavailable in non-interactive mode)\\n');
    return;
  }
  out({ type: 'result', subtype: 'success', is_error: false, ok: true, result: { type: 'text', content: text } });
}
main().catch((error) => { process.stderr.write(String(error)); process.exit(1); });
`;

/** 构造一个临时 mock CLI 目录，返回需传给 SCREENPLAY_DOUBAO_CLI_PATH 的路径。 */
async function createMockCliDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-e2e-mockcli-'));
  dirs.push(dir);
  if (process.platform === 'win32') {
    const scripts = path.join(dir, 'node_modules', '@bytedance', 'doubao-cli', 'scripts');
    await mkdir(scripts, { recursive: true });
    await writeFile(path.join(scripts, 'run.cjs'), MOCK_CLI_SOURCE, 'utf8');
    const shim = path.join(dir, 'doubao.cmd');
    await writeFile(shim, '@echo off\r\n', 'utf8');
    return shim;
  }
  const script = path.join(dir, 'doubao');
  await writeFile(script, `#!/usr/bin/env node\n${MOCK_CLI_SOURCE}`, { encoding: 'utf8', mode: 0o755 });
  return script;
}

const SEED_SCREENPLAY = `%screenplay 1
%id sp_e2e_doubao
%title 夜班
%author 测试

@scene{id=s01, number=1} INT. 便利店 - 夜

@action{id=a01} 白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。

@character{id=c01} 店员

@dialogue{id=d01} 欢迎光临。
`;

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

test.describe('助手：豆包 CLI 模式（UI 层，不依赖真实 CLI 登录 / 网络）', () => {
  test('面板展示引擎选择器、无分镜检查徽标；修改模式说明条可见', async () => {
    const dir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
    dirs.push(dir);
    const app = await launchApp({ projectDir: dir });
    apps.push(app);
    const page = await getWorkspacePage(app);

    await page.locator('[data-testid="agent-toggle-button"]').click();
    await page.waitForSelector('[data-testid="agent-panel"]', { timeout: 10_000 });

    // 三种使用方式可选。
    const select = page.locator('[data-testid="agent-engine-select"]');
    await expect(select).toBeVisible();
    const options = await select.locator('option').allTextContents();
    expect(options.join('\n')).toContain('内置助手');
    expect(options.join('\n')).toContain('只读分析/咨询');
    expect(options.join('\n')).toContain('允许修改当前项目');

    // 旧「分镜检查 · 分镜检查」徽标已移除。
    await expect(page.locator('[data-testid="agent-plugin-skill-badge"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="agent-plugin-skills"]')).toHaveCount(0);

    // 若豆包 CLI 插件启用：切到修改模式应展示说明条；不真正发送、不触发后端 CLI。
    const modifyOption = select.locator('option[value="doubao-cli-modify"]');
    if (await modifyOption.isEnabled()) {
      await select.selectOption('doubao-cli-modify');
      await expect(page.locator('[data-testid="agent-doubao-notice"]')).toBeVisible();
      await expect(page.locator('[data-testid="agent-doubao-status"]')).toBeVisible();
    }
  });
});

async function openAgentPanel(page: Awaited<ReturnType<typeof getWorkspacePage>>): Promise<void> {
  await page.locator('[data-testid="agent-toggle-button"]').click();
  await page.waitForSelector('[data-testid="agent-panel"]', { timeout: 10_000 });
  // 全新用户数据下首次打开面板会自动弹出隐私对话框；先同意再操作底部输入区。
  const privacy = page.locator('[data-testid="agent-privacy-dialog"]');
  await privacy.waitFor({ state: 'visible', timeout: 10_000 });
  await page.locator('[data-testid="agent-privacy-accept-button"]').click();
  await privacy.waitFor({ state: 'detached', timeout: 10_000 });
}

test.describe('助手：豆包 CLI 真实子进程链路（mock CLI 注入）', () => {
  test('只读发送后展示运行阶段、流式文本与最终分析结果（单条助手消息）', async () => {
    const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
    dirs.push(projectDir);
    const mockCli = await createMockCliDir();
    const app = await launchApp({ projectDir, extraEnv: { SCREENPLAY_DOUBAO_CLI_PATH: mockCli } });
    apps.push(app);
    const page = await getWorkspacePage(app);
    await openAgentPanel(page);

    const select = page.locator('[data-testid="agent-engine-select"]');
    await expect(select.locator('option[value="doubao-cli-readonly"]')).toBeEnabled();
    await select.selectOption('doubao-cli-readonly');
    await expect(page.locator('[data-testid="agent-doubao-status"]')).toContainText('豆包 CLI 可用', {
      timeout: 15_000,
    });

    await page.locator('[data-testid="agent-input"]').fill('分析这个项目的剧本');
    await page.locator('[data-testid="agent-send-button"]').click();

    // 运行阶段指示在 CLI 子进程执行期间可见。
    await expect(page.locator('[data-testid="agent-run-stage"]')).toBeVisible({ timeout: 10_000 });
    // 流式增量先出现，随后最终分析结果落入同一条助手消息。
    await expect(page.locator('[data-testid="agent-messages"]')).toContainText('分析结论：', { timeout: 15_000 });
    await expect(page.locator('[data-testid="agent-messages"]')).toContainText(
      '分析结论：第一场节奏偏慢，建议压缩对话。',
      { timeout: 15_000 },
    );
    await expect(page.locator('[data-testid="agent-run-stage"]')).toBeHidden({ timeout: 10_000 });
    await expect(page.locator('[data-testid="agent-run-error"]')).toHaveCount(0);
    await expect(page.locator('[data-role="assistant"]')).toHaveCount(1);
  });

  test('CLI 返回失败（未登录 / 非交互自动拒绝）时用户可见错误详情与失败状态', async () => {
    const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
    dirs.push(projectDir);
    const mockCli = await createMockCliDir();
    const app = await launchApp({ projectDir, extraEnv: { SCREENPLAY_DOUBAO_CLI_PATH: mockCli } });
    apps.push(app);
    const page = await getWorkspacePage(app);
    await openAgentPanel(page);

    const select = page.locator('[data-testid="agent-engine-select"]');
    await select.selectOption('doubao-cli-readonly');
    await expect(page.locator('[data-testid="agent-doubao-status"]')).toContainText('豆包 CLI 可用', {
      timeout: 15_000,
    });

    await page.locator('[data-testid="agent-input"]').fill('触发失败');
    await page.locator('[data-testid="agent-send-button"]').click();

    // 失败时既有错误横幅，也有带错误详情的失败助手消息，不再是空白回复。
    await expect(page.locator('[data-testid="agent-run-error"]')).toContainText('AGENT_DOUBAO_CLI_LOGIN_REQUIRED', {
      timeout: 15_000,
    });
    await expect(page.locator('[data-testid="agent-messages"]')).toContainText('login_required: 当前未登录', {
      timeout: 10_000,
    });
    await expect(page.locator('[data-testid="agent-message-status"]')).toContainText('运行失败');
    await expect(page.locator('[data-testid="agent-run-stage"]')).toBeHidden({ timeout: 10_000 });
  });
});

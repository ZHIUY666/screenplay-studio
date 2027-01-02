import { expect, test, type ElectronApplication } from 'playwright/test';
import { cleanupDir, closeApp, createProject, getWorkspacePage, launchApp } from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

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

import { expect, test } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  SEED_SCREENPLAY,
  waitSaved,
  type ElectronApplication,
} from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

test('查找替换：高亮计数、跳转、替换当前/全部、一步撤销、Esc 关闭', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  // 聚焦编辑器后 Ctrl+F 打开浮层，焦点进入查找框。
  await page.locator('.sp-block').first().click({ force: true });
  await page.keyboard.press('Control+f');
  const bar = page.locator('[data-testid="find-replace-bar"]');
  await expect(bar).toBeVisible();
  await expect(page.locator('[data-testid="find-input"]')).toBeFocused();

  // 输入查询：店员 出现在 action 与 character 两块，共 2 个匹配。
  await page.fill('[data-testid="find-input"]', '店员');
  await expect(page.locator('[data-testid="find-count"]')).toHaveText('1 / 2');
  await expect(page.locator('.sp-find-match, .sp-find-match-current')).toHaveCount(2);

  // 下一个跳转环绕；计数随活动匹配变化。
  await page.locator('[data-testid="find-next-button"]').click();
  await expect(page.locator('[data-testid="find-count"]')).toHaveText('2 / 2');
  await page.locator('[data-testid="find-prev-button"]').click();
  await expect(page.locator('[data-testid="find-count"]')).toHaveText('1 / 2');

  // 替换当前：第一处（action 块）变为店主，character 块保留店员。
  await page.fill('[data-testid="find-replace-input"]', '店主');
  await page.locator('[data-testid="find-replace-one-button"]').click();
  await expect(page.locator('.sp-kind-action')).toHaveText(/店主/);
  await expect(page.locator('.sp-kind-character')).toHaveText('店员');
  await expect(page.locator('[data-testid="find-count"]')).toHaveText('1 / 1');

  // 全部替换：剩余匹配一并替换，文档中不再有店员。
  await page.locator('[data-testid="find-replace-all-button"]').click();
  await expect(page.locator('.sp-kind-character')).toHaveText('店主');
  await expect(page.locator('.sp-find-match, .sp-find-match-current')).toHaveCount(0);

  // 一步撤销：全部替换还原（character 块回到店员；action 块仍是上一步替换的店主）。
  await page.locator('.sp-block').first().click({ force: true });
  await page.keyboard.press('Control+z');
  await expect(page.locator('.sp-kind-character')).toHaveText('店员');
  await expect(page.locator('.sp-kind-action')).toHaveText(/店主/);

  // Esc 关闭浮层（焦点回到查找框后按键才由浮层处理）。
  await page.locator('[data-testid="find-input"]').click();
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await waitSaved(page);
});

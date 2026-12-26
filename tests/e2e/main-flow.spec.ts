import { readFile } from 'node:fs/promises';
import path from 'node:path';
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

test('主链路：打开剧本 → 间隙插入 → 保存 → 重开一致', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await page.locator('[data-testid="script-list-item"]').first().click();
  await waitSaved(page);

  // 种子的五类块全部渲染。
  const blocks = page.locator('.sp-block');
  await expect(blocks).toHaveCount(5);
  await expect(page.locator('.sp-kind-sceneHeading')).toHaveCount(1);
  await expect(page.locator('.sp-kind-action')).toHaveCount(1);
  await expect(page.locator('.sp-kind-character')).toHaveCount(1);
  await expect(page.locator('.sp-kind-dialogue')).toHaveCount(1);
  await expect(page.locator('.sp-kind-transition')).toHaveCount(1);

  // 首块前间隙右键打开菜单，插入场景标题。
  const gap = page.locator('.sp-gap').first();
  await gap.evaluate((el) => {
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));
  });
  await page.waitForSelector('.sp-gap-menu', { timeout: 5_000 });
  await page.locator('.sp-gap-menu button[data-kind="sceneHeading"]').click();

  // 新块聚焦，输入文本；菜单关闭。
  await page.waitForSelector('.sp-gap-menu', { state: 'detached', timeout: 5_000 });
  await page.keyboard.type('E2E 新场景');
  await waitSaved(page);

  const diskText = await readFile(
    path.join(projectDir, 'scripts', 'night-shift.screenplay'),
    'utf8',
  );
  expect(diskText).toContain('E2E 新场景');

  // 重开应用，剧本内容持久化一致。
  await closeApp(app);
  apps.pop();
  const reopened = await launchApp({ projectDir });
  apps.push(reopened);
  const page2 = await getWorkspacePage(reopened);
  await page2.locator('[data-testid="script-list-item"]').first().click();
  await expect(page2.locator('.sp-block')).toHaveCount(6);
  await expect(page2.locator('.sp-kind-sceneHeading')).toHaveCount(2);
  await expect(page2.locator('.sp-block').first()).toContainText('E2E 新场景');
});

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  launchApp,
  makeSaveDir,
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

test('新建项目 → 新建剧本：项目目录与剧本文件落盘', async () => {
  const parentDir = await makeSaveDir();
  dirs.push(parentDir);

  const app = await launchApp({ extraEnv: { SCREENPLAY_E2E_CHOOSE_DIR: parentDir } });
  apps.push(app);
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="welcome-page"]', { timeout: 20_000 });

  // 新建项目对话框。
  await page.locator('[data-testid="create-project-button"]').click();
  await page.waitForSelector('[data-testid="create-project-dialog"]', { timeout: 5_000 });
  await page.locator('[data-testid="project-name-input"]').fill('E2E 新项目');
  await page.locator('[data-testid="project-parent-input"]').fill(parentDir);
  await page.locator('[data-testid="create-project-confirm"]').click();

  await page.waitForSelector('[data-testid="project-workspace"]', { timeout: 10_000 });

  // 新建剧本对话框。
  await page.locator('[data-testid="new-script-button"]').click();
  await page.waitForSelector('[data-testid="new-script-dialog"]', { timeout: 5_000 });
  await page.locator('[data-testid="new-script-title-input"]').fill('测试剧本');
  await page.locator('[data-testid="new-script-confirm"]').click();

  await page.waitForSelector('[data-testid="script-list-item"]', { timeout: 10_000 });
  await expect(page.locator('[data-testid="script-list-item"]')).toHaveCount(1);

  const projectDir = path.join(parentDir, 'E2E 新项目');
  const scripts = (await readdir(path.join(projectDir, 'scripts'))).filter((f) => f.endsWith('.screenplay'));
  expect(scripts).toHaveLength(1);
  const scriptText = await readFile(path.join(projectDir, 'scripts', scripts[0]!), 'utf8');
  expect(scriptText).toContain('%screenplay 1');
  expect(scriptText).toContain('%title 测试剧本');
});

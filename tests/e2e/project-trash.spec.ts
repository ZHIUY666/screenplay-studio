import { expect, test, type ElectronApplication } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  SEED_SCREENPLAY,
} from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

test('项目回收站：删除项目后在回收站可见，恢复后回到首页列表并可打开', async () => {
  const projectDir = await createProject({
    'night-shift.screenplay': SEED_SCREENPLAY,
  });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);

  // 通过项目切换菜单退出到首页（注册表已登记该项目）。
  await page.locator('[data-testid="project-switch-button"]').click();
  await page.locator('[data-testid="project-switch-create"]').click();
  await page.waitForSelector('[data-testid="welcome-page"]', { timeout: 10_000 });

  const card = page.locator('[data-testid="project-card"]', { hasText: 'E2E 项目' });
  await expect(card).toBeVisible({ timeout: 5_000 });

  // 卡片菜单 → 删除项目（确认对话框文案保持既有）。
  await card.locator('[data-testid="project-card-menu-button"]').click();
  await page.locator('[data-testid="project-card-menu"]').getByText('删除').click();
  await page.waitForSelector('[data-testid="delete-project-dialog"]', { timeout: 5_000 });
  await page.locator('[data-testid="delete-project-confirm"]').click();

  // 删除后卡片从首页列表消失。
  await expect(card).toHaveCount(0, { timeout: 5_000 });
  await expect(
    page.locator('[data-testid="toast"]').filter({ hasText: '已移动到 .trash' }),
  ).toBeVisible({ timeout: 5_000 });

  // 打开回收站，被删项目可见且可恢复。
  await page.locator('[data-testid="trash-button"]').click();
  await page.waitForSelector('[data-testid="project-trash-dialog"]', { timeout: 5_000 });

  const trashItem = page.locator('[data-testid="project-trash-item"]', { hasText: 'E2E 项目' });
  await expect(trashItem).toBeVisible();
  await expect(
    trashItem.locator('[data-testid="project-trash-restore-button"]'),
  ).toBeEnabled();

  // 恢复：提示已恢复项目，回收站列表清空，首页列表重新出现。
  await trashItem.locator('[data-testid="project-trash-restore-button"]').click();
  await expect(
    page.locator('[data-testid="toast"]').filter({ hasText: '已恢复项目' }),
  ).toBeVisible({ timeout: 5_000 });
  await expect(page.locator('[data-testid="project-trash-empty"]')).toBeVisible({ timeout: 5_000 });
  await expect(card).toBeVisible({ timeout: 5_000 });

  // 关闭对话框，重新打开恢复的项目，可进入工作区。
  await page.locator('[data-testid="project-trash-close-button"]').click();
  await card.locator('[data-testid="project-card-menu-button"]').click();
  await page.locator('[data-testid="project-card-menu"]').getByText('打开').click();
  await page.waitForSelector('[data-testid="project-workspace"]', { timeout: 10_000 });
});

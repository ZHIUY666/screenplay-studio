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

test('历史备份：打开备份对话框，列表正常展示（可选冒烟）', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await waitSaved(page);

  await page.locator('[data-testid="more-menu-button"]').click();
  await page.locator('[data-testid="backups-button"]').click();
  await page.waitForSelector('[data-testid="backups-dialog"]', { timeout: 5_000 });
  const hasItems = await page.locator('[data-testid="backup-item"]').count();
  const hasEmpty = await page.locator('[data-testid="backups-empty"]').count();
  expect(hasItems + hasEmpty).toBeGreaterThan(0);
});

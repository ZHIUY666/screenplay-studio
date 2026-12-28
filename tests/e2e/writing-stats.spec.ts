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

test('写作统计：状态栏打开面板，展示场景 / 元素 / 今日字数与各场字数，目标保存与校验', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  await page.locator('[data-testid="writing-stats-button"]').click();
  const panel = page.locator('[data-testid="writing-stats-panel"]');
  await expect(panel).toBeVisible();
  await expect(page.locator('[data-testid="writing-stats-scenes"]')).toHaveText('1');
  await expect(page.locator('[data-testid="writing-stats-elements"]')).toHaveText('5');
  await expect(page.locator('[data-testid="writing-stats-today-words"]')).toHaveText('0');
  await expect(page.locator('[data-testid="writing-stats-scene-item"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="writing-stats-total-words"]')).not.toHaveText('0');
  await expect(page.locator('[data-testid="writing-stats-goal-progress"]')).toHaveAttribute(
    'role',
    'progressbar',
  );

  // 保存合法目标。
  const goalInput = page.locator('[data-testid="writing-stats-goal-input"]');
  await goalInput.fill('800');
  await page.locator('[data-testid="writing-stats-goal-save-button"]').click();
  await expect(goalInput).toHaveValue('800');

  // 非法目标显示错误提示。
  await goalInput.fill('20');
  await page.locator('[data-testid="writing-stats-goal-save-button"]').click();
  await expect(page.locator('[data-testid="writing-stats-goal-error"]')).toHaveText(
    '目标需为 50–5000 之间的整数',
  );

  await page.locator('[data-testid="writing-stats-close-button"]').click();
  await expect(panel).toBeHidden();
  await waitSaved(page);
});

test('写作统计：更多菜单项打开面板', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();

  await page.locator('[data-testid="more-menu-button"]').click();
  await page.locator('[data-testid="writing-stats-menu-item"]').click();
  await expect(page.locator('[data-testid="writing-stats-panel"]')).toBeVisible();
  await waitSaved(page);
});

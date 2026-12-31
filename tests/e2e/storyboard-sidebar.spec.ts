import { expect, test, type ElectronApplication, type Page } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  waitSaved,
} from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

const SEED_SCREENPLAY = `%screenplay 1
%id sp_e2e_sb
%title 夜班
%author 测试

@scene{id=s01, number=1} INT. 便利店 - 夜

@action{id=a01} 白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。

@character{id=c01} 店员

@dialogue{id=d01} 欢迎光临。
`;

const COLLAPSED_KEY = 'screenplay.sidebarCollapsed';
const WIDTH_KEY = 'screenplay.storyboardSidebarWidth';

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

/** 打开指定剧本并进入独立分镜创作台，等待分镜保存状态回到 saved。 */
async function openStoryboard(page: Page, fileName = '夜班.screenplay'): Promise<void> {
  await page.locator(`[data-testid="script-list-item"][data-script-file="${fileName}"]`).click();
  await waitSaved(page);
  await page.locator('[data-testid="storyboard-entry-button"]').click();
  await page.waitForSelector('[data-testid="storyboard-page"]', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="storyboard-workbench"]', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="sb-save-status"][data-status="saved"]', {
    timeout: 10_000,
  });
}

async function sidebarWidth(page: Page): Promise<number> {
  const box = await page.locator('[data-testid="sbp-sidebar"]').boundingBox();
  return box?.width ?? 0;
}

/** 等待宽度过渡动画结束，返回稳定后的侧栏宽度。 */
async function settledWidth(page: Page): Promise<number> {
  await page.waitForTimeout(320);
  return sidebarWidth(page);
}

test('分镜侧栏：收起 / 展开并写入持久化偏好', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  const root = page.locator('[data-testid="storyboard-page"]');
  const toggle = page.locator('[data-testid="sb-sidebar-toggle-button"]');
  const main = page.locator('[data-testid="storyboard-page"] main');
  await expect(root).toHaveAttribute('data-sidebar', 'open');
  const mainBefore = Math.round((await main.boundingBox())!.width);
  const sidebarBefore = Math.round(await sidebarWidth(page));

  // 收起：侧栏宽度归零、分隔条隐藏，主区占满；偏好写入 localStorage。
  await toggle.click();
  await expect(root).toHaveAttribute('data-sidebar', 'collapsed');
  await expect
    .poll(async () => sidebarWidth(page), { timeout: 2_000 })
    .toBeLessThan(1);
  await expect(page.locator('[data-testid="sb-sidebar-resizer"]')).toHaveCount(0);
  await expect
    .poll(async () => Math.round((await main.boundingBox())!.width), { timeout: 2_000 })
    .toBeGreaterThanOrEqual(mainBefore + sidebarBefore - 2);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), COLLAPSED_KEY)).toBe(
    'true',
  );

  // 再次点击展开，侧栏恢复宽度并回写偏好。
  await toggle.click();
  await expect(root).toHaveAttribute('data-sidebar', 'open');
  await expect(page.locator('[data-testid="sb-sidebar-resizer"]')).toHaveCount(1);
  expect(await settledWidth(page)).toBeGreaterThan(200);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), COLLAPSED_KEY)).toBe(
    'false',
  );
});

test('分镜侧栏：拖拽分隔条调整宽度，超界夹取，松开后持久化', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  const resizer = page.locator('[data-testid="sb-sidebar-resizer"]');
  const resizerBox = await resizer.boundingBox();
  expect(resizerBox).not.toBeNull();
  const before = await sidebarWidth(page);

  // 向右拖 120px。
  await page.mouse.move(resizerBox!.x + resizerBox!.width / 2, resizerBox!.y + 40);
  await page.mouse.down();
  await page.mouse.move(resizerBox!.x + resizerBox!.width / 2 + 120, resizerBox!.y + 40, {
    steps: 5,
  });
  await page.mouse.up();

  const after = Math.round(await settledWidth(page));
  expect(after).toBeGreaterThan(Math.round(before));
  expect(after).toBeLessThanOrEqual(420);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), WIDTH_KEY)).toBe(
    String(after),
  );

  // 向左拖到越界：夹取到最小宽度 200px。
  const resizerBox2 = await resizer.boundingBox();
  await page.mouse.move(resizerBox2!.x + resizerBox2!.width / 2, resizerBox2!.y + 40);
  await page.mouse.down();
  await page.mouse.move(resizerBox2!.x - 300, resizerBox2!.y + 40, { steps: 5 });
  await page.mouse.up();
  expect(Math.round(await settledWidth(page))).toBe(200);
  expect(await page.evaluate((key) => window.localStorage.getItem(key), WIDTH_KEY)).toBe(
    '200',
  );
});

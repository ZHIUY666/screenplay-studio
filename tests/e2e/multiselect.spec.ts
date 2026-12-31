import { expect, test, type Locator, type Page } from 'playwright/test';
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

async function kinds(page: Page): Promise<string[]> {
  return page
    .locator('.sp-block')
    .evaluateAll((nodes) =>
      nodes.map((n) => [...n.classList].find((c) => c.startsWith('sp-kind-')) ?? ''),
    );
}

test('多选：Shift+点击批量选中，工具条计数，整体下移/上移、批量转换、删除', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  const blocks = page.locator('.sp-block');
  // 先点首块，再 Shift+点击第三块，显式选中 0..2。
  await blocks.nth(0).click({ force: true });
  await blocks.nth(2).click({ force: true, modifiers: ['Shift'] });

  const toolbar = page.locator('[data-testid="batch-toolbar"]');
  await expect(toolbar).toBeVisible();
  await expect(page.locator('[data-testid="batch-count-label"]')).toHaveText('已选 3 个元素块');
  await expect(page.locator('.sp-block-multi-selected')).toHaveCount(3);

  // 整体下移：选中组与紧邻的对白块交换一位。
  await page.locator('[data-testid="batch-move-down-button"]').click();
  expect(await kinds(page)).toEqual([
    'sp-kind-dialogue',
    'sp-kind-sceneHeading',
    'sp-kind-action',
    'sp-kind-character',
    'sp-kind-transition',
  ]);

  // 整体上移：交换还原。
  await page.locator('[data-testid="batch-move-up-button"]').click();
  expect(await kinds(page)).toEqual([
    'sp-kind-sceneHeading',
    'sp-kind-action',
    'sp-kind-character',
    'sp-kind-dialogue',
    'sp-kind-transition',
  ]);

  // 批量转换为首三块为动作。
  await page.locator('[data-testid="batch-convert-action"]').click();
  expect(await kinds(page)).toEqual([
    'sp-kind-action',
    'sp-kind-action',
    'sp-kind-action',
    'sp-kind-dialogue',
    'sp-kind-transition',
  ]);

  // 删除选中三块，剩对白与转场。
  await page.locator('[data-testid="batch-delete-button"]').click();
  await expect(page.locator('.sp-block')).toHaveCount(2);
  expect(await kinds(page)).toEqual(['sp-kind-dialogue', 'sp-kind-transition']);
  await expect(page.locator('[data-testid="batch-toolbar"]')).toBeHidden();
  await waitSaved(page);
});

test('多选：Esc 先清除显式多选，普通点击同样清除', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  const blocks = page.locator('.sp-block');
  await blocks.nth(0).click({ force: true });
  await blocks.nth(2).click({ force: true, modifiers: ['Shift'] });
  await expect(page.locator('[data-testid="batch-toolbar"]')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="batch-toolbar"]')).toBeHidden();
  await expect(page.locator('.sp-block-multi-selected')).toHaveCount(0);

  // 再次多选后，普通点击清除显式集合。
  await blocks.nth(0).click({ force: true });
  await blocks.nth(2).click({ force: true, modifiers: ['Shift'] });
  await expect(page.locator('[data-testid="batch-toolbar"]')).toBeVisible();
  await blocks.nth(1).click({ force: true });
  await expect(page.locator('[data-testid="batch-toolbar"]')).toBeHidden();
  await waitSaved(page);
});

test('多选：末块下移按钮在边界禁用', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  const blocks = page.locator('.sp-block');
  await blocks.nth(2).click({ force: true });
  await blocks.nth(4).click({ force: true, modifiers: ['Shift'] });
  await expect(page.locator('[data-testid="batch-toolbar"]')).toBeVisible();
  const downButton = page.locator('[data-testid="batch-move-down-button"]') as Locator;
  await expect(downButton).toBeDisabled();
  await waitSaved(page);
});

test('多选：跨块拖选后连续上移保持整组选中与整组移动', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  // 从第 3 块（character）拖选到第 5 块（transition），派生选中 [2, 3, 4]。
  const blocks = page.locator('.sp-block');
  const start = await blocks.nth(2).boundingBox();
  const end = await blocks.nth(4).boundingBox();
  if (!start || !end) throw new Error('无法获取元素块位置');
  await page.mouse.move(start.x + 20, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + 20, end.y + end.height / 2, { steps: 8 });
  await page.mouse.up();

  await expect(page.locator('[data-testid="batch-count-label"]')).toHaveText('已选 3 个元素块');
  await expect(page.locator('.sp-block-multi-selected')).toHaveCount(3);

  const up = page.locator('[data-testid="batch-move-up-button"]');
  await up.click();
  expect(await kinds(page)).toEqual([
    'sp-kind-sceneHeading',
    'sp-kind-character',
    'sp-kind-dialogue',
    'sp-kind-transition',
    'sp-kind-action',
  ]);
  await expect(page.locator('[data-testid="batch-toolbar"]')).toBeVisible();
  await expect(page.locator('[data-testid="batch-count-label"]')).toHaveText('已选 3 个元素块');
  await expect(page.locator('.sp-block-multi-selected')).toHaveCount(3);

  // 再点一次上移：三块继续作为一组越过场景标题，仍保持整组选中。
  await up.click();
  expect(await kinds(page)).toEqual([
    'sp-kind-character',
    'sp-kind-dialogue',
    'sp-kind-transition',
    'sp-kind-sceneHeading',
    'sp-kind-action',
  ]);
  await expect(page.locator('[data-testid="batch-count-label"]')).toHaveText('已选 3 个元素块');
  await expect(page.locator('.sp-block-multi-selected')).toHaveCount(3);
  await waitSaved(page);
});

test('Delete 快捷键：显式选中单个块后删除，Ctrl+Z 撤销恢复', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  const blocks = page.locator('.sp-block');
  // 先点首块落锚点，再 Shift+点击首块，显式选中仅 1 个块（工具条仍不显示）。
  await blocks.nth(0).click({ force: true });
  await blocks.nth(0).click({ force: true, modifiers: ['Shift'] });
  await expect(page.locator('.sp-block-multi-selected')).toHaveCount(1);

  await page.keyboard.press('Delete');
  await expect(page.locator('.sp-block')).toHaveCount(4);
  await waitSaved(page);

  // 一步撤销恢复。
  await page.keyboard.press('Control+z');
  await expect(page.locator('.sp-block')).toHaveCount(5);
  await waitSaved(page);
});

test('Delete 快捷键：显式选中多个块后批量删除，Ctrl+Z 撤销恢复', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  const blocks = page.locator('.sp-block');
  await blocks.nth(0).click({ force: true });
  await blocks.nth(1).click({ force: true, modifiers: ['Shift'] });
  await expect(page.locator('[data-testid="batch-toolbar"]')).toBeVisible();
  await expect(page.locator('[data-testid="batch-count-label"]')).toHaveText('已选 2 个元素块');
  await expect(page.locator('.sp-block-multi-selected')).toHaveCount(2);

  await page.keyboard.press('Delete');
  await expect(page.locator('.sp-block')).toHaveCount(3);
  await expect(page.locator('[data-testid="batch-toolbar"]')).toBeHidden();
  await waitSaved(page);

  // 一步撤销恢复。
  await page.keyboard.press('Control+z');
  await expect(page.locator('.sp-block')).toHaveCount(5);
  await waitSaved(page);
});

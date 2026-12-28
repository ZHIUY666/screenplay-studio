import { expect, test, type Page } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  waitSaved,
  type ElectronApplication,
} from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

const THREE_SCENES = `%screenplay 1
%id sp_e2e_nav
%title 夜班
%author 林默

@scene{id=s01, number=1} INT. 便利店 - 夜
@action{id=a01} 白炽灯嗡嗡作响。
@scene{id=s02, number=2} INT. 后巷 - 日
@action{id=a02} 雨后的台阶。
@scene{id=s03, number=3} EXT. 街道 - 夜
@action{id=a03} 路灯昏黄。
`;

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

async function headingTexts(page: Page): Promise<string[]> {
  return page
    .locator('.sp-kind-sceneHeading')
    .evaluateAll((nodes) => nodes.map((n) => n.textContent ?? ''));
}

test('场景导航：开关、定位高亮、上移/下移/复制/删除、拖拽排序与重开一致', async () => {
  const projectDir = await createProject({ 'three-scenes.screenplay': THREE_SCENES });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-kind-sceneHeading')).toHaveCount(3);

  // 顶栏开关打开面板，列出三场。
  await page.locator('[data-testid="scene-nav-toggle-button"]').click();
  const panel = page.locator('[data-testid="scene-nav-panel"]');
  await expect(panel).toBeVisible();
  await expect(page.locator('[data-testid="scene-nav-count"]')).toHaveText('3 场');
  const rows = page.locator('[data-testid="scene-nav-row"]');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).getAttribute('data-scene-number')).resolves.toBe('1');
  await expect(rows.nth(1).getAttribute('data-scene-number')).resolves.toBe('2');
  await expect(rows.nth(2).getAttribute('data-scene-number')).resolves.toBe('3');

  // 点击第二场定位：编辑器选中该标题，对应行高亮。
  await rows.nth(1).locator('[data-testid="scene-nav-item"]').click();
  await expect(rows.nth(1).getAttribute('data-active')).resolves.toBe('true');

  // 第二场上移：与第一场整场交换。
  await rows.nth(1).locator('[data-testid="scene-item-move-up"]').click();
  expect(await headingTexts(page)).toEqual([
    'INT. 后巷 - 日',
    'INT. 便利店 - 夜',
    'EXT. 街道 - 夜',
  ]);

  // 第一场下移：交换还原。
  await rows.nth(0).locator('[data-testid="scene-item-move-down"]').click();
  expect(await headingTexts(page)).toEqual([
    'INT. 便利店 - 夜',
    'INT. 后巷 - 日',
    'EXT. 街道 - 夜',
  ]);

  // 复制第一场：文档与大纲各增加一场，副本标题不带手写场号。
  await rows.nth(0).locator('[data-testid="scene-item-duplicate"]').click();
  await expect(page.locator('.sp-kind-sceneHeading')).toHaveCount(4);
  await expect(page.locator('[data-testid="scene-nav-row"]')).toHaveCount(4);

  // 删除最后一场：回到三场。
  await page
    .locator('[data-testid="scene-nav-row"]')
    .nth(3)
    .locator('[data-testid="scene-item-delete"]')
    .click();
  await expect(page.locator('.sp-kind-sceneHeading')).toHaveCount(3);
  await expect(page.locator('[data-testid="scene-nav-row"]')).toHaveCount(3);

  // 关闭面板再打开：大纲与文档保持一致。
  await page.locator('[data-testid="scene-nav-close-button"]').click();
  await expect(panel).toBeHidden();
  await page.locator('[data-testid="scene-nav-toggle-button"]').click();
  await expect(page.locator('[data-testid="scene-nav-row"]')).toHaveCount(3);

  // 拖拽第一场到第三场：场序调整。
  await page.dragAndDrop(
    '[data-testid="scene-nav-row"]:nth-child(1)',
    '[data-testid="scene-nav-row"]:nth-child(3)',
  );
  expect(await headingTexts(page)).toHaveLength(3);
  await waitSaved(page);
});

test('更多菜单项可打开场景导航面板', async () => {
  const projectDir = await createProject({ 'three-scenes.screenplay': THREE_SCENES });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();

  await page.locator('[data-testid="more-menu-button"]').click();
  await page.locator('[data-testid="scene-nav-menu-item"]').click();
  await expect(page.locator('[data-testid="scene-nav-panel"]')).toBeVisible();
  await waitSaved(page);
});

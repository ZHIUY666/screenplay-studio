import { expect, test, type Locator } from 'playwright/test';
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

/** 间隙挂件的 8px 热区会拦截点击；force 跳过动作性检查，直接点击块中心聚焦。 */
async function focusBlock(locator: Locator): Promise<void> {
  await locator.click({ force: true });
}

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

test('撤销与移动/转换：移动交换可撤销，类型转换可撤销', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  // 角色名块下移：与后面的对白块交换。
  const characterBlock = page.locator('.sp-kind-character');
  await focusBlock(characterBlock);
  await page.keyboard.press('Alt+ArrowDown');
  const kindsAfterMove = await page.locator('.sp-block').evaluateAll((nodes) =>
    nodes.map((n) => [...n.classList].find((c) => c.startsWith('sp-kind-'))),
  );
  expect(kindsAfterMove).toEqual([
    'sp-kind-sceneHeading',
    'sp-kind-action',
    'sp-kind-dialogue',
    'sp-kind-character',
    'sp-kind-transition',
  ]);

  // 一步撤销：交换还原。
  await page.keyboard.press('Control+z');
  const kindsAfterUndo = await page.locator('.sp-block').evaluateAll((nodes) =>
    nodes.map((n) => [...n.classList].find((c) => c.startsWith('sp-kind-'))),
  );
  expect(kindsAfterUndo).toEqual([
    'sp-kind-sceneHeading',
    'sp-kind-action',
    'sp-kind-character',
    'sp-kind-dialogue',
    'sp-kind-transition',
  ]);

  // 对白块转换为场景标题（Ctrl+Alt+1）。
  const dialogueBlock = page.locator('.sp-kind-dialogue');
  await focusBlock(dialogueBlock);
  await page.keyboard.press('Control+Alt+1');
  await expect(page.locator('.sp-kind-sceneHeading')).toHaveCount(2);
  await expect(page.locator('.sp-kind-dialogue')).toHaveCount(0);

  // 撤销转换，回到对白。
  await page.keyboard.press('Control+z');
  await expect(page.locator('.sp-kind-dialogue')).toHaveCount(1);
  await expect(page.locator('.sp-kind-sceneHeading')).toHaveCount(1);
  await waitSaved(page);
});

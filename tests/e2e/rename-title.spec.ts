import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  makeSaveDir,
  SEED_SCREENPLAY,
  waitSaved,
} from './helpers';

const TITLE = '第1集 前情轮回·天台篇';
const FILE_NAME = '第1集-前情轮回·天台篇.screenplay';
/** 用户反馈中的历史损坏形式：%title "\"\\\"第1集 前情轮回·天台篇\\\"\"" */
const CORRUPTED_TITLE_LINE = `%title "\\"\\\\\\"${TITLE}\\\\\\"\\""`;

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

async function scriptsDirFiles(projectDir: string): Promise<string[]> {
  return (await readdir(path.join(projectDir, 'scripts')))
    .filter((f) => f.endsWith('.screenplay'))
    .sort();
}

async function expectUiTitleClean(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="script-list-item"]')).toHaveText([TITLE]);
  await expect(page.locator('.ws-breadcrumb-current')).toHaveText(TITLE);
  await expect(page.locator('[data-testid="save-status"]')).toContainText(TITLE);
  await expect(page.locator('[data-testid="script-list-item"]')).not.toContainText('"');
  await expect(page.locator('.ws-breadcrumb-current')).not.toContainText('\\');
  await expect(page.locator('[data-testid="save-status"]')).not.toContainText('\\');
}

async function expectDiskTitleClean(projectDir: string): Promise<string> {
  const raw = await readFile(path.join(projectDir, 'scripts', FILE_NAME), 'utf8');
  expect(raw).toContain(`%title "${TITLE}"`);
  expect(raw.split('\n').filter((line) => line.startsWith('%title '))).toEqual([
    `%title "${TITLE}"`,
  ]);
  expect(raw).not.toContain('\\"');
  expect(raw).not.toContain('\\\\');
  return raw;
}

/** 在编辑器最后一个块右侧空白处点击把光标定位到块末尾，再追加一段文本并等待落盘。 */
async function appendText(page: Page, text: string): Promise<void> {
  const lastBlock = page.locator('.sp-editor .sp-block').last();
  await lastBlock.scrollIntoViewIfNeeded();
  const box = await lastBlock.boundingBox();
  if (box === null) throw new Error('未找到编辑器末尾块');
  await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
  await page.keyboard.insertText(text);
  await waitSaved(page);
}

test('场景1：新建项目→新建含空格标题剧本→编辑保存→再次编辑→重开，标题始终干净不叠加引号', async () => {
  const parentDir = await makeSaveDir();
  dirs.push(parentDir);
  const projectDir = path.join(parentDir, 'E2E 改名项目');

  const app = await launchApp({ extraEnv: { SCREENPLAY_E2E_CHOOSE_DIR: parentDir } });
  apps.push(app);
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="welcome-page"]', { timeout: 20_000 });
  await page.locator('[data-testid="create-project-button"]').click();
  await page.waitForSelector('[data-testid="create-project-dialog"]', { timeout: 5_000 });
  await page.locator('[data-testid="project-name-input"]').fill('E2E 改名项目');
  await page.locator('[data-testid="project-parent-input"]').fill(parentDir);
  await page.locator('[data-testid="create-project-confirm"]').click();
  await page.waitForSelector('[data-testid="project-workspace"]', { timeout: 10_000 });

  await page.locator('[data-testid="new-script-button"]').click();
  await page.waitForSelector('[data-testid="new-script-dialog"]', { timeout: 5_000 });
  await page.locator('[data-testid="new-script-title-input"]').fill(TITLE);
  await page.locator('[data-testid="new-script-confirm"]').click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);

  await expectUiTitleClean(page);

  // 空剧本：点击空白处建首块并输入正文。
  const hint = page.getByTestId('editor-empty-hint');
  const hintBox = await hint.boundingBox();
  expect(hintBox).not.toBeNull();
  await page.mouse.click(hintBox!.x + hintBox!.width / 2, hintBox!.y + hintBox!.height / 2);
  await expect(page.locator('.sp-block')).toHaveCount(1);
  await page.keyboard.insertText('第一次编辑正文。');
  await waitSaved(page);

  expect(await scriptsDirFiles(projectDir)).toEqual([FILE_NAME]);
  let raw = await expectDiskTitleClean(projectDir);
  expect(raw).toContain('第一次编辑正文。');

  // 再次编辑保存：标题不叠加引号/反斜杠。
  await appendText(page, '第二次编辑正文。');
  await expectUiTitleClean(page);
  raw = await expectDiskTitleClean(projectDir);
  expect(raw).toContain('第一次编辑正文。');
  expect(raw).toContain('第二次编辑正文。');

  // 关闭重开：标题仍干净、正文已保存。
  await closeApp(app);
  apps.pop();
  const reopened = await launchApp({ projectDir });
  apps.push(reopened);
  const page2 = await getWorkspacePage(reopened);
  await expect(page2.locator('[data-testid="script-list-item"]')).toHaveText([TITLE]);
  await page2.locator('[data-testid="script-list-item"]').first().click();
  await page2.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page2);
  await expectUiTitleClean(page2);
  await expect(page2.locator('.sp-editor')).toContainText('第二次编辑正文。');
  await expectDiskTitleClean(projectDir);
});

test('场景2：重命名已有剧本为含空格标题→继续编辑保存→标题不回退旧标题、磁盘规范、重开保持', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);
  await expect(page.locator('[data-testid="script-list-item"]')).toHaveText(['夜班']);

  // 通过「重命名剧本」输入含空格标题。
  await page.locator('[data-testid="more-menu-button"]').click();
  await page.locator('[data-testid="rename-script-button"]').click();
  await page.waitForSelector('[data-testid="rename-script-dialog"]', { timeout: 5_000 });
  await page.locator('[data-testid="rename-script-input"]').fill(TITLE);
  await page.locator('[data-testid="rename-script-confirm"]').click();
  await page.waitForSelector('[data-testid="rename-script-dialog"]', {
    state: 'detached',
    timeout: 5_000,
  });
  await expect(page.locator('.ws-breadcrumb-current')).toHaveText(TITLE);
  await expect(page.locator('[data-testid="script-list-item"]')).toHaveText([TITLE]);

  // 重命名后继续编辑正文并等待自动保存：标题不回退旧标题，meta 使用新标题。
  await appendText(page, '重命名后的修改。');
  await expectUiTitleClean(page);
  expect(await scriptsDirFiles(projectDir)).toEqual([FILE_NAME]);
  const raw = await expectDiskTitleClean(projectDir);
  expect(raw).toContain('%author 林默');
  expect(raw).toContain('重命名后的修改。');

  // 再等一个自动保存周期：不得出现额外保存把旧标题写回。
  await page.waitForTimeout(800);
  await expectUiTitleClean(page);
  await expectDiskTitleClean(projectDir);

  // 关闭重开：标题与正文保持。
  await closeApp(app);
  apps.pop();
  const reopened = await launchApp({ projectDir });
  apps.push(reopened);
  const page2 = await getWorkspacePage(reopened);
  await expect(page2.locator('[data-testid="script-list-item"]')).toHaveText([TITLE]);
  await page2.locator('[data-testid="script-list-item"]').first().click();
  await page2.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page2);
  await expectUiTitleClean(page2);
  await expect(page2.locator('.sp-editor')).toContainText('重命名后的修改。');
  await expectDiskTitleClean(projectDir);
});

test('场景3：历史重复转义损坏的种子文件打开即恢复干净标题，编辑保存后磁盘归一为规范形式', async () => {
  const seed = [
    '%screenplay 1',
    '%id sp_corrupt',
    CORRUPTED_TITLE_LINE,
    '%author 林默',
    '',
    '@action{id=a1} 原始正文。',
    '',
  ].join('\n');
  expect(CORRUPTED_TITLE_LINE).toContain('\\"');
  expect(CORRUPTED_TITLE_LINE).toContain('\\\\');
  const projectDir = await createProject({ 'corrupted.screenplay': seed });
  dirs.push(projectDir);
  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);

  // 未打开前侧边栏摘要已恢复干净标题。
  await expect(page.locator('[data-testid="script-list-item"]')).toHaveText([TITLE]);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);
  await expect(page.locator('[data-testid="script-list-item"]')).toHaveText([TITLE]);
  await expect(page.locator('.ws-breadcrumb-current')).toHaveText(TITLE);
  await expect(page.locator('[data-testid="save-status"]')).toContainText(TITLE);
  await expect(page.locator('[data-testid="script-list-item"]')).not.toContainText('"');
  await expect(page.locator('.ws-breadcrumb-current')).not.toContainText('\\');

  // 编辑保存后磁盘 %title 归一为规范形式（引号包裹一次，不叠加反斜杠）。
  await appendText(page, '归一后的修改。');
  const raw = await readFile(path.join(projectDir, 'scripts', 'corrupted.screenplay'), 'utf8');
  expect(raw.split('\n').filter((line) => line.startsWith('%title '))).toEqual([
    `%title "${TITLE}"`,
  ]);
  expect(raw).not.toContain('\\"');
  expect(raw).not.toContain('\\\\');
  expect(raw).toContain('%author 林默');
  expect(raw).toContain('归一后的修改。');
  await expect(page.locator('.ws-breadcrumb-current')).toHaveText(TITLE);
  await expect(page.locator('[data-testid="script-list-item"]')).toHaveText([TITLE]);
});

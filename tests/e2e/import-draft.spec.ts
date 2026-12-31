import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
const draftDirs: string[] = [];

/** 五元素粗稿：场景标题 / 动作 / 角色名 / 对白 / 转场。 */
const DRAFT_TXT = [
  'INT. 便利店 - 夜',
  '白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。',
  '店员',
  '欢迎光临。',
  'CUT TO:',
].join('\n');

/** 原生 .screenplay：五类元素 + 头部指令。 */
const SCREENPLAY = [
  '%screenplay 1',
  '%id sp_e2e001',
  '%title 夜班便利店',
  '%author 林默',
  '',
  '@scene{id=s01, number=1} INT. 便利店 - 夜',
  '',
  '@action{id=a01} 白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。',
  '',
  '@character{id=c01} 店员',
  '',
  '@dialogue{id=d01} 欢迎光临。',
  '',
  '@transition{id=t01} CUT TO:',
].join('\n');

async function writeDraftFile(content: string, fileName: string): Promise<string> {
  const draftDir = await mkdtemp(path.join(os.tmpdir(), 'sp-e2e-draft-'));
  draftDirs.push(draftDir);
  const draftPath = path.join(draftDir, fileName);
  await writeFile(draftPath, content, 'utf8');
  return draftPath;
}

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
  for (const draftDir of draftDirs) await cleanupDir(draftDir);
  draftDirs.length = 0;
});

/** 打开工作区并点击侧栏导入按钮，等待预览对话框可见。 */
async function openImportDialog(page: Page): Promise<void> {
  await page.locator('[data-testid="import-draft-button"]').click();
  await page.waitForSelector('[data-testid="import-draft-dialog"]', { timeout: 10_000 });
}

test('txt 粗稿导入：预览改类型、标题、落盘后类型与 id 正确', async () => {
  const projectDir = await createProject({});
  dirs.push(projectDir);
  const draftPath = await writeDraftFile(DRAFT_TXT, '夜班粗稿.txt');

  const app = await launchApp({ projectDir, extraEnv: { SCREENPLAY_E2E_PICK_DRAFT: draftPath } });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await openImportDialog(page);
  const rows = page.locator('[data-testid="import-draft-element-row"]');
  await expect(rows).toHaveCount(5);

  // 第二行（动作）改为角色名。
  await rows.nth(1).locator('[data-testid="import-draft-kind-select"]').selectOption('character');

  await page.locator('[data-testid="import-draft-title"]').fill('夜班便利店');
  await expect(page.locator('[data-testid="import-draft-target-file"]')).toContainText(
    '夜班便利店.screenplay',
  );

  await page.locator('[data-testid="import-draft-confirm"]').click();

  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);

  const disk = await readFile(path.join(projectDir, 'scripts', '夜班便利店.screenplay'), 'utf8');
  expect(disk.startsWith('%screenplay 1')).toBe(true);
  expect(disk).toMatch(/@scene\{id=[0-9a-z_]+, number=1\} INT\. 便利店 - 夜/);
  expect(disk).toMatch(/@character\{id=[0-9a-z_]+\} 白炽灯嗡嗡作响。/);
  expect(disk).toContain('@dialogue');
  expect(disk).toContain('@transition');
  // 元素 id 合法且唯一。
  const ids = [
    ...disk.matchAll(
      /@(?:scene|action|character|parenthetical|dialogue|transition)\{id=([0-9a-z_]+)/g,
    ),
  ].map((match) => match[1] ?? '');
  expect(ids.length).toBe(5);
  expect(new Set(ids).size).toBe(ids.length);
});

test('原生 .screenplay 导入：预览标签 / 标题 / 元素正确，确认后落盘并打开', async () => {
  const projectDir = await createProject({});
  dirs.push(projectDir);
  const draftPath = await writeDraftFile(SCREENPLAY, '夜班.screenplay');

  const app = await launchApp({ projectDir, extraEnv: { SCREENPLAY_E2E_PICK_DRAFT: draftPath } });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await openImportDialog(page);
  await expect(page.locator('[data-testid="import-draft-dialog"]')).toContainText('纸游剧本（.screenplay）');

  const rows = page.locator('[data-testid="import-draft-element-row"]');
  await expect(rows).toHaveCount(5);
  await expect(page.locator('[data-testid="import-draft-title"]')).toHaveValue('夜班便利店');
  await expect(page.locator('[data-testid="import-draft-target-file"]')).toContainText(
    '夜班便利店.screenplay',
  );

  await page.locator('[data-testid="import-draft-confirm"]').click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);

  const disk = await readFile(path.join(projectDir, 'scripts', '夜班便利店.screenplay'), 'utf8');
  expect(disk.startsWith('%screenplay 1')).toBe(true);
  expect(disk).toMatch(/@scene\{id=[0-9a-z_]+, number=1\} INT\. 便利店 - 夜/);
  expect(disk).toContain('@action');
  expect(disk).toContain('@character');
  expect(disk).toContain('@dialogue');
  expect(disk).toContain('@transition');

  const items = page.locator('[data-testid="script-list-item"]');
  await expect(items).toHaveCount(1);
  await expect(page.locator('[data-testid="script-list-item"][data-active="true"]')).toHaveAttribute(
    'data-script-file',
    '夜班便利店.screenplay',
  );
});

test('同名标题再次导入：自动保存为 -2 副本并打开副本', async () => {
  const projectDir = await createProject({});
  dirs.push(projectDir);
  const draftPath = await writeDraftFile(DRAFT_TXT, '夜班粗稿.txt');

  const app = await launchApp({ projectDir, extraEnv: { SCREENPLAY_E2E_PICK_DRAFT: draftPath } });
  apps.push(app);
  const page = await getWorkspacePage(app);

  // 第一次导入。
  await openImportDialog(page);
  await page.locator('[data-testid="import-draft-title"]').fill('重名剧本');
  await page.locator('[data-testid="import-draft-confirm"]').click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);

  // 第二次导入同一粗稿、同名标题。
  await openImportDialog(page);
  await page.locator('[data-testid="import-draft-title"]').fill('重名剧本');
  await expect(page.locator('[data-testid="import-draft-target-file"]')).toContainText(
    '重名剧本-2.screenplay',
  );
  await page.locator('[data-testid="import-draft-confirm"]').click();

  await waitSaved(page);
  const items = page.locator('[data-testid="script-list-item"]');
  await expect(items).toHaveCount(2);
  const active = page.locator('[data-testid="script-list-item"][data-active="true"]');
  await expect(active).toHaveAttribute('data-script-file', '重名剧本-2.screenplay');

  const files = await readFile(path.join(projectDir, 'scripts', '重名剧本.screenplay'), 'utf8');
  const copy = await readFile(path.join(projectDir, 'scripts', '重名剧本-2.screenplay'), 'utf8');
  expect(files).toContain('重名剧本');
  expect(copy).toContain('重名剧本');
});

test('取消导入：不产生新剧本，当前文档不变', async () => {
  const projectDir = await createProject({});
  dirs.push(projectDir);
  const draftPath = await writeDraftFile(DRAFT_TXT, '夜班粗稿.txt');

  const app = await launchApp({ projectDir, extraEnv: { SCREENPLAY_E2E_PICK_DRAFT: draftPath } });
  apps.push(app);
  const page = await getWorkspacePage(app);

  await openImportDialog(page);
  await expect(page.locator('[data-testid="import-draft-element-row"]')).toHaveCount(5);
  await page.locator('[data-testid="import-draft-cancel"]').click();
  await page.waitForSelector('[data-testid="import-draft-dialog"]', {
    state: 'detached',
    timeout: 5_000,
  });

  const entries = await readdir(path.join(projectDir, 'scripts'));
  expect(entries).toHaveLength(0);
  await expect(page.locator('[data-testid="script-list-item"]')).toHaveCount(0);
});

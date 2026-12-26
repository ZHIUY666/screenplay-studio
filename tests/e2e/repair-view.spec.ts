import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  type ElectronApplication,
} from './helpers';

const INVALID_SCREENPLAY = `%screenplay 1
%id sp_bad

@unknown{id=x01} 这是无法识别的标签
`;

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

test('解析失败：只读修复视图展示诊断与原文，不进入编辑器', async () => {
  const projectDir = await createProject({ 'broken.screenplay': INVALID_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"][data-script-file="broken.screenplay"]').click();

  await page.waitForSelector('[data-testid="repair-view"]', { timeout: 10_000 });
  await expect(page.locator('[data-testid="repair-diagnostic"][data-code="FORMAT_UNKNOWN_TAG"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="repair-raw-text"]')).toContainText('无法识别的标签');
  await expect(page.locator('[data-testid="editor-surface"]')).toHaveCount(0);

  // 只读修复视图不覆盖原文件：磁盘内容与种子一致。
  const diskText = await readFile(
    path.join(projectDir, 'scripts', 'broken.screenplay'),
    'utf8',
  );
  expect(diskText).toBe(INVALID_SCREENPLAY);
});

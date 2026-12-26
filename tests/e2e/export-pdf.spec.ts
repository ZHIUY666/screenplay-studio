import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  makeSaveDir,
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

test('导出 PDF：生成 %PDF 文件并提示已导出', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const saveDir = await makeSaveDir();
  dirs.push(saveDir);

  const app = await launchApp({ projectDir, saveDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await waitSaved(page);

  await page.locator('[data-testid="export-pdf-button"]').click();

  let pdfFiles: string[] = [];
  await expect
    .poll(
      async () => {
        pdfFiles = (await readdir(saveDir)).filter((f) => f.endsWith('.pdf'));
        return pdfFiles.length;
      },
      { timeout: 20_000, intervals: [500, 1_000] },
    )
    .toBeGreaterThan(0);

  const pdfPath = path.join(saveDir, pdfFiles[0]!);
  const head = (await readFile(pdfPath)).subarray(0, 4).toString('utf8');
  expect(head.startsWith('%PDF')).toBe(true);

  await expect(page.locator('[data-testid="toast"][data-kind="info"]')).toContainText('已导出 PDF');
});

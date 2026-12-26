import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  waitSaved,
  type ElectronApplication,
} from './helpers';

const EMPTY_SCREENPLAY = `%screenplay 1
%id sp_empty
%title 空剧本
`;

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

test('空剧本点击空白处直接输入：首块为带 id 的 action，自动保存成功', async () => {
  const projectDir = await createProject({ 'empty.screenplay': EMPTY_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await page.waitForSelector('[data-testid="editor-surface"]');

  // 模拟用户点击占位提示（落在白色页边而非可编辑区本身）。
  const hint = page.getByTestId('editor-empty-hint');
  const box = await hint.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);

  await expect(page.locator('.sp-block')).toHaveCount(1);
  const firstBlock = page.locator('.sp-block').first();
  await expect(firstBlock).toHaveClass(/sp-kind-action/);
  const firstId = await firstBlock.getAttribute('data-element-id');
  expect(firstId).toMatch(/^action_[0-9a-f]+$/);

  await page.keyboard.insertText('第一场');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('第二行');
  await waitSaved(page);

  await expect(page.locator('[data-testid="save-status"]')).toHaveAttribute('data-status', 'saved');
  await expect(page.locator('.sp-block')).toHaveCount(2);
  const ids = await page
    .locator('.sp-block')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-element-id') ?? ''));
  expect(ids.every((id) => id.length > 0)).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);

  const disk = await readFile(path.join(projectDir, 'scripts', 'empty.screenplay'), 'utf8');
  expect(disk).toContain('第一场');
  expect(disk).toContain('第二行');
  expect(disk).toMatch(/@action\{id=action_[0-9a-f]+\} 第一场/);
  expect(disk).not.toContain('id=}');
});
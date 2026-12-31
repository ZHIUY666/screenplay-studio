import { expect, test, type ElectronApplication, type Page } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  SEED_SCREENPLAY,
  waitSaved,
} from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

const SECOND_SCREENPLAY = `%screenplay 1
%id sp_second_001
%title 第二集
%author 林默

@scene{id=ss01, number=1} INT. 仓库 - 日

@action{id=sa01} 第二集的开场动作。

@character{id=sc01} 旁白

@dialogue{id=sd01} 第二集对白。
`;

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

async function openScript(page: Page, title: string): Promise<void> {
  await page.locator('[data-testid="script-list-item"]', { hasText: title }).first().click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);
}

test('剧本回收站：删除剧本后在回收站可见，恢复后回到侧栏且可打开，不切换当前文档', async () => {
  const projectDir = await createProject({
    'night-shift.screenplay': SEED_SCREENPLAY,
    'second-script.screenplay': SECOND_SCREENPLAY,
  });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);

  // 打开第一个剧本。
  await openScript(page, '夜班');

  // 通过更多菜单删除当前剧本（确认对话框文案保持既有）。
  await page.locator('[data-testid="more-menu-button"]').click();
  await page.locator('[data-testid="delete-script-button"]').click();
  await page.waitForSelector('[data-testid="confirm-dialog"]', { timeout: 5_000 });
  await page.locator('[data-testid="delete-script-confirm"]').click();
  await expect(
    page.locator('[data-testid="toast"]').filter({ hasText: '已移入回收站' }),
  ).toBeVisible();

  // 侧栏只剩第二集；被删剧本不在列表中。
  await expect(page.locator('[data-testid="script-list-item"]')).toHaveCount(1, { timeout: 5_000 });
  await expect(
    page.locator('[data-testid="script-list-item"]', { hasText: '夜班' }),
  ).toHaveCount(0);

  // 打开回收站。
  await page.locator('[data-testid="script-trash-button"]').click();
  await page.waitForSelector('[data-testid="script-trash-dialog"]', { timeout: 5_000 });

  const trashItem = page.locator('[data-testid="script-trash-item"]', {
    hasText: 'night-shift.screenplay',
  });
  await expect(trashItem).toBeVisible();
  await expect(
    trashItem.locator('[data-testid="script-trash-item-status"]'),
  ).toHaveAttribute('data-recoverable', 'true');

  // 恢复：提示已恢复剧本，回收站列表清空，侧栏出现恢复项。
  await trashItem.locator('[data-testid="script-trash-restore-button"]').click();
  await expect(
    page.locator('[data-testid="toast"]').filter({ hasText: '已恢复剧本' }),
  ).toBeVisible();
  await expect(page.locator('[data-testid="script-trash-empty"]')).toBeVisible({ timeout: 5_000 });
  await expect(
    page.locator('[data-testid="script-list-item"]', { hasText: '夜班' }),
  ).toBeVisible({ timeout: 5_000 });

  // 恢复未自动切换当前文档：对话框关闭前编辑器仍为空态。
  await expect(page.locator('.sp-editor')).toHaveCount(0);

  // 关闭对话框，手动打开恢复的剧本，内容可读。
  await page.locator('[data-testid="script-trash-close-button"]').click();
  await page.waitForSelector('[data-testid="script-trash-dialog"]', {
    state: 'detached',
    timeout: 5_000,
  });
  await openScript(page, '夜班');
  await expect(page.locator('.sp-editor')).toContainText('白炽灯嗡嗡作响。');

  // 侧栏两个剧本均在。
  await expect(
    page.locator('[data-testid="script-list-item"]', { hasText: '第二集' }),
  ).toBeVisible();
});

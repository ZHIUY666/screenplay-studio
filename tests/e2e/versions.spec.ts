import { readFile } from 'node:fs/promises';
import path from 'node:path';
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

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

/** 30 场（每场 场景标题 + 动作 + 角色 + 对白 = 120 块）的长剧本，预览内容远超预览面板高度。 */
function buildLongScreenplay(): string {
  const lines: string[] = [
    '%screenplay 1',
    '%id sp_versions_long',
    '%title 长剧本',
    '',
    '@action{id=a000} 开场白。',
    '',
  ];
  for (let i = 1; i <= 30; i += 1) {
    const n = String(i).padStart(3, '0');
    lines.push(`@scene{id=s${n}, number=${i}} INT. 场景 ${i} - 夜`);
    lines.push('');
    lines.push(`@action{id=a${n}} 这是第 ${i} 场的动作描述。`);
    lines.push('');
    lines.push(`@character{id=c${n}} 角色${i}`);
    lines.push('');
    lines.push(`@dialogue{id=d${n}} 第 ${i} 场对白。`);
    lines.push('');
  }
  return lines.join('\n');
}

async function openScript(page: Page): Promise<void> {
  await page.locator('[data-testid="script-list-item"]').first().click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);
}

async function openVersions(page: Page): Promise<void> {
  await page.locator('[data-testid="versions-button"]').click();
  await page.waitForSelector('[data-testid="versions-dialog"]', { timeout: 5_000 });
}

async function closeVersions(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="versions-dialog"]', {
    state: 'detached',
    timeout: 5_000,
  });
}

function manualItem(page: Page, label: string) {
  return page
    .locator('[data-testid="version-item"][data-version-kind="manual"]')
    .filter({ hasText: label });
}

/** 断言「切换到此版本」按钮完整落在预览面板可视区内（无需滚走内容）。 */
async function expectSwitchButtonInPane(page: Page): Promise<void> {
  const rects = await page.evaluate(() => {
    const pane = document.querySelector<HTMLElement>('.versions-preview-pane');
    const button = document.querySelector<HTMLElement>('[data-testid="version-restore-button"]');
    if (pane === null || button === null) return null;
    const p = pane.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    return {
      paneTop: p.top,
      paneBottom: p.bottom,
      paneLeft: p.left,
      paneRight: p.right,
      buttonTop: b.top,
      buttonBottom: b.bottom,
      buttonLeft: b.left,
      buttonRight: b.right,
      paneClientHeight: pane.clientHeight,
      paneScrollHeight: pane.scrollHeight,
    };
  });
  expect(rects).not.toBeNull();
  const r = rects!;
  expect(r.buttonBottom).toBeLessThanOrEqual(r.paneBottom + 1);
  expect(r.buttonTop).toBeGreaterThanOrEqual(r.paneTop - 1);
  expect(r.buttonLeft).toBeGreaterThanOrEqual(r.paneLeft - 1);
  expect(r.buttonRight).toBeLessThanOrEqual(r.paneRight + 1);
  // 预览面板本身不滚动（滚动发生在内部内容块区）。
  expect(r.paneScrollHeight).toBeLessThanOrEqual(r.paneClientHeight + 1);
}

test('版本管理：保存两个内容不同的手动版本，切换选中预览内容变化，切换到旧版本恢复编辑器与磁盘，重启后保留并可删除', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const scriptPath = path.join(projectDir, 'scripts', 'night-shift.screenplay');
  const diskText = () => readFile(scriptPath, 'utf8');

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);

  // 打开版本对话框：首次为空态。
  await openVersions(page);
  await expect(page.locator('[data-testid="versions-dialog"]')).toBeVisible();
  await expect(page.locator('[data-testid="versions-empty"]')).toBeVisible();

  // 保存手动版本 A（原始内容）。
  await page.locator('[data-testid="version-label-input"]').fill('第一版');
  await page.locator('[data-testid="version-create-button"]').click();
  await expect(
    page.locator('[data-testid="version-item"][data-version-kind="manual"]'),
  ).toHaveCount(1, { timeout: 5_000 });
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('第一版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '白炽灯嗡嗡作响。',
  );
  await closeVersions(page);

  // 编辑正文并保存（保存覆盖前产生自动备份）。
  await page.locator('.sp-editor').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('新增的一句。');
  await waitSaved(page);

  // 保存手动版本 B（含新增内容）。
  await openVersions(page);
  await expect(page.locator('[data-testid="version-item"][data-version-kind="auto"]')).toHaveCount(
    1,
    { timeout: 5_000 },
  );
  await page.locator('[data-testid="version-label-input"]').fill('第二版');
  await page.locator('[data-testid="version-create-button"]').click();
  await expect(
    page.locator('[data-testid="version-item"][data-version-kind="manual"]'),
  ).toHaveCount(2, { timeout: 5_000 });
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('第二版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '新增的一句。',
  );
  await expectSwitchButtonInPane(page);

  // 点击切换到版本 A：选中态、预览标题与正文实际变化（不再含新增句）。
  const versionA = manualItem(page, '第一版');
  const versionB = manualItem(page, '第二版');
  await versionA.click();
  await expect(versionA).toHaveAttribute('data-selected', 'true');
  await expect(versionB).not.toHaveAttribute('data-selected', 'true');
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('第一版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '白炽灯嗡嗡作响。',
  );
  await expect(page.locator('[data-testid="version-preview-blocks"]')).not.toContainText(
    '新增的一句。',
  );

  // 版本项是真正的 button：可聚焦、Enter 激活切换（Tab/Enter 键盘路径）。
  await expect(versionB).toHaveJSProperty('tagName', 'BUTTON');
  await versionB.focus();
  await page.keyboard.press('Enter');
  await expect(versionB).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('第二版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '新增的一句。',
  );

  await versionA.focus();
  await page.keyboard.press('Enter');
  await expect(versionA).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('第一版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).not.toContainText(
    '新增的一句。',
  );

  // 切换到此版本：内联确认（文案明确为切换）→ 确认。
  const switchButton = page.locator('[data-testid="version-restore-button"]');
  await expect(switchButton).toContainText('切换到此版本');
  await expectSwitchButtonInPane(page);
  await switchButton.click();
  await expect(page.locator('[data-testid="version-restore-confirm-bar"]')).toContainText(
    '切换后当前内容将被此版本覆盖（覆盖前会自动备份）。',
  );
  await expect(page.locator('[data-testid="version-restore-confirm"]')).toContainText('确认切换');
  await page.locator('[data-testid="version-restore-confirm"]').click();

  await page.waitForSelector('[data-testid="versions-dialog"]', {
    state: 'detached',
    timeout: 5_000,
  });
  await expect(
    page.locator('[data-testid="toast"]').filter({ hasText: '已切换到该版本，将自动保存' }),
  ).toBeVisible();
  await waitSaved(page);

  // 编辑器内容回到版本 A（不含新增句），磁盘文件随之落盘。
  await expect(page.locator('.sp-editor')).toContainText('白炽灯嗡嗡作响。');
  await expect(page.locator('.sp-editor')).not.toContainText('新增的一句。');
  await expect
    .poll(async () => (await diskText()).includes('新增的一句。'), { timeout: 10_000 })
    .toBe(false);
  expect(await diskText()).toContain('白炽灯嗡嗡作响。');

  // 重启应用：两个手动版本均保留，版本 B 的预览仍含新增句。
  await closeApp(app);
  apps.pop();
  const reopened = await launchApp({ projectDir });
  apps.push(reopened);
  const page2 = await getWorkspacePage(reopened);
  await openScript(page2);
  await openVersions(page2);

  const reopenedA = manualItem(page2, '第一版');
  const reopenedB = manualItem(page2, '第二版');
  await expect(reopenedA).toHaveCount(1);
  await expect(reopenedB).toHaveCount(1);
  await reopenedB.click();
  await expect(page2.locator('[data-testid="version-preview-title"]')).toHaveText('第二版');
  await expect(page2.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '新增的一句。',
  );

  // 选中自动版本：无删除按钮；切换后再切回手动版本可删除。
  const autoItem = page2.locator('[data-testid="version-item"][data-version-kind="auto"]').first();
  await autoItem.click();
  await expect(page2.locator('[data-testid="version-preview-title"]')).toHaveText('自动保存');
  await expect(page2.locator('[data-testid="version-delete-button"]')).toHaveCount(0);

  await reopenedA.click();
  await expect(page2.locator('[data-testid="version-preview-title"]')).toHaveText('第一版');
  await page2.locator('[data-testid="version-delete-button"]').click();
  await page2.waitForSelector('[data-testid="version-delete-confirm"]', { timeout: 5_000 });
  await page2.locator('[data-testid="version-delete-confirm"]').click();

  await expect(
    page2.locator('[data-testid="version-item"][data-version-kind="manual"]'),
  ).toHaveCount(1, { timeout: 5_000 });
  await expect(manualItem(page2, '第二版')).toHaveCount(1);
  await expect(manualItem(page2, '第一版')).toHaveCount(0);
  await expect(
    page2.locator('[data-testid="toast"]').filter({ hasText: '已删除版本' }),
  ).toBeVisible();
});

test('版本管理：长内容预览时切换按钮固定在面板可见位置，仅预览内容块内部滚动，可切换不同版本', async () => {
  const projectDir = await createProject({ 'long-script.screenplay': buildLongScreenplay() });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);
  await openVersions(page);

  // 保存手动版本（长内容）。
  await page.locator('[data-testid="version-label-input"]').fill('长剧本第一版');
  await page.locator('[data-testid="version-create-button"]').click();
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('长剧本第一版', {
    timeout: 5_000,
  });

  // 预览内容块自身可滚动；切换按钮固定可见；对话框在视口内且无横向溢出。
  const layout = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[data-testid="versions-dialog"]');
    const blocks = document.querySelector<HTMLElement>('[data-testid="version-preview-blocks"]');
    const button = document.querySelector<HTMLElement>('[data-testid="version-restore-button"]');
    const columns = document.querySelector<HTMLElement>('.versions-columns');
    if (dialog === null || blocks === null || button === null || columns === null) {
      throw new Error('版本对话框未完整渲染');
    }
    const dr = dialog.getBoundingClientRect();
    const cr = columns.getBoundingClientRect();
    return {
      dialogInViewport:
        dr.left >= 0 &&
        dr.top >= 0 &&
        dr.right <= window.innerWidth &&
        dr.bottom <= window.innerHeight,
      columnsHeight: cr.height,
      blocksClientHeight: blocks.clientHeight,
      blocksScrollHeight: blocks.scrollHeight,
      blocksClientWidth: blocks.clientWidth,
      blocksScrollWidth: blocks.scrollWidth,
      blockCount: document.querySelectorAll('[data-testid="version-preview-block"]').length,
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
  expect(layout.dialogInViewport).toBe(true);
  expect(layout.columnsHeight).toBeGreaterThanOrEqual(300);
  expect(layout.blockCount).toBeGreaterThanOrEqual(100);
  expect(layout.blocksScrollHeight).toBeGreaterThan(layout.blocksClientHeight + 100);
  expect(layout.blocksScrollWidth).toBeLessThanOrEqual(layout.blocksClientWidth + 1);
  expect(layout.docScrollWidth).toBeLessThanOrEqual(layout.innerWidth);
  await expectSwitchButtonInPane(page);

  // 内容块区滚动到底：最后一块可见，切换按钮仍在同一位置。
  const afterScroll = await page.evaluate(() => {
    const blocks = document.querySelector<HTMLElement>('[data-testid="version-preview-blocks"]');
    const button = document.querySelector<HTMLElement>('[data-testid="version-restore-button"]');
    if (blocks === null || button === null) throw new Error('版本对话框未完整渲染');
    blocks.scrollTop = blocks.scrollHeight;
    const br = blocks.getBoundingClientRect();
    const blocksList = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="version-preview-block"]'),
    );
    const lastRect = blocksList[blocksList.length - 1]!.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    return {
      scrollTop: blocks.scrollTop,
      scrollMax: blocks.scrollHeight - blocks.clientHeight,
      lastBottom: lastRect.bottom,
      blocksBottom: br.bottom,
      buttonTop: buttonRect.top,
      buttonBottom: buttonRect.bottom,
      blocksTop: br.top,
    };
  });
  expect(afterScroll.scrollTop).toBeGreaterThan(0);
  expect(afterScroll.lastBottom).toBeLessThanOrEqual(afterScroll.blocksBottom + 1);
  // 操作栏在内容块区下方（不随内容滚动）。
  expect(afterScroll.buttonTop).toBeGreaterThanOrEqual(afterScroll.blocksBottom - 1);
  await expectSwitchButtonInPane(page);

  // 关闭对话框，编辑后保存产生自动版本，再打开：长内容自动版本同样按钮固定可见，可切回手动版本。
  await closeVersions(page);
  await page.locator('.sp-editor').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('长剧本新增的一句。');
  await waitSaved(page);

  await openVersions(page);
  const autoItem = page.locator('[data-testid="version-item"][data-version-kind="auto"]').first();
  await expect(autoItem).toHaveCount(1, { timeout: 5_000 });
  await autoItem.click();
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('自动保存');
  await expectSwitchButtonInPane(page);
  await expect(page.locator('[data-testid="version-delete-button"]')).toHaveCount(0);

  await manualItem(page, '长剧本第一版').click();
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('长剧本第一版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).not.toContainText(
    '长剧本新增的一句。',
  );
  await expect(page.locator('[data-testid="version-delete-button"]')).toHaveCount(1);
  await expectSwitchButtonInPane(page);
});

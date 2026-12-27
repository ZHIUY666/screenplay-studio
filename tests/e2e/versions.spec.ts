import { readFile, readdir, stat } from 'node:fs/promises';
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

/** E2E 项目 autosaveMs（见 helpers.createProject）。 */
const E2E_AUTOSAVE_MS = 500;
/** 超过 autosaveMs 的观察窗口：无真实修改时不应产生任何保存。 */
const IDLE_WAIT_MS = E2E_AUTOSAVE_MS * 2 + 300;
const AUTO_FILE = 'autosave.screenplay';
const SEED_SCRIPT_ID = 'sp_01J9Z3K2Q7';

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

function backupDirOf(projectDir: string, scriptId: string): string {
  return path.join(projectDir, '.backup', scriptId);
}

async function listDir(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).sort();
  } catch {
    return [];
  }
}

/** 自动版本文件（非 `v-` 前缀的 `.screenplay`）。 */
async function autoVersionFiles(projectDir: string, scriptId: string): Promise<string[]> {
  return (await listDir(backupDirOf(projectDir, scriptId))).filter(
    (name) => name.endsWith('.screenplay') && !name.startsWith('v-'),
  );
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

/** 在编辑器最后一个元素（单行短块）右侧空白处点击把光标定位到末尾，再追加一段唯一标记并等待落盘。 */
async function appendText(page: Page, text: string): Promise<void> {
  const lastBlock = page.locator('.sp-editor .sp-block').last();
  await lastBlock.scrollIntoViewIfNeeded();
  const box = await lastBlock.boundingBox();
  if (box === null) throw new Error('未找到编辑器末尾块');
  await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
  await page.keyboard.type(text);
  await waitSaved(page);
}

function manualItem(page: Page, label: string) {
  return page
    .locator('[data-testid="version-item"][data-version-kind="manual"]')
    .filter({ hasText: label });
}

function autoItem(page: Page) {
  return page.locator('[data-testid="version-item"][data-version-kind="auto"]');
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

test('自动保存优化：无操作不保存；编辑保存后恰 1 条自动版本且为最新内容；自动版本可删除且不触发新保存，再编辑后重新生成', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const scriptPath = path.join(projectDir, 'scripts', 'night-shift.screenplay');
  const diskText = () => readFile(scriptPath, 'utf8');
  const backupDir = backupDirOf(projectDir, SEED_SCRIPT_ID);
  const snapshotPath = path.join(backupDir, AUTO_FILE);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);

  // ① 打开/查看后静置超过 autosaveMs：不写盘、不生成自动文件。
  await page.waitForTimeout(IDLE_WAIT_MS);
  expect(await diskText()).toBe(SEED_SCREENPLAY);
  expect(await autoVersionFiles(projectDir, SEED_SCRIPT_ID)).toEqual([]);
  await expect(page.locator('[data-testid="save-status"]')).toHaveAttribute('data-status', 'saved');

  await openVersions(page);
  await expect(page.locator('[data-testid="versions-empty"]')).toBeVisible();
  await expect(page.locator('[data-testid="versions-empty"]')).toContainText(
    '还没有历史版本。编辑并保存后会生成一份自动保存，也可以保存当前版本。',
  );
  await expect(page.locator('[data-testid="version-item"]')).toHaveCount(0);
  await closeVersions(page);

  // ② 第一次真实编辑并保存：恰 1 条自动版本，预览含新修改内容，磁盘唯一 autosave.screenplay 内容=新文本。
  await appendText(page, '第一次修改。');
  await expect.poll(async () => (await diskText()).includes('第一次修改。')).toBe(true);
  expect(await autoVersionFiles(projectDir, SEED_SCRIPT_ID)).toEqual([AUTO_FILE]);
  expect(await readFile(snapshotPath, 'utf8')).toBe(await diskText());

  await openVersions(page);
  await expect(autoItem(page)).toHaveCount(1);
  await expect(autoItem(page)).toContainText('自动保存');
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('自动保存');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '第一次修改。',
  );
  await expect(page.locator('[data-testid="version-delete-button"]')).toHaveCount(1);
  await closeVersions(page);

  // ③ 第二次编辑并保存：仍恰 1 条自动版本，预览包含两次修改，磁盘仍仅 1 个自动文件。
  await appendText(page, '第二次修改。');
  await expect.poll(async () => (await diskText()).includes('第二次修改。')).toBe(true);
  expect(await autoVersionFiles(projectDir, SEED_SCRIPT_ID)).toEqual([AUTO_FILE]);
  expect(await readFile(snapshotPath, 'utf8')).toBe(await diskText());

  await openVersions(page);
  await expect(autoItem(page)).toHaveCount(1);
  await autoItem(page).click();
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '第一次修改。',
  );
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '第二次修改。',
  );
  await expect(page.locator('[data-testid="version-delete-button"]')).toHaveCount(1);

  // ④ 删除自动版本（内联二次确认）：列表空态、磁盘快照删除、不触发新的自动保存。
  const mainStatBefore = await stat(scriptPath);
  await page.locator('[data-testid="version-delete-button"]').click();
  await expect(page.locator('[data-testid="version-delete-confirm-bar"]')).toContainText(
    '删除后不可恢复，下次编辑保存时会重新生成自动保存。',
  );
  await page.locator('[data-testid="version-delete-confirm"]').click();
  await expect(
    page.locator('[data-testid="toast"]').filter({ hasText: '已删除版本' }),
  ).toBeVisible();
  await expect(page.locator('[data-testid="versions-empty"]')).toBeVisible({ timeout: 5_000 });
  await expect(page.locator('[data-testid="version-item"]')).toHaveCount(0);
  expect(await autoVersionFiles(projectDir, SEED_SCRIPT_ID)).toEqual([]);

  // 删除自动版本本身不触发自动保存：等待超过 autosaveMs 仍无快照、主文件 mtime 不变。
  await page.waitForTimeout(IDLE_WAIT_MS);
  expect(await autoVersionFiles(projectDir, SEED_SCRIPT_ID)).toEqual([]);
  expect((await stat(scriptPath)).mtimeMs).toBe(mainStatBefore.mtimeMs);
  await expect(page.locator('[data-testid="save-status"]')).toHaveAttribute('data-status', 'saved');
  await closeVersions(page);
  await page.waitForTimeout(IDLE_WAIT_MS);
  expect(await autoVersionFiles(projectDir, SEED_SCRIPT_ID)).toEqual([]);

  // 再次真实编辑保存：重新出现唯一自动版本且为最新内容。
  await appendText(page, '删除后的新修改。');
  await expect.poll(async () => (await diskText()).includes('删除后的新修改。')).toBe(true);
  expect(await autoVersionFiles(projectDir, SEED_SCRIPT_ID)).toEqual([AUTO_FILE]);
  expect(await readFile(snapshotPath, 'utf8')).toBe(await diskText());
  await openVersions(page);
  await expect(autoItem(page)).toHaveCount(1);
  await autoItem(page).click();
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('自动保存');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '第一次修改。',
  );
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '删除后的新修改。',
  );
});

test('版本管理：手动版本可切换（不同内容自动保存 / 相同内容不自动保存），自动快照同步为切换后当前内容，重启保留并可删除', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const scriptPath = path.join(projectDir, 'scripts', 'night-shift.screenplay');
  const diskText = () => readFile(scriptPath, 'utf8');
  const backupDir = backupDirOf(projectDir, SEED_SCRIPT_ID);
  const snapshotPath = path.join(backupDir, AUTO_FILE);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);

  // 初始空态（打开不保存，无自动版本）。
  await openVersions(page);
  await expect(page.locator('[data-testid="versions-empty"]')).toBeVisible();
  await expect(autoItem(page)).toHaveCount(0);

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
  expect(await autoVersionFiles(projectDir, SEED_SCRIPT_ID)).toEqual([]);

  // 编辑并保存：自动版本 = 当前修改后的最新内容。
  await appendText(page, '切换测试新增句。');
  await expect.poll(async () => (await diskText()).includes('切换测试新增句。')).toBe(true);
  expect(await autoVersionFiles(projectDir, SEED_SCRIPT_ID)).toEqual([AUTO_FILE]);
  expect(await readFile(snapshotPath, 'utf8')).toBe(await diskText());

  // 保存手动版本 B（含新增内容）。
  await openVersions(page);
  await expect(autoItem(page)).toHaveCount(1, { timeout: 5_000 });
  await autoItem(page).click();
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('自动保存');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '切换测试新增句。',
  );
  await page.locator('[data-testid="version-label-input"]').fill('第二版');
  await page.locator('[data-testid="version-create-button"]').click();
  await expect(
    page.locator('[data-testid="version-item"][data-version-kind="manual"]'),
  ).toHaveCount(2, { timeout: 5_000 });
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('第二版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '切换测试新增句。',
  );
  await expectSwitchButtonInPane(page);

  // 点击手动版本 A：选中态、预览标题与正文实际变化（不含新增句）。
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
    '切换测试新增句。',
  );

  // 版本项是真正的 button：可聚焦、Enter 激活切换。
  await expect(versionB).toHaveJSProperty('tagName', 'BUTTON');
  await versionB.focus();
  await page.keyboard.press('Enter');
  await expect(versionB).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('第二版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '切换测试新增句。',
  );

  await versionA.focus();
  await page.keyboard.press('Enter');
  await expect(versionA).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('第一版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).not.toContainText(
    '切换测试新增句。',
  );

  // 切换到此版本（内容与当前不同）：确认文案为无法撤销提示；确认后自动保存，toast 提示将自动保存。
  const switchButton = page.locator('[data-testid="version-restore-button"]');
  await expect(switchButton).toContainText('切换到此版本');
  await expectSwitchButtonInPane(page);
  await switchButton.click();
  await expect(page.locator('[data-testid="version-restore-confirm-bar"]')).toContainText(
    '切换后当前内容将被此版本覆盖，无法撤销（如需保留请先保存当前版本）。',
  );
  await expect(page.locator('[data-testid="version-restore-confirm-bar"]')).not.toContainText(
    '覆盖前会自动备份',
  );
  await expect(page.locator('[data-testid="version-restore-confirm"]')).toContainText('确认切换');
  await page.locator('[data-testid="version-restore-confirm"]').click();

  await page.waitForSelector('[data-testid="versions-dialog"]', {
    state: 'detached',
    timeout: 5_000,
  });
  await expect(
    page.locator('[data-testid="toast"] span').filter({ hasText: /^已切换到该版本，将自动保存$/ }),
  ).toBeVisible();
  await waitSaved(page);

  // 编辑器与磁盘回到版本 A（不含新增句），自动快照同步为切换后的当前内容。
  await expect(page.locator('.sp-editor')).toContainText('白炽灯嗡嗡作响。');
  await expect(page.locator('.sp-editor')).not.toContainText('切换测试新增句。');
  await expect
    .poll(async () => (await diskText()).includes('切换测试新增句。'), { timeout: 10_000 })
    .toBe(false);
  expect(await diskText()).toContain('白炽灯嗡嗡作响。');
  await expect
    .poll(async () => (await readFile(snapshotPath, 'utf8')) === (await diskText()))
    .toBe(true);
  expect(path.basename(snapshotPath)).toBe(AUTO_FILE);
  const backupsAfterSwitch = await listDir(backupDir);
  expect(backupsAfterSwitch.filter((n) => n === AUTO_FILE)).toHaveLength(1);
  expect(
    backupsAfterSwitch.filter((n) => n.endsWith('.screenplay') && !n.startsWith('v-')),
  ).toEqual([AUTO_FILE]);
  expect(
    backupsAfterSwitch.filter((n) => n.startsWith('v-') && n.endsWith('.screenplay')),
  ).toHaveLength(2);

  // 选择自动版本（内容与当前第一版相同）：切换后 toast 仅为「已切换到该版本」，不标脏、不写盘。
  await openVersions(page);
  await autoItem(page).click();
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('自动保存');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).not.toContainText(
    '切换测试新增句。',
  );
  const mainStatBefore = await stat(scriptPath);
  const snapshotStatBefore = await stat(snapshotPath);
  const filesBefore = await listDir(backupDir);
  await page.locator('[data-testid="version-restore-button"]').click();
  await page.locator('[data-testid="version-restore-confirm"]').click();
  await page.waitForSelector('[data-testid="versions-dialog"]', {
    state: 'detached',
    timeout: 5_000,
  });
  await expect(
    page.locator('[data-testid="toast"] span').filter({ hasText: /^已切换到该版本$/ }),
  ).toBeVisible();
  await page.waitForTimeout(IDLE_WAIT_MS);
  await expect(page.locator('[data-testid="save-status"]')).toHaveAttribute('data-status', 'saved');
  expect((await stat(scriptPath)).mtimeMs).toBe(mainStatBefore.mtimeMs);
  expect((await stat(snapshotPath)).mtimeMs).toBe(snapshotStatBefore.mtimeMs);
  expect(await listDir(backupDir)).toEqual(filesBefore);

  // 重启应用：两个手动版本与唯一自动版本均保留，版本 B 预览仍含新增句；自动版本有删除按钮。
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
  await expect(autoItem(page2)).toHaveCount(1);
  await reopenedB.click();
  await expect(page2.locator('[data-testid="version-preview-title"]')).toHaveText('第二版');
  await expect(page2.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '切换测试新增句。',
  );

  // 选中自动版本：也有删除按钮，确认文案说明下次编辑保存会重新生成。
  await autoItem(page2).click();
  await expect(page2.locator('[data-testid="version-preview-title"]')).toHaveText('自动保存');
  await expect(page2.locator('[data-testid="version-delete-button"]')).toHaveCount(1);
  await page2.locator('[data-testid="version-delete-button"]').click();
  await expect(page2.locator('[data-testid="version-delete-confirm-bar"]')).toContainText(
    '删除后不可恢复，下次编辑保存时会重新生成自动保存。',
  );
  await page2.locator('[data-testid="version-delete-cancel"]').click();

  // 删除手动版本 A（确认文案「删除后不可恢复。」）：列表剩版本 B + 自动版本。
  await reopenedA.click();
  await expect(page2.locator('[data-testid="version-preview-title"]')).toHaveText('第一版');
  await page2.locator('[data-testid="version-delete-button"]').click();
  await expect(page2.locator('[data-testid="version-delete-confirm-bar"]')).toContainText(
    '删除后不可恢复。',
  );
  await page2.locator('[data-testid="version-delete-confirm"]').click();

  await expect(
    page2.locator('[data-testid="version-item"][data-version-kind="manual"]'),
  ).toHaveCount(1, { timeout: 5_000 });
  await expect(manualItem(page2, '第二版')).toHaveCount(1);
  await expect(manualItem(page2, '第一版')).toHaveCount(0);
  await expect(autoItem(page2)).toHaveCount(1);
  await expect(
    page2.locator('[data-testid="toast"]').filter({ hasText: '已删除版本' }),
  ).toBeVisible();
});

test('版本管理：长内容预览时切换按钮固定在面板可见位置，自动版本唯一且同样可删除', async () => {
  const projectDir = await createProject({ 'long-script.screenplay': buildLongScreenplay() });
  dirs.push(projectDir);
  const longScriptId = 'sp_versions_long';
  const scriptPath = path.join(projectDir, 'scripts', 'long-script.screenplay');
  const diskText = () => readFile(scriptPath, 'utf8');

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);

  // 打开后静置：不产生自动版本。
  await page.waitForTimeout(IDLE_WAIT_MS);
  expect(await autoVersionFiles(projectDir, longScriptId)).toEqual([]);
  await openVersions(page);
  await expect(page.locator('[data-testid="versions-empty"]')).toBeVisible();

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
      lastBottom: lastRect.bottom,
      blocksBottom: br.bottom,
      buttonTop: buttonRect.top,
    };
  });
  expect(afterScroll.scrollTop).toBeGreaterThan(0);
  expect(afterScroll.lastBottom).toBeLessThanOrEqual(afterScroll.blocksBottom + 1);
  // 操作栏在内容块区下方（不随内容滚动）。
  expect(afterScroll.buttonTop).toBeGreaterThanOrEqual(afterScroll.blocksBottom - 1);
  await expectSwitchButtonInPane(page);

  // 关闭对话框，编辑后保存：只产生唯一一份长内容自动版本，按钮同样固定可见且自动版本可删除。
  await closeVersions(page);
  await appendText(page, '长剧本新增的一句。');
  await expect.poll(async () => (await diskText()).includes('长剧本新增的一句。')).toBe(true);
  expect(await autoVersionFiles(projectDir, longScriptId)).toEqual([AUTO_FILE]);

  await openVersions(page);
  await expect(autoItem(page)).toHaveCount(1, { timeout: 5_000 });
  await autoItem(page).click();
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('自动保存');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).toContainText(
    '长剧本新增的一句。',
  );
  await expect(page.locator('[data-testid="version-delete-button"]')).toHaveCount(1);
  await expectSwitchButtonInPane(page);
  expect(await readFile(path.join(backupDirOf(projectDir, longScriptId), AUTO_FILE), 'utf8')).toBe(
    await diskText(),
  );

  await manualItem(page, '长剧本第一版').click();
  await expect(page.locator('[data-testid="version-preview-title"]')).toHaveText('长剧本第一版');
  await expect(page.locator('[data-testid="version-preview-blocks"]')).not.toContainText(
    '长剧本新增的一句。',
  );
  await expect(page.locator('[data-testid="version-delete-button"]')).toHaveCount(1);
  await expectSwitchButtonInPane(page);
});

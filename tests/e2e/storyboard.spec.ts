import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Locator, type Page } from 'playwright/test';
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
const sourceDirs: string[] = [];
const exportDirs: string[] = [];

/** 两场景种子剧本：固定 `%id`，供分镜场次联动与导入匹配使用。 */
const SEED_SCREENPLAY = `%screenplay 1
%id sp_e2e_sb
%title 夜班
%author 测试

@scene{id=s01, number=1} INT. 便利店 - 夜

@action{id=a01} 白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。

@character{id=c01} 店员

@dialogue{id=d01} 欢迎光临。

@scene{id=s02, number=2} INT. 值班室 - 夜

@action{id=a02} 值班室台灯亮着。
`;

/** 第二个剧本：不同 `%id`，避免与第一个剧本共用分镜文件。 */
const SEED_SECOND = `%screenplay 1
%id sp_e2e_sb2
%title 值班室
%author 测试

@scene{id=s01, number=1} INT. 值班室 - 夜

@action{id=a01} 值班室台灯亮着。
`;

/** 1×1 透明 PNG（base64），用于选图与随图导入。 */
const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const SCRIPT_ID = 'sp_e2e_sb';

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
  for (const dir of sourceDirs) await cleanupDir(dir);
  sourceDirs.length = 0;
  for (const dir of exportDirs) await cleanupDir(dir);
  exportDirs.length = 0;
});

async function makeSourceDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-e2e-sb-src-'));
  sourceDirs.push(dir);
  return dir;
}

async function makeExportDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-e2e-sb-export-'));
  exportDirs.push(dir);
  return dir;
}

/** 读取项目内分镜 JSON 并解析。 */
async function readStoryboardJson(projectDir: string): Promise<Record<string, unknown>> {
  const text = await readFile(
    path.join(projectDir, 'storyboards', `${SCRIPT_ID}.storyboard`),
    'utf8',
  );
  return JSON.parse(text) as Record<string, unknown>;
}

interface StoryboardShotJson {
  readonly id: string;
  readonly sceneRef: string | null;
  readonly sceneTitle: string;
  readonly sceneOrdinal: number;
  readonly shotNo: string;
  readonly title: string;
  readonly shotSize: string;
  readonly cameraMove: string;
  readonly durationSec: number;
  readonly description: string;
  readonly dialogue: string;
  readonly note: string;
  readonly image: string | null;
}

function shotsOf(storyboard: Record<string, unknown>): StoryboardShotJson[] {
  return (storyboard.shots ?? []) as StoryboardShotJson[];
}

/** 打开指定剧本并进入独立分镜创作台，等待分镜保存状态回到 saved。 */
async function openStoryboard(page: Page, fileName = '夜班.screenplay'): Promise<void> {
  await page.locator(`[data-testid="script-list-item"][data-script-file="${fileName}"]`).click();
  await waitSaved(page);
  await page.locator('[data-testid="storyboard-entry-button"]').click();
  await page.waitForSelector('[data-testid="storyboard-page"]', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="storyboard-workbench"]', { timeout: 10_000 });
  await page.waitForSelector('[data-testid="sb-save-status"][data-status="saved"]', {
    timeout: 10_000,
  });
}

/** 等待分镜自动保存回到 saved。 */
async function waitSbSaved(page: Page): Promise<void> {
  await page.waitForSelector('[data-testid="sb-save-status"][data-status="saved"]', {
    timeout: 10_000,
  });
}

/** 最近一条 toast（多条 toast 未 dismiss 时取最后一条）。 */
function lastToast(page: Page): Locator {
  return page.locator('[data-testid="toast"]').last();
}

/** 打开顶栏「导出」下拉菜单。 */
async function openExportMenu(page: Page): Promise<void> {
  await page.locator('[data-testid="sb-export-menu-button"]').click();
  await page.locator('[data-testid="sb-export-menu"]').waitFor();
}

/** 经下拉菜单触发导出项（先开菜单再点项）。 */
async function exportViaMenu(page: Page, itemTestId: string): Promise<void> {
  await openExportMenu(page);
  await page.locator(`[data-testid="${itemTestId}"]`).click();
  await page.locator('[data-testid="sb-export-menu"]').waitFor({ state: 'detached' });
}

/** 在活动场次新建一张镜头并填写基础字段。 */
async function addShot(page: Page, title: string): Promise<void> {
  await page.locator('[data-testid="sb-add-shot-button"]').click();
  await page.locator('[data-testid="sb-field-title"]').fill(title);
  await page.locator('[data-testid="sb-field-description"]').fill(`画面：${title}`);
}

/** 点击第 n 行镜头选中，返回行 locator。 */
async function selectCard(page: Page, index: number): Promise<Locator> {
  const card = page.locator('[data-testid="sb-shot-card"]').nth(index);
  await card.click();
  await expect(card).toHaveAttribute('data-selected', 'true');
  return card;
}

test('新建镜头并自动保存：字段落盘到 storyboards/<scriptId>.storyboard', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '开场全景');
  await page.locator('[data-testid="sb-field-size"]').selectOption('full');
  await page.locator('[data-testid="sb-field-move"]').selectOption('push');
  await page.locator('[data-testid="sb-field-duration"]').fill('4');
  await page.locator('[data-testid="sb-field-dialogue"]').fill('欢迎光临。');
  await waitSbSaved(page);

  const storyboard = await readStoryboardJson(projectDir);
  expect(storyboard.scriptId).toBe(SCRIPT_ID);
  const shots = shotsOf(storyboard);
  expect(shots).toHaveLength(1);
  const shot = shots[0]!;
  expect(shot.title).toBe('开场全景');
  expect(shot.shotSize).toBe('full');
  expect(shot.cameraMove).toBe('push');
  expect(shot.durationSec).toBe(4);
  expect(shot.description).toBe('画面：开场全景');
  expect(shot.dialogue).toBe('欢迎光临。');
  expect(shot.sceneRef).toBe('s01');
});

test('多镜头：复制、上移/下移、多选批量删除、重排镜号并断言磁盘', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '镜头一');
  await waitSbSaved(page);
  await addShot(page, '镜头二');
  await waitSbSaved(page);
  await addShot(page, '镜头三');
  await waitSbSaved(page);

  const cards = page.locator('[data-testid="sb-shot-card"]');
  await expect(cards).toHaveCount(3);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '镜头一',
    '镜头二',
    '镜头三',
  ]);

  // 复制第一张：副本紧接其后，共 4 张。
  await selectCard(page, 0);
  await page.locator('[data-testid="sb-shot-duplicate-button"]').click();
  await expect(cards).toHaveCount(4);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '镜头一',
    '镜头一 副本',
    '镜头二',
    '镜头三',
  ]);

  // 上移 / 下移：选中第二张（副本），下移一次再上移一次。
  await selectCard(page, 1);
  await page.locator('[data-testid="sb-shot-move-down-button"]').click();
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '镜头一',
    '镜头二',
    '镜头一 副本',
    '镜头三',
  ]);
  await page.locator('[data-testid="sb-shot-move-up-button"]').click();
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '镜头一',
    '镜头一 副本',
    '镜头二',
    '镜头三',
  ]);

  // 多选前两张 → 批量删除。
  const checkboxes = page.locator('[data-testid="sb-shot-select-checkbox"]');
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  await page.locator('[data-testid="sb-batch-bar"]').waitFor();
  await expect(page.locator('[data-testid="sb-batch-count"]')).toHaveText('已选 2 镜');
  await page.locator('[data-testid="sb-batch-delete-button"]').click();
  await expect(cards).toHaveCount(2);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText(['镜头二', '镜头三']);

  // 重排镜号：磁盘镜号为 1、2。
  await page.locator('[data-testid="sb-renumber-button"]').click();
  await waitSbSaved(page);
  const storyboard = await readStoryboardJson(projectDir);
  const shots = shotsOf(storyboard);
  expect(shots).toHaveLength(2);
  expect(shots.map((shot) => shot.shotNo)).toEqual(['1', '2']);
});

test('单选移动：单个勾选可移到其他场，选中单个镜头可拖到其他场镜头前后', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '场一甲');
  await waitSbSaved(page);
  await addShot(page, '场一乙');
  await waitSbSaved(page);
  // 在第二场分组内新建镜头。
  const groups = page.locator('[data-testid="sb-scene-group"]');
  await expect(groups).toHaveCount(2);
  await groups.nth(1).locator('[data-testid="sb-group-add-shot-button"]').click();
  await page.locator('[data-testid="sb-field-title"]').fill('场二丙');
  await waitSbSaved(page);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '场一甲',
    '场一乙',
    '场二丙',
  ]);

  // 只勾选一个镜头：出现批量条并可移动到第二场末尾。
  const checkboxes = page.locator('[data-testid="sb-shot-select-checkbox"]');
  await checkboxes.nth(0).check();
  await expect(page.locator('[data-testid="sb-batch-bar"]')).toBeVisible();
  await expect(page.locator('[data-testid="sb-batch-count"]')).toHaveText('已选 1 镜');
  await page.locator('[data-testid="sb-batch-move-select"]').selectOption('s02');
  await page.locator('[data-testid="sb-batch-move-apply-button"]').click();
  await waitSbSaved(page);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '场一乙',
    '场二丙',
    '场一甲',
  ]);

  // 点击选中单个镜头，拖到另一场的目标镜头之后：跨场插入并更新场次归属。
  const rows = page.locator('[data-testid="sb-shot-card"]');
  await rows.nth(0).click();
  await expect(rows.nth(0)).toHaveAttribute('data-selected', 'true');
  await rows.nth(0).dragTo(rows.nth(1), { targetPosition: { x: 80, y: 48 } });
  await waitSbSaved(page);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '场二丙',
    '场一乙',
    '场一甲',
  ]);
  const storyboard = await readStoryboardJson(projectDir);
  const shots = shotsOf(storyboard);
  expect(shots.map((shot) => shot.title)).toEqual(['场二丙', '场一乙', '场一甲']);
  expect(shots.map((shot) => shot.sceneRef)).toEqual(['s02', 's02', 's02']);
});

test('两镜之间朱砂横线：右键新增分镜插入两镜之间并落盘', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '镜头甲');
  await waitSbSaved(page);
  await addShot(page, '镜头乙');
  await waitSbSaved(page);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText(['镜头甲', '镜头乙']);

  const gaps = page.locator('[data-testid="sb-shot-gap"]');
  await expect(gaps).toHaveCount(1);
  await expect(gaps.first().locator('[data-testid="sb-shot-gap-line"]')).toBeVisible();
  await gaps.first().click({ button: 'right', position: { x: 80, y: 10 } });
  await page.locator('[data-testid="sb-shot-context-menu"]').waitFor();
  await expect(page.locator('[data-testid="sb-gap-menu-add-shot"]')).toHaveText('新增分镜');
  await page.locator('[data-testid="sb-gap-menu-add-shot"]').click();
  await waitSbSaved(page);

  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '镜头甲',
    '未命名镜头',
    '镜头乙',
  ]);
  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard).map((shot) => shot.title)).toEqual(['镜头甲', '', '镜头乙']);
});

test('图片：选图落盘 → 重开仍显示 → 移除引用后重开无图但资产文件仍在', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const sourceDir = await makeSourceDir();
  const imagePath = path.join(sourceDir, 'shot.png');
  await writeFile(imagePath, Buffer.from(PNG_1X1_BASE64, 'base64'));

  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_PICK_STORYBOARD_IMAGE: imagePath },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '带图镜头');
  await waitSbSaved(page);
  await selectCard(page, 0);
  await page.locator('[data-testid="sb-image-pick-button"]').click();
  await page.locator('[data-testid="sb-shot-image"]').waitFor();
  await waitSbSaved(page);

  // 资产文件写入 assets/<scriptId>/<shotId>.png。
  const assetsDir = path.join(projectDir, 'storyboards', 'assets', SCRIPT_ID);
  const assetEntries = await readdir(assetsDir);
  expect(assetEntries).toHaveLength(1);
  const assetFile = assetEntries[0]!;

  // 关闭重开：图片仍显示。
  await closeApp(app);
  apps.pop();
  const reopened = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_PICK_STORYBOARD_IMAGE: imagePath },
  });
  apps.push(reopened);
  const page2 = await getWorkspacePage(reopened);
  await openStoryboard(page2);
  const img = page2.locator('[data-testid="sb-shot-image"]');
  await img.waitFor();
  const src = await img.getAttribute('src');
  expect(src?.startsWith('data:image/png;base64,')).toBe(true);

  // 移除图片引用（重开后需先选中镜头打开编辑面板）。
  await selectCard(page2, 0);
  await page2.locator('[data-testid="sb-image-remove-button"]').click();
  await waitSbSaved(page2);
  expect(page2.locator('[data-testid="sb-shot-image"]')).toHaveCount(0);

  // 再次重开：无图展示，但孤儿资产文件仍保留。
  await closeApp(reopened);
  apps.pop();
  const reopened2 = await launchApp({ projectDir });
  apps.push(reopened2);
  const page3 = await getWorkspacePage(reopened2);
  await openStoryboard(page3);
  expect(page3.locator('[data-testid="sb-shot-image"]')).toHaveCount(0);
  const retained = await readdir(assetsDir);
  expect(retained).toContain(assetFile);
});

test('.storyboard 导入：预览匹配 → 追加 → 替换并备份旧分镜', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const sourceDir = await makeSourceDir();

  const sourceImage = path.join(sourceDir, 'sh_src1.png');
  await writeFile(sourceImage, Buffer.from(PNG_1X1_BASE64, 'base64'));
  const sourceStoryboard = {
    format: 'storyboard',
    version: 1,
    id: 'sb_e2e_src',
    scriptId: SCRIPT_ID,
    scriptTitle: '夜班',
    title: '夜班 分镜',
    updatedAtMs: 1766966400000,
    shots: [
      {
        id: 'sh_src1',
        sceneRef: 's01',
        sceneTitle: 'INT. 便利店 - 夜',
        sceneOrdinal: 1,
        shotNo: '1',
        title: '导入便利店全景',
        shotSize: 'full',
        cameraMove: 'push',
        durationSec: 4,
        description: '便利店全景。',
        dialogue: '',
        note: '',
        image: 'sh_src1.png',
      },
      {
        id: 'sh_src2',
        sceneRef: 's01',
        sceneTitle: 'INT. 便利店 - 夜',
        sceneOrdinal: 1,
        shotNo: '2',
        title: '导入店员近景',
        shotSize: 'closeUp',
        cameraMove: 'static',
        durationSec: 3,
        description: '店员近景。',
        dialogue: '',
        note: '',
        image: null,
      },
      {
        id: 'sh_src3',
        sceneRef: 's02',
        sceneTitle: 'INT. 值班室 - 夜',
        sceneOrdinal: 2,
        shotNo: '1',
        title: '导入值班室',
        shotSize: 'medium',
        cameraMove: 'follow',
        durationSec: 3,
        description: '值班室台灯。',
        dialogue: '',
        note: '',
        image: null,
      },
    ],
  };
  const sourcePath = path.join(sourceDir, 'import.storyboard');
  await writeFile(sourcePath, JSON.stringify(sourceStoryboard, null, 2), 'utf8');

  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT: sourcePath },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  // 先放一张本地镜头，用于验证追加是在现有基础上累加。
  await addShot(page, '本地镜头');
  await waitSbSaved(page);

  // 打开导入对话框，校验预览与场次匹配。
  await page.locator('[data-testid="sb-import-button"]').click();
  await page.locator('[data-testid="sb-import-dialog"]').waitFor();
  await expect(page.locator('[data-testid="sb-import-summary"]')).toHaveText(
    '共 3 个镜头，来自 2 个场次',
  );
  await expect(page.locator('[data-testid="sb-import-match-summary"]')).toHaveText(
    '已匹配 3 镜 / 未匹配 0 镜',
  );
  const rows = page.locator('[data-testid="sb-import-match-row"]');
  await expect(rows).toHaveCount(2);

  // 追加导入。
  await page.locator('[data-testid="sb-import-mode-append"]').check();
  await page.locator('[data-testid="sb-import-confirm-button"]').click();
  await expect(lastToast(page)).toContainText('已导入 3 个镜头（追加）');
  await waitSbSaved(page);
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(4);

  // 随导入复制的图片资产已落到资产目录，且导入镜头图片正常显示。
  const assetsDir = path.join(projectDir, 'storyboards', 'assets', SCRIPT_ID);
  await expect.poll(async () => (await readdir(assetsDir)).length).toBeGreaterThan(0);
  await expect(page.locator('[data-testid="sb-shot-image"]')).toHaveCount(1);

  const appended = await readStoryboardJson(projectDir);
  const imageShot = shotsOf(appended).find((shot) => shot.title === '导入便利店全景')!;
  expect(imageShot.image).not.toBeNull();
  expect(imageShot.image).toMatch(/\.png$/);

  // 记录替换前磁盘文本，用于校验备份内容。
  const beforeReplace = await readFile(
    path.join(projectDir, 'storyboards', `${SCRIPT_ID}.storyboard`),
    'utf8',
  );

  // 再次导入：替换模式，确认备份提示与旧内容备份。
  await page.locator('[data-testid="sb-import-button"]').click();
  await page.locator('[data-testid="sb-import-dialog"]').waitFor();
  await page.locator('[data-testid="sb-import-mode-replace"]').check();
  await page.locator('[data-testid="sb-import-replace-warning"]').waitFor();
  await page.locator('[data-testid="sb-import-confirm-button"]').click();
  await expect(lastToast(page)).toContainText('已导入 3 个镜头（替换）');
  await waitSbSaved(page);

  // 备份文件存在，且内容等于替换前旧文本；自动快照与安全备份分别落盘。
  const backupDir = path.join(projectDir, '.backup', SCRIPT_ID, 'storyboards');
  const backupEntries = await readdir(backupDir);
  const backupName = backupEntries.find((name) => name.startsWith('storyboard-v-'));
  expect(backupName).toBeDefined();
  const backupText = await readFile(path.join(backupDir, backupName!), 'utf8');
  expect(backupText).toBe(beforeReplace);
  expect(backupEntries).toContain('autosave.storyboard');

  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard)).toHaveLength(3);
});

test('CSV 导入：BOM/引号/多行/2 场/中文枚举；错误 CSV 行错误不能导入', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const sourceDir = await makeSourceDir();

  const header = '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片';
  const goodRowA =
    '1,INT. 便利店 - 夜,1,CSV 开场,全景,推,4,"白炽灯嗡嗡作响。\n收银台后，店员刷手机。",欢迎光临。,冷色调,';
  const goodRowB = '2,INT. 值班室 - 夜,1,CSV 值班室,中景,跟,3,台灯亮着。,,第二场,';
  const goodCsv = '﻿' + [header, goodRowA, goodRowB].join('\r\n') + '\r\n';
  const goodPath = path.join(sourceDir, 'good.csv');
  await writeFile(goodPath, goodCsv, 'utf8');

  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT: goodPath },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await page.locator('[data-testid="sb-import-button"]').click();
  await page.locator('[data-testid="sb-import-dialog"]').waitFor();
  await expect(page.locator('[data-testid="sb-import-summary"]')).toHaveText(
    '共 2 个镜头，来自 2 个场次',
  );
  await expect(page.locator('[data-testid="sb-import-match-summary"]')).toHaveText(
    '已匹配 2 镜 / 未匹配 0 镜',
  );
  await page.locator('[data-testid="sb-import-confirm-button"]').click();
  await expect(lastToast(page)).toContainText('已导入 2 个镜头（追加）');
  await waitSbSaved(page);

  const storyboard = await readStoryboardJson(projectDir);
  const shots = shotsOf(storyboard);
  expect(shots).toHaveLength(2);
  const first = shots.find((shot) => shot.title === 'CSV 开场')!;
  expect(first.shotSize).toBe('full');
  expect(first.cameraMove).toBe('push');
  expect(first.description).toContain('收银台后，店员刷手机。');
  const second = shots.find((shot) => shot.title === 'CSV 值班室')!;
  expect(second.shotSize).toBe('medium');
  expect(second.cameraMove).toBe('follow');
});

test('错误 CSV：行级枚举错误在预览中报出，不导入任何镜头', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const sourceDir = await makeSourceDir();

  const header = '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片';
  const badRow = '1,INT. 便利店 - 夜,1,坏枚举,超级大远景,推,4,画面,台词,备注,';
  const badCsv = '﻿' + [header, badRow].join('\r\n') + '\r\n';
  const badPath = path.join(sourceDir, 'bad.csv');
  await writeFile(badPath, badCsv, 'utf8');

  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT: badPath },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await page.locator('[data-testid="sb-import-button"]').click();
  await page.locator('[data-testid="sb-import-dialog"]').waitFor();
  await expect(page.locator('[data-testid="sb-import-errors-title"]')).toHaveText(
    '文件无法导入，请修正以下问题',
  );
  const errors = page.locator('[data-testid="sb-import-errors"] li');
  await expect(errors).toHaveCount(1);
  await expect(errors.first()).toContainText('第 1 行');
  // 解析失败态只有关闭按钮，无确认入口。
  expect(page.locator('[data-testid="sb-import-confirm-button"]')).toHaveCount(0);

  // 关闭后分镜板仍为空。
  await page.locator('[data-testid="sb-import-cancel-button"]').click();
  await page.locator('[data-testid="sb-import-dialog"]').waitFor({ state: 'detached' });
  expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(0);
});

test('导出：.storyboard / CSV / CSV 模板写入 env 目录并校验内容', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const exportDir = await makeExportDir();

  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_SAVE_STORYBOARD_DIR: exportDir },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '导出镜头');
  await waitSbSaved(page);

  // 导出 .storyboard。
  await exportViaMenu(page, 'sb-export-button');
  await expect(lastToast(page)).toContainText('已导出分镜文件');
  const sbFiles = await readdir(exportDir);
  expect(sbFiles.some((name) => name.endsWith('.storyboard'))).toBe(true);
  const sbText = await readFile(
    path.join(
      exportDir,
      sbFiles.find((name) => name.endsWith('.storyboard'))!,
    ),
    'utf8',
  );
  const sbJson = JSON.parse(sbText) as { shots: ReadonlyArray<{ title: string }> };
  expect(sbJson.shots.some((shot) => shot.title === '导出镜头')).toBe(true);

  // 导出 CSV。
  await exportViaMenu(page, 'sb-export-csv-button');
  await expect(lastToast(page)).toContainText('已导出 CSV');
  const csvFiles = await readdir(exportDir);
  const csvName = csvFiles.find((name) => name.endsWith('.csv'))!;
  const csvText = await readFile(path.join(exportDir, csvName), 'utf8');
  expect(csvText).toContain('场次序号');
  expect(csvText).toContain('导出镜头');

  // 导出 CSV 模板：仅表头一行。
  await exportViaMenu(page, 'sb-template-button');
  await expect(lastToast(page)).toContainText('已导出 CSV 模板');
  const templateFiles = (await readdir(exportDir)).filter((name) => name === '分镜导入模板.csv');
  expect(templateFiles).toHaveLength(1);
  const templateText = await readFile(path.join(exportDir, templateFiles[0]!), 'utf8');
  const templateLines = templateText.split(/\r?\n/).filter((line) => line.trim() !== '');
  expect(templateLines).toHaveLength(1);
  expect(templateLines[0]).toContain('场次序号');
});

test('未保存改动：自动保存落盘后可切换剧本，切换前 flush 生效', async () => {
  const projectDir = await createProject({
    '夜班.screenplay': SEED_SCREENPLAY,
    '值班室.screenplay': SEED_SECOND,
  });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '切换前镜头');
  // 不等待防抖结束，直接切换另一剧本：flush 应等待当前自动保存完成。
  await page
    .locator('[data-testid="script-list-item"][data-script-file="值班室.screenplay"]')
    .click();
  await page.waitForSelector(
    '[data-testid="script-list-item"][data-script-file="值班室.screenplay"][data-active="true"]',
    { timeout: 10_000 },
  );
  await waitSbSaved(page);
  // 切换未被未保存分镜阻止：不应出现“分镜尚未保存”错误提示。
  await expect(page.locator('[data-testid="toast"][data-kind="error"]')).toHaveCount(0);

  // 第一个剧本的分镜已落盘。
  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard)).toHaveLength(1);
});

test('P0 撤销 / 重做：按钮与快捷键回退、恢复镜名修改并落盘', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '撤销甲');
  await waitSbSaved(page);
  await addShot(page, '撤销乙');
  await waitSbSaved(page);

  const undoButton = page.locator('[data-testid="sb-undo-button"]');
  const redoButton = page.locator('[data-testid="sb-redo-button"]');
  // 新建镜头也进入撤销历史：加入两张镜头后撤销可用、重做不可用。
  await expect(undoButton).toBeEnabled();
  await expect(redoButton).toBeDisabled();

  // 在右侧面板改名。
  await selectCard(page, 0);
  await page.locator('[data-testid="sb-field-title"]').fill('改名甲');
  await waitSbSaved(page);
  await expect(undoButton).toBeEnabled();

  // 快捷键 Ctrl+Z 撤销。
  await page.locator('body').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid="sb-shot-title"]').nth(0)).toHaveText('撤销甲');

  // 快捷键 Ctrl+Shift+Z 重做。
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('[data-testid="sb-shot-title"]').nth(0)).toHaveText('改名甲');

  // 按钮撤销 / 重做。
  await undoButton.click();
  await expect(page.locator('[data-testid="sb-shot-title"]').nth(0)).toHaveText('撤销甲');
  await redoButton.click();
  await expect(page.locator('[data-testid="sb-shot-title"]').nth(0)).toHaveText('改名甲');

  await waitSbSaved(page);
  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard).map((shot) => shot.title)).toEqual(['改名甲', '撤销乙']);
});

test('P0 内联编辑：双击镜名单元格进入，回车提交并同步落盘', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '内联甲');
  await waitSbSaved(page);

  const firstTitleCell = page.locator('[data-testid="sb-cell-title"]').first();
  await firstTitleCell.dblclick();
  const inlineTitle = page.locator('[data-testid="sb-inline-title"]');
  await expect(inlineTitle).toBeVisible();
  await inlineTitle.fill('内联改名');
  await inlineTitle.press('Enter');

  await expect(page.locator('[data-testid="sb-shot-title"]').nth(0)).toHaveText('内联改名');
  await waitSbSaved(page);
  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard)[0]!.title).toBe('内联改名');
});

test('P0 搜索与筛选：关键词过滤、空态、清空恢复，左侧计数保持总数', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '搜索甲');
  await waitSbSaved(page);
  await addShot(page, '搜索乙');
  await waitSbSaved(page);

  const searchInput = page.locator('[data-testid="sb-search-input"]');
  await searchInput.fill('甲');
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="sb-filter-summary"]')).toHaveText('显示 1 / 2 镜');

  await searchInput.fill('不存在的关键词');
  await expect(page.locator('[data-testid="sb-filter-empty"]')).toBeVisible();
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(0);

  await page.locator('[data-testid="sb-filter-clear-button"]').click();
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="sb-filter-summary"]')).toHaveCount(0);
});

test('P0 时长统计：底栏总时长随镜头时长汇总显示', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '时长甲');
  await page.locator('[data-testid="sb-field-duration"]').fill('4');
  await waitSbSaved(page);
  await addShot(page, '时长乙');
  await page.locator('[data-testid="sb-field-duration"]').fill('2');
  await waitSbSaved(page);

  // 两张镜头分别 4 秒、2 秒，合计 6 秒。
  await expect(page.locator('[data-testid="sb-duration-summary"]')).toContainText('总时长 6 秒');
});

test('P0 导出 PDF：生成以 %PDF 开头的文件并提示成功', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const exportDir = await makeExportDir();

  const app = await launchApp({ projectDir, saveDir: exportDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, 'PDF 镜头');
  await waitSbSaved(page);

  await exportViaMenu(page, 'sb-export-pdf-button');
  await expect(lastToast(page)).toContainText('已导出 PDF');

  const files = await readdir(exportDir);
  const pdfName = files.find((name) => name.endsWith('.pdf'))!;
  const pdfBytes = await readFile(path.join(exportDir, pdfName));
  expect(pdfBytes.subarray(0, 4).toString('utf8')).toBe('%PDF');
});

test('P1 剧本联动：右侧原文展示，「定位到剧本」跳回编辑器', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '联动镜头');
  await waitSbSaved(page);
  await selectCard(page, 0);

  await page.locator('[data-testid="sb-script-excerpt"]').waitFor();
  await expect(page.locator('[data-testid="sb-script-line"]').first()).toContainText(
    'INT. 便利店 - 夜',
  );
  await expect(
    page.locator('[data-testid="sb-script-line"]').filter({ hasText: '白炽灯嗡嗡作响' }),
  ).not.toHaveCount(0);

  await page.locator('[data-testid="sb-script-jump-button"]').click();
  await page.waitForSelector('[data-testid="storyboard-page"]', { state: 'detached' });
  await page.locator('[data-testid="editor-surface"]').waitFor();
});

test('P1 剧本拆镜：候选默认全选，确认批量插入当前场次末尾', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await page.locator('[data-testid="sb-breakdown-button"]').click();
  await page.locator('[data-testid="sb-breakdown-dialog"]').waitFor();
  const rows = page.locator('[data-testid="sb-breakdown-row"]');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('[data-testid="sb-breakdown-checkbox"]').first()).toBeChecked();

  await page.locator('[data-testid="sb-breakdown-confirm-button"]').click();
  await expect(lastToast(page)).toContainText('已添加 2 个镜头');
  await waitSbSaved(page);
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(2);

  // 撤销一步回到空分镜。
  await page.locator('[data-testid="sb-undo-button"]').click();
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(0);
});

test('P1 导出 / 导入 Excel：xlsx 为 zip（PK 头），往返导入追加镜头', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const exportDir = await makeExportDir();
  const xlsxPath = path.join(exportDir, '夜班-分镜.xlsx');

  const app = await launchApp({
    projectDir,
    extraEnv: {
      SCREENPLAY_E2E_SAVE_STORYBOARD_DIR: exportDir,
      SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT: xlsxPath,
    },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, 'Excel 镜头');
  await waitSbSaved(page);

  await exportViaMenu(page, 'sb-export-xlsx-button');
  await expect(lastToast(page)).toContainText('已导出 Excel');
  const files = await readdir(exportDir);
  const xlsxName = files.find((name) => name.endsWith('.xlsx'))!;
  const xlsxBytes = await readFile(path.join(exportDir, xlsxName));
  expect(xlsxBytes.subarray(0, 2)).toEqual(Buffer.from([0x50, 0x4b]));

  // 再次导入刚导出的 xlsx，追加到现有镜头之后。
  await page.locator('[data-testid="sb-import-button"]').click();
  await page.locator('[data-testid="sb-import-dialog"]').waitFor();
  await page.locator('[data-testid="sb-import-confirm-button"]').click();
  await expect(lastToast(page)).toContainText('已导入 1 个镜头');
  await waitSbSaved(page);
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(2);
});

test('P1 多选拖拽：整组重排到末尾并落盘', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '拖拽甲');
  await waitSbSaved(page);
  await addShot(page, '拖拽乙');
  await waitSbSaved(page);
  await addShot(page, '拖拽丙');
  await waitSbSaved(page);

  const checkboxes = page.locator('[data-testid="sb-shot-select-checkbox"]');
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();

  const cards = page.locator('[data-testid="sb-shot-card"]');
  await cards.nth(0).dragTo(cards.nth(2), { targetPosition: { x: 80, y: 48 } });
  await waitSbSaved(page);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '拖拽丙',
    '拖拽甲',
    '拖拽乙',
  ]);

  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard).map((shot) => shot.title)).toEqual(['拖拽丙', '拖拽甲', '拖拽乙']);
});

test('P1 粘贴镜头：剪贴板 TSV 批量插入到选中镜头之后', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const clipboardText = ['镜名\t画面描述\t台词', '粘贴甲\t画面甲\t台词甲', '粘贴乙\t画面乙\t'].join(
    '\n',
  );

  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_CLIPBOARD_TEXT: clipboardText },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '原有镜头');
  await waitSbSaved(page);
  await selectCard(page, 0);

  await page.locator('[data-testid="sb-paste-shots-button"]').click();
  await expect(lastToast(page)).toContainText('已粘贴 2 个镜头');
  await waitSbSaved(page);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText([
    '原有镜头',
    '粘贴甲',
    '粘贴乙',
  ]);

  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard).map((shot) => shot.title)).toEqual(['原有镜头', '粘贴甲', '粘贴乙']);
});

test('导出菜单：单一入口收拢 5 项，点击外部 / Esc 关闭，键盘可操作', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const exportDir = await makeExportDir();
  const app = await launchApp({
    projectDir,
    extraEnv: { SCREENPLAY_E2E_SAVE_STORYBOARD_DIR: exportDir },
  });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);
  await addShot(page, '菜单镜头');
  await waitSbSaved(page);

  const exportItemIds = [
    'sb-export-button',
    'sb-export-xlsx-button',
    'sb-export-csv-button',
    'sb-export-pdf-button',
    'sb-template-button',
  ];

  // 顶栏只保留单一「导出」菜单按钮，不再并列 5 个导出按钮。
  await expect(page.locator('[data-testid="sb-export-menu-button"]')).toHaveCount(1);
  for (const id of exportItemIds) {
    await expect(page.locator(`[data-testid="${id}"]`)).toHaveCount(0);
  }

  // 打开菜单：5 个菜单项齐全，焦点落在首个菜单项。
  await openExportMenu(page);
  const menu = page.locator('[data-testid="sb-export-menu"]');
  await expect(menu).toHaveAttribute('role', 'menu');
  for (const id of exportItemIds) {
    await expect(page.locator(`[data-testid="${id}"]`)).toHaveCount(1);
  }
  await expect(page.locator('[data-testid="sb-export-button"]')).toBeFocused();

  // 点击外部关闭。
  await page.locator('[data-testid="sb-board"]').click({ position: { x: 10, y: 10 } });
  await expect(menu).toHaveCount(0);
  await expect(page.locator('[data-testid="sb-export-menu-button"]')).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  // Esc 关闭并把焦点还给触发按钮。
  await openExportMenu(page);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(page.locator('[data-testid="sb-export-menu-button"]')).toBeFocused();

  // 键盘：ArrowDown 到第二项（Excel），Enter 触发导出并关闭菜单。
  await openExportMenu(page);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[data-testid="sb-export-xlsx-button"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(lastToast(page)).toContainText('已导出 Excel');
  const files = await readdir(exportDir);
  expect(files.some((name) => name.endsWith('.xlsx'))).toBe(true);
  await expect(page.locator('[data-testid="sb-export-menu-button"]')).toBeFocused();
});

test('分镜版本管理：保存 / 预览 / 二次确认切换 / 删除与自动快照重建', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);
  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '版本一');
  await waitSbSaved(page);

  const backupDir = path.join(projectDir, '.backup', SCRIPT_ID, 'storyboards');
  await expect.poll(async () => (await readdir(backupDir)).includes('autosave.storyboard')).toBe(
    true,
  );

  // 打开版本管理：默认选中自动版本，只读预览展示标题、统计与镜头表格。
  await page.locator('[data-testid="sb-versions-button"]').click();
  await page.locator('[data-testid="sb-versions-dialog"]').waitFor();
  await expect(page.locator('[data-testid="sb-version-item"]').first()).toContainText('自动保存');
  await expect(page.locator('[data-testid="sb-version-preview-title"]')).toContainText('夜班');
  await expect(page.locator('[data-testid="sb-version-preview-stats"]')).toContainText('1 镜');
  await expect(page.locator('[data-testid="sb-version-preview-shot"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="sb-version-preview-shot"]').first()).toContainText(
    '版本一',
  );
  await expect(page.locator('[data-testid="sb-version-preview-group"]')).toHaveCount(1);

  // 保存当前版本：填写说明并落盘手动版本 + sidecar。
  await page.locator('[data-testid="sb-version-label-input"]').fill('初稿');
  await page.locator('[data-testid="sb-version-create-button"]').click();
  await expect(lastToast(page)).toContainText('已保存版本');
  await expect(page.locator('[data-testid="sb-version-item"]')).toHaveCount(2);
  const entries = await readdir(backupDir);
  const manualFile = entries.find(
    (name) => name.startsWith('sb-v-') && name.endsWith('.storyboard'),
  );
  expect(manualFile).toBeDefined();
  const metaFile = `${manualFile!}.meta.json`;
  expect(entries).toContain(metaFile);
  const meta = JSON.parse(await readFile(path.join(backupDir, metaFile), 'utf8')) as {
    label: string | null;
  };
  expect(meta.label).toBe('初稿');
  await expect(
    page.locator(`[data-testid="sb-version-item"][data-version-file="${manualFile!}"]`),
  ).toContainText('初稿');

  // 关闭对话框，继续添加第二个镜头让自动版本更新。
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="sb-versions-dialog"]').waitFor({ state: 'detached' });
  await addShot(page, '版本二');
  await waitSbSaved(page);

  // 预览手动版本：只包含保存时的 1 个镜头。
  await page.locator('[data-testid="sb-versions-button"]').click();
  await page.locator('[data-testid="sb-versions-dialog"]').waitFor();
  await page
    .locator(`[data-testid="sb-version-item"][data-version-file="${manualFile!}"]`)
    .click();
  await expect(page.locator('[data-testid="sb-version-preview-shot"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="sb-version-preview-shot"]').first()).toContainText(
    '版本一',
  );

  // 切换到此版本：先出现二次确认（提示无法撤销），确认后覆盖当前分镜并写盘。
  await page.locator('[data-testid="sb-version-restore-button"]').click();
  await expect(page.locator('[data-testid="sb-version-restore-confirm-bar"]')).toContainText(
    '无法撤销',
  );
  await page.locator('[data-testid="sb-version-restore-confirm"]').click();
  await expect(lastToast(page)).toContainText('已切换到该版本');
  await page.locator('[data-testid="sb-versions-dialog"]').waitFor({ state: 'detached' });
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText(['版本一']);
  const restoredMain = await readFile(
    path.join(projectDir, 'storyboards', `${SCRIPT_ID}.storyboard`),
    'utf8',
  );
  expect(shotsOf(JSON.parse(restoredMain) as Record<string, unknown>)).toHaveLength(1);
  // 自动快照同步刷新为切换后的最新内容。
  const autoAfterRestore = await readFile(path.join(backupDir, 'autosave.storyboard'), 'utf8');
  expect(autoAfterRestore).toBe(restoredMain);

  // 删除手动版本：二次确认后快照与 sidecar 一并清理。
  await page.locator('[data-testid="sb-versions-button"]').click();
  await page.locator('[data-testid="sb-versions-dialog"]').waitFor();
  await page
    .locator(`[data-testid="sb-version-item"][data-version-file="${manualFile!}"]`)
    .click();
  await page.locator('[data-testid="sb-version-delete-button"]').click();
  await expect(page.locator('[data-testid="sb-version-delete-confirm-bar"]')).toContainText(
    '删除后不可恢复',
  );
  await page.locator('[data-testid="sb-version-delete-confirm"]').click();
  await expect(lastToast(page)).toContainText('已删除版本');
  await expect
    .poll(async () => {
      const names = await readdir(backupDir);
      return names.includes(manualFile!) || names.includes(metaFile);
    })
    .toBe(false);

  // 删除自动版本：确认后删除，下次真实保存重新生成自动快照。
  await page
    .locator('[data-testid="sb-version-item"][data-version-file="autosave.storyboard"]')
    .click();
  await page.locator('[data-testid="sb-version-delete-button"]').click();
  await expect(page.locator('[data-testid="sb-version-delete-confirm-bar"]')).toContainText(
    '重新生成自动保存',
  );
  await page.locator('[data-testid="sb-version-delete-confirm"]').click();
  await expect(lastToast(page)).toContainText('已删除版本');
  await expect
    .poll(async () => (await readdir(backupDir)).includes('autosave.storyboard'))
    .toBe(false);
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="sb-versions-dialog"]').waitFor({ state: 'detached' });

  await selectCard(page, 0);
  await page.locator('[data-testid="sb-field-title"]').fill('版本一改');
  await waitSbSaved(page);
  await expect
    .poll(async () => (await readdir(backupDir)).includes('autosave.storyboard'))
    .toBe(true);
  const regenerated = await readFile(path.join(backupDir, 'autosave.storyboard'), 'utf8');
  expect(regenerated).toContain('版本一改');
});

test('Delete 快捷键：单选删除镜头并自动落盘，Ctrl+Z 撤销恢复', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '删除甲');
  await waitSbSaved(page);
  await addShot(page, '删除乙');
  await waitSbSaved(page);

  // 单选第一行后按 Delete 删除。
  await selectCard(page, 0);
  await page.locator('body').click();
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText(['删除乙']);
  await waitSbSaved(page);

  // 磁盘同步：只剩第二镜。
  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard).map((shot) => shot.title)).toEqual(['删除乙']);

  // Ctrl+Z 撤销，镜头恢复并再次落盘。
  await page.locator('body').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText(['删除甲', '删除乙']);
  await waitSbSaved(page);
  const restored = await readStoryboardJson(projectDir);
  expect(shotsOf(restored).map((shot) => shot.title)).toEqual(['删除甲', '删除乙']);
});

test('Delete 快捷键：多选批量删除勾选镜头', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '多选甲');
  await waitSbSaved(page);
  await addShot(page, '多选乙');
  await waitSbSaved(page);
  await addShot(page, '多选丙');
  await waitSbSaved(page);

  const checkboxes = page.locator('[data-testid="sb-shot-select-checkbox"]');
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  await page.locator('[data-testid="sb-batch-bar"]').waitFor();

  await page.locator('body').click();
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="sb-shot-title"]')).toHaveText(['多选丙']);
  await waitSbSaved(page);

  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard).map((shot) => shot.title)).toEqual(['多选丙']);
});

test('Delete 快捷键：焦点在输入框内时按 Delete 不删除镜头', async () => {
  const projectDir = await createProject({ '夜班.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openStoryboard(page);

  await addShot(page, '输入框内不删除');
  await waitSbSaved(page);

  await selectCard(page, 0);
  const titleInput = page.locator('[data-testid="sb-field-title"]');
  await titleInput.focus();
  await page.keyboard.press('Delete');

  await expect(page.locator('[data-testid="sb-shot-card"]')).toHaveCount(1);
  await waitSbSaved(page);
  const storyboard = await readStoryboardJson(projectDir);
  expect(shotsOf(storyboard)).toHaveLength(1);
});

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Locator, type Page } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  waitSaved,
  type ElectronApplication,
} from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

/**
 * 六类元素全覆盖的种子：sceneHeading → action → character → parenthetical → dialogue → transition。
 * 相邻对中 character→parenthetical、parenthetical→dialogue 对应 8px 紧凑间隙；其余为常规留白。
 */
const SEED_CONVERT = `%screenplay 1
%id sp_01E2E
%title 夜班

@scene{id=s01, number=1} INT. 便利店 - 夜

@action{id=a01} 白炽灯嗡嗡作响。

@character{id=c01} 店员

@parenthetical{id=p01} 犹豫了一下

@dialogue{id=d01} 欢迎光临。

@transition{id=t01} CUT TO:
`;

/** 块在流内的实测几何与类型快照。 */
interface BlockBox {
  readonly id: string;
  readonly kind: string;
  readonly y: number;
  readonly height: number;
  readonly text: string;
}

/** 间隙挂件在流内的实测几何与下一类型快照。 */
interface GapBox {
  readonly y: number;
  readonly height: number;
  readonly nextKind: string | null;
}

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

/** 打开种子剧本并等待编辑区就绪。 */
async function openScript(page: Page): Promise<void> {
  await page.locator('[data-testid="script-list-item"]').first().click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
}

/** 在块/间隙几何中心触发右键（等价 contextmenu），避免点到文字或手柄边缘。 */
async function rightClickCenter(page: Page, locator: Locator): Promise<void> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2, { button: 'right' });
}

async function readBlocks(page: Page): Promise<BlockBox[]> {
  return page.locator('.sp-block').evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      const kindClass = [...node.classList].find((c) => c.startsWith('sp-kind-'));
      const kind = kindClass?.replace('sp-kind-', '') ?? '';
      return {
        id: node.getAttribute('data-element-id') ?? '',
        kind,
        y: rect.top,
        height: rect.height,
        text: node.textContent ?? '',
      };
    }),
  );
}

async function readGaps(page: Page): Promise<GapBox[]> {
  return page.locator('.sp-gap').evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        y: rect.top,
        height: rect.height,
        nextKind: node.getAttribute('data-next-kind'),
      };
    }),
  );
}

test('无工具栏 + 间隙留白布局 + 右键块转换落盘并重开', async () => {
  const projectDir = await createProject({ 'convert.screenplay': SEED_CONVERT });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);
  await waitSaved(page);

  // 编辑页不再渲染顶部转换工具栏；壳层的保存状态 / 导出 PDF / 更多菜单 / 侧栏开关保留。
  await expect(page.locator('[data-testid="editor-toolbar"]')).toHaveCount(0);
  await expect(page.locator('.sp-toolbar')).toHaveCount(0);
  await expect(page.locator('.editor-toolbar')).toHaveCount(0);
  await expect(page.locator('[data-testid="export-pdf-button"]')).toBeVisible();
  await expect(page.locator('[data-testid="more-menu-button"]')).toBeVisible();
  await expect(page.locator('[data-testid="sidebar-toggle-button"]')).toBeVisible();

  const blocks = await readBlocks(page);
  const gaps = await readGaps(page);
  expect(blocks).toHaveLength(6);
  // DOM 顺序：gap0, block0, gap1, block1, …, blockN-1, gapN。
  expect(gaps).toHaveLength(blocks.length + 1);

  // 相邻块之间：间隙上沿 ≈ 前块下沿，间隙下沿 ≈ 后块上沿；高度按下一类型区分。
  for (let i = 0; i < blocks.length - 1; i += 1) {
    const gap = gaps[i + 1]!;
    const prev = blocks[i]!;
    const next = blocks[i + 1]!;
    expect(Math.abs(gap.y - (prev.y + prev.height))).toBeLessThanOrEqual(1);
    expect(Math.abs(gap.y + gap.height - next.y)).toBeLessThanOrEqual(1);
    expect(gap.nextKind).toBe(next.kind);
    // Round 9：编辑区行高 24px → 常规间隙 = 24 × 1.25 = 30px；紧凑间隙 10px。
    const tight = gap.nextKind === 'parenthetical' || gap.nextKind === 'dialogue';
    if (tight) {
      expect(gap.height).toBeGreaterThanOrEqual(9);
      expect(gap.height).toBeLessThanOrEqual(11);
    } else {
      expect(gap.height).toBeGreaterThanOrEqual(28);
      expect(gap.height).toBeLessThanOrEqual(32);
    }
  }
  // 首块前间隙指向首块类型；末尾间隙无 data-next-kind。
  expect(gaps[0]!.nextKind).toBe(blocks[0]!.kind);
  expect(gaps[gaps.length - 1]!.nextKind).toBeNull();

  // 横线 / 手柄垂直居中于间隙，且严格落在前块下沿与后块上沿之间。
  const middleGapLocator = page.locator('.sp-gap').nth(2);
  const middleGap = gaps[2]!;
  await middleGapLocator.hover();
  const handleBox = await middleGapLocator.locator('.sp-gap-handle').boundingBox();
  expect(handleBox).not.toBeNull();
  const handleCenterY = handleBox!.y + handleBox!.height / 2;
  const gapCenterY = middleGap.y + middleGap.height / 2;
  expect(Math.abs(handleCenterY - gapCenterY)).toBeLessThanOrEqual(2);
  expect(handleCenterY).toBeGreaterThan(blocks[1]!.y + blocks[1]!.height);
  expect(handleCenterY).toBeLessThan(blocks[2]!.y);

  // 先点第一块，让选区留在第一块；右键第二块（action）应命中第二块而非选区所在块。
  await page.locator('.sp-block').nth(0).click();
  const secondBlock = page.locator('.sp-block').nth(1);
  await rightClickCenter(page, secondBlock);

  await expect(page.locator('[data-testid="convert-menu"]')).toBeVisible();
  await expect(page.locator('[data-testid="insert-gap-menu"]')).toHaveCount(0);

  // 菜单六项：固定顺序 / 编号 / 中文标签；当前类型（action，第 2 项）选中。
  const items = page.locator('[data-testid="convert-menu-item"]');
  await expect(items).toHaveCount(6);
  const meta = await items.evaluateAll((nodes) =>
    nodes.map((node) => ({
      kind: node.getAttribute('data-kind'),
      index: node.getAttribute('data-index'),
      label: node.textContent?.trim() ?? '',
      checked: node.getAttribute('aria-checked'),
      current: node.getAttribute('data-current'),
    })),
  );
  expect(meta.map((m) => m.kind)).toEqual([
    'sceneHeading',
    'action',
    'character',
    'parenthetical',
    'dialogue',
    'transition',
  ]);
  expect(meta.map((m) => m.index)).toEqual(['01', '02', '03', '04', '05', '06']);
  expect(meta.map((m) => m.label)).toEqual([
    '场景标题',
    '动作',
    '角色名',
    '表演提示',
    '对白',
    '转场',
  ]);
  expect(meta[1]!.checked).toBe('true');
  expect(meta[1]!.current).toBe('true');
  for (let i = 0; i < meta.length; i += 1) {
    if (i === 1) continue;
    expect(meta[i]!.checked).toBe('false');
    expect(meta[i]!.current).toBeNull();
  }

  // 选择「角色名」：第二块 action → character，id 与文本保留，第一块不变。
  await page.locator('[data-testid="convert-menu-item"][data-kind="character"]').click();
  await expect(page.locator('[data-testid="convert-menu"]')).toHaveCount(0);
  await expect(secondBlock).toHaveClass(/sp-kind-character/);
  expect(await secondBlock.getAttribute('data-element-id')).toBe('a01');
  await expect(secondBlock).toHaveText('白炽灯嗡嗡作响。');
  const firstBlock = page.locator('.sp-block').nth(0);
  await expect(firstBlock).toHaveClass(/sp-kind-sceneHeading/);
  await expect(firstBlock).toHaveText('INT. 便利店 - 夜');

  await waitSaved(page);
  const disk = await readFile(path.join(projectDir, 'scripts', 'convert.screenplay'), 'utf8');
  expect(disk).toContain('@character{id=a01} 白炽灯嗡嗡作响。');
  expect(disk).not.toContain('@action{id=a01}');

  // 重开应用：落盘类型仍为新类型。
  await closeApp(app);
  apps.pop();
  const reopened = await launchApp({ projectDir });
  apps.push(reopened);
  const page2 = await getWorkspacePage(reopened);
  await openScript(page2);
  await expect(page2.locator('.sp-block').nth(1)).toHaveClass(/sp-kind-character/);
});

test('转换菜单：Esc 关闭不改类型、方向键 + Enter 转换、两菜单互斥', async () => {
  const projectDir = await createProject({ 'convert.screenplay': SEED_CONVERT });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);
  await waitSaved(page);

  // Esc 关闭菜单，类型不变。
  const secondBlock = page.locator('.sp-block').nth(1);
  await rightClickCenter(page, secondBlock);
  await expect(page.locator('[data-testid="convert-menu"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="convert-menu"]')).toHaveCount(0);
  await expect(secondBlock).toHaveClass(/sp-kind-action/);

  // 键盘：首块 sceneHeading 为当前项，ArrowDown 移到 action，Enter 选中转换。
  const firstBlock = page.locator('.sp-block').nth(0);
  await rightClickCenter(page, firstBlock);
  await expect(page.locator('[data-testid="convert-menu"]')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="convert-menu"]')).toHaveCount(0);
  await expect(firstBlock).toHaveClass(/sp-kind-action/);

  // 互斥：右键间隙只出现插入菜单，不出现转换菜单。
  await page
    .locator('.sp-gap')
    .first()
    .evaluate((el) => {
      el.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 300,
          clientY: 300,
        }),
      );
    });
  await expect(page.locator('[data-testid="insert-gap-menu"]')).toBeVisible();
  await expect(page.locator('[data-testid="convert-menu"]')).toHaveCount(0);

  // 互斥：右键块只出现转换菜单，不出现插入菜单。
  await rightClickCenter(page, secondBlock);
  await expect(page.locator('[data-testid="convert-menu"]')).toBeVisible();
  await expect(page.locator('[data-testid="insert-gap-menu"]')).toHaveCount(0);
});

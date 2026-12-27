import { expect, test, type Page } from 'playwright/test';
import {
  cleanupDir,
  closeApp,
  createProject,
  getWorkspacePage,
  launchApp,
  SEED_SCREENPLAY,
  waitSaved,
  type ElectronApplication,
} from './helpers';

const apps: ElectronApplication[] = [];
const dirs: string[] = [];

/** 一页稿纸 11in = 1056px，上下各 1in（96px）页面留白，共 192px。 */
const ONE_PAGE_PX = 1056;
const PAGE_VERTICAL_PADDING_PX = 192;
const BOTTOM_PADDING_PX = 96;

/** 生成 60 场（每场 场景标题 + 动作 + 角色名 + 对白 = 4 块，共 240 块）的长剧本，内容高度远超一页。 */
function buildLongScreenplay(): string {
  const lines: string[] = [
    '%screenplay 1',
    '%id sp_long',
    '%title 长剧本',
    '',
    '@action{id=a000} 开场白。',
    '',
  ];
  for (let i = 1; i <= 60; i += 1) {
    const n = String(i).padStart(3, '0');
    lines.push(`@scene{id=s${n}, number=${i}} INT. 场景 ${i} - 夜`);
    lines.push('');
    lines.push(`@action{id=a${n}} 这是第 ${i} 场的动作描述，用来撑高稿纸。`);
    lines.push('');
    lines.push(`@character{id=c${n}} 角色${i}`);
    lines.push('');
    lines.push(`@dialogue{id=d${n}} 第 ${i} 场对白。`);
    lines.push('');
  }
  return lines.join('\n');
}

interface PaperMetrics {
  hostHeight: number;
  hostRect: { top: number; bottom: number; left: number; right: number; width: number };
  hostBackground: string;
  innerHeight: number;
  editorHeight: number;
  blockCount: number;
  firstBlockBottom: number;
  lastBlockRect: { top: number; bottom: number; left: number; right: number };
  areaClientHeight: number;
  areaScrollHeight: number;
  areaScrollWidth: number;
  areaClientWidth: number;
  docScrollWidth: number;
  innerWidth: number;
}

async function measurePaper(page: Page): Promise<PaperMetrics> {
  return page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('.sp-editor-host');
    const inner = document.querySelector<HTMLElement>('.sp-editor-host-inner');
    const editor = document.querySelector<HTMLElement>('.sp-editor');
    const area = document.querySelector<HTMLElement>('.ws-editor-area');
    const blocks = Array.from(document.querySelectorAll<HTMLElement>('.sp-block'));
    if (
      host === null ||
      inner === null ||
      editor === null ||
      area === null ||
      blocks.length === 0
    ) {
      throw new Error('编辑区未挂载');
    }
    const hostRect = host.getBoundingClientRect();
    const firstRect = blocks[0]!.getBoundingClientRect();
    const lastRect = blocks[blocks.length - 1]!.getBoundingClientRect();
    return {
      hostHeight: host.getBoundingClientRect().height,
      hostRect: {
        top: hostRect.top,
        bottom: hostRect.bottom,
        left: hostRect.left,
        right: hostRect.right,
        width: hostRect.width,
      },
      hostBackground: getComputedStyle(host).backgroundColor,
      innerHeight: inner.getBoundingClientRect().height,
      editorHeight: editor.getBoundingClientRect().height,
      blockCount: blocks.length,
      firstBlockBottom: firstRect.bottom,
      lastBlockRect: {
        top: lastRect.top,
        bottom: lastRect.bottom,
        left: lastRect.left,
        right: lastRect.right,
      },
      areaClientHeight: area.clientHeight,
      areaScrollHeight: area.scrollHeight,
      areaScrollWidth: area.scrollWidth,
      areaClientWidth: area.clientWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
}

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

test('长剧本稿纸随内容自动增高：host 不被 flex 压缩，最后一块完整落在稿纸内并可滚动到底', async () => {
  const projectDir = await createProject({ 'long-script.screenplay': buildLongScreenplay() });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);
  await page.waitForTimeout(300);

  const metrics = await measurePaper(page);
  // 内容远超一页：稿纸高度必须 > 1056px，且 = 内容高度 + 上下 1in padding（不因 flex 收缩被压回 min-height）。
  expect(metrics.blockCount).toBeGreaterThanOrEqual(200);
  expect(metrics.innerHeight).toBeGreaterThan(ONE_PAGE_PX);
  expect(metrics.hostHeight).toBeGreaterThan(ONE_PAGE_PX);
  expect(
    Math.abs(metrics.hostHeight - (metrics.innerHeight + PAGE_VERTICAL_PADDING_PX)),
  ).toBeLessThanOrEqual(2);
  expect(metrics.hostHeight).toBeGreaterThanOrEqual(
    metrics.innerHeight + PAGE_VERTICAL_PADDING_PX - 2,
  );

  // 稿纸自身高度由内容决定（min-height 11in 只是下限）。
  const hostMinHeight = await page
    .locator('.sp-editor-host')
    .evaluate((el) => getComputedStyle(el).minHeight);
  expect(hostMinHeight).toBe('1056px');

  // 稿纸底色覆盖到最后一块：最后一块 bottom + 底部 1in 留白 <= host.bottom（容差 2px），
  // 且 host.bottom 与「最后一块 + 1in」之间只多出末尾间隙的少量高度（不会把文字丢到纸外）。
  expect(metrics.lastBlockRect.bottom + BOTTOM_PADDING_PX).toBeLessThanOrEqual(
    metrics.hostRect.bottom + 2,
  );
  expect(
    metrics.hostRect.bottom - (metrics.lastBlockRect.bottom + BOTTOM_PADDING_PX),
  ).toBeLessThanOrEqual(64);
  expect(metrics.hostBackground).toBe('rgb(255, 254, 251)');

  // 纵向滚动由 .ws-editor-area 承担：滚动范围能到达 host 底部；无横向溢出。
  expect(metrics.areaScrollHeight).toBeGreaterThanOrEqual(Math.ceil(metrics.hostHeight));
  expect(metrics.areaScrollWidth).toBeLessThanOrEqual(metrics.areaClientWidth + 1);
  expect(metrics.docScrollWidth).toBeLessThanOrEqual(metrics.innerWidth);

  // 滚动到底部：最后一块完整可见且在稿纸内，纸底留白未被状态栏/滚动容器裁掉。
  const afterScroll = await page.evaluate(() => {
    const area = document.querySelector<HTMLElement>('.ws-editor-area');
    const host = document.querySelector<HTMLElement>('.sp-editor-host');
    const blocks = Array.from(document.querySelectorAll<HTMLElement>('.sp-block'));
    if (area === null || host === null || blocks.length === 0) throw new Error('编辑区未挂载');
    area.scrollTop = area.scrollHeight;
    const areaRect = area.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    const lastRect = blocks[blocks.length - 1]!.getBoundingClientRect();
    return {
      scrollTop: area.scrollTop,
      scrollMax: area.scrollHeight - area.clientHeight,
      areaBottom: areaRect.bottom,
      areaTop: areaRect.top,
      hostBottom: hostRect.bottom,
      hostTop: hostRect.top,
      lastTop: lastRect.top,
      lastBottom: lastRect.bottom,
    };
  });
  // 能滚动到 host 底部（host 底缘进入可视区域）。
  expect(afterScroll.scrollTop).toBeGreaterThan(0);
  expect(afterScroll.hostBottom).toBeLessThanOrEqual(afterScroll.areaBottom + 2);
  // 最后一块完整落在可视区域与稿纸内。
  expect(afterScroll.lastBottom).toBeLessThanOrEqual(afterScroll.hostBottom + 1);
  expect(afterScroll.lastBottom).toBeLessThanOrEqual(afterScroll.areaBottom + 1);
  expect(afterScroll.lastTop).toBeGreaterThanOrEqual(afterScroll.areaTop - 1);

  // 滚动到底后再滚回顶部：首块仍在稿纸内，说明整张稿纸连续增高而非分段/内部滚动。
  const afterScrollTop = await page.evaluate(() => {
    const area = document.querySelector<HTMLElement>('.ws-editor-area');
    const blocks = Array.from(document.querySelectorAll<HTMLElement>('.sp-block'));
    if (area === null || blocks.length === 0) throw new Error('编辑区未挂载');
    area.scrollTop = 0;
    const firstRect = blocks[0]!.getBoundingClientRect();
    return { firstTop: firstRect.top, areaTop: area.getBoundingClientRect().top };
  });
  expect(afterScrollTop.firstTop).toBeGreaterThanOrEqual(afterScrollTop.areaTop - 1);
});

test('短剧本稿纸保持至少一页（11in = 1056px）', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
  await waitSaved(page);
  await page.waitForTimeout(200);

  const metrics = await measurePaper(page);
  expect(metrics.hostHeight).toBeCloseTo(ONE_PAGE_PX, 0);
  expect(metrics.hostHeight).toBeGreaterThanOrEqual(ONE_PAGE_PX - 1);
  expect(metrics.hostBackground).toBe('rgb(255, 254, 251)');
  expect(metrics.areaScrollWidth).toBeLessThanOrEqual(metrics.areaClientWidth + 1);
  expect(metrics.docScrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  // 短剧本最后一块在稿纸内（不挤压、不溢出）；滚动范围仅到一页稿纸底部，无额外内容高度。
  expect(metrics.firstBlockBottom).toBeLessThan(metrics.hostRect.bottom);
  expect(metrics.areaScrollHeight).toBeLessThanOrEqual(Math.ceil(metrics.hostHeight) + 2);
});

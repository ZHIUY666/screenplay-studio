import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from 'playwright/test';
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
 * 种子：三个场景标题（一个手写 3、一个空号、一个手写 12A），中间夹动作 / 角色名 / 对白。
 * 自动补齐会在打开后的首次变更时把空号补为顺序号；重排命令覆盖全部手写编号。
 */
const SCREENPLAY = `%screenplay 1
%id sp_n3
%title 夜班

@scene{id=s01, number=3} INT. 便利店 - 夜

@action{id=a01} 白炽灯嗡嗡作响。

@scene{id=s02} 内景 - 清晨

@character{id=c01} 店员

@dialogue{id=d01} 欢迎光临。

@scene{id=s03, number=12A} 外景 - 傍晚
`;

async function openScript(page: Page): Promise<void> {
  await page.locator('[data-testid="script-list-item"]').first().click();
  await page.waitForSelector('[data-testid="editor-surface"]', { timeout: 10_000 });
}

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

test('当前块浅色高亮与块外竖线跟随光标、编辑区无全局 outline、场景标题粗体与悬挂场号', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);
  await waitSaved(page);

  // 编辑区根节点不套全局焦点环（点击前先记录几何，用于布局不变断言）。
  const editorDom = page.locator('.sp-editor');
  const editorRectBefore = await editorDom.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height, left: r.left };
  });

  // 点击第二个块（动作），选区落在动作块上。
  const blocks = page.locator('.sp-block');
  await blocks.nth(1).click({ force: true });
  await expect(page.locator('.sp-block-current')).toHaveCount(1);
  const current = page.locator('.sp-block-current').first();
  await expect(current).toHaveClass(/sp-block/);
  await expect(current).toHaveClass(/sp-block-current/);

  const outline = await editorDom.evaluate((el) => {
    const style = getComputedStyle(el);
    return { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth };
  });
  expect(outline.outlineStyle).toBe('none');
  expect(outline.outlineWidth).toBe('0px');

  // 当前块：旧 inset box-shadow 已去除；浅色高亮来自 --ui-color-current-block-bg；
  // 竖线由块外 ::after 绝对定位绘制（left -8px、宽 2px、全高、不响应指针）。
  const currentStyle = await current.evaluate((el) => {
    const style = getComputedStyle(el);
    const after = getComputedStyle(el, '::after');
    const rect = el.getBoundingClientRect();
    return {
      boxShadow: style.boxShadow,
      backgroundColor: style.backgroundColor,
      after: {
        content: after.content,
        position: after.position,
        width: after.width,
        backgroundColor: after.backgroundColor,
        left: after.left,
        top: after.top,
        bottom: after.bottom,
        pointerEvents: after.pointerEvents,
      },
      rect: { left: rect.left, width: rect.width, height: rect.height },
    };
  });
  expect(currentStyle.boxShadow).toBe('none');
  expect(currentStyle.backgroundColor).toBe('rgba(168, 68, 46, 0.06)');
  expect(currentStyle.after.content).not.toBe('none');
  expect(currentStyle.after.position).toBe('absolute');
  expect(currentStyle.after.width).toBe('2px');
  expect(currentStyle.after.backgroundColor).toBe('rgb(168, 68, 46)');
  expect(currentStyle.after.left).toBe('-8px');
  expect(currentStyle.after.top).toBe('0px');
  expect(currentStyle.after.bottom).toBe('0px');
  expect(currentStyle.after.pointerEvents).toBe('none');

  // 几何不遮挡：竖线区间 [块左缘-8, 块左缘-6]，首字左缘不得压在竖线上。
  const firstChar = await current.evaluate((el) => {
    const firstTextNode = (node: Node): Node | null => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) return child;
        if (child instanceof Element) {
          const inner = firstTextNode(child);
          if (inner) return inner;
        }
      }
      return null;
    };
    const textNode = firstTextNode(el);
    if (!textNode) return null;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, Math.min(1, textNode.textContent!.length));
    const r = range.getBoundingClientRect();
    return { left: r.left };
  });
  expect(firstChar).not.toBeNull();
  expect(firstChar!.left).toBeGreaterThanOrEqual(currentStyle.rect.left - 6);

  // 布局不变：编辑区几何与点击前一致；动作块宽 6in（576px）。
  const editorRectAfter = await editorDom.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height, left: r.left };
  });
  expect(editorRectAfter.width).toBe(editorRectBefore.width);
  expect(editorRectAfter.height).toBe(editorRectBefore.height);
  expect(editorRectAfter.left).toBe(editorRectBefore.left);
  expect(Math.abs(currentStyle.rect.width - 576)).toBeLessThanOrEqual(1);

  // 场景标题粗体 + 悬挂场号伪元素。
  const headings = page.locator('.sp-kind-sceneHeading');
  await expect(headings).toHaveCount(3);
  const headingWeight = await headings.evaluateAll((nodes) =>
    nodes.map((node) => getComputedStyle(node).fontWeight),
  );
  expect(headingWeight.every((w) => w === '700')).toBe(true);

  const firstHeading = headings.first();
  const before = await firstHeading.evaluate((el) => getComputedStyle(el, '::before').content);
  expect(before).toBe('"3."');
  const numbers = await headings.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('data-scene-number') ?? ''),
  );
  expect(numbers).toEqual(['3', '2', '12A']);

  // 定位到第一个场景标题：标题块同时带悬挂场号 ::before 与块外竖线 ::after，二者几何不重叠。
  await firstHeading.click({ force: true });
  await expect(page.locator('.sp-block-current')).toHaveCount(1);
  const headingCurrent = page.locator('.sp-block-current').first();
  await expect(headingCurrent).toHaveClass(/sp-kind-sceneHeading/);
  const headingStyle = await headingCurrent.evaluate((el) => {
    const beforeStyle = getComputedStyle(el, '::before');
    const afterStyle = getComputedStyle(el, '::after');
    const rect = el.getBoundingClientRect();
    return {
      number: el.getAttribute('data-scene-number'),
      beforeContent: beforeStyle.content,
      beforeMarginRight: beforeStyle.marginRight,
      afterContent: afterStyle.content,
      afterLeft: afterStyle.left,
      rectLeft: rect.left,
    };
  });
  expect(headingStyle.number).toBe('3');
  expect(headingStyle.beforeContent).toBe('"3."');
  expect(headingStyle.afterContent).not.toBe('none');
  expect(headingStyle.afterLeft).toBe('-8px');
  // 场号右缘 = 块左缘 - marginRight；竖线左缘 = 块左缘 - 8px；场号右缘 ≤ 竖线左缘。
  const numberRight = headingStyle.rectLeft - parseFloat(headingStyle.beforeMarginRight);
  const barLeft = headingStyle.rectLeft - 8;
  expect(numberRight).toBeLessThanOrEqual(barLeft);

  // 页面与编辑区无横向滚动。
  const scroll = await page.evaluate(() => ({
    docScroll: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scroll.docScroll).toBeLessThanOrEqual(scroll.innerWidth);
});

test('更多菜单「重排场号」覆盖手写编号，保存重开后落盘为 1..N', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);
  await waitSaved(page);

  await page.locator('[data-testid="more-menu-button"]').click();
  await page.locator('[data-testid="renumber-scenes-button"]').click();
  await waitSaved(page);

  const numbers = await page
    .locator('.sp-kind-sceneHeading')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-scene-number') ?? ''));
  expect(numbers).toEqual(['1', '2', '3']);

  // 重开应用：落盘场号为 1..N。
  await closeApp(app);
  apps.pop();
  const reopened = await launchApp({ projectDir });
  apps.push(reopened);
  const page2 = await getWorkspacePage(reopened);
  await openScript(page2);
  const disk = await readFile(path.join(projectDir, 'scripts', 'night-shift.screenplay'), 'utf8');
  expect(disk).toContain('@scene{id=s01, number=1}');
  expect(disk).toContain('@scene{id=s02, number=2}');
  expect(disk).toContain('@scene{id=s03, number=3}');
  expect(disk).not.toContain('12A');
});

test('分页预览中场景标题粗体，且不产生横向滚动', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await openScript(page);
  await waitSaved(page);

  await page.locator('[data-testid="more-menu-button"]').click();
  await page.locator('[data-testid="toggle-preview-button"]').click();
  await page.waitForSelector('[data-testid="preview-pane"]', { timeout: 5_000 });

  const previewHeadings = page.locator('.sp-line-preview.sp-kind-sceneHeading');
  await expect(previewHeadings).toHaveCount(3);
  const weight = await previewHeadings.evaluateAll((nodes) =>
    nodes.map((node) => getComputedStyle(node).fontWeight),
  );
  expect(weight.every((w) => w === '700')).toBe(true);

  const scroll = await page.evaluate(() => ({
    docScroll: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scroll.docScroll).toBeLessThanOrEqual(scroll.innerWidth);
});

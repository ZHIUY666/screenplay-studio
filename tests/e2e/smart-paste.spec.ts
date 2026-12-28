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

test.afterEach(async () => {
  for (const app of apps) await closeApp(app);
  apps.length = 0;
  for (const dir of dirs) await cleanupDir(dir);
  dirs.length = 0;
});

async function dispatchPaste(page: Page, text: string): Promise<void> {
  await page.evaluate((value) => {
    const editor = document.querySelector<HTMLElement>('.sp-editor');
    if (editor === null) throw new Error('未找到编辑区');
    const dt = new DataTransfer();
    dt.setData('text/plain', value);
    const evt = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(evt, 'clipboardData', { value: dt });
    editor.dispatchEvent(evt);
  }, text);
}

test('智能粘贴：多行结构化文本识别为场景标题与动作，插入当前块之后并提示', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  await dispatchPaste(page, 'INT. 后巷 - 日\n他停下脚步，抬头望向三楼亮着灯的窗。');

  await expect(page.locator('.sp-block')).toHaveCount(7);
  const kinds = await page
    .locator('.sp-block')
    .evaluateAll((nodes) =>
      nodes.map((n) => [...n.classList].find((c) => c.startsWith('sp-kind-')) ?? ''),
    );
  expect(kinds).toEqual([
    'sp-kind-sceneHeading',
    'sp-kind-sceneHeading',
    'sp-kind-action',
    'sp-kind-action',
    'sp-kind-character',
    'sp-kind-dialogue',
    'sp-kind-transition',
  ]);
  await expect(page.locator('[data-testid="toast"] span')).toHaveText('已识别粘贴 2 个元素');
  await waitSaved(page);
});

test('智能粘贴：单行文本不拦截，仍按默认内联粘贴', async () => {
  const projectDir = await createProject({ 'night-shift.screenplay': SEED_SCREENPLAY });
  dirs.push(projectDir);

  const app = await launchApp({ projectDir });
  apps.push(app);
  const page = await getWorkspacePage(app);
  await page.locator('[data-testid="script-list-item"]').first().click();
  await expect(page.locator('.sp-block')).toHaveCount(5);

  await dispatchPaste(page, '一句普通的台词，不拆分元素。');
  await expect(page.locator('.sp-block')).toHaveCount(5);
  await expect(page.locator('[data-testid="toast"]')).toHaveCount(0);
  await waitSaved(page);
});

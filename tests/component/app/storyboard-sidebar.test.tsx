// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Screenplay } from '@core/model/screenplay';
import type { ActiveDocument } from '@renderer/stores/app-store';
import type { ScriptSummary } from '@shared/types';
import { ServicesContext } from '@renderer/services/services-context';
import { StoryboardPage } from '@renderer/pages/storyboard/storyboard-page';
import { createFakeServices, TEST_SCREENPLAY } from '../../fixtures/fake-services';

vi.mock('@renderer/features/storyboard', () => ({
  StoryboardWorkbench: () => <div data-testid="storyboard-workbench" />,
}));

const COLLAPSED_KEY = 'screenplay.sidebarCollapsed';
const WIDTH_KEY = 'screenplay.storyboardSidebarWidth';

const SUMMARY: ScriptSummary = {
  fileName: '夜班.screenplay',
  scriptId: 'sp_test',
  title: '夜班',
  sizeBytes: 1,
  modifiedAtMs: 0,
  createdAtMs: 0,
  parseOk: true,
};

const ACTIVE: ActiveDocument = {
  fileName: '夜班.screenplay',
  scriptId: 'sp_test',
  title: '夜班',
  stamp: { mtimeMs: 1, size: 1 },
  documentKey: 'doc-1',
  initialScreenplay: TEST_SCREENPLAY,
  repair: null,
};

function setViewport(width: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
}

function renderPage(screenplay: Screenplay = TEST_SCREENPLAY): ReturnType<typeof render> {
  const { services } = createFakeServices();
  return render(
    <ServicesContext.Provider value={services}>
      <StoryboardPage
        active={ACTIVE}
        screenplay={screenplay}
        scripts={[SUMMARY]}
        dir="/projects/demo"
        projectName="测试项目"
        onBack={() => undefined}
        onSwitchScript={() => undefined}
        onToast={() => undefined}
      />
    </ServicesContext.Provider>,
  );
}

beforeEach(() => {
  window.localStorage.removeItem(COLLAPSED_KEY);
  window.localStorage.removeItem(WIDTH_KEY);
});

afterEach(() => cleanup());

describe('分镜创作台侧栏：收起 / 展开', () => {
  it('宽屏初始展开；点击开关收起并写入 localStorage，再次挂载恢复收起态', () => {
    setViewport(1440);
    renderPage();

    const root = screen.getByTestId('storyboard-page');
    expect(root.dataset.sidebar).toBe('open');
    expect(screen.getByTestId('sb-sidebar-resizer')).toBeTruthy();
    const toggle = screen.getByTestId('sb-sidebar-toggle-button');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('收起侧栏');

    fireEvent.click(toggle);
    expect(root.dataset.sidebar).toBe('collapsed');
    expect(screen.queryByTestId('sb-sidebar-resizer')).toBeNull();
    expect(window.localStorage.getItem(COLLAPSED_KEY)).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('展开侧栏');

    cleanup();
    renderPage();
    expect(screen.getByTestId('storyboard-page').dataset.sidebar).toBe('collapsed');
  });

  it('窄屏默认收起；展开为抽屉并显示遮罩，点击遮罩收起', () => {
    setViewport(1024);
    renderPage();

    const root = screen.getByTestId('storyboard-page');
    expect(root.dataset.sidebar).toBe('collapsed');
    expect(screen.queryByTestId('sb-sidebar-overlay')).toBeNull();

    fireEvent.click(screen.getByTestId('sb-sidebar-toggle-button'));
    expect(root.dataset.sidebar).toBe('open');
    expect(screen.getByTestId('sb-sidebar-overlay')).toBeTruthy();
    expect(screen.queryByTestId('sb-sidebar-resizer')).toBeNull();

    fireEvent.click(screen.getByTestId('sb-sidebar-overlay'));
    expect(root.dataset.sidebar).toBe('collapsed');
    expect(window.localStorage.getItem(COLLAPSED_KEY)).toBe('true');
  });

  it('侧栏剧本列表与场次列表在页面中存在并可访问', () => {
    setViewport(1440);
    renderPage();
    expect(screen.getByTestId('script-list-item')).toBeTruthy();
    expect(screen.getByTestId('sb-scene-rail')).toBeTruthy();
  });
});

describe('分镜创作台侧栏：拖拽调宽', () => {
  it('分隔条具备分隔条无障碍属性与宽高夹取区间', () => {
    setViewport(1440);
    renderPage();
    const resizer = screen.getByTestId('sb-sidebar-resizer');
    expect(resizer.getAttribute('role')).toBe('separator');
    expect(resizer.getAttribute('aria-orientation')).toBe('vertical');
    expect(resizer.getAttribute('aria-label')).toBe('调整侧栏宽度');
    expect(resizer.getAttribute('aria-valuemin')).toBe('200');
    expect(resizer.getAttribute('aria-valuemax')).toBe('420');
    expect(resizer.getAttribute('aria-valuenow')).toBe('248');
  });

  it('向右拖拽夹取到最大宽度 420px，松开后持久化并重载恢复', () => {
    setViewport(1440);
    renderPage();
    const root = screen.getByTestId('storyboard-page');
    const resizer = screen.getByTestId('sb-sidebar-resizer');

    fireEvent.pointerDown(resizer, { button: 0, clientX: 300 });
    fireEvent.pointerMove(window, { clientX: 472 });
    expect(root.dataset.resizing).toBe('true');
    expect(root.style.getPropertyValue('--sbp-sidebar-width')).toBe('420px');
    fireEvent.pointerUp(window, { clientX: 472 });

    expect(root.dataset.resizing).toBeUndefined();
    expect(window.localStorage.getItem(WIDTH_KEY)).toBe('420');

    cleanup();
    renderPage();
    expect(
      screen.getByTestId('storyboard-page').style.getPropertyValue('--sbp-sidebar-width'),
    ).toBe('420px');
  });

  it('向左拖拽越界夹取到最小宽度 200px 并持久化', () => {
    setViewport(1440);
    renderPage();
    const root = screen.getByTestId('storyboard-page');
    const resizer = screen.getByTestId('sb-sidebar-resizer');

    fireEvent.pointerDown(resizer, { button: 0, clientX: 300 });
    fireEvent.pointerMove(window, { clientX: 0 });
    expect(root.style.getPropertyValue('--sbp-sidebar-width')).toBe('200px');
    fireEvent.pointerUp(window, { clientX: 0 });

    expect(window.localStorage.getItem(WIDTH_KEY)).toBe('200');
  });

  it('键盘方向键 / Home / End 调整宽度并持久化', () => {
    setViewport(1440);
    renderPage();
    const root = screen.getByTestId('storyboard-page');
    const resizer = screen.getByTestId('sb-sidebar-resizer');

    fireEvent.keyDown(resizer, { key: 'ArrowRight' });
    expect(root.style.getPropertyValue('--sbp-sidebar-width')).toBe('256px');

    fireEvent.keyDown(resizer, { key: 'Home' });
    expect(root.style.getPropertyValue('--sbp-sidebar-width')).toBe('200px');

    fireEvent.keyDown(resizer, { key: 'End' });
    expect(root.style.getPropertyValue('--sbp-sidebar-width')).toBe('420px');
    expect(window.localStorage.getItem(WIDTH_KEY)).toBe('420');
  });
});

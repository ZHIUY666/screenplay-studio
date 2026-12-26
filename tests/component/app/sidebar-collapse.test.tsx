// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import { createFakeServices } from '../../fixtures/fake-services';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

vi.mock('@renderer/features/script-editor', () => ({
  ScriptEditor: () => <div data-testid="editor-surface" />,
}));

const COLLAPSED_KEY = 'screenplay.sidebarCollapsed';

function Harness() {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({ type: 'ENTER_PROJECT', project: EMPTY_PROJECT });
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

function renderHarness() {
  const { services } = createFakeServices();
  return render(
    <ServicesContext.Provider value={services}>
      <AppStoreProvider>
        <Harness />
      </AppStoreProvider>
    </ServicesContext.Provider>,
  );
}

beforeEach(() => {
  window.localStorage.removeItem(COLLAPSED_KEY);
});

afterEach(() => cleanup());

describe('侧栏折叠', () => {
  it('点击开关在 open / collapsed 间切换并写入 localStorage', () => {
    renderHarness();
    const root = screen.getByTestId('project-workspace');
    const toggle = screen.getByTestId('sidebar-toggle-button');

    // jsdom 默认视口宽度 < 1180，初始为折叠态。
    expect(root.dataset.sidebar).toBe('collapsed');

    fireEvent.click(toggle);
    expect(root.dataset.sidebar).toBe('open');
    expect(window.localStorage.getItem(COLLAPSED_KEY)).toBe('false');

    fireEvent.click(toggle);
    expect(root.dataset.sidebar).toBe('collapsed');
    expect(window.localStorage.getItem(COLLAPSED_KEY)).toBe('true');
  });

  it('再次挂载时按 localStorage 偏好恢复折叠态', () => {
    window.localStorage.setItem(COLLAPSED_KEY, 'true');
    renderHarness();
    expect(screen.getByTestId('project-workspace').dataset.sidebar).toBe('collapsed');
  });
});

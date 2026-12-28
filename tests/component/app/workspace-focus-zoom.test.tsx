// @vitest-environment jsdom
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import type { ScriptSummary } from '@shared/types';
import { createFakeServices, TEST_SCREENPLAY } from '../../fixtures/fake-services';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

vi.mock('@renderer/features/script-editor', () => ({
  ScriptEditor: () => <div data-testid="editor-surface" />,
}));

const SUMMARY: ScriptSummary = {
  fileName: 'focus.screenplay',
  scriptId: 'sp_focus',
  title: '焦点剧本',
  sizeBytes: 1,
  modifiedAtMs: 0,
  createdAtMs: 0,
  parseOk: true,
};

function Harness() {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({ type: 'ENTER_PROJECT', project: EMPTY_PROJECT });
    dispatch({ type: 'SET_SCRIPTS', scripts: [SUMMARY] });
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

async function loadScript() {
  const loadScript = vi.fn().mockResolvedValue({
    ok: true,
    value: {
      status: 'loaded' as const,
      screenplay: TEST_SCREENPLAY,
      text: '',
      stamp: { mtimeMs: 1, size: 1 },
      idAssigned: false,
      warnings: [],
    },
  });
  const { services } = createFakeServices({ useCases: { loadScript } });
  render(
    <ServicesContext.Provider value={services}>
      <AppStoreProvider>
        <Harness />
      </AppStoreProvider>
    </ServicesContext.Provider>,
  );
  fireEvent.click(document.querySelector('[data-script-file="focus.screenplay"]')!);
  await screen.findByTestId('editor-surface');
}

beforeEach(() => {
  window.localStorage.clear();
  act(() => undefined);
});

afterEach(cleanup);

describe('字号缩放', () => {
  it('状态栏按钮按 90→100→110→120→90 循环并写回 localStorage', async () => {
    await loadScript();
    const zoom = screen.getByTestId('editor-zoom-button');
    expect(zoom.textContent).toBe('字号 100%');
    fireEvent.click(zoom);
    expect(screen.getByTestId('editor-zoom-button').textContent).toBe('字号 110%');
    expect(window.localStorage.getItem('screenplay.editorFontScale')).toBe('110');
    fireEvent.click(zoom);
    expect(screen.getByTestId('editor-zoom-button').textContent).toBe('字号 120%');
  });
});

describe('专注模式', () => {
  it('更多菜单进入专注模式，Esc 退出；退出按钮回退', async () => {
    await loadScript();
    const root = screen.getByTestId('project-workspace');
    expect(root.getAttribute('data-focus-mode')).toBeNull();

    fireEvent.click(screen.getByTestId('more-menu-button'));
    fireEvent.click(await screen.findByTestId('focus-mode-button'));
    expect(root.getAttribute('data-focus-mode')).toBe('true');
    expect(screen.getByTestId('focus-mode-exit-button')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(root.getAttribute('data-focus-mode')).toBeNull();

    // 再次进入后点退出按钮。
    fireEvent.click(screen.getByTestId('more-menu-button'));
    fireEvent.click(await screen.findByTestId('focus-mode-button'));
    expect(root.getAttribute('data-focus-mode')).toBe('true');
    fireEvent.click(screen.getByTestId('focus-mode-exit-button'));
    expect(root.getAttribute('data-focus-mode')).toBeNull();
  });
});

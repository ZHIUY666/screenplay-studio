// @vitest-environment jsdom
import { useEffect } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import type { ScriptSummary } from '@shared/types';
import { createFakeServices, TEST_SCREENPLAY } from '../../fixtures/fake-services';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

vi.mock('@renderer/features/script-editor', () => ({
  ScriptEditor: () => <div data-testid="editor-surface" />,
}));

const SUMMARY_A: ScriptSummary = {
  fileName: 'a.screenplay',
  scriptId: 'sp_a',
  title: 'A',
  sizeBytes: 1,
  modifiedAtMs: 0,
  createdAtMs: 0,
  parseOk: true,
};

function makeLoaded() {
  return {
    status: 'loaded' as const,
    screenplay: TEST_SCREENPLAY,
    text: '',
    stamp: { mtimeMs: 1, size: 1 },
    idAssigned: false,
    warnings: [],
  };
}

function Harness() {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({ type: 'ENTER_PROJECT', project: EMPTY_PROJECT });
    dispatch({ type: 'SET_SCRIPTS', scripts: [SUMMARY_A] });
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

async function loadScript() {
  const loadScript = vi.fn().mockResolvedValue({ ok: true, value: makeLoaded() });
  const saveScript = vi.fn().mockResolvedValue({
    ok: true,
    value: {
      fileName: 'a.screenplay',
      stamp: { mtimeMs: 2, size: 2 },
      backupFileName: null,
      savedAtMs: 0,
    },
  });
  const { services } = createFakeServices({ useCases: { loadScript, saveScript } });
  render(
    <ServicesContext.Provider value={services}>
      <AppStoreProvider>
        <Harness />
      </AppStoreProvider>
    </ServicesContext.Provider>,
  );
  fireEvent.click(document.querySelector('[data-script-file="a.screenplay"]')!);
  await screen.findByTestId('editor-surface');
  return { saveScript };
}

beforeEach(() => {
  act(() => undefined);
});

describe('工作区场景导航开关', () => {
  it('顶栏按钮开合面板，aria-pressed 随状态切换', async () => {
    await loadScript();
    const toggle = screen.getByTestId('scene-nav-toggle-button');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('scene-nav-panel')).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByTestId('scene-nav-panel')).toBeTruthy();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle);
    expect(screen.queryByTestId('scene-nav-panel')).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  });

  it('更多菜单项打开面板，面板关闭按钮收起', async () => {
    await loadScript();
    fireEvent.click(screen.getByTestId('more-menu-button'));
    fireEvent.click(await screen.findByTestId('scene-nav-menu-item'));
    expect(screen.getByTestId('scene-nav-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('scene-nav-close-button'));
    expect(screen.queryByTestId('scene-nav-panel')).toBeNull();
  });

  it('空剧本在面板内显示空态文案', async () => {
    await loadScript();
    fireEvent.click(screen.getByTestId('scene-nav-toggle-button'));
    expect(screen.getByTestId('scene-nav-empty').textContent).toBe('打开剧本后显示场景');
  });
});

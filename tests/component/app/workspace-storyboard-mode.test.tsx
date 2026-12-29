// @vitest-environment jsdom
import { useEffect } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import type { ScriptSummary } from '@shared/types';
import { createFakeServices } from '../../fixtures/fake-services';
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

function Harness() {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({ type: 'ENTER_PROJECT', project: EMPTY_PROJECT });
    dispatch({ type: 'SET_SCRIPTS', scripts: [SUMMARY_A] });
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

function renderWorkspace() {
  const { services } = createFakeServices();
  render(
    <ServicesContext.Provider value={services}>
      <AppStoreProvider>
        <Harness />
      </AppStoreProvider>
    </ServicesContext.Provider>,
  );
}

async function openScript() {
  fireEvent.click(document.querySelector('[data-script-file="a.screenplay"]')!);
  await screen.findByTestId('editor-surface');
}

describe('工作区：剧本编辑台与分镜创作台 UI 分离', () => {
  it('默认剧本模式：编辑器、状态栏可见，分镜页不挂载', async () => {
    renderWorkspace();
    await openScript();
    expect(screen.getByTestId('editor-surface')).toBeTruthy();
    expect(screen.getByTestId('editor-status-bar')).toBeTruthy();
    expect(screen.queryByTestId('storyboard-page')).toBeNull();
    expect(screen.queryByTestId('mode-script-button')).toBeNull();
    expect(screen.queryByTestId('mode-storyboard-button')).toBeNull();
  });

  it('点「分镜」入口进入独立分镜页：不嵌套剧本壳层，隐藏编辑器与状态栏', async () => {
    renderWorkspace();
    await openScript();

    fireEvent.click(screen.getByTestId('storyboard-entry-button'));
    const page = await screen.findByTestId('storyboard-page');
    expect(screen.getByTestId('storyboard-workbench')).toBeTruthy();
    expect(screen.queryByTestId('editor-surface')).toBeNull();
    expect(screen.queryByTestId('editor-status-bar')).toBeNull();

    // 独立页面：剧本编辑台壳层整体卸载，分镜页不嵌套在其主区 / 顶栏之内。
    expect(screen.queryByTestId('project-workspace')).toBeNull();
    expect(page.closest('.ws-main')).toBeNull();
    expect(page.closest('.ws-topbar')).toBeNull();
  });

  it('分镜页自带顶栏、侧栏、底栏与场次导航', async () => {
    renderWorkspace();
    await openScript();
    fireEvent.click(screen.getByTestId('storyboard-entry-button'));
    await screen.findByTestId('storyboard-page');

    expect(screen.getByTestId('storyboard-back-button')).toBeTruthy();
    expect(screen.getByTestId('sb-save-status')).toBeTruthy();
    expect(screen.getByTestId('sb-shot-count')).toBeTruthy();
    expect(screen.getByTestId('sb-scene-rail')).toBeTruthy();
    expect(screen.getByTestId('script-list-item')).toBeTruthy();
  });

  it('点「返回剧本」回到剧本编辑台，分镜页卸载', async () => {
    renderWorkspace();
    await openScript();

    fireEvent.click(screen.getByTestId('storyboard-entry-button'));
    await screen.findByTestId('storyboard-page');

    fireEvent.click(screen.getByTestId('storyboard-back-button'));
    expect(await screen.findByTestId('editor-surface')).toBeTruthy();
    expect(screen.getByTestId('editor-status-bar')).toBeTruthy();
    expect(screen.queryByTestId('storyboard-page')).toBeNull();
  });
});

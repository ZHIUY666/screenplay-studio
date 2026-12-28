// @vitest-environment jsdom
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Screenplay } from '@core/model/screenplay';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import type { ScriptSummary } from '@shared/types';
import { createFakeServices } from '../../fixtures/fake-services';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

vi.mock('@renderer/features/script-editor', () => ({
  ScriptEditor: () => <div data-testid="editor-surface" />,
}));

const SUMMARY: ScriptSummary = {
  fileName: 'stats.screenplay',
  scriptId: 'sp_stats',
  title: '统计剧本',
  sizeBytes: 1,
  modifiedAtMs: 0,
  createdAtMs: 0,
  parseOk: true,
};

const STATS_SCREENPLAY: Screenplay = {
  schemaVersion: 1,
  id: 'sp_stats',
  meta: { title: '统计剧本' },
  elements: [
    { id: 'h1', kind: 'sceneHeading', text: 'INT. 便利店 - 夜' },
    { id: 'a1', kind: 'action', text: '他走进来，巷口的灯亮着。' },
    { id: 'h2', kind: 'sceneHeading', text: 'INT. 天台 - 夜' },
    { id: 'a2', kind: 'action', text: '风吹过。' },
  ],
};

function Harness() {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({ type: 'ENTER_PROJECT', project: EMPTY_PROJECT });
    dispatch({ type: 'SET_SCRIPTS', scripts: [SUMMARY] });
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

async function loadStatsScript() {
  const loadScript = vi.fn().mockResolvedValue({
    ok: true,
    value: {
      status: 'loaded' as const,
      screenplay: STATS_SCREENPLAY,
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
  fireEvent.click(document.querySelector('[data-script-file="stats.screenplay"]')!);
  await screen.findByTestId('editor-surface');
}

beforeEach(() => {
  window.localStorage.clear();
  act(() => undefined);
});

afterEach(cleanup);

describe('写作统计面板', () => {
  it('状态栏按钮打开面板，展示总字数 / 场景 / 元素 / 今日字数与各场字数', async () => {
    await loadStatsScript();
    fireEvent.click(screen.getByTestId('writing-stats-button'));

    const panel = await screen.findByTestId('writing-stats-panel');
    expect(panel).toBeTruthy();
    expect(screen.getByTestId('writing-stats-scenes').textContent).toBe('2');
    expect(screen.getByTestId('writing-stats-elements').textContent).toBe('4');
    expect(screen.getByTestId('writing-stats-today-words').textContent).toBe('0');
    expect(screen.getAllByTestId('writing-stats-scene-item')).toHaveLength(2);
    expect(screen.queryByTestId('writing-stats-scenes-empty')).toBeNull();
    expect(screen.getByTestId('writing-stats-total-words').textContent).not.toBe('0');
  });

  it('未打开剧本时显示空态文案', async () => {
    const { services } = createFakeServices();
    render(
      <ServicesContext.Provider value={services}>
        <AppStoreProvider>
          <Harness />
        </AppStoreProvider>
      </ServicesContext.Provider>,
    );
    fireEvent.click(screen.getByTestId('writing-stats-button'));
    expect(await screen.findByTestId('writing-stats-empty')).toBeTruthy();
  });

  it('保存合法目标写回 localStorage；非法目标显示错误提示', async () => {
    await loadStatsScript();
    fireEvent.click(screen.getByTestId('writing-stats-button'));
    await screen.findByTestId('writing-stats-panel');

    const input = screen.getByTestId('writing-stats-goal-input');
    fireEvent.change(input, { target: { value: '800' } });
    fireEvent.click(screen.getByTestId('writing-stats-goal-save-button'));
    expect(window.localStorage.getItem('screenplay.dailyWordGoal')).toBe('800');

    fireEvent.change(input, { target: { value: '20' } });
    fireEvent.click(screen.getByTestId('writing-stats-goal-save-button'));
    expect(screen.getByTestId('writing-stats-goal-error').textContent).toBe(
      '目标需为 50–5000 之间的整数',
    );
  });

  it('关闭按钮收起面板', async () => {
    await loadStatsScript();
    fireEvent.click(screen.getByTestId('writing-stats-button'));
    await screen.findByTestId('writing-stats-panel');
    fireEvent.click(screen.getByTestId('writing-stats-close-button'));
    expect(screen.queryByTestId('writing-stats-panel')).toBeNull();
  });
});

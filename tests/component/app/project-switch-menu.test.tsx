// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import type { UseCases } from '@renderer/services/use-cases';
import { ok, type ManagedProjectSummary, type ScriptSummary } from '@shared/types';
import { createFakeServices } from '../../fixtures/fake-services';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

vi.mock('@renderer/features/script-editor', () => ({
  ScriptEditor: () => <div data-testid="editor-surface" />,
}));

const SCRIPTS: ScriptSummary[] = [
  { fileName: 'a.screenplay', scriptId: 'sp_a', title: 'A', sizeBytes: 1, modifiedAtMs: 0, createdAtMs: 0, parseOk: true },
];

function summary(dir: string, name: string, status: ManagedProjectSummary['status']): ManagedProjectSummary {
  return {
    dir,
    projectId: `prj_${dir.replace(/\W/g, '')}`,
    name,
    status,
    scriptCount: 0,
    modifiedAtMs: 0,
    createdAtMs: 0,
    lastOpenedAtMs: 0,
    scripts: [],
  };
}

const SUMMARIES: ManagedProjectSummary[] = [
  summary('/tmp/projects/test', '当前项目', 'ok'),
  summary('/tmp/projects/other', '另一项目', 'ok'),
  summary('/tmp/projects/missing', '已删除项目', 'missing'),
];

function Harness({ onExit }: { onExit: () => void }) {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({ type: 'ENTER_PROJECT', project: EMPTY_PROJECT });
    dispatch({ type: 'SET_SCRIPTS', scripts: SCRIPTS });
  }, [dispatch]);
  return <WorkspacePage onExit={onExit} onOpenOtherProject={() => undefined} />;
}

function renderHarness(useCases: Partial<UseCases>, onExit: () => void = () => undefined) {
  const { services } = createFakeServices({ useCases });
  return render(
    <ServicesContext.Provider value={services}>
      <AppStoreProvider>
        <Harness onExit={onExit} />
      </AppStoreProvider>
    </ServicesContext.Provider>,
  );
}

describe('项目切换菜单', () => {
  it('打开菜单时刷新项目列表，可用项带 data-project-dir，不可用项禁用', async () => {
    const listProjects = vi.fn().mockResolvedValue(ok(SUMMARIES));
    renderHarness({ listProjects });

    fireEvent.click(screen.getByTestId('project-switch-button'));
    await screen.findByTestId('project-switch-menu');
    expect(listProjects).toHaveBeenCalledTimes(1);

    const items = screen.getAllByTestId('project-switch-item');
    expect(items).toHaveLength(3);
    expect(items[0]!.dataset.projectDir).toBe('/tmp/projects/test');
    expect(items[1]!.dataset.projectDir).toBe('/tmp/projects/other');
    expect(items[2]!.dataset.projectDir).toBe('/tmp/projects/missing');
    expect(items[2]!.getAttribute('aria-disabled')).toBe('true');
  });

  it('点击可用项目调用 openProject 并切换项目', async () => {
    const openProject = vi.fn().mockResolvedValue(ok({ ...EMPTY_PROJECT, dir: '/tmp/projects/other' }));
    renderHarness({ listProjects: vi.fn().mockResolvedValue(ok(SUMMARIES)), openProject });

    fireEvent.click(screen.getByTestId('project-switch-button'));
    const items = await screen.findAllByTestId('project-switch-item');
    fireEvent.click(items[1]!);

    await vi.waitFor(() =>
      expect(openProject).toHaveBeenCalledWith({ dir: '/tmp/projects/other' }),
    );
    await vi.waitFor(() => expect(screen.queryByTestId('project-switch-menu')).toBeNull());
  });

  it('点击「新建项目…」返回项目首页', async () => {
    const onExit = vi.fn();
    renderHarness({ listProjects: vi.fn().mockResolvedValue(ok(SUMMARIES)) }, onExit);

    fireEvent.click(screen.getByTestId('project-switch-button'));
    fireEvent.click(await screen.findByTestId('project-switch-create'));
    await vi.waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  });
});

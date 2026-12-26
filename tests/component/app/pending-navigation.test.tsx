// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { useEffect } from 'react';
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

const SCRIPTS: ScriptSummary[] = [
  { fileName: 'a.screenplay', scriptId: 'sp_a', title: 'A', sizeBytes: 1, modifiedAtMs: 0, createdAtMs: 0, parseOk: true },
  { fileName: 'b.screenplay', scriptId: 'sp_b', title: 'B', sizeBytes: 1, modifiedAtMs: 0, createdAtMs: 0, parseOk: true },
];

function Probe() {
  const { state } = useAppStore();
  return (
    <div
      data-testid="pending-probe"
      data-script={state.pendingScriptFileName ?? ''}
      data-dialog={state.pendingDialog ?? ''}
    />
  );
}

function Harness({
  initialScriptFileName,
  initialDialog,
}: {
  initialScriptFileName?: string | null;
  initialDialog?: 'new-script' | null;
}) {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({
      type: 'ENTER_PROJECT',
      project: EMPTY_PROJECT,
      initialScriptFileName: initialScriptFileName ?? null,
      initialDialog: initialDialog ?? null,
    });
    dispatch({ type: 'SET_SCRIPTS', scripts: SCRIPTS });
  }, [dispatch, initialScriptFileName, initialDialog]);
  return (
    <>
      <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />
      <Probe />
    </>
  );
}

function renderHarness(props: { initialScriptFileName?: string | null; initialDialog?: 'new-script' | null }) {
  const { services } = createFakeServices();
  return render(
    <ServicesContext.Provider value={services}>
      <AppStoreProvider>
        <Harness {...props} />
      </AppStoreProvider>
    </ServicesContext.Provider>,
  );
}

describe('待处理导航', () => {
  it('进入项目后自动打开匹配的剧本，并清空待处理文件名', async () => {
    const loadScript = vi.fn().mockResolvedValue({
      ok: true,
      value: {
        status: 'loaded',
        screenplay: { id: 'sp_a', meta: { title: 'A' }, elements: [], schemaVersion: 1 },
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
          <Harness initialScriptFileName="a.screenplay" />
        </AppStoreProvider>
      </ServicesContext.Provider>,
    );

    await screen.findByTestId('editor-surface');
    expect(loadScript).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'a.screenplay' }));

    await vi.waitFor(() => {
      const probe = screen.getByTestId('pending-probe');
      expect(probe.dataset.script).toBe('');
      expect(probe.dataset.dialog).toBe('');
    });
  });

  it('pendingDialog 为 new-script 时自动打开新建剧本对话框，随后清空', async () => {
    renderHarness({ initialDialog: 'new-script' });

    await screen.findByTestId('new-script-dialog');
    await vi.waitFor(() => {
      const probe = screen.getByTestId('pending-probe');
      expect(probe.dataset.dialog).toBe('');
    });
  });
});

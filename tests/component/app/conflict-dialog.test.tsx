// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ConflictDialog } from '@renderer/features/project/conflict-dialog';
import { ServicesContext } from '@renderer/services/services-context';
import type { Services } from '@renderer/services/services';
import { AppStoreProvider, useAppStore, type ActiveDocument } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import { createFakeServices, TEST_SCREENPLAY } from '../../fixtures/fake-services';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

vi.mock('@renderer/features/script-editor', () => ({
  ScriptEditor: () => <div data-testid="editor-surface" />,
}));

describe('ConflictDialog（独立）', () => {
  it('三个选项按钮文案与回调', () => {
    const onReload = vi.fn();
    const onOverwrite = vi.fn();
    const onSaveCopy = vi.fn();
    render(
      <ConflictDialog
        suggestedCopyName="a-副本.screenplay"
        onReload={onReload}
        onOverwrite={onOverwrite}
        onSaveCopy={onSaveCopy}
        onClose={() => undefined}
      />,
    );

    expect(screen.getByTestId('reload-script-button').textContent).toBe('重新加载磁盘版本');
    expect(screen.getByTestId('overwrite-script-button').textContent).toBe('用当前版本覆盖');
    expect(screen.getByTestId('save-copy-button').textContent).toBe('另存副本');

    fireEvent.click(screen.getByTestId('reload-script-button'));
    expect(onReload).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('overwrite-script-button'));
    expect(onOverwrite).toHaveBeenCalledTimes(1);
  });

  it('另存副本：输入新文件名后调用 onSaveCopy', () => {
    const onSaveCopy = vi.fn();
    render(
      <ConflictDialog
        suggestedCopyName="a-副本.screenplay"
        onReload={() => undefined}
        onOverwrite={() => undefined}
        onSaveCopy={onSaveCopy}
        onClose={() => undefined}
      />,
    );
    fireEvent.click(screen.getByTestId('save-copy-button'));
    fireEvent.change(screen.getByTestId('save-copy-input'), { target: { value: '副本.screenplay' } });
    fireEvent.click(screen.getByTestId('save-copy-confirm'));
    expect(onSaveCopy).toHaveBeenCalledWith('副本.screenplay');
  });
});

const ACTIVE: ActiveDocument = {
  fileName: 'a.screenplay',
  scriptId: 'sp_test',
  title: 'A',
  stamp: { mtimeMs: 0, size: 1 },
  documentKey: 'a#1',
  initialScreenplay: TEST_SCREENPLAY,
  repair: null,
};

function Harness() {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({ type: 'ENTER_PROJECT', project: EMPTY_PROJECT });
    dispatch({ type: 'SET_ACTIVE', active: ACTIVE });
    dispatch({ type: 'SET_SAVE_STATUS', status: 'conflict', error: null });
    dispatch({ type: 'SET_DIALOG', dialog: 'conflict' });
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

describe('ConflictDialog（工作区接线）', () => {
  it('覆盖：useCases.saveScript 以 allowOverwrite: true 调用', async () => {
    const saveScript = vi.fn().mockResolvedValue({
      ok: true,
      value: { fileName: 'a.screenplay', stamp: { mtimeMs: 2, size: 3 }, backupFileName: null, savedAtMs: 0 },
    });
    const { services } = createFakeServices({ useCases: { saveScript } });

    render(
      <ServicesContext.Provider value={services}>
        <AppStoreProvider>
          <Harness />
        </AppStoreProvider>
      </ServicesContext.Provider>,
    );

    await screen.findByTestId('conflict-dialog');
    fireEvent.click(screen.getByTestId('overwrite-script-button'));
    await vi.waitFor(() => expect(saveScript).toHaveBeenCalledTimes(1));
    expect(saveScript).toHaveBeenCalledWith(expect.objectContaining({ allowOverwrite: true, fileName: 'a.screenplay' }));
  });

  it('另存副本：把当前剧本序列化全文写入新文件', async () => {
    const createScript = vi.fn().mockResolvedValue({
      ok: true,
      value: { fileName: '副本.screenplay', scriptId: 'sp_test', title: 'A', sizeBytes: 1, modifiedAtMs: 0, createdAtMs: 0, parseOk: true },
    });
    const base = createFakeServices();
    const services: Services = { ...base.services, projects: { ...base.services.projects, createScript } };

    render(
      <ServicesContext.Provider value={services}>
        <AppStoreProvider>
          <Harness />
        </AppStoreProvider>
      </ServicesContext.Provider>,
    );

    await screen.findByTestId('conflict-dialog');
    fireEvent.click(screen.getByTestId('save-copy-button'));
    fireEvent.change(screen.getByTestId('save-copy-input'), { target: { value: '副本.screenplay' } });
    fireEvent.click(screen.getByTestId('save-copy-confirm'));
    await vi.waitFor(() => expect(createScript).toHaveBeenCalledTimes(1));
    expect(createScript).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: '副本.screenplay', text: expect.stringContaining('%title 测试剧本') }),
    );
  });

  it('另存副本失败：显示错误提示，不进入新剧本', async () => {
    const createScript = vi.fn().mockResolvedValue({
      ok: false,
      error: { code: 'FS_ALREADY_EXISTS', message: '副本已存在', traceId: 'tr_x', retryable: false },
    });
    const base = createFakeServices();
    const services: Services = { ...base.services, projects: { ...base.services.projects, createScript } };

    render(
      <ServicesContext.Provider value={services}>
        <AppStoreProvider>
          <Harness />
        </AppStoreProvider>
      </ServicesContext.Provider>,
    );

    await screen.findByTestId('conflict-dialog');
    fireEvent.click(screen.getByTestId('save-copy-button'));
    fireEvent.change(screen.getByTestId('save-copy-input'), { target: { value: '副本.screenplay' } });
    fireEvent.click(screen.getByTestId('save-copy-confirm'));
    await vi.waitFor(() => expect(createScript).toHaveBeenCalledTimes(1));
    await screen.findByText('副本已存在');
  });
});

// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok, type BackupInfo, type ScriptSummary } from '@shared/types';
import type { AppError } from '@shared/errors';
import type { IpcResponse } from '@shared/ipc';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import type { UseCases } from '@renderer/services/use-cases';
import { createFakeServices, TEST_SCREENPLAY } from '../../fixtures/fake-services';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

vi.mock('@renderer/features/script-editor', () => ({
  ScriptEditor: () => <div data-testid="editor-surface" />,
}));

const SUMMARY: ScriptSummary = {
  fileName: 'night-shift.screenplay',
  scriptId: 'sp_a',
  title: '夜班',
  sizeBytes: 1,
  modifiedAtMs: 0,
  createdAtMs: 0,
  parseOk: true,
};

const MANUAL_VERSION: BackupInfo = {
  fileName: 'v-1700000000001.screenplay',
  savedAtMs: 1700000000001,
  sizeBytes: 128,
  kind: 'manual',
  label: '第二稿',
};

const NEW_VERSION: BackupInfo = {
  fileName: 'v-1700000000002.screenplay',
  savedAtMs: 1700000000002,
  sizeBytes: 88,
  kind: 'manual',
  label: '第二稿',
};

const WAIT = { timeout: 5_000 } as const;

const ERROR: AppError = {
  code: 'FS_WRITE_FAILED',
  message: '写入失败',
  traceId: 'tr_test',
  retryable: true,
};

function listResponse(versions: readonly BackupInfo[]): IpcResponse<readonly BackupInfo[]> {
  return { ok: true, value: versions, traceId: 'tr_test' };
}

function Harness() {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({ type: 'ENTER_PROJECT', project: EMPTY_PROJECT });
    dispatch({ type: 'SET_SCRIPTS', scripts: [SUMMARY] });
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

function renderWorkspace(useCases: Partial<UseCases> = {}, versions: readonly BackupInfo[] = []) {
  const { services, calls } = createFakeServices({
    useCases,
    bridgeOverrides: { scriptBackups: () => listResponse(versions) },
  });
  render(
    <ServicesContext.Provider value={services}>
      <AppStoreProvider>
        <Harness />
      </AppStoreProvider>
    </ServicesContext.Provider>,
  );
  return calls;
}

async function openScript() {
  await screen.findByTestId('script-list-item', undefined, WAIT);
  fireEvent.click(screen.getByTestId('script-list-item'));
  await screen.findByTestId('editor-surface', undefined, WAIT);
}

async function openVersionsDialog() {
  fireEvent.click(screen.getByTestId('versions-button'));
  await screen.findByTestId('versions-dialog', undefined, WAIT);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('工作区版本管理入口', () => {
  it('无活动剧本时版本管理按钮禁用，打开剧本后启用', async () => {
    renderWorkspace();
    expect((screen.getByTestId('versions-button') as HTMLButtonElement).disabled).toBe(true);
    await openScript();
    expect((screen.getByTestId('versions-button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('点击顶栏按钮打开版本对话框并拉取版本列表', async () => {
    const calls = renderWorkspace({}, [MANUAL_VERSION]);
    await openScript();
    await openVersionsDialog();
    expect(calls['script.backups']).toHaveLength(1);
    expect(screen.getByTestId('version-item')).toBeTruthy();
  });
});

describe('工作区保存版本', () => {
  it('成功：调用 createScriptVersion 并提示已保存版本', async () => {
    const createScriptVersion = vi.fn().mockResolvedValue(ok(NEW_VERSION));
    renderWorkspace({ createScriptVersion }, [MANUAL_VERSION]);
    await openScript();
    await openVersionsDialog();

    fireEvent.change(screen.getByTestId('version-label-input'), { target: { value: '第二稿' } });
    fireEvent.click(screen.getByTestId('version-create-button'));

    await vi.waitFor(() => expect(createScriptVersion).toHaveBeenCalledTimes(1), WAIT);
    const arg = createScriptVersion.mock.calls[0]![0];
    expect(arg.dir).toBe(EMPTY_PROJECT.dir);
    expect(arg.scriptId).toBe(TEST_SCREENPLAY.id);
    expect(arg.fileName).toBe(SUMMARY.fileName);
    expect(arg.label).toBe('第二稿');

    await screen.findByText('已保存版本', undefined, WAIT);
  });

  it('空标签保存时 label 为 null', async () => {
    const createScriptVersion = vi.fn().mockResolvedValue(ok(NEW_VERSION));
    renderWorkspace({ createScriptVersion }, [MANUAL_VERSION]);
    await openScript();
    await openVersionsDialog();

    fireEvent.click(screen.getByTestId('version-create-button'));
    await vi.waitFor(() => expect(createScriptVersion).toHaveBeenCalledTimes(1), WAIT);
    expect(createScriptVersion.mock.calls[0]![0].label).toBeNull();
  });

  it('失败：对话框保留并显示操作错误横幅', async () => {
    const createScriptVersion = vi.fn().mockResolvedValue(err(ERROR));
    renderWorkspace({ createScriptVersion }, [MANUAL_VERSION]);
    await openScript();
    await openVersionsDialog();

    fireEvent.click(screen.getByTestId('version-create-button'));
    await screen.findByTestId('versions-action-error', undefined, WAIT);
    expect(screen.getByTestId('versions-dialog')).toBeTruthy();
  });
});

describe('工作区恢复版本', () => {
  it('确认切换后关闭对话框并提示已切换到该版本', async () => {
    const recoverBackup = vi.fn().mockResolvedValue(
      ok({
        screenplay: TEST_SCREENPLAY,
        text: '',
        backupFileName: MANUAL_VERSION.fileName,
        warnings: [],
      }),
    );
    renderWorkspace({ recoverBackup }, [MANUAL_VERSION]);
    await openScript();
    await openVersionsDialog();

    fireEvent.click(screen.getByTestId('version-restore-button'));
    fireEvent.click(screen.getByTestId('version-restore-confirm'));

    await vi.waitFor(() => expect(screen.queryByTestId('versions-dialog')).toBeNull(), WAIT);
    await screen.findByText('已切换到该版本，将自动保存', undefined, WAIT);
  });
});

describe('工作区删除版本', () => {
  it('确认删除后调用 deleteScriptVersion 并提示已删除版本', async () => {
    const deleteScriptVersion = vi.fn().mockResolvedValue(ok(null));
    renderWorkspace({ deleteScriptVersion }, [MANUAL_VERSION]);
    await openScript();
    await openVersionsDialog();

    fireEvent.click(screen.getByTestId('version-delete-button'));
    fireEvent.click(screen.getByTestId('version-delete-confirm'));

    await vi.waitFor(() => expect(deleteScriptVersion).toHaveBeenCalledTimes(1), WAIT);
    expect(deleteScriptVersion.mock.calls[0]![0].versionFileName).toBe(MANUAL_VERSION.fileName);
    await screen.findByText('已删除版本', undefined, WAIT);
  });
});

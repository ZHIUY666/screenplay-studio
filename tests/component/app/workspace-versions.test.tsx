// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeScreenplay } from '@core/screenplay-format';
import { err, ok, type BackupInfo, type ScriptSummary } from '@shared/types';
import type { AppError } from '@shared/errors';
import type { IpcResponse } from '@shared/ipc';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import type { UseCases } from '@renderer/services/use-cases';
import { createFakeServices, TEST_SCREENPLAY } from '../../fixtures/fake-services';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

let capturedOnChange: ((screenplay: typeof TEST_SCREENPLAY) => void) | null = null;

vi.mock('@renderer/features/script-editor', () => ({
  // 同步记录 onChange：异步 openScript 驱动的挂载在 DOM 可见时 passive effect 可能尚未执行。
  ScriptEditor: (props: {
    readonly screenplay: typeof TEST_SCREENPLAY;
    readonly onChange?: (s: typeof TEST_SCREENPLAY) => void;
  }) => {
    capturedOnChange = props.onChange ?? null;
    return <div data-testid="editor-surface" />;
  },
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

const AUTO_VERSION: BackupInfo = {
  fileName: 'autosave.screenplay',
  savedAtMs: 1700000000005,
  sizeBytes: 64,
  kind: 'auto',
  label: null,
};

const WAIT = { timeout: 5_000 } as const;
/** 超过默认 autosaveMs（1200ms）后仍无保存动作的观察窗口。 */
const IDLE_WAIT_MS = 1_500;

const ERROR: AppError = {
  code: 'FS_WRITE_FAILED',
  message: '写入失败',
  traceId: 'tr_test',
  retryable: true,
};

function listResponse(versions: readonly BackupInfo[]): IpcResponse<readonly BackupInfo[]> {
  return { ok: true, value: versions, traceId: 'tr_test' };
}

/** 当前文档内容经规范序列化后的文本（用于构造「内容相同」的恢复目标）。 */
const CURRENT_TEXT = serializeScreenplay(TEST_SCREENPLAY);

function Harness() {
  const { dispatch } = useAppStore();
  useEffect(() => {
    dispatch({ type: 'ENTER_PROJECT', project: EMPTY_PROJECT });
    dispatch({ type: 'SET_SCRIPTS', scripts: [SUMMARY] });
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

function renderWorkspace(
  useCases: Partial<UseCases> = {},
  versions: readonly BackupInfo[] | (() => readonly BackupInfo[]) = [],
) {
  const { services, calls } = createFakeServices({
    useCases,
    bridgeOverrides: {
      scriptBackups: () => listResponse(typeof versions === 'function' ? versions() : versions),
    },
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

async function sleep(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  capturedOnChange = null;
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

describe('工作区切换版本', () => {
  it('内容不同：确认切换后关闭对话框、提示「已切换到该版本，将自动保存」，并触发一次保存', async () => {
    const saveScript = vi.fn().mockResolvedValue(
      ok({
        fileName: SUMMARY.fileName,
        stamp: { mtimeMs: 9, size: 9 },
        backupFileName: 'autosave.screenplay',
        savedAtMs: 9,
      }),
    );
    const recoverBackup = vi.fn().mockResolvedValue(
      ok({
        screenplay: TEST_SCREENPLAY,
        text: `${CURRENT_TEXT}\n\n（旧版本额外的一句）`,
        backupFileName: MANUAL_VERSION.fileName,
        warnings: [],
      }),
    );
    renderWorkspace({ recoverBackup, saveScript }, [MANUAL_VERSION]);
    await openScript();
    await openVersionsDialog();

    fireEvent.click(screen.getByTestId('version-restore-button'));
    fireEvent.click(screen.getByTestId('version-restore-confirm'));

    await vi.waitFor(() => expect(screen.queryByTestId('versions-dialog')).toBeNull(), WAIT);
    await screen.findByText('已切换到该版本，将自动保存', undefined, WAIT);
    await vi.waitFor(() => expect(saveScript).toHaveBeenCalledTimes(1), WAIT);
  });

  it('内容与当前文档相同：确认切换后提示「已切换到该版本」，不标脏、不触发自动保存', async () => {
    const saveScript = vi.fn();
    const recoverBackup = vi.fn().mockResolvedValue(
      ok({
        screenplay: TEST_SCREENPLAY,
        text: CURRENT_TEXT,
        backupFileName: MANUAL_VERSION.fileName,
        warnings: [],
      }),
    );
    renderWorkspace({ recoverBackup, saveScript }, [MANUAL_VERSION]);
    await openScript();
    await openVersionsDialog();

    fireEvent.click(screen.getByTestId('version-restore-button'));
    fireEvent.click(screen.getByTestId('version-restore-confirm'));

    await vi.waitFor(() => expect(screen.queryByTestId('versions-dialog')).toBeNull(), WAIT);
    await screen.findByText('已切换到该版本', undefined, WAIT);
    await sleep(IDLE_WAIT_MS);
    expect(saveScript).not.toHaveBeenCalled();
    expect(screen.getByTestId('save-status').getAttribute('data-status')).toBe('saved');
  });
});

describe('工作区删除版本', () => {
  it('确认删除手动版本后调用 deleteScriptVersion 并提示已删除版本', async () => {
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

  it('自动版本可删除：调用 deleteScriptVersion(autosave.screenplay)，刷新后进入空态，且不触发自动保存', async () => {
    const deleteScriptVersion = vi.fn().mockResolvedValue(ok(null));
    const saveScript = vi.fn();
    let current: BackupInfo[] = [AUTO_VERSION];
    renderWorkspace(
      {
        deleteScriptVersion,
        saveScript,
        recoverBackup: vi.fn().mockResolvedValue(
          ok({
            screenplay: TEST_SCREENPLAY,
            text: CURRENT_TEXT,
            backupFileName: AUTO_VERSION.fileName,
            warnings: [],
          }),
        ),
      },
      () => current,
    );
    await openScript();
    await openVersionsDialog();
    expect(screen.getByTestId('version-delete-button')).toBeTruthy();

    fireEvent.click(screen.getByTestId('version-delete-button'));
    expect(screen.getByTestId('version-delete-confirm-bar').textContent).toContain(
      '下次编辑保存时会重新生成自动保存',
    );
    current = [];
    fireEvent.click(screen.getByTestId('version-delete-confirm'));

    await vi.waitFor(() => expect(deleteScriptVersion).toHaveBeenCalledTimes(1), WAIT);
    expect(deleteScriptVersion.mock.calls[0]![0].versionFileName).toBe('autosave.screenplay');
    await screen.findByTestId('versions-empty', undefined, WAIT);
    await screen.findByText('已删除版本', undefined, WAIT);
    await sleep(IDLE_WAIT_MS);
    expect(saveScript).not.toHaveBeenCalled();
    expect(screen.getByTestId('save-status').getAttribute('data-status')).toBe('saved');
  });
});

describe('自动保存仅真实修改才触发', () => {
  it('打开旧文件（idAssigned=true）不标脏、不自动保存；真实编辑后才保存', async () => {
    const loadScript = vi.fn().mockResolvedValue(
      ok({
        status: 'loaded',
        screenplay: TEST_SCREENPLAY,
        text: '',
        stamp: { mtimeMs: 1, size: 1 },
        idAssigned: true,
        warnings: [],
      }),
    );
    const saveScript = vi.fn().mockResolvedValue(
      ok({
        fileName: SUMMARY.fileName,
        stamp: { mtimeMs: 2, size: 2 },
        backupFileName: 'autosave.screenplay',
        savedAtMs: 2,
      }),
    );
    renderWorkspace({ loadScript, saveScript });
    await openScript();
    expect(loadScript).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: SUMMARY.fileName }),
    );

    // 等待超过 autosaveMs：补齐内存 id 不应触发任何保存，状态保持 saved。
    await sleep(IDLE_WAIT_MS);
    expect(saveScript).not.toHaveBeenCalled();
    expect(screen.getByTestId('save-status').getAttribute('data-status')).toBe('saved');

    // 真实编辑才标脏并触发自动保存（随保存写回）。
    act(() => {
      capturedOnChange?.(TEST_SCREENPLAY);
    });
    await vi.waitFor(() => expect(saveScript).toHaveBeenCalledTimes(1), WAIT);
  });
});

// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ok, type DraftFilePayload, type ScriptSummary } from '@shared/types';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import { createFakeServices, TEST_SCREENPLAY } from '../../fixtures/fake-services';
import type { UseCases } from '@renderer/services/use-cases';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

vi.mock('@renderer/features/script-editor', () => ({
  ScriptEditor: () => <div data-testid="editor-surface" />,
}));

const DRAFT_PAYLOAD: DraftFilePayload = {
  fileName: '夜班粗稿.txt',
  format: 'txt',
  text: 'INT. 便利店 - 夜\n白炽灯嗡嗡作响。\n店员\n欢迎光临。\n',
  sizeBytes: 64,
  encoding: 'utf-8',
};

const SCREENPLAY_PAYLOAD: DraftFilePayload = {
  fileName: '夜班.screenplay',
  format: 'screenplay',
  text: [
    '%screenplay 1',
    '%title 夜班',
    '',
    '@scene{id=s01} INT. 便利店 - 夜',
    '',
    '@action{id=a01} 白炽灯嗡嗡作响。',
  ].join('\n'),
  sizeBytes: 128,
  encoding: 'utf-8',
};

const BAD_SCREENPLAY_PAYLOAD: DraftFilePayload = {
  ...SCREENPLAY_PAYLOAD,
  fileName: '损坏.screenplay',
  text: '这只是一段普通文字，不是原生剧本。',
};

const NEW_SUMMARY: ScriptSummary = {
  fileName: '夜班.screenplay',
  scriptId: 'sp_fake',
  title: '夜班',
  sizeBytes: 1,
  modifiedAtMs: 0,
  createdAtMs: 0,
  parseOk: true,
};

function loaded() {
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
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

function renderWorkspace(useCases: Partial<UseCases> = {}) {
  const { services } = createFakeServices({ useCases });
  render(
    <ServicesContext.Provider value={services}>
      <AppStoreProvider>
        <Harness />
      </AppStoreProvider>
    </ServicesContext.Provider>,
  );
  return services;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('工作区粗稿导入入口', () => {
  it('侧栏与更多菜单均提供导入入口', () => {
    renderWorkspace();
    expect(screen.getByTestId('import-draft-button')).toBeTruthy();
    fireEvent.click(screen.getByTestId('more-menu-button'));
    expect(screen.getByTestId('import-draft-menu-item')).toBeTruthy();
  });

  it('选择取消：不打开对话框、不提示', async () => {
    const pickDraft = vi.fn().mockResolvedValue(ok(null));
    renderWorkspace({ pickDraft });
    fireEvent.click(screen.getByTestId('import-draft-button'));
    await vi.waitFor(() => expect(pickDraft).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('import-draft-dialog')).toBeNull();
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('选择失败：弹出错误 toast，不打开对话框', async () => {
    const pickDraft = vi.fn().mockResolvedValue({
      ok: false,
      error: {
        code: 'IMPORT_READ_FAILED',
        message: '读取粗稿失败',
        traceId: 'tr_x',
        retryable: true,
      },
    });
    renderWorkspace({ pickDraft });
    fireEvent.click(screen.getByTestId('import-draft-button'));
    await screen.findByText('读取粗稿失败');
    expect(screen.queryByTestId('import-draft-dialog')).toBeNull();
  });

  it('更多菜单点击同样触发选稿', async () => {
    const pickDraft = vi.fn().mockResolvedValue(ok(DRAFT_PAYLOAD));
    renderWorkspace({ pickDraft });
    fireEvent.click(screen.getByTestId('more-menu-button'));
    fireEvent.click(screen.getByTestId('import-draft-menu-item'));
    await screen.findByTestId('import-draft-dialog');
    expect(pickDraft).toHaveBeenCalledTimes(1);
  });

  it('原生剧本解析失败：弹出错误 toast，不打开预览对话框', async () => {
    const pickDraft = vi.fn().mockResolvedValue(ok(BAD_SCREENPLAY_PAYLOAD));
    renderWorkspace({ pickDraft });
    fireEvent.click(screen.getByTestId('import-draft-button'));
    const toast = await screen.findByTestId('toast');
    expect(toast.textContent).toContain('原生剧本解析失败');
    expect(screen.queryByTestId('import-draft-dialog')).toBeNull();
  });
});

describe('工作区粗稿导入流程', () => {
  it('确认导入：调用 importDraft，成功后关闭对话框并打开新剧本', async () => {
    const pickDraft = vi.fn().mockResolvedValue(ok(DRAFT_PAYLOAD));
    const importDraft = vi.fn().mockResolvedValue({
      ok: true,
      value: { summary: NEW_SUMMARY, screenplay: TEST_SCREENPLAY, text: '' },
    });
    const loadScript = vi.fn().mockResolvedValue({ ok: true, value: loaded() });
    renderWorkspace({ pickDraft, importDraft, loadScript });

    fireEvent.click(screen.getByTestId('import-draft-button'));
    await screen.findByTestId('import-draft-dialog');
    const rows = screen.getAllByTestId('import-draft-element-row');
    expect(rows.length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId('import-draft-confirm'));
    await vi.waitFor(() => expect(importDraft).toHaveBeenCalledTimes(1));
    const payload = importDraft.mock.calls[0]![0];
    expect(payload.dir).toBe(EMPTY_PROJECT.dir);
    expect(payload.elements.length).toBeGreaterThan(0);
    expect(payload.title.trim().length).toBeGreaterThan(0);

    await vi.waitFor(() => expect(screen.queryByTestId('import-draft-dialog')).toBeNull());
    await vi.waitFor(() =>
      expect(loadScript).toHaveBeenCalledWith(
        expect.objectContaining({ fileName: NEW_SUMMARY.fileName }),
      ),
    );
    await screen.findByText('已导入剧本');
  });

  it('原生剧本导入：预览展示原生元素与来源标签，确认后调用 importDraft', async () => {
    const pickDraft = vi.fn().mockResolvedValue(ok(SCREENPLAY_PAYLOAD));
    const importDraft = vi.fn().mockResolvedValue({
      ok: true,
      value: { summary: NEW_SUMMARY, screenplay: TEST_SCREENPLAY, text: '' },
    });
    const loadScript = vi.fn().mockResolvedValue({ ok: true, value: loaded() });
    renderWorkspace({ pickDraft, importDraft, loadScript });

    fireEvent.click(screen.getByTestId('import-draft-button'));
    await screen.findByTestId('import-draft-dialog');
    const body = screen.getByTestId('import-draft-dialog').textContent ?? '';
    expect(body).toContain('纸游剧本（.screenplay）');
    const rows = screen.getAllByTestId('import-draft-element-row');
    expect(rows).toHaveLength(2);

    fireEvent.click(screen.getByTestId('import-draft-confirm'));
    await vi.waitFor(() => expect(importDraft).toHaveBeenCalledTimes(1));
    const payload = importDraft.mock.calls[0]![0];
    expect(payload.elements).toEqual([
      { kind: 'sceneHeading', text: 'INT. 便利店 - 夜' },
      { kind: 'action', text: '白炽灯嗡嗡作响。' },
    ]);
  });

  it('导入失败：对话框保留、显示错误、不切换当前剧本', async () => {
    const pickDraft = vi.fn().mockResolvedValue(ok(DRAFT_PAYLOAD));
    const importDraft = vi.fn().mockResolvedValue({
      ok: false,
      error: { code: 'FS_WRITE_FAILED', message: '写入失败', traceId: 'tr_y', retryable: true },
    });
    const loadScript = vi.fn().mockResolvedValue({ ok: true, value: loaded() });
    renderWorkspace({ pickDraft, importDraft, loadScript });

    fireEvent.click(screen.getByTestId('import-draft-button'));
    await screen.findByTestId('import-draft-dialog');
    fireEvent.click(screen.getByTestId('import-draft-confirm'));

    await screen.findByText('写入失败');
    expect(screen.getByTestId('import-draft-dialog')).toBeTruthy();
    expect(loadScript).not.toHaveBeenCalled();
  });

  it('取消导入：不调用 importDraft，对话框关闭', async () => {
    const pickDraft = vi.fn().mockResolvedValue(ok(DRAFT_PAYLOAD));
    const importDraft = vi.fn().mockResolvedValue({
      ok: true,
      value: { summary: NEW_SUMMARY, screenplay: TEST_SCREENPLAY, text: '' },
    });
    renderWorkspace({ pickDraft, importDraft });

    fireEvent.click(screen.getByTestId('import-draft-button'));
    await screen.findByTestId('import-draft-dialog');
    fireEvent.click(screen.getByTestId('import-draft-cancel'));
    await vi.waitFor(() => expect(screen.queryByTestId('import-draft-dialog')).toBeNull());
    expect(importDraft).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServicesContext } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore } from '@renderer/stores/app-store';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import type { ScriptSummary } from '@shared/types';
import { createFakeServices, TEST_SCREENPLAY } from '../../fixtures/fake-services';
import { EMPTY_PROJECT } from '../../fixtures/fake-bridge';

let capturedOnChange: ((screenplay: typeof TEST_SCREENPLAY) => void) | null = null;
let capturedScreenplay: typeof TEST_SCREENPLAY | null = null;

vi.mock('@renderer/features/script-editor', () => ({
  // 在渲染期同步记录 onChange / screenplay：异步 openScript 驱动的挂载在 DOM 可见时 passive effect 可能尚未执行，
  // 若放到 useEffect 里，测试会在 capturedOnChange 仍指向旧实例时标记脏数据（偶发漏保存）。
  ScriptEditor: (props: {
    readonly screenplay: typeof TEST_SCREENPLAY;
    readonly onChange?: (s: typeof TEST_SCREENPLAY) => void;
  }) => {
    capturedOnChange = props.onChange ?? null;
    capturedScreenplay = props.screenplay;
    return <div data-testid="editor-surface" />;
  },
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
const SUMMARY_B: ScriptSummary = {
  fileName: 'b.screenplay',
  scriptId: 'sp_b',
  title: 'B',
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
    dispatch({ type: 'SET_SCRIPTS', scripts: [SUMMARY_A, SUMMARY_B] });
  }, [dispatch]);
  return <WorkspacePage onExit={() => undefined} onOpenOtherProject={() => undefined} />;
}

function item(fileName: string): HTMLElement {
  const el = document.querySelector(`[data-script-file="${fileName}"]`);
  if (el === null) throw new Error(`未找到剧本项 ${fileName}`);
  return el as HTMLElement;
}

beforeEach(() => {
  capturedOnChange = null;
  capturedScreenplay = null;
});

describe('工作区列表切换保护', () => {
  it('当前剧本已保存：点击另一项直接切换且不触发保存', async () => {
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

    fireEvent.click(item('a.screenplay'));
    await screen.findByTestId('editor-surface');
    expect(loadScript).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'a.screenplay' }));

    fireEvent.click(item('b.screenplay'));
    await vi.waitFor(() =>
      expect(loadScript).toHaveBeenCalledWith(
        expect.objectContaining({ fileName: 'b.screenplay' }),
      ),
    );
    expect(saveScript).not.toHaveBeenCalled();
  });

  it('存在文件冲突：先落盘遇 SAVE_CONFLICT，阻止切换并打开冲突对话框', async () => {
    const loadScript = vi.fn().mockResolvedValue({ ok: true, value: makeLoaded() });
    const saveScript = vi.fn().mockResolvedValue({
      ok: false,
      error: {
        code: 'SAVE_CONFLICT',
        message: '文件已被外部修改',
        traceId: 'tr_x',
        retryable: true,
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

    fireEvent.click(item('a.screenplay'));
    await screen.findByTestId('editor-surface');
    // 制造未保存更改，使切换前的 flushNow 真正触发一次保存。
    act(() => {
      capturedOnChange?.(TEST_SCREENPLAY);
    });

    fireEvent.click(item('b.screenplay'));
    await screen.findByTestId('conflict-dialog');
    expect(saveScript).toHaveBeenCalledTimes(1);
    expect(loadScript).toHaveBeenCalledTimes(1);
  });

  it('保存失败：阻止切换并提示错误', async () => {
    const loadScript = vi.fn().mockResolvedValue({ ok: true, value: makeLoaded() });
    const saveScript = vi.fn().mockResolvedValue({
      ok: false,
      error: { code: 'FS_WRITE_FAILED', message: '写入失败', traceId: 'tr_y', retryable: true },
    });
    const { services } = createFakeServices({ useCases: { loadScript, saveScript } });

    render(
      <ServicesContext.Provider value={services}>
        <AppStoreProvider>
          <Harness />
        </AppStoreProvider>
      </ServicesContext.Provider>,
    );

    fireEvent.click(item('a.screenplay'));
    await screen.findByTestId('editor-surface');
    act(() => {
      capturedOnChange?.(TEST_SCREENPLAY);
    });

    fireEvent.click(item('b.screenplay'));
    // 先等待保存 Promise 落定，再确定性等待错误提示出现。
    await vi.waitFor(() => expect(saveScript).toHaveBeenCalledTimes(1));
    await screen.findByText('写入失败');
    expect(loadScript).toHaveBeenCalledTimes(1);
  });
});

describe('重命名后自动保存使用新文件名与新标题', () => {
  it('重命名成功后再编辑：编辑器同步新标题、autosave 保存到新 fileName 且 meta.title 为新标题（不回退旧标题），scriptId 保留', async () => {
    const newTitle = '第1集 前情轮回·天台篇';
    const newFileName = `${newTitle}.screenplay`;
    const renamedScreenplay = {
      ...TEST_SCREENPLAY,
      meta: { title: newTitle, author: '林默' },
    };
    const renamedSummary: ScriptSummary = {
      fileName: newFileName,
      scriptId: 'sp_a',
      title: newTitle,
      sizeBytes: 1,
      modifiedAtMs: 0,
      createdAtMs: 0,
      parseOk: true,
    };
    const loadScript = vi.fn().mockResolvedValue({ ok: true, value: makeLoaded() });
    const saveScript = vi.fn().mockResolvedValue({
      ok: true,
      value: {
        fileName: newFileName,
        stamp: { mtimeMs: 3, size: 3 },
        backupFileName: null,
        savedAtMs: 0,
      },
    });
    const listScripts = vi
      .fn()
      .mockImplementation(async () =>
        renameScript.mock.calls.length > 0
          ? { ok: true, value: [renamedSummary, SUMMARY_B] }
          : { ok: true, value: [SUMMARY_A, SUMMARY_B] },
      );
    const renameScript = vi.fn().mockImplementation(async () => ({
      ok: true,
      value: {
        summary: renamedSummary,
        screenplay: renamedScreenplay,
        text: `%screenplay 1\n%id sp_a\n%title "${newTitle}"\n%author 林默\n`,
        stamp: { mtimeMs: 2, size: 2 },
      },
    }));
    const { services } = createFakeServices({
      useCases: { loadScript, saveScript, renameScript, listScripts },
    });

    render(
      <ServicesContext.Provider value={services}>
        <AppStoreProvider>
          <Harness />
        </AppStoreProvider>
      </ServicesContext.Provider>,
    );

    fireEvent.click(item('a.screenplay'));
    await screen.findByTestId('editor-surface');

    fireEvent.click(screen.getByTestId('more-menu-button'));
    fireEvent.click(await screen.findByTestId('rename-script-button'));
    await screen.findByTestId('rename-script-dialog');
    fireEvent.change(screen.getByTestId('rename-script-input'), { target: { value: newTitle } });
    fireEvent.click(screen.getByTestId('rename-script-confirm'));
    await vi.waitFor(() => expect(renameScript).toHaveBeenCalledTimes(1));
    // 等重命名完成（对话框关闭、activeRef 已切到新文件名）后再检查。
    await vi.waitFor(() => expect(screen.queryByTestId('rename-script-dialog')).toBeNull());

    // 传给编辑器的 screenplay 已同步新标题与 author。
    await vi.waitFor(() => expect(capturedScreenplay?.meta.title).toBe(newTitle));
    expect(capturedScreenplay?.meta.author).toBe('林默');

    // 顶栏面包屑、顶栏状态区、侧边栏列表均显示新标题，不回退旧标题。
    await vi.waitFor(() =>
      expect(document.querySelector('.ws-breadcrumb-current')?.textContent).toBe(newTitle),
    );
    expect(document.querySelector('[data-testid="save-status"]')?.textContent).toContain(newTitle);
    await vi.waitFor(() => expect(item(newFileName).textContent).toContain(newTitle));
    expect(document.querySelector('[data-script-file="a.screenplay"]')).toBeNull();
    expect(screen.getByTestId('project-workspace').textContent).not.toContain('测试剧本');

    // 模拟编辑器重命名后的下一次真实编辑（与 EditorSurface 一样以最新 meta 构造模型）。
    const edited = {
      ...capturedScreenplay!,
      elements: [
        ...capturedScreenplay!.elements,
        { kind: 'action' as const, id: 'a_new', text: '重命名后新增' },
      ],
    };
    act(() => {
      capturedOnChange?.(edited);
    });
    await vi.waitFor(
      () =>
        expect(saveScript).toHaveBeenCalledWith(
          expect.objectContaining({
            fileName: newFileName,
            scriptId: TEST_SCREENPLAY.id,
            screenplay: expect.objectContaining({
              meta: { title: newTitle, author: '林默' },
            }),
          }),
        ),
      { timeout: 3000 },
    );
    // 保存后刷新列表仍为新标题。
    await vi.waitFor(() => expect(item(newFileName).textContent).toContain(newTitle));
    expect(document.querySelector('.ws-breadcrumb-current')?.textContent).toBe(newTitle);
  });
});

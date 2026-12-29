// @vitest-environment jsdom
import { createRef } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Screenplay } from '@core/model/screenplay';
import { serializeStoryboard, type Storyboard, type StoryboardShot } from '@core/storyboard';
import type { AppError } from '@shared/errors';
import type { BackupInfo } from '@shared/types';
import { err, ok, type Result } from '@shared/types';
import { ServicesContext } from '@renderer/services/services-context';
import { StoryboardWorkbench, type StoryboardWorkbenchHandle } from '@renderer/features/storyboard';
import { createFakeServices } from '../../fixtures/fake-services';
import type { UseCases } from '@renderer/services/use-cases';

const SCRIPT_ID = 'sp_test';
const DIR = '/projects/demo';
const WAIT = { timeout: 5_000 } as const;

function makeScreenplay(): Screenplay {
  return {
    schemaVersion: 1,
    id: SCRIPT_ID,
    meta: { title: '测试剧本' },
    elements: [
      { id: 'sc_1', kind: 'sceneHeading', text: '餐厅', number: '1' },
      { id: 'sc_2', kind: 'sceneHeading', text: '街道', number: '2' },
    ],
  };
}

function makeShot(id: string, sceneRef: string | null, shotNo: string, title: string): StoryboardShot {
  return {
    id,
    sceneRef,
    sceneTitle: sceneRef === 'sc_1' ? '餐厅' : '',
    sceneOrdinal: sceneRef === 'sc_1' ? 1 : 0,
    shotNo,
    title,
    shotSize: 'full',
    cameraMove: 'push',
    durationSec: 4,
    description: `画面：${title}`,
    dialogue: `台词：${title}`,
    note: '',
    image: null,
  };
}

function makeStoryboard(shots: readonly StoryboardShot[]): Storyboard {
  return {
    format: 'storyboard',
    version: 1,
    id: 'sb_1',
    scriptId: SCRIPT_ID,
    scriptTitle: '测试剧本',
    title: '测试剧本 分镜',
    updatedAtMs: 0,
    shots,
  };
}

function makeError(code: AppError['code'], message = '操作失败'): AppError {
  return { code, message, traceId: 'tr_123456', retryable: true };
}

const V1_STORYBOARD = makeStoryboard([makeShot('sh_1', 'sc_1', '1', '开场镜头')]);
const V1_TEXT = serializeStoryboard(V1_STORYBOARD);
const V2_STORYBOARD = makeStoryboard([
  makeShot('sh_1', 'sc_1', '1', '开场镜头'),
  makeShot('sh_2', 'sc_1', '2', '第二镜头'),
]);
const V2_TEXT = serializeStoryboard(V2_STORYBOARD);

const AUTO_VERSION: BackupInfo = {
  fileName: 'autosave.storyboard',
  savedAtMs: 1700000000500,
  sizeBytes: Buffer.byteLength(V2_TEXT, 'utf8'),
  kind: 'auto',
  label: null,
};

const MANUAL_VERSION: BackupInfo = {
  fileName: 'sb-v-2026-01-01T00-00-00-000Z.storyboard',
  savedAtMs: 1700000000000,
  sizeBytes: Buffer.byteLength(V1_TEXT, 'utf8'),
  kind: 'manual',
  label: '初稿',
};

interface HarnessOptions {
  readonly loadStoryboard?: () => Promise<Result<unknown, AppError>>;
  readonly saveStoryboard?: () => Promise<Result<unknown, AppError>>;
  readonly exportStoryboard?: () => Promise<Result<unknown, AppError>>;
  readonly listStoryboardVersions?: () => Promise<Result<readonly BackupInfo[], AppError>>;
  readonly readStoryboardVersion?: (input: {
    versionFileName: string;
  }) => Promise<Result<unknown, AppError>>;
  readonly createStoryboardVersion?: (input: {
    label?: string | null;
  }) => Promise<Result<BackupInfo, AppError>>;
  readonly deleteStoryboardVersion?: (input: {
    versionFileName: string;
  }) => Promise<Result<null, AppError>>;
  readonly restoreStoryboardVersion?: (input: {
    versionFileName: string;
  }) => Promise<Result<unknown, AppError>>;
}

function renderHarness(options: HarnessOptions = {}) {
  const onToast = vi.fn();
  const loadStoryboard =
    options.loadStoryboard ??
    (async () =>
      ok({ status: 'loaded', storyboard: V2_STORYBOARD, stamp: { mtimeMs: 1, size: 1 } }) as Result<
        unknown,
        AppError
      >);
  const saveStoryboard =
    options.saveStoryboard ??
    (async () =>
      ok({
        fileName: 'sp_test.storyboard',
        stamp: { mtimeMs: 2, size: 2 },
        backupFileName: null,
        savedAtMs: 0,
      }) as Result<unknown, AppError>);
  const { services } = createFakeServices({
    useCases: {
      loadStoryboard,
      saveStoryboard,
      exportStoryboard:
        options.exportStoryboard ?? (async () => ok({ filePath: '/tmp/out.storyboard' })),
      exportPdf: async () => ok({ filePath: null }),
      listStoryboardVersions:
        options.listStoryboardVersions ?? (async () => ok([AUTO_VERSION, MANUAL_VERSION])),
      readStoryboardVersion:
        options.readStoryboardVersion ??
        (async (input: { versionFileName: string }) =>
          ok({
            fileName: input.versionFileName,
            text: input.versionFileName === MANUAL_VERSION.fileName ? V1_TEXT : V2_TEXT,
            stamp: { mtimeMs: 1, size: 1 },
          })),
      createStoryboardVersion:
        options.createStoryboardVersion ?? (async () => ok(MANUAL_VERSION)),
      deleteStoryboardVersion: options.deleteStoryboardVersion ?? (async () => ok(null)),
      restoreStoryboardVersion:
        options.restoreStoryboardVersion ??
        (async () =>
          ok({
            fileName: 'sp_test.storyboard',
            text: V1_TEXT,
            stamp: { mtimeMs: 9, size: 9 },
          })),
    } as Partial<UseCases>,
  });
  const handleRef = createRef<StoryboardWorkbenchHandle>();
  render(
    <ServicesContext.Provider value={services}>
      <StoryboardWorkbench
        ref={handleRef}
        dir={DIR}
        scriptId={SCRIPT_ID}
        screenplay={makeScreenplay()}
        scriptTitle="测试剧本"
        onToast={onToast}
      />
    </ServicesContext.Provider>,
  );
  return { onToast, handleRef };
}

async function openVersionsViaHandle(handleRef: { current: StoryboardWorkbenchHandle | null }) {
  await act(async () => {
    handleRef.current?.openVersions();
  });
  await screen.findByTestId('sb-versions-dialog', undefined, WAIT);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('分镜导出下拉菜单', () => {
  it('单一入口：打开后展示 5 个菜单项并保留原 testId；点击外部关闭', async () => {
    renderHarness();
    await screen.findByTestId('sb-board', undefined, WAIT);

    expect(screen.getByTestId('sb-export-menu-button')).toBeTruthy();
    expect(screen.queryByTestId('sb-export-button')).toBeNull();
    expect(screen.getByTestId('sb-export-menu-button').getAttribute('aria-haspopup')).toBe('menu');
    expect(screen.getByTestId('sb-export-menu-button').getAttribute('aria-expanded')).toBe(
      'false',
    );

    fireEvent.click(screen.getByTestId('sb-export-menu-button'));
    expect(screen.getByTestId('sb-export-menu')).toBeTruthy();
    expect(screen.getByTestId('sb-export-button').textContent).toContain('.storyboard');
    expect(screen.getByTestId('sb-export-xlsx-button').textContent).toContain('.xlsx');
    expect(screen.getByTestId('sb-export-csv-button').textContent).toBe('CSV');
    expect(screen.getByTestId('sb-export-pdf-button').textContent).toBe('PDF');
    expect(screen.getByTestId('sb-template-button').textContent).toContain('模板');
    expect(screen.getByTestId('sb-export-menu-button').getAttribute('aria-expanded')).toBe(
      'true',
    );

    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('sb-export-menu')).toBeNull();
    expect(screen.getByTestId('sb-export-menu-button').getAttribute('aria-expanded')).toBe(
      'false',
    );
  });

  it('Esc 关闭并把焦点还给触发按钮；键盘方向键 + Enter 触发导出并关闭菜单', async () => {
    const exportStoryboard = vi.fn(async () => ok({ filePath: '/tmp/out.xlsx' }));
    const { onToast } = renderHarness({ exportStoryboard });
    await screen.findByTestId('sb-board', undefined, WAIT);

    fireEvent.click(screen.getByTestId('sb-export-menu-button'));
    const firstItem = screen.getByTestId('sb-export-button');
    expect(document.activeElement).toBe(firstItem);

    fireEvent.keyDown(firstItem, { key: 'Escape' });
    expect(screen.queryByTestId('sb-export-menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('sb-export-menu-button'));

    // 重新打开：ArrowDown 移到第二项（Excel），Enter 触发。
    fireEvent.click(screen.getByTestId('sb-export-menu-button'));
    const firstAgain = screen.getByTestId('sb-export-button');
    fireEvent.keyDown(firstAgain, { key: 'ArrowDown' });
    const excelItem = screen.getByTestId('sb-export-xlsx-button');
    expect(document.activeElement).toBe(excelItem);
    fireEvent.keyDown(excelItem, { key: 'Enter' });

    expect(screen.queryByTestId('sb-export-menu')).toBeNull();
    await waitFor(() => expect(exportStoryboard).toHaveBeenCalledTimes(1));
    expect((exportStoryboard.mock.calls[0] as unknown as [{ format: string }])[0].format).toBe(
      'xlsx',
    );
    expect(onToast).toHaveBeenCalledWith('已导出 Excel', 'info');
    expect(document.activeElement).toBe(screen.getByTestId('sb-export-menu-button'));
  });

  it('导出取消（filePath 为 null）不弹错误提示', async () => {
    const exportStoryboard = vi.fn(async () => ok({ filePath: null }));
    const { onToast } = renderHarness({ exportStoryboard });
    await screen.findByTestId('sb-board', undefined, WAIT);

    fireEvent.click(screen.getByTestId('sb-export-menu-button'));
    fireEvent.click(screen.getByTestId('sb-export-button'));
    await waitFor(() => expect(exportStoryboard).toHaveBeenCalledTimes(1));
    expect(onToast).not.toHaveBeenCalledWith(expect.stringMatching(/失败|错误/), 'error');
  });
});

describe('分镜版本管理对话框', () => {
  it('打开即列出自动 / 手动版本并默认选中首个；只读预览展示标题、统计、场次分组与镜头字段', async () => {
    const { handleRef } = renderHarness();
    await screen.findByTestId('sb-board', undefined, WAIT);
    await openVersionsViaHandle(handleRef);

    const items = screen.getAllByTestId('sb-version-item');
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain('自动保存');
    expect(items[0]!.getAttribute('data-version-kind')).toBe('auto');
    expect(items[1]!.textContent).toContain('初稿');
    expect(items[1]!.getAttribute('data-version-kind')).toBe('manual');
    expect(within(items[0]!).getByTestId('sb-version-item-time').textContent).not.toBe('');
    expect(within(items[0]!).getByTestId('sb-version-item-size').textContent).toContain('B');

    await screen.findByTestId('sb-version-preview-content', undefined, WAIT);
    expect(screen.getByTestId('sb-version-preview-title').textContent).toBe('测试剧本 分镜');
    expect(screen.getByTestId('sb-version-preview-stats').textContent).toContain('2 镜');
    expect(screen.getByTestId('sb-version-preview-stats').textContent).toContain('总时长');
    expect(screen.getAllByTestId('sb-version-preview-group')).toHaveLength(1);
    const rows = screen.getAllByTestId('sb-version-preview-shot');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('开场镜头');
    expect(rows[0]!.textContent).toContain('全景');
    expect(rows[0]!.textContent).toContain('推');
    expect(rows[0]!.textContent).toContain('4s');
    expect(rows[0]!.textContent).toContain('画面：开场镜头');
    expect(rows[0]!.textContent).toContain('台词：开场镜头');
  });

  it('手动版本预览显示保存时内容；空分镜版本展示空提示而非报错', async () => {
    const emptyText = serializeStoryboard(makeStoryboard([]));
    const { handleRef } = renderHarness({
      readStoryboardVersion: async (input) => {
        const target = (input as { versionFileName: string }).versionFileName;
        return ok({
          fileName: target,
          text: target === MANUAL_VERSION.fileName ? emptyText : V2_TEXT,
          stamp: { mtimeMs: 1, size: 1 },
        });
      },
    });
    await screen.findByTestId('sb-board', undefined, WAIT);
    await openVersionsViaHandle(handleRef);

    fireEvent.click(screen.getAllByTestId('sb-version-item')[1]!);
    await screen.findByTestId('sb-version-preview-empty-shots', undefined, WAIT);
    expect(screen.getByTestId('sb-version-preview-title').textContent).toBe('测试剧本 分镜');
    expect(screen.getByTestId('sb-version-preview-stats').textContent).toContain('0 镜');
  });

  it('无版本时列表显示空态', async () => {
    const { handleRef } = renderHarness({
      listStoryboardVersions: async () => ok([]),
    });
    await screen.findByTestId('sb-board', undefined, WAIT);
    await openVersionsViaHandle(handleRef);
    expect(screen.getByTestId('sb-versions-empty')).toBeTruthy();
    expect(screen.getByTestId('sb-version-preview-empty')).toBeTruthy();
  });

  it('保存当前版本：先 flush 再调用 createStoryboardVersion（填说明），成功 toast 并刷新列表', async () => {
    const events: string[] = [];
    const saveStoryboard = vi.fn(async () => {
      events.push('save');
      return ok({
        fileName: 'sp_test.storyboard',
        stamp: { mtimeMs: 2, size: 2 },
        backupFileName: null,
        savedAtMs: 0,
      });
    });
    const listStoryboardVersions = vi
      .fn<() => Promise<Result<readonly BackupInfo[], AppError>>>()
      .mockResolvedValueOnce(ok([AUTO_VERSION, MANUAL_VERSION]))
      .mockResolvedValueOnce(ok([MANUAL_VERSION, AUTO_VERSION]));
    const createStoryboardVersion = vi.fn(async () => {
      events.push('create');
      return ok(MANUAL_VERSION);
    });
    const { handleRef, onToast } = renderHarness({
      saveStoryboard,
      listStoryboardVersions,
      createStoryboardVersion,
    });
    await screen.findByTestId('sb-board', undefined, WAIT);
    await openVersionsViaHandle(handleRef);

    fireEvent.change(screen.getByTestId('sb-version-label-input'), { target: { value: ' 初稿 ' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('sb-version-create-button'));
    });

    await waitFor(() => expect(createStoryboardVersion).toHaveBeenCalledTimes(1));
    expect(events).toEqual(['create']);
    expect(
      (createStoryboardVersion.mock.calls[0] as unknown as [{ label: string | null }])[0].label,
    ).toBe('初稿');
    expect(onToast).toHaveBeenCalledWith('已保存版本', 'info');
    expect(listStoryboardVersions).toHaveBeenCalledTimes(2);
    expect((screen.getByTestId('sb-version-label-input') as HTMLInputElement).value).toBe('');
  });

  it('保存版本不填说明时传 null', async () => {
    const createStoryboardVersion = vi.fn(async () => ok(MANUAL_VERSION));
    const { handleRef } = renderHarness({ createStoryboardVersion });
    await screen.findByTestId('sb-board', undefined, WAIT);
    await openVersionsViaHandle(handleRef);

    await act(async () => {
      fireEvent.click(screen.getByTestId('sb-version-create-button'));
    });
    await waitFor(() => expect(createStoryboardVersion).toHaveBeenCalledTimes(1));
    expect(
      (createStoryboardVersion.mock.calls[0] as unknown as [{ label: string | null }])[0].label,
    ).toBeNull();
  });

  it('空分镜禁用保存当前版本', async () => {
    const { handleRef } = renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'empty', storyboard: makeStoryboard([]), stamp: null }),
    });
    await screen.findByTestId('sb-board', undefined, WAIT);
    await openVersionsViaHandle(handleRef);
    expect(
      (screen.getByTestId('sb-version-create-button') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('损坏态可打开版本对话框，但保存当前版本禁用', async () => {
    const { handleRef } = renderHarness({
      loadStoryboard: async () =>
        ok({
          status: 'parse-error',
          rawText: '{}',
          stamp: { mtimeMs: 1, size: 1 },
          diagnostics: [{ code: 'SB_INVALID_JSON', path: '$', message: 'JSON 解析失败' }],
        }),
    });
    await screen.findByTestId('sb-corrupt-state', undefined, WAIT);
    await openVersionsViaHandle(handleRef);
    expect(
      (screen.getByTestId('sb-version-create-button') as HTMLButtonElement).disabled,
    ).toBe(true);
    // 版本列表与只读预览仍可用。
    await screen.findByTestId('sb-version-preview-content', undefined, WAIT);
    expect(screen.getAllByTestId('sb-version-item')).toHaveLength(2);
  });

  it('切换版本：先内联二次确认（提示无法撤销），确认后先 flush 再 restore，重置撤销 / 选择 / 筛选并关闭', async () => {
    const events: string[] = [];
    const saveStoryboard = vi.fn(async () => {
      events.push('save');
      return ok({
        fileName: 'sp_test.storyboard',
        stamp: { mtimeMs: 2, size: 2 },
        backupFileName: null,
        savedAtMs: 0,
      });
    });
    const restoreStoryboardVersion = vi.fn(async () => {
      events.push('restore');
      return ok({ fileName: 'sp_test.storyboard', text: V1_TEXT, stamp: { mtimeMs: 9, size: 9 } });
    });
    const { handleRef, onToast } = renderHarness({
      saveStoryboard,
      restoreStoryboardVersion,
    });
    await screen.findByTestId('sb-board', undefined, WAIT);

    // 先制造筛选与撤销历史，确认切换后被重置。
    fireEvent.change(screen.getByTestId('sb-search-input'), { target: { value: '开场' } });
    fireEvent.click(screen.getAllByTestId('sb-shot-card')[0]!);
    expect(screen.getByTestId('sb-field-title')).toBeTruthy();
    // 产生未保存改动（自动保存防抖窗口内），用于验证切换前先 flush 再 restore。
    fireEvent.change(screen.getByTestId('sb-field-title'), { target: { value: '未保存改动' } });

    await openVersionsViaHandle(handleRef);
    fireEvent.click(screen.getAllByTestId('sb-version-item')[1]!);
    await screen.findByTestId('sb-version-preview-content', undefined, WAIT);

    fireEvent.click(screen.getByTestId('sb-version-restore-button'));
    const confirmBar = screen.getByTestId('sb-version-restore-confirm-bar');
    expect(confirmBar.textContent).toContain('无法撤销');
    // 取消不触发恢复。
    fireEvent.click(screen.getByTestId('sb-version-restore-cancel'));
    expect(screen.queryByTestId('sb-version-restore-confirm-bar')).toBeNull();
    expect(restoreStoryboardVersion).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('sb-version-restore-button'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('sb-version-restore-confirm'));
    });
    await waitFor(() => expect(restoreStoryboardVersion).toHaveBeenCalledTimes(1));
    expect(events).toEqual(['save', 'restore']);
    expect(saveStoryboard).toHaveBeenCalledTimes(1);
    expect(
      (restoreStoryboardVersion.mock.calls[0] as unknown as [{ versionFileName: string }])[0]
        .versionFileName,
    ).toBe(MANUAL_VERSION.fileName);
    await waitFor(() =>
      expect(screen.queryByTestId('sb-versions-dialog')).toBeNull(),
    );
    expect(onToast).toHaveBeenCalledWith('已切换到该版本', 'info');
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(1);
    expect(screen.getByTestId('sb-shot-title').textContent).toBe('开场镜头');
    // 选择与筛选被重置：编辑面板关闭、搜索框清空。
    expect(screen.queryByTestId('sb-field-title')).toBeNull();
    expect((screen.getByTestId('sb-search-input') as HTMLInputElement).value).toBe('');
    // 撤销 / 重做被重置（不可用）。
    expect((screen.getByTestId('sb-undo-button') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('sb-redo-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('切换前 flush 失败时展示对话框内错误且不调用恢复', async () => {
    const restoreStoryboardVersion = vi.fn();
    const { handleRef } = renderHarness({
      saveStoryboard: async () => err(makeError('FS_WRITE_FAILED', '写入失败')),
      restoreStoryboardVersion,
    });
    await screen.findByTestId('sb-board', undefined, WAIT);
    // 产生未保存改动，使 flush 真正触发写入并失败。
    fireEvent.click(screen.getAllByTestId('sb-shot-card')[0]!);
    fireEvent.change(screen.getByTestId('sb-field-title'), { target: { value: '未保存改动' } });
    await openVersionsViaHandle(handleRef);
    await screen.findByTestId('sb-version-preview-content', undefined, WAIT);

    fireEvent.click(screen.getByTestId('sb-version-restore-button'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('sb-version-restore-confirm'));
    });
    await screen.findByTestId('sb-versions-action-error', undefined, WAIT);
    expect(restoreStoryboardVersion).not.toHaveBeenCalled();
    expect(screen.getByTestId('sb-versions-dialog')).toBeTruthy();
  });

  it('删除版本：二次确认后调用 deleteStoryboardVersion，toast 并选择相邻项', async () => {
    const deleteStoryboardVersion = vi.fn(async () => ok(null));
    const listStoryboardVersions = vi
      .fn<() => Promise<Result<readonly BackupInfo[], AppError>>>()
      .mockResolvedValueOnce(ok([AUTO_VERSION, MANUAL_VERSION]))
      .mockResolvedValueOnce(ok([AUTO_VERSION]));
    const { handleRef, onToast } = renderHarness({
      deleteStoryboardVersion,
      listStoryboardVersions,
    });
    await screen.findByTestId('sb-board', undefined, WAIT);
    await openVersionsViaHandle(handleRef);

    fireEvent.click(screen.getAllByTestId('sb-version-item')[1]!);
    await screen.findByTestId('sb-version-preview-content', undefined, WAIT);
    fireEvent.click(screen.getByTestId('sb-version-delete-button'));
    const bar = screen.getByTestId('sb-version-delete-confirm-bar');
    expect(bar.textContent).toContain('删除后不可恢复');
    fireEvent.click(screen.getByTestId('sb-version-delete-cancel'));
    expect(deleteStoryboardVersion).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('sb-version-delete-button'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('sb-version-delete-confirm'));
    });
    await waitFor(() => expect(deleteStoryboardVersion).toHaveBeenCalledTimes(1));
    expect(
      (deleteStoryboardVersion.mock.calls[0] as unknown as [{ versionFileName: string }])[0]
        .versionFileName,
    ).toBe(MANUAL_VERSION.fileName);
    await waitFor(() => expect(onToast).toHaveBeenCalledWith('已删除版本', 'info'));
    await waitFor(() => expect(screen.getAllByTestId('sb-version-item')).toHaveLength(1));
    // 自动选中相邻的自动版本并加载预览。
    await waitFor(() =>
      expect(screen.getByTestId('sb-version-preview-stats').textContent).toContain('2 镜'),
    );
  });

  it('删除自动版本提示下次保存会重新生成；删空后回到空态', async () => {
    const deleteStoryboardVersion = vi.fn(async () => ok(null));
    const listStoryboardVersions = vi
      .fn<() => Promise<Result<readonly BackupInfo[], AppError>>>()
      .mockResolvedValueOnce(ok([AUTO_VERSION]))
      .mockResolvedValueOnce(ok([]));
    const { handleRef } = renderHarness({ deleteStoryboardVersion, listStoryboardVersions });
    await screen.findByTestId('sb-board', undefined, WAIT);
    await openVersionsViaHandle(handleRef);
    await screen.findByTestId('sb-version-preview-content', undefined, WAIT);

    fireEvent.click(screen.getByTestId('sb-version-delete-button'));
    expect(screen.getByTestId('sb-version-delete-confirm-bar').textContent).toContain(
      '重新生成自动保存',
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('sb-version-delete-confirm'));
    });
    await waitFor(() => expect(screen.getByTestId('sb-versions-empty')).toBeTruthy());
    expect(screen.getByTestId('sb-version-preview-empty')).toBeTruthy();
  });

  it('版本预览读取失败展示错误横幅，不崩溃', async () => {
    const { handleRef } = renderHarness({
      readStoryboardVersion: async () => err(makeError('FS_NOT_FOUND', '文件不存在')),
    });
    await screen.findByTestId('sb-board', undefined, WAIT);
    await openVersionsViaHandle(handleRef);
    await screen.findByTestId('sb-version-preview-error', undefined, WAIT);
    expect(screen.getByTestId('sb-version-preview-error').textContent).toContain('FS_NOT_FOUND');
  });
});
// @vitest-environment jsdom
import { createRef } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Screenplay } from '@core/model/screenplay';
import type { Storyboard, StoryboardShot } from '@core/storyboard';
import type { AppError } from '@shared/errors';
import { err, ok, type Result } from '@shared/types';
import { ServicesContext } from '@renderer/services/services-context';
import { StoryboardWorkbench, type StoryboardWorkbenchHandle } from '@renderer/features/storyboard';
import { createFakeServices } from '../../fixtures/fake-services';
import type { UseCases } from '@renderer/services/use-cases';

const SCRIPT_ID = 'sp_test';
const DIR = '/projects/demo';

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

function makeShot(
  id: string,
  sceneRef: string | null,
  sceneTitle: string,
  sceneOrdinal: number,
  shotNo: string,
  title = '',
): StoryboardShot {
  return {
    id,
    sceneRef,
    sceneTitle,
    sceneOrdinal,
    shotNo,
    title,
    shotSize: 'unspecified',
    cameraMove: 'unspecified',
    durationSec: 3,
    description: '',
    dialogue: '',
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

function makeError(code: AppError['code']): AppError {
  return { code, message: '操作失败', traceId: 'tr_123456', retryable: true };
}

interface HarnessOptions {
  readonly loadStoryboard: () => Promise<Result<unknown, AppError>>;
  readonly saveStoryboard?: () => Promise<Result<unknown, AppError>>;
  readonly pickStoryboardImport?: () => Promise<Result<unknown, AppError>>;
  readonly confirmStoryboardImport?: () => Promise<Result<unknown, AppError>>;
  readonly exportStoryboard?: () => Promise<Result<unknown, AppError>>;
  readonly exportPdf?: () => Promise<Result<unknown, AppError>>;
  readonly readStoryboardAsset?: () => Promise<Result<unknown, AppError>>;
  readonly pickStoryboardImage?: () => Promise<Result<unknown, AppError>>;
  readonly screenplay?: Screenplay;
  readonly onOpenScriptScene?: (sceneId: string) => void;
  readonly clipboardText?: string;
  readonly clipboardFail?: boolean;
  readonly locked?: boolean;
}

function renderHarness(options: HarnessOptions) {
  const onToast = vi.fn();
  const { services } = createFakeServices({
    bridgeOverrides: {
      clipboardReadText: async () =>
        options.clipboardFail
          ? { ok: false, error: makeError('IPC_UNAVAILABLE'), traceId: 'tr_test' }
          : { ok: true, value: { text: options.clipboardText ?? '' }, traceId: 'tr_test' },
    },
    useCases: {
      loadStoryboard: options.loadStoryboard,
      saveStoryboard:
        options.saveStoryboard ??
        (async () =>
          ok({
            fileName: 'sb.storyboard',
            stamp: { mtimeMs: 1, size: 2 },
            backupFileName: null,
            savedAtMs: 0,
          })),
      pickStoryboardImport: options.pickStoryboardImport ?? (async () => ok(null)),
      confirmStoryboardImport:
        options.confirmStoryboardImport ??
        (async () =>
          ok({
            fileName: 'sb.storyboard',
            stamp: { mtimeMs: 1, size: 2 },
            backupFileName: null,
            savedAtMs: 0,
          })),
      exportStoryboard:
        options.exportStoryboard ?? (async () => ok({ filePath: '/tmp/out.storyboard' })),
      exportPdf: options.exportPdf ?? (async () => ok({ filePath: null })),
      readStoryboardAsset:
        options.readStoryboardAsset ?? (async () => ok({ mimeType: 'image/png', base64: '' })),
      pickStoryboardImage: options.pickStoryboardImage ?? (async () => ok(null)),
    } as Partial<UseCases>,
  });
  const handleRef = createRef<StoryboardWorkbenchHandle>();
  render(
    <ServicesContext.Provider value={services}>
      <StoryboardWorkbench
        ref={handleRef}
        dir={DIR}
        scriptId={SCRIPT_ID}
        screenplay={options.screenplay ?? makeScreenplay()}
        scriptTitle="测试剧本"
        onToast={onToast}
        onOpenScriptScene={options.onOpenScriptScene}
        locked={options.locked ?? false}
      />
    </ServicesContext.Provider>,
  );
  return { onToast, handleRef };
}

/** 先打开「导出」下拉菜单再点击对应菜单项（顶栏已收拢为单一入口）。 */
function clickExportItem(itemTestId: string): void {
  fireEvent.click(screen.getByTestId('sb-export-menu-button'));
  fireEvent.click(screen.getByTestId(itemTestId));
}

const loadedStoryboard = makeStoryboard([
  makeShot('sh_1', 'sc_1', '餐厅', 1, '1', '开场镜头'),
  makeShot('sh_2', null, '', 0, '2'),
]);

describe('分镜创作台：加载与展示', () => {
  it('空分镜渲染工具栏、镜头板与统计文案', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'empty', storyboard: makeStoryboard([]), stamp: null }),
    });
    expect(await screen.findByTestId('sb-board')).toBeTruthy();
    expect(screen.getByTestId('sb-shot-count').textContent).toBe('0 镜 · 0 场');
    expect(screen.getByTestId('sb-add-shot-button')).toBeTruthy();
    expect(screen.getByTestId('sb-import-button')).toBeTruthy();
    expect(screen.getByTestId('sb-export-menu-button')).toBeTruthy();
    expect(screen.queryByTestId('sb-export-button')).toBeNull();
  });

  it('已加载分镜渲染镜头行、场次栏与未关联组', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
    });
    expect(await screen.findAllByTestId('sb-shot-card')).toHaveLength(2);
    expect(screen.getByTestId('sb-shot-count').textContent).toBe('2 镜 · 1 场');
    const rails = screen.getAllByTestId('sb-scene-item');
    expect(rails.length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('未关联').length).toBeGreaterThanOrEqual(1);
  });

  it('解析失败进入损坏态，列出诊断并提供重载与重建', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({
          status: 'parse-error',
          rawText: '{}',
          stamp: { mtimeMs: 1, size: 1 },
          diagnostics: [{ code: 'SB_INVALID_JSON', path: '$', message: 'JSON 解析失败' }],
        }),
    });
    expect(await screen.findByTestId('sb-corrupt-state')).toBeTruthy();
    expect(screen.getByTestId('sb-corrupt-diagnostics').textContent).toContain('SB_INVALID_JSON');
    expect(screen.getByTestId('sb-corrupt-reload-button')).toBeTruthy();
    expect(screen.getByTestId('sb-corrupt-reset-button')).toBeTruthy();
  });

  it('加载失败展示错误横幅与重试按钮', async () => {
    renderHarness({
      loadStoryboard: async () => err(makeError('SYSTEM_UNEXPECTED')),
    });
    expect(await screen.findByTestId('sb-load-error')).toBeTruthy();
    expect(screen.getByTestId('sb-load-retry-button')).toBeTruthy();
  });
});

describe('分镜创作台：编辑与批量操作', () => {
  it('点击镜头行打开编辑面板，修改镜名后经 flush 落盘', async () => {
    const saveStoryboard = vi.fn(async () =>
      ok({
        fileName: 'sb.storyboard',
        stamp: { mtimeMs: 2, size: 2 },
        backupFileName: null,
        savedAtMs: 0,
      }),
    );
    const { handleRef } = renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      saveStoryboard,
    });
    await screen.findByTestId('sb-board');

    const cards = await screen.findAllByTestId('sb-shot-card');
    fireEvent.click(cards[0]!);
    const titleField = await screen.findByTestId('sb-field-title');
    fireEvent.change(titleField, { target: { value: '改后的镜名' } });

    await act(async () => {
      await handleRef.current?.flush();
    });
    expect(saveStoryboard).toHaveBeenCalled();
  });

  it('勾选两行镜头后出现批量操作条', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
    });
    await screen.findByTestId('sb-board');
    const checkboxes = screen.getAllByTestId('sb-shot-select-checkbox');
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[1]!);
    expect(await screen.findByTestId('sb-batch-bar')).toBeTruthy();
    expect(screen.getByTestId('sb-batch-count').textContent).toBe('已选 2 镜');
  });

  it('单张勾选也显示批量操作条，并可移动到其他场次', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click(screen.getAllByTestId('sb-shot-select-checkbox')[0]!);
    expect(await screen.findByTestId('sb-batch-bar')).toBeTruthy();
    expect(screen.getByTestId('sb-batch-count').textContent).toBe('已选 1 镜');

    fireEvent.change(screen.getByTestId('sb-batch-move-select'), { target: { value: 'sc_2' } });
    fireEvent.click(screen.getByTestId('sb-batch-move-apply-button'));
    // 镜头从第 1 场迁入第 2 场：场次分组计数变化（餐厅 0 镜，街道 1 镜）。
    await waitFor(() => {
      const groups = screen.getAllByTestId('sb-scene-group');
      expect(groups[0]!.textContent).toContain('0 镜');
      expect(groups[1]!.textContent).toContain('1 镜');
    });
  });

  it('批量删除所选镜头', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
    });
    await screen.findByTestId('sb-board');
    const checkboxes = screen.getAllByTestId('sb-shot-select-checkbox');
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[1]!);
    await screen.findByTestId('sb-batch-bar');
    fireEvent.click(screen.getByTestId('sb-batch-delete-button'));
    await waitFor(() => expect(screen.queryAllByTestId('sb-shot-card')).toHaveLength(0));
  });

  it('组首镜头上移禁用、下移可用；组尾相反', async () => {
    const threeShot = makeStoryboard([
      makeShot('sh_1', 'sc_1', '餐厅', 1, '1', '甲'),
      makeShot('sh_2', 'sc_1', '餐厅', 1, '2', '乙'),
    ]);
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: threeShot, stamp: { mtimeMs: 1, size: 1 } }),
    });
    await screen.findByTestId('sb-board');
    const cards = await screen.findAllByTestId('sb-shot-card');

    fireEvent.click(cards[0]!);
    expect(screen.getByTestId('sb-shot-move-up-button').hasAttribute('disabled')).toBe(true);
    expect(screen.getByTestId('sb-shot-move-down-button').hasAttribute('disabled')).toBe(false);

    fireEvent.click(cards[1]!);
    expect(screen.getByTestId('sb-shot-move-up-button').hasAttribute('disabled')).toBe(false);
    expect(screen.getByTestId('sb-shot-move-down-button').hasAttribute('disabled')).toBe(true);
  });

  it('复制镜头后新增一张副本并选中', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
    });
    await screen.findByTestId('sb-board');
    const cards = await screen.findAllByTestId('sb-shot-card');
    fireEvent.click(cards[0]!);
    fireEvent.click(screen.getByTestId('sb-shot-duplicate-button'));
    await waitFor(() => expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(3));
  });

  it('保存冲突展示横幅，提供覆盖与重载入口', async () => {
    const saveStoryboard = vi.fn(async () => err(makeError('SAVE_CONFLICT')));
    const { handleRef } = renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      saveStoryboard,
    });
    await screen.findByTestId('sb-board');

    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);
    fireEvent.change(await screen.findByTestId('sb-field-title'), {
      target: { value: '冲突改动' },
    });
    await act(async () => {
      await handleRef.current?.flush();
    });

    expect(await screen.findByTestId('sb-save-conflict-banner')).toBeTruthy();
    expect(screen.getByTestId('sb-overwrite-button')).toBeTruthy();
    expect(screen.getByTestId('sb-reload-button')).toBeTruthy();
    expect(screen.getByTestId('sb-save-status').getAttribute('data-status')).toBe('conflict');
  });

  it('选择图片后镜头行展示图片并出现移除按钮', async () => {
    const pickStoryboardImage = vi.fn(async () =>
      ok({ assetFileName: 'sh_x.png', mimeType: 'image/png', base64: 'QQ==', sizeBytes: 6 }),
    );
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      pickStoryboardImage,
    });
    await screen.findByTestId('sb-board');
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);
    fireEvent.click(screen.getByTestId('sb-image-pick-button'));
    await waitFor(() => expect(screen.getByTestId('sb-shot-image')).toBeTruthy());
    expect(screen.getByTestId('sb-image-remove-button')).toBeTruthy();
  });

  it('两镜之间显示朱砂横线，右键菜单可新增分镜并插入对应位置', async () => {
    const twoShots = makeStoryboard([
      makeShot('sh_1', 'sc_1', '餐厅', 1, '1', '镜头甲'),
      makeShot('sh_2', 'sc_1', '餐厅', 1, '2', '镜头乙'),
    ]);
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: twoShots, stamp: { mtimeMs: 1, size: 1 } }),
    });
    await screen.findByTestId('sb-board');
    expect(screen.getAllByTestId('sb-shot-gap')).toHaveLength(1);

    fireEvent.contextMenu(screen.getByTestId('sb-shot-gap-line'), { clientX: 120, clientY: 160 });
    expect(await screen.findByTestId('sb-shot-context-menu')).toBeTruthy();
    fireEvent.click(screen.getByTestId('sb-gap-menu-add-shot'));
    await waitFor(() => {
      expect(screen.getAllByTestId('sb-shot-title').map((el) => el.textContent)).toEqual([
        '镜头甲',
        '未命名镜头',
        '镜头乙',
      ]);
    });
    expect(screen.getAllByTestId('sb-shot-gap')).toHaveLength(2);

    // 右键镜头行：可选择在此镜前 / 后新增。
    fireEvent.contextMenu(screen.getAllByTestId('sb-shot-card')[0]!, {
      clientX: 140,
      clientY: 180,
    });
    expect(screen.getByTestId('sb-gap-menu-add-before')).toBeTruthy();
    expect(screen.getByTestId('sb-gap-menu-add-after')).toBeTruthy();
    fireEvent.click(screen.getByTestId('sb-gap-menu-add-before'));
    await waitFor(() => {
      expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(4);
      expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).toBe('未命名镜头');
    });
  });
});

describe('分镜创作台：导入与导出', () => {
  const csvText = [
    '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
    '1,餐厅,1,新镜,中景,固定,4,推门进入,,',
  ].join('\n');

  it('选择导入文件后打开预览对话框，确认后调用导入用例', async () => {
    const confirmStoryboardImport = vi.fn(async () =>
      ok({
        fileName: 'sb.storyboard',
        stamp: { mtimeMs: 1, size: 2 },
        backupFileName: null,
        savedAtMs: 0,
      }),
    );
    const { onToast } = renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      confirmStoryboardImport,
      pickStoryboardImport: async () =>
        ok({
          fileName: 'import.csv',
          format: 'csv',
          text: csvText,
          sizeBytes: csvText.length,
          images: [],
        }),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click(screen.getByTestId('sb-import-button'));

    const dialog = await screen.findByTestId('sb-import-dialog');
    expect(dialog).toBeTruthy();
    expect(screen.getByTestId('sb-import-file-name').textContent).toBe('import.csv');
    expect(screen.getAllByTestId('sb-import-match-row').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId('sb-import-confirm-button'));
    await waitFor(() => expect(confirmStoryboardImport).toHaveBeenCalled());
    expect(onToast).toHaveBeenCalledWith(expect.stringMatching(/已导入/), 'info');
  });

  it('解析失败时对话框展示错误列表', async () => {
    const badCsv = '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片\n';
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      pickStoryboardImport: async () =>
        ok({
          fileName: 'bad.csv',
          format: 'csv',
          text: badCsv,
          sizeBytes: badCsv.length,
          images: [],
        }),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click(screen.getByTestId('sb-import-button'));
    expect(await screen.findByTestId('sb-import-errors')).toBeTruthy();
    expect(screen.getByTestId('sb-import-errors-title').textContent).toContain('文件无法导入');
  });

  it('切换替换模式展示备份提示', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      pickStoryboardImport: async () =>
        ok({
          fileName: 'import.csv',
          format: 'csv',
          text: csvText,
          sizeBytes: csvText.length,
          images: [],
        }),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click(screen.getByTestId('sb-import-button'));
    await screen.findByTestId('sb-import-dialog');
    fireEvent.click(screen.getByTestId('sb-import-mode-replace'));
    expect(screen.getByTestId('sb-import-replace-warning')).toBeTruthy();
  });

  it('导出 CSV 与模板分别调用导出用例并提示成功', async () => {
    const exportStoryboard = vi.fn(async () => ok({ filePath: '/tmp/out.csv' }));
    const { onToast } = renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      exportStoryboard,
    });
    await screen.findByTestId('sb-board');

    clickExportItem('sb-export-csv-button');
    clickExportItem('sb-template-button');
    await waitFor(() => expect(exportStoryboard).toHaveBeenCalledTimes(2));
    expect(onToast).toHaveBeenCalledWith(expect.stringMatching(/CSV|模板/), 'info');
  });
});

describe('分镜创作台：Round 10 P0 效率包', () => {
  async function renderLoaded() {
    const onToast = vi.fn();
    const { services } = createFakeServices({
      useCases: {
        loadStoryboard: async () =>
          ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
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
    await screen.findByTestId('sb-board');
    return { onToast, handleRef };
  }

  it('撤销 / 重做按钮初始禁用；编辑后可用，撤销恢复、重做再次应用', async () => {
    await renderLoaded();
    const undoButton = screen.getByTestId('sb-undo-button');
    const redoButton = screen.getByTestId('sb-redo-button');
    expect(undoButton.hasAttribute('disabled')).toBe(true);
    expect(redoButton.hasAttribute('disabled')).toBe(true);

    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);
    const titleField = await screen.findByTestId('sb-field-title');
    fireEvent.change(titleField, { target: { value: '新镜名' } });

    expect(undoButton.hasAttribute('disabled')).toBe(false);
    expect(redoButton.hasAttribute('disabled')).toBe(true);

    fireEvent.click(undoButton);
    expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).toBe('开场镜头');
    expect(redoButton.hasAttribute('disabled')).toBe(false);

    fireEvent.click(redoButton);
    expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).toBe('新镜名');
  });

  it('Ctrl+Z 撤销；焦点在输入框内时不劫持快捷键', async () => {
    await renderLoaded();
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);
    const titleField = await screen.findByTestId('sb-field-title');
    fireEvent.change(titleField, { target: { value: '待撤销' } });
    const redoButton = screen.getByTestId('sb-redo-button');

    // 焦点位于输入框：Ctrl+Z 交还原生，不触发撤销。
    titleField.focus();
    fireEvent.keyDown(titleField, { key: 'z', ctrlKey: true });
    expect(redoButton.hasAttribute('disabled')).toBe(true);
    expect((screen.getByTestId('sb-field-title') as HTMLInputElement).value).toBe('待撤销');

    // 焦点在正文：Ctrl+Z 触发撤销。
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).toBe('开场镜头');
    expect(redoButton.hasAttribute('disabled')).toBe(false);

    // Ctrl+Shift+Z 重做。
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).toBe('待撤销');
  });

  it('内联编辑镜名：双击进入、回车提交并同步右侧面板', async () => {
    await renderLoaded();
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    fireEvent.doubleClick(screen.getAllByTestId('sb-cell-title')[0]!);
    const inlineTitle = await screen.findByTestId('sb-inline-title');
    expect((inlineTitle as HTMLInputElement).value).toBe('开场镜头');
    fireEvent.change(inlineTitle, { target: { value: '内联镜名' } });
    fireEvent.keyDown(inlineTitle, { key: 'Enter' });

    expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).toBe('内联镜名');
    expect((screen.getByTestId('sb-field-title') as HTMLInputElement).value).toBe('内联镜名');
  });

  it('内联编辑 Esc 取消并恢复原值', async () => {
    await renderLoaded();
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    fireEvent.doubleClick(screen.getAllByTestId('sb-cell-title')[0]!);
    const inlineTitle = await screen.findByTestId('sb-inline-title');
    fireEvent.change(inlineTitle, { target: { value: '不会保存' } });
    fireEvent.keyDown(inlineTitle, { key: 'Escape' });

    expect(screen.queryByTestId('sb-inline-title')).toBeNull();
    expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).toBe('开场镜头');
  });

  it('内联时长：空串按 0、非数字不提交、负数归 0、超上限截断', async () => {
    await renderLoaded();
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    fireEvent.doubleClick(screen.getAllByTestId('sb-cell-durationSec')[0]!);
    const inlineDuration = await screen.findByTestId('sb-inline-durationSec');

    // 非数字：保持原值 3 秒。
    fireEvent.change(inlineDuration, { target: { value: 'abc' } });
    fireEvent.keyDown(inlineDuration, { key: 'Enter' });
    expect(screen.getAllByTestId('sb-shot-duration')[0]!.textContent).toBe('3 秒');

    // 空串按 0。
    fireEvent.change(inlineDuration, { target: { value: '' } });
    fireEvent.keyDown(inlineDuration, { key: 'Enter' });
    expect(screen.getAllByTestId('sb-shot-duration')[0]!.textContent).toBe('0 秒');

    // 负数归 0。
    fireEvent.doubleClick(screen.getAllByTestId('sb-cell-durationSec')[0]!);
    fireEvent.change(screen.getByTestId('sb-inline-durationSec'), { target: { value: '-5' } });
    fireEvent.keyDown(screen.getByTestId('sb-inline-durationSec'), { key: 'Enter' });
    expect(screen.getAllByTestId('sb-shot-duration')[0]!.textContent).toBe('0 秒');

    // 超过 3600 截断。
    fireEvent.doubleClick(screen.getAllByTestId('sb-cell-durationSec')[0]!);
    fireEvent.change(screen.getByTestId('sb-inline-durationSec'), { target: { value: '5000' } });
    fireEvent.keyDown(screen.getByTestId('sb-inline-durationSec'), { key: 'Enter' });
    expect(screen.getAllByTestId('sb-shot-duration')[0]!.textContent).toBe('3600 秒');
  });

  it('内联景别下拉 change 即提交', async () => {
    await renderLoaded();
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    fireEvent.doubleClick(screen.getAllByTestId('sb-cell-shotSize')[0]!);
    const inlineSize = await screen.findByTestId('sb-inline-shotSize');
    fireEvent.change(inlineSize, { target: { value: 'closeUp' } });
    expect(screen.getAllByTestId('sb-shot-size')[0]!.textContent).toBe('近景');
  });

  it('搜索关键词即时过滤、显示计数，清空后恢复全部镜头', async () => {
    await renderLoaded();
    const searchInput = screen.getByTestId('sb-search-input');

    fireEvent.change(searchInput, { target: { value: '开场' } });
    expect(await screen.findAllByTestId('sb-shot-card')).toHaveLength(1);
    expect(screen.getByTestId('sb-filter-summary').textContent).toBe('显示 1 / 2 镜');

    fireEvent.change(searchInput, { target: { value: '不存在的关键词' } });
    expect(await screen.findByTestId('sb-filter-empty')).toBeTruthy();

    fireEvent.click(screen.getByTestId('sb-filter-clear-button'));
    expect(await screen.findAllByTestId('sb-shot-card')).toHaveLength(2);
    expect(screen.queryByTestId('sb-filter-empty')).toBeNull();
  });

  it('图片筛选「有图」在无图时展示空态', async () => {
    await renderLoaded();
    fireEvent.change(screen.getByTestId('sb-filter-image'), { target: { value: 'withImage' } });
    expect(await screen.findByTestId('sb-filter-empty')).toBeTruthy();
    expect(screen.queryAllByTestId('sb-shot-card')).toHaveLength(0);
  });

  it('底栏显示总时长，分组标题显示场次时长', async () => {
    await renderLoaded();
    expect(screen.getByTestId('sb-duration-summary').textContent).toBe('总时长 6 秒');
    const groupDurations = screen.getAllByTestId('sb-scene-group-duration');
    expect(groupDurations.length).toBeGreaterThan(0);
    expect(groupDurations.every((node) => node.textContent?.endsWith('秒') ?? false)).toBe(true);
  });

  it('导出 PDF：注入打印 HTML 并调用导出用例；用户取消不报错', async () => {
    const exportPdf = vi.fn(async () => ok({ filePath: '/tmp/storyboard.pdf' }));
    const { services } = createFakeServices({
      useCases: {
        loadStoryboard: async () =>
          ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
        exportPdf,
      } as Partial<UseCases>,
    });
    const onToast = vi.fn();
    render(
      <ServicesContext.Provider value={services}>
        <StoryboardWorkbench
          dir={DIR}
          scriptId={SCRIPT_ID}
          screenplay={makeScreenplay()}
          scriptTitle="测试剧本"
          onToast={onToast}
        />
      </ServicesContext.Provider>,
    );
    await screen.findByTestId('sb-board');

    clickExportItem('sb-export-pdf-button');
    await waitFor(() => expect(exportPdf).toHaveBeenCalled());
    const pdfCalls = exportPdf.mock.calls as unknown as Array<
      [{ html: string; suggestedFileName: string }]
    >;
    const arg = pdfCalls[0]![0];
    expect(arg.html).toContain('测试剧本 分镜');
    expect(arg.suggestedFileName).toBe('测试剧本 分镜.pdf');
    expect(onToast).toHaveBeenCalledWith('已导出 PDF', 'info');
  });

  it('导出 PDF 取消（filePath 为 null）不提示错误', async () => {
    const exportPdf = vi.fn(async () => ok({ filePath: null }));
    const { services } = createFakeServices({
      useCases: {
        loadStoryboard: async () =>
          ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
        exportPdf,
      } as Partial<UseCases>,
    });
    const onToast = vi.fn();
    render(
      <ServicesContext.Provider value={services}>
        <StoryboardWorkbench
          dir={DIR}
          scriptId={SCRIPT_ID}
          screenplay={makeScreenplay()}
          scriptTitle="测试剧本"
          onToast={onToast}
        />
      </ServicesContext.Provider>,
    );
    await screen.findByTestId('sb-board');

    clickExportItem('sb-export-pdf-button');
    await waitFor(() => expect(exportPdf).toHaveBeenCalled());
    expect(onToast).not.toHaveBeenCalledWith(expect.stringMatching(/失败|错误/), 'error');
  });
});

describe('分镜创作台：Round 10 P1 剧本联动与批量生产', () => {
  const DND_MIME = 'application/x-storyboard-shot-id';

  function richScreenplay(actionCount: number): Screenplay {
    const elements = [
      { id: 'sc_1', kind: 'sceneHeading' as const, text: '餐厅', number: '1' },
      ...Array.from({ length: actionCount }, (_, i) => ({
        id: `a_${i + 1}`,
        kind: 'action' as const,
        text: `动作段落 ${i + 1}`,
      })),
      { id: 'sc_2', kind: 'sceneHeading' as const, text: '街道', number: '2' },
    ];
    return { schemaVersion: 1, id: SCRIPT_ID, meta: { title: '测试剧本' }, elements };
  }

  function mockDataTransfer() {
    const data: Record<string, string> = {};
    return {
      data,
      setData: (key: string, value: string) => {
        data[key] = value;
      },
      getData: (key: string) => data[key] ?? '',
      types: [],
      effectAllowed: '',
      dropEffect: '',
    };
  }

  it('已关联场次：右侧面板展示剧本原文，跳转按钮可用并回调 sceneId', async () => {
    const onOpenScriptScene = vi.fn();
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      screenplay: richScreenplay(3),
      onOpenScriptScene,
    });
    await screen.findByTestId('sb-board');
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    const excerpt = await screen.findByTestId('sb-script-excerpt');
    const lines = screen.getAllByTestId('sb-script-line');
    expect(lines.length).toBeGreaterThan(0);
    expect(excerpt.textContent).toContain('动作段落 1');

    const jump = screen.getByTestId('sb-script-jump-button');
    expect(jump.hasAttribute('disabled')).toBe(false);
    fireEvent.click(jump);
    expect(onOpenScriptScene).toHaveBeenCalledWith('sc_1');
  });

  it('未关联镜头：原文区提示空态，跳转按钮禁用并说明原因', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      screenplay: richScreenplay(3),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[1]!);

    expect(screen.getByTestId('sb-script-excerpt-empty')).toBeTruthy();
    const jump = screen.getByTestId('sb-script-jump-button');
    expect(jump.hasAttribute('disabled')).toBe(true);
    expect(jump.title).toContain('未关联');
  });

  it('场次已缺失：跳转按钮禁用并提示缺失', async () => {
    const missingStoryboard = makeStoryboard([makeShot('sh_9', 'sc_missing', '旧标题', 0, '1')]);
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: missingStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      screenplay: richScreenplay(3),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    const jump = screen.getByTestId('sb-script-jump-button');
    expect(jump.hasAttribute('disabled')).toBe(true);
    expect(jump.title).toContain('缺失');
  });

  it('原文超过 40 行时只显示前 40 行并提示省略', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      screenplay: richScreenplay(45),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    expect(screen.getAllByTestId('sb-script-line')).toHaveLength(40);
    expect(screen.getByTestId('sb-script-excerpt-omitted')).toBeTruthy();
  });

  it('拆镜对话框默认全选；取消勾选后确认批量插入场末，记为一条撤销', async () => {
    const { onToast } = renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      screenplay: richScreenplay(3),
    });
    await screen.findByTestId('sb-board');

    fireEvent.click(screen.getByTestId('sb-breakdown-button'));
    await screen.findByTestId('sb-breakdown-dialog');
    const rows = screen.getAllByTestId('sb-breakdown-row');
    expect(rows).toHaveLength(3);
    const checks = screen.getAllByTestId('sb-breakdown-checkbox');
    expect(checks.every((c) => (c as HTMLInputElement).checked)).toBe(true);

    fireEvent.click(checks[1]!);
    fireEvent.click(screen.getByTestId('sb-breakdown-confirm-button'));

    await waitFor(() =>
      expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(loadedStoryboard.shots.length + 2),
    );
    expect(onToast).toHaveBeenCalledWith('已添加 2 个镜头', 'info');

    fireEvent.click(screen.getByTestId('sb-undo-button'));
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(loadedStoryboard.shots.length);
  });

  it('拆镜取消 / 关闭不改动分镜数据', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      screenplay: richScreenplay(3),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click(screen.getByTestId('sb-breakdown-button'));
    await screen.findByTestId('sb-breakdown-dialog');
    fireEvent.click(screen.getByTestId('sb-breakdown-cancel-button'));
    expect(screen.queryByTestId('sb-breakdown-dialog')).toBeNull();
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(loadedStoryboard.shots.length);
  });

  it('切换场次重新生成候选；无候选时空态且确认禁用', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      screenplay: richScreenplay(3),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click(screen.getByTestId('sb-breakdown-button'));
    await screen.findByTestId('sb-breakdown-dialog');

    fireEvent.change(screen.getByTestId('sb-breakdown-scene-select'), {
      target: { value: 'sc_2' },
    });
    expect(screen.getByTestId('sb-breakdown-empty')).toBeTruthy();
    expect(screen.getByTestId('sb-breakdown-confirm-button').hasAttribute('disabled')).toBe(true);
  });

  it('导出 Excel：调用用例、xlsx 字节为 zip（PK 头），成功提示', async () => {
    const exportStoryboard = vi.fn(async () => ok({ filePath: '/tmp/out.xlsx' }));
    const { onToast } = renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      exportStoryboard,
    });
    await screen.findByTestId('sb-board');

    clickExportItem('sb-export-xlsx-button');
    await waitFor(() => expect(exportStoryboard).toHaveBeenCalled());

    const calls = exportStoryboard.mock.calls as unknown as Array<
      [{ fileName: string; format: string; text: string }]
    >;
    const arg = calls[0]![0];
    expect(arg.format).toBe('xlsx');
    expect(arg.fileName.endsWith('-分镜.xlsx')).toBe(true);
    const bytes = Uint8Array.from(atob(arg.text), (ch) => ch.charCodeAt(0));
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(onToast).toHaveBeenCalledWith('已导出 Excel', 'info');
  });

  it('多选拖拽：dataTransfer 传输 id 数组，整组重排后可一步撤销', async () => {
    const threeInScene = makeStoryboard([
      makeShot('sh_1', 'sc_1', '餐厅', 1, '1', '甲'),
      makeShot('sh_2', 'sc_1', '餐厅', 1, '2', '乙'),
      makeShot('sh_3', 'sc_1', '餐厅', 1, '3', '丙'),
    ]);
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: threeInScene, stamp: { mtimeMs: 1, size: 1 } }),
    });
    await screen.findByTestId('sb-board');

    const checks = screen.getAllByTestId('sb-shot-select-checkbox');
    fireEvent.click(checks[0]!);
    fireEvent.click(checks[1]!);

    const cards = await screen.findAllByTestId('sb-shot-card');
    const dt = mockDataTransfer();
    fireEvent.dragStart(cards[0]!, { dataTransfer: dt });
    const ids = JSON.parse(dt.getData(DND_MIME)) as string[];
    expect(ids).toEqual(['sh_1', 'sh_2']);

    fireEvent.dragOver(cards[2]!, { dataTransfer: dt });
    fireEvent.drop(cards[2]!, { dataTransfer: dt });

    const reordered = await screen.findAllByTestId('sb-shot-title');
    expect(reordered[0]!.textContent).toBe('丙');
    expect(reordered[1]!.textContent).toBe('甲');

    fireEvent.click(screen.getByTestId('sb-undo-button'));
    const restored = await screen.findAllByTestId('sb-shot-title');
    expect(restored[0]!.textContent).toBe('甲');
  });

  it('粘贴镜头：插入到选中镜头之后，提示并可一步撤销', async () => {
    const tsv = ['镜名\t画面描述\t台词', '镜头 A\t画面 A\t台词 A', '镜头 B\t画面 B\t'].join('\n');
    const { onToast } = renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      clipboardText: tsv,
    });
    await screen.findByTestId('sb-board');
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    fireEvent.click(screen.getByTestId('sb-paste-shots-button'));
    await waitFor(() =>
      expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(loadedStoryboard.shots.length + 2),
    );
    expect(onToast).toHaveBeenCalledWith('已粘贴 2 个镜头', 'info');

    fireEvent.click(screen.getByTestId('sb-undo-button'));
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(loadedStoryboard.shots.length);
  });

  it('剪贴板为空 / 无候选：提示错误且不改动数据', async () => {
    const { onToast } = renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      clipboardText: '',
    });
    await screen.findByTestId('sb-board');
    fireEvent.click(screen.getByTestId('sb-paste-shots-button'));
    await waitFor(() =>
      expect(onToast).toHaveBeenCalledWith(expect.stringMatching(/空|剪贴板/), 'error'),
    );
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(loadedStoryboard.shots.length);
  });

  it('Ctrl+V（非输入控件）触发剪贴板粘贴', async () => {
    const tsv = ['镜名\t画面描述', '镜头 C\t画面 C'].join('\n');
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      clipboardText: tsv,
    });
    await screen.findByTestId('sb-board');
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    fireEvent.keyDown(document.body, { key: 'v', ctrlKey: true });
    await waitFor(() =>
      expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(loadedStoryboard.shots.length + 1),
    );
  });
});

describe('分镜创作台：Delete 删除快捷键', () => {
  const csvText = [
    '场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片',
    '1,餐厅,1,新镜,中景,固定,4,推门进入,,',
  ].join('\n');

  async function renderLoaded(locked = false) {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      locked,
    });
    await screen.findByTestId('sb-board');
  }

  it('单选：按 Delete 删除当前选中镜头', async () => {
    await renderLoaded();
    const cards = await screen.findAllByTestId('sb-shot-card');
    fireEvent.click(cards[0]!);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    await waitFor(() => expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(1));
    expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).not.toBe('开场镜头');
  });

  it('多选：按 Delete 删除全部勾选镜头', async () => {
    await renderLoaded();
    const checkboxes = screen.getAllByTestId('sb-shot-select-checkbox');
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[1]!);
    await screen.findByTestId('sb-batch-bar');

    fireEvent.keyDown(document.body, { key: 'Delete' });
    await waitFor(() => expect(screen.queryAllByTestId('sb-shot-card')).toHaveLength(0));
  });

  it('多选优先于单选：只删除勾选集合，未勾选的单选镜头保留', async () => {
    await renderLoaded();
    const cards = await screen.findAllByTestId('sb-shot-card');
    // 单选第二行，同时勾选第一行。
    fireEvent.click(cards[1]!);
    fireEvent.click(screen.getAllByTestId('sb-shot-select-checkbox')[0]!);

    fireEvent.keyDown(document.body, { key: 'Delete' });
    await waitFor(() => expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(1));
    expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).not.toBe('开场镜头');
  });

  it('焦点位于输入框时按 Delete 不删除镜头', async () => {
    await renderLoaded();
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);
    const titleField = await screen.findByTestId('sb-field-title');
    titleField.focus();
    fireEvent.keyDown(titleField, { key: 'Delete' });
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(2);
    expect((screen.getByTestId('sb-field-title') as HTMLInputElement).value).toBe('开场镜头');
  });

  it('无选中行时按 Delete 不改动数据', async () => {
    await renderLoaded();
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(2);
  });

  it('打开导入对话框（模态）时按 Delete 不删除镜头', async () => {
    renderHarness({
      loadStoryboard: async () =>
        ok({ status: 'loaded', storyboard: loadedStoryboard, stamp: { mtimeMs: 1, size: 1 } }),
      pickStoryboardImport: async () =>
        ok({
          fileName: 'import.csv',
          format: 'csv',
          text: csvText,
          sizeBytes: csvText.length,
          images: [],
        }),
    });
    await screen.findByTestId('sb-board');
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);
    fireEvent.click(screen.getByTestId('sb-import-button'));
    await screen.findByTestId('sb-import-dialog');

    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(2);
  });

  it('分镜锁定时按 Delete 不删除镜头', async () => {
    await renderLoaded(true);
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(2);
  });

  it('Ctrl+Delete / Shift+Delete 等修饰键组合不触发删除', async () => {
    await renderLoaded();
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);

    fireEvent.keyDown(document.body, { key: 'Delete', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'Delete', metaKey: true });
    fireEvent.keyDown(document.body, { key: 'Delete', altKey: true });
    fireEvent.keyDown(document.body, { key: 'Delete', shiftKey: true });
    expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(2);
  });

  it('删除后可经撤销按钮恢复', async () => {
    await renderLoaded();
    fireEvent.click((await screen.findAllByTestId('sb-shot-card'))[0]!);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    await waitFor(() => expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(1));

    fireEvent.click(screen.getByTestId('sb-undo-button'));
    await waitFor(() => expect(screen.getAllByTestId('sb-shot-card')).toHaveLength(2));
    expect(screen.getAllByTestId('sb-shot-title')[0]!.textContent).toBe('开场镜头');
  });
});

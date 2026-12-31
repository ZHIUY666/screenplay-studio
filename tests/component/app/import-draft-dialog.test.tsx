// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DraftParseResult, DraftSourceFormat } from '@core/import';
import type { AppError } from '@shared/errors';
import { ImportDraftDialog } from '@renderer/features/project/import-draft-dialog';

const ERROR: AppError = {
  code: 'FS_WRITE_FAILED',
  message: '写入失败',
  traceId: 'tr_test',
  retryable: true,
};

function makeDraft(overrides: Partial<DraftParseResult> = {}): DraftParseResult {
  return {
    elements: [
      { kind: 'sceneHeading', text: 'INT. 便利店 - 夜', confidence: 0.95, sourceLine: 1 },
      { kind: 'action', text: '白炽灯嗡嗡作响。', confidence: 0.7, sourceLine: 2 },
      { kind: 'character', text: '店员', confidence: 0.4, sourceLine: 3 },
    ],
    issues: [
      { code: 'NO_SCENE_HEADING', message: '未识别到场景标题，可在预览中把某行改为场景标题' },
    ],
    stats: { elementCount: 3, sceneCount: 1, characterCount: 18, wordCount: 18 },
    suggestedTitle: '夜班',
    ...overrides,
  };
}

function renderDialog(
  draft: DraftParseResult,
  options: {
    readonly fileName?: string;
    readonly format?: DraftSourceFormat;
    readonly existingNames?: readonly string[];
    readonly busy?: boolean;
    readonly error?: AppError | null;
  } = {},
) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ImportDraftDialog
      draft={draft}
      fileName={options.fileName ?? '夜班.txt'}
      format={options.format ?? 'txt'}
      sizeBytes={2048}
      existingNames={options.existingNames ?? []}
      busy={options.busy ?? false}
      error={options.error ?? null}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  return { onConfirm, onCancel };
}

function titleInput(): HTMLInputElement {
  return screen.getByTestId('import-draft-title') as HTMLInputElement;
}

function targetText(): string {
  return screen.getByTestId('import-draft-target-file').textContent ?? '';
}

function confirmDisabled(): boolean {
  return (screen.getByTestId('import-draft-confirm') as HTMLButtonElement).disabled;
}

describe('ImportDraftDialog 标题与文件名预览', () => {
  it('默认标题取 suggestedTitle，目标文件名按标题生成', () => {
    renderDialog(makeDraft());
    expect(titleInput().value).toBe('夜班');
    expect(targetText()).toContain('夜班.screenplay');
    expect(targetText()).toContain('将保存为：');
  });

  it('无 suggestedTitle 时回退到去扩展名的文件名', () => {
    renderDialog(makeDraft({ suggestedTitle: null }), { fileName: '便利店粗稿.markdown' });
    expect(titleInput().value).toBe('便利店粗稿');
    expect(targetText()).toContain('便利店粗稿.screenplay');
  });

  it('与现有剧本重名时自动追加 -2 后缀', () => {
    renderDialog(makeDraft(), { existingNames: ['夜班.screenplay'] });
    expect(targetText()).toContain('夜班-2.screenplay');
  });

  it('标题为空时目标文件名显示占位符', () => {
    renderDialog(makeDraft());
    fireEvent.change(titleInput(), { target: { value: '' } });
    expect(targetText()).toBe('—');
  });

  it('展示来源格式、大小与统计信息', () => {
    renderDialog(makeDraft());
    const body = screen.getByTestId('import-draft-dialog').textContent ?? '';
    expect(body).toContain('纯文本（TXT）');
    expect(body).toContain('2.0 KB');
    expect(body).toContain('共 3 个元素 · 1 场 · 字数 18 字');
  });

  it('原生 .screenplay 来源：展示纸游剧本标签，标题回退剥离 .screenplay 扩展名', () => {
    renderDialog(makeDraft({ suggestedTitle: null }), {
      fileName: '夜班.screenplay',
      format: 'screenplay',
    });
    const body = screen.getByTestId('import-draft-dialog').textContent ?? '';
    expect(body).toContain('纸游剧本（.screenplay）');
    expect(titleInput().value).toBe('夜班');
    expect(targetText()).toContain('夜班.screenplay');
  });
});

describe('ImportDraftDialog 元素编辑', () => {
  it('issues 逐条展示中文提示', () => {
    renderDialog(makeDraft());
    const issues = screen.getByTestId('import-draft-issues').textContent ?? '';
    expect(issues).toContain('未识别到场景标题，可在预览中把某行改为场景标题');
  });

  it('修改某行类型后，确认回传修改后的 kind', () => {
    const { onConfirm } = renderDialog(makeDraft());
    const selects = screen.getAllByTestId('import-draft-kind-select');
    fireEvent.change(selects[1]!, { target: { value: 'dialogue' } });
    fireEvent.click(screen.getByTestId('import-draft-confirm'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const payload = onConfirm.mock.calls[0]![0];
    expect(payload.elements).toHaveLength(3);
    expect(payload.elements[1]).toEqual({ kind: 'dialogue', text: '白炽灯嗡嗡作响。' });
  });

  it('删除一行后确认回传剩余元素，序号重排', () => {
    const { onConfirm } = renderDialog(makeDraft());
    fireEvent.click(screen.getAllByTestId('import-draft-remove')[0]!);
    const rows = screen.getAllByTestId('import-draft-element-row');
    expect(rows).toHaveLength(2);
    fireEvent.click(screen.getByTestId('import-draft-confirm'));
    const payload = onConfirm.mock.calls[0]![0];
    expect(payload.elements).toEqual([
      { kind: 'action', text: '白炽灯嗡嗡作响。' },
      { kind: 'character', text: '店员' },
    ]);
  });

  it('全部删除后显示空态且确认禁用', () => {
    renderDialog(makeDraft());
    const removes = screen.getAllByTestId('import-draft-remove');
    removes.forEach((button) => fireEvent.click(button));
    expect(screen.getByTestId('import-draft-elements-empty')).toBeTruthy();
    expect(confirmDisabled()).toBe(true);
  });

  it('标题清空后确认禁用', () => {
    renderDialog(makeDraft());
    fireEvent.change(titleInput(), { target: { value: '' } });
    expect(confirmDisabled()).toBe(true);
  });

  it('低置信行标 low 高亮，中 / 高置信不标 low', () => {
    renderDialog(makeDraft());
    const rows = screen.getAllByTestId('import-draft-element-row');
    expect(rows[0]!.dataset.confidence).toBe('high');
    expect(rows[1]!.dataset.confidence).toBe('medium');
    expect(rows[2]!.dataset.confidence).toBe('low');
    const badges = screen.getAllByTestId('import-draft-confidence');
    expect(badges[0]!.textContent).toBe('高');
    expect(badges[1]!.textContent).toBe('中');
    expect(badges[2]!.textContent).toBe('低');
  });
});

describe('ImportDraftDialog 错误 / 忙态 / 回调', () => {
  it('error 非空时展示错误文案', () => {
    renderDialog(makeDraft(), { error: ERROR });
    expect(screen.getByTestId('import-draft-error').textContent).toContain('写入失败');
  });

  it('busy 时禁用控件且确认不触发回调', () => {
    const { onConfirm } = renderDialog(makeDraft(), { busy: true });
    expect((screen.getByTestId('import-draft-cancel') as HTMLButtonElement).disabled).toBe(true);
    expect(confirmDisabled()).toBe(true);
    const selects = screen.getAllByTestId('import-draft-kind-select');
    expect(selects.every((el) => (el as HTMLSelectElement).disabled)).toBe(true);
    fireEvent.click(screen.getByTestId('import-draft-confirm'));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByTestId('import-draft-confirm').textContent).toBe('导入中…');
  });

  it('取消按钮调用 onCancel', () => {
    const { onCancel } = renderDialog(makeDraft());
    fireEvent.click(screen.getByTestId('import-draft-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('确认回传 trim 后的标题与保留行文本', () => {
    const { onConfirm } = renderDialog(makeDraft());
    fireEvent.change(titleInput(), { target: { value: '  雨夜便利店  ' } });
    fireEvent.click(screen.getByTestId('import-draft-confirm'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0]![0].title).toBe('雨夜便利店');
    expect(onConfirm.mock.calls[0]![0].elements).toHaveLength(3);
  });
});

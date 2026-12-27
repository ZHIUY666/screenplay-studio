// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { AppError } from '@shared/errors';
import type { BackupInfo } from '@shared/types';
import type { Screenplay } from '@core/model/screenplay';
import { countScreenplayWords } from '@core/model/word-count';
import { deriveScenes } from '@core/model/derive-scenes';
import {
  VersionsDialog,
  type VersionPreviewState,
  type VersionsDialogProps,
} from '@renderer/features/project/versions-dialog';

const MANUAL: BackupInfo = {
  fileName: 'v-1700000000001.screenplay',
  savedAtMs: 1700000000001,
  sizeBytes: 128,
  kind: 'manual',
  label: '第二稿',
};

const MANUAL_NO_LABEL: BackupInfo = {
  fileName: 'v-1700000000000.screenplay',
  savedAtMs: 1700000000000,
  sizeBytes: 96,
  kind: 'manual',
  label: null,
};

const AUTO: BackupInfo = {
  fileName: 'autosave.screenplay',
  savedAtMs: 1699999999999,
  sizeBytes: 2048,
  kind: 'auto',
  label: null,
};

const SCREENPLAY: Screenplay = {
  schemaVersion: 1,
  id: 'sp_test',
  meta: { title: '测试剧本' },
  elements: [
    { id: 'e1', kind: 'sceneHeading', number: '1', text: 'INT. 便利店 - 夜' },
    { id: 'e2', kind: 'action', text: '白炽灯嗡嗡作响。' },
    { id: 'e3', kind: 'dialogue', text: '欢迎光临。' },
  ],
};

const ERROR: AppError = {
  code: 'FS_WRITE_FAILED',
  message: '写入失败',
  traceId: 'tr_test',
  retryable: true,
};

function readyPreview(
  versionFileName: string,
  screenplay: Screenplay = SCREENPLAY,
): VersionPreviewState {
  return { status: 'ready', versionFileName, screenplay };
}

function textOf(element: Element | null | undefined): string {
  return element?.textContent ?? '';
}

function renderDialog(
  versions: readonly BackupInfo[] = [],
  overrides: Partial<VersionsDialogProps> = {},
) {
  const onSelect = vi.fn();
  const onRestore = vi.fn();
  const onDelete = vi.fn();
  const onCreate = vi.fn();
  const onLabelInputChange = vi.fn();
  render(
    <VersionsDialog
      versions={versions}
      error={null}
      selectedFileName={null}
      onSelect={onSelect}
      preview={{ status: 'idle', versionFileName: null }}
      labelInput=""
      onLabelInputChange={onLabelInputChange}
      creating={false}
      actionError={null}
      restoring={false}
      deleting={false}
      onRestore={onRestore}
      onDelete={onDelete}
      onCreate={onCreate}
      canCreate={true}
      onClose={() => undefined}
      {...overrides}
    />,
  );
  return { onSelect, onRestore, onDelete, onCreate, onLabelInputChange };
}

describe('VersionsDialog 空态', () => {
  it('空列表显示空态提示，不渲染版本项', () => {
    renderDialog([]);
    expect(textOf(screen.getByTestId('versions-empty'))).toContain(
      '还没有历史版本。编辑并保存后会生成一份自动保存，也可以保存当前版本。',
    );
    expect(screen.queryByTestId('version-item')).toBeNull();
  });

  it('无选中项时预览显示空态', () => {
    renderDialog([MANUAL], { selectedFileName: null });
    expect(textOf(screen.getByTestId('version-preview-empty'))).toContain('选择一个版本查看内容');
  });
});

describe('VersionsDialog 版本列表', () => {
  it('混合列表渲染手动 / 自动徽标、标签、时间、大小', () => {
    renderDialog([MANUAL, MANUAL_NO_LABEL, AUTO]);
    const items = screen.getAllByTestId('version-item');
    expect(items).toHaveLength(3);

    const manualItem = items[0]!;
    expect(manualItem.dataset.versionFile).toBe(MANUAL.fileName);
    expect(manualItem.dataset.versionKind).toBe('manual');
    expect(textOf(manualItem.querySelector('[data-testid="version-item-label"]'))).toContain(
      '第二稿',
    );
    expect(textOf(manualItem.querySelector('[data-testid="version-item-badge"]'))).toContain(
      '手动',
    );
    expect(textOf(manualItem.querySelector('[data-testid="version-item-size"]'))).toContain(
      '128 B',
    );

    const noLabelItem = items[1]!;
    expect(textOf(noLabelItem.querySelector('[data-testid="version-item-label"]'))).toContain(
      '手动版本',
    );

    const autoItem = items[2]!;
    expect(autoItem.dataset.versionKind).toBe('auto');
    expect(textOf(autoItem.querySelector('[data-testid="version-item-label"]'))).toContain(
      '自动保存',
    );
    expect(textOf(autoItem.querySelector('[data-testid="version-item-badge"]'))).toContain('自动');
    expect(textOf(autoItem.querySelector('[data-testid="version-item-size"]'))).toContain('2.0 KB');
  });

  it('点击版本项触发 onSelect，选中项带选中态；版本项是真正的 button 可键盘聚焦', () => {
    const { onSelect } = renderDialog([MANUAL, AUTO], { selectedFileName: AUTO.fileName });
    const items = screen.getAllByTestId('version-item');
    expect(items[0]!.tagName).toBe('BUTTON');
    expect((items[0] as HTMLButtonElement).type).toBe('button');
    fireEvent.click(items[0]!);
    expect(onSelect).toHaveBeenCalledWith(MANUAL.fileName);

    const auto = screen.getAllByTestId('version-item')[1]!;
    expect(auto.dataset.selected).toBe('true');
    expect(auto.getAttribute('aria-current')).toBe('true');
    expect(auto.className).toContain('versions-item-selected');
  });

  it('切换到另一个版本后选中态与预览内容实际变化，且不沿用上一版本的确认栏', () => {
    const SECOND: BackupInfo = {
      fileName: 'v-1700000000009.screenplay',
      savedAtMs: 1700000000009,
      sizeBytes: 256,
      kind: 'manual',
      label: '初稿',
    };
    const SECOND_SCREENPLAY: Screenplay = {
      ...SCREENPLAY,
      elements: [
        { id: 'x1', kind: 'sceneHeading', number: '1', text: 'EXT. 天台 - 晨' },
        { id: 'x2', kind: 'action', text: '另一版的正文。' },
      ],
    };
    const byFile: Record<string, Screenplay> = {
      [MANUAL.fileName]: SCREENPLAY,
      [SECOND.fileName]: SECOND_SCREENPLAY,
    };

    function SwitchingHarness() {
      const [selected, setSelected] = useState<string>(MANUAL.fileName);
      const preview: VersionPreviewState = {
        status: 'ready',
        versionFileName: selected,
        screenplay: byFile[selected]!,
      };
      return (
        <VersionsDialog
          versions={[SECOND, MANUAL]}
          error={null}
          selectedFileName={selected}
          onSelect={setSelected}
          preview={preview}
          labelInput=""
          onLabelInputChange={() => undefined}
          creating={false}
          actionError={null}
          restoring={false}
          deleting={false}
          onRestore={() => undefined}
          onDelete={() => undefined}
          onCreate={() => undefined}
          canCreate={true}
          onClose={() => undefined}
        />
      );
    }

    render(<SwitchingHarness />);
    // 初始选中 MANUAL（列表第 2 项），预览为其内容。
    expect(textOf(screen.getByTestId('version-preview-title'))).toContain('第二稿');
    expect(textOf(screen.getByTestId('version-preview-blocks'))).toContain('白炽灯嗡嗡作响。');

    // 打开恢复确认栏后切换到另一版本：确认栏不沿用，标题与正文随之变化。
    fireEvent.click(screen.getByTestId('version-restore-button'));
    expect(screen.getByTestId('version-restore-confirm')).toBeTruthy();

    fireEvent.click(screen.getAllByTestId('version-item')[0]!);
    expect(textOf(screen.getByTestId('version-preview-title'))).toContain('初稿');
    expect(textOf(screen.getByTestId('version-preview-blocks'))).toContain('另一版的正文。');
    expect(textOf(screen.getByTestId('version-preview-blocks'))).not.toContain('白炽灯嗡嗡作响。');
    expect(screen.queryByTestId('version-restore-confirm')).toBeNull();
    expect(screen.getAllByTestId('version-item')[0]!.dataset.selected).toBe('true');
    expect(screen.getAllByTestId('version-item')[1]!.dataset.selected).toBeUndefined();
  });

  it('预览主体为固定头部/操作栏 + 内容块内部滚动结构，且以版本文件名作 key 以便切换时重置滚动', () => {
    renderDialog([MANUAL, AUTO], {
      selectedFileName: MANUAL.fileName,
      preview: readyPreview(MANUAL.fileName),
    });
    const content = screen.getByTestId('version-preview-content');
    expect(content.className).toContain('versions-preview-body');
    const blocks = screen.getByTestId('version-preview-blocks');
    expect(blocks.className).toContain('versions-preview-blocks');
    // 操作栏位于预览主体内、内容块之后（同一固定列，不随内容块滚动）。
    expect(content.contains(screen.getByTestId('version-restore-button'))).toBe(true);
    expect(blocks.contains(screen.getByTestId('version-restore-button'))).toBe(false);
  });

  it('列表错误时显示 ErrorBanner', () => {
    renderDialog([], { error: ERROR });
    expect(textOf(screen.getByRole('alert'))).toContain(ERROR.code);
  });
});

describe('VersionsDialog 预览', () => {
  it('就绪态展示标题、徽标、时间、字数场数统计与只读块', () => {
    renderDialog([MANUAL], {
      selectedFileName: MANUAL.fileName,
      preview: readyPreview(MANUAL.fileName),
    });

    const words = countScreenplayWords(SCREENPLAY);
    const scenes = deriveScenes(SCREENPLAY.elements).length;
    expect(textOf(screen.getByTestId('version-preview-title'))).toContain('第二稿');
    expect(textOf(screen.getByTestId('version-preview-badge'))).toContain('手动');
    expect(textOf(screen.getByTestId('version-preview-stats'))).toContain(
      `${words} 字 · ${scenes} 场`,
    );

    const blocks = screen.getAllByTestId('version-preview-block');
    expect(blocks).toHaveLength(SCREENPLAY.elements.length);
    expect(blocks[0]!.className).toContain('sp-kind-sceneHeading');
    expect(textOf(blocks[1]!)).toContain('白炽灯嗡嗡作响。');
  });

  it('加载态显示正在加载预览', () => {
    renderDialog([MANUAL], {
      selectedFileName: MANUAL.fileName,
      preview: { status: 'loading', versionFileName: MANUAL.fileName },
    });
    expect(textOf(screen.getByTestId('version-preview-loading'))).toContain('正在加载预览…');
  });

  it('错误态显示预览错误横幅', () => {
    renderDialog([MANUAL], {
      selectedFileName: MANUAL.fileName,
      preview: { status: 'error', versionFileName: MANUAL.fileName, error: ERROR },
    });
    expect(textOf(screen.getByTestId('version-preview-error'))).toContain(ERROR.code);
  });
});

describe('VersionsDialog 新建版本', () => {
  it('输入框变化触发 onLabelInputChange，maxLength 为 60', () => {
    const { onLabelInputChange } = renderDialog();
    const input = screen.getByTestId('version-label-input') as HTMLInputElement;
    expect(input.maxLength).toBe(60);
    fireEvent.change(input, { target: { value: '送审版' } });
    expect(onLabelInputChange).toHaveBeenCalledWith('送审版');
  });

  it('点击保存按钮触发 onCreate', () => {
    const { onCreate } = renderDialog();
    fireEvent.click(screen.getByTestId('version-create-button'));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('creating 时按钮禁用并显示保存中', () => {
    renderDialog([], { creating: true });
    const button = screen.getByTestId('version-create-button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(textOf(button)).toContain('保存中…');
  });

  it('canCreate=false 时按钮禁用', () => {
    renderDialog([], { canCreate: false });
    const button = screen.getByTestId('version-create-button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

describe('VersionsDialog 切换与删除', () => {
  it('切换：点击切换按钮进入内联确认（文案明确为切换），确认触发 onRestore，取消不触发', () => {
    const { onRestore } = renderDialog([MANUAL], {
      selectedFileName: MANUAL.fileName,
      preview: readyPreview(MANUAL.fileName),
    });

    const switchButton = screen.getByTestId('version-restore-button');
    expect(textOf(switchButton)).toContain('切换到此版本');
    fireEvent.click(switchButton);
    expect(textOf(screen.getByTestId('version-restore-confirm-bar'))).toContain(
      '切换后当前内容将被此版本覆盖，无法撤销（如需保留请先保存当前版本）。',
    );
    expect(textOf(screen.getByTestId('version-restore-confirm-bar'))).not.toContain(
      '覆盖前会自动备份',
    );
    expect(textOf(screen.getByTestId('version-restore-confirm'))).toContain('确认切换');
    expect(screen.getByTestId('version-restore-cancel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('version-restore-cancel'));
    expect(onRestore).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('version-restore-button'));
    fireEvent.click(screen.getByTestId('version-restore-confirm'));
    expect(onRestore).toHaveBeenCalledWith(MANUAL.fileName);
  });

  it('自动版本也显示删除按钮，确认条说明下次编辑保存会重新生成；取消不触发 onDelete', () => {
    const { onDelete } = renderDialog([AUTO], {
      selectedFileName: AUTO.fileName,
      preview: readyPreview(AUTO.fileName),
    });
    const deleteButton = screen.getByTestId('version-delete-button');
    expect(textOf(deleteButton)).toContain('删除此版本');

    fireEvent.click(deleteButton);
    expect(textOf(screen.getByTestId('version-delete-confirm-bar'))).toContain(
      '删除后不可恢复，下次编辑保存时会重新生成自动保存。',
    );
    fireEvent.click(screen.getByTestId('version-delete-cancel'));
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('version-delete-button'));
    fireEvent.click(screen.getByTestId('version-delete-confirm'));
    expect(onDelete).toHaveBeenCalledWith(AUTO.fileName);
  });

  it('手动版本显示删除按钮与手动确认文案；取消删除不触发 onDelete', () => {
    const { onDelete } = renderDialog([MANUAL], {
      selectedFileName: MANUAL.fileName,
      preview: readyPreview(MANUAL.fileName),
    });
    expect(screen.getByTestId('version-delete-button')).toBeTruthy();

    fireEvent.click(screen.getByTestId('version-delete-button'));
    expect(textOf(screen.getByTestId('version-delete-confirm-bar'))).toContain('删除后不可恢复。');
    expect(screen.getByTestId('version-delete-confirm')).toBeTruthy();
    fireEvent.click(screen.getByTestId('version-delete-cancel'));
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('删除：确认后触发 onDelete(versionFileName)', () => {
    const { onDelete } = renderDialog([MANUAL], {
      selectedFileName: MANUAL.fileName,
      preview: readyPreview(MANUAL.fileName),
    });
    fireEvent.click(screen.getByTestId('version-delete-button'));
    fireEvent.click(screen.getByTestId('version-delete-confirm'));
    expect(onDelete).toHaveBeenCalledWith(MANUAL.fileName);
  });

  it('actionError 非空时显示操作错误横幅', () => {
    renderDialog([MANUAL], { actionError: ERROR });
    expect(textOf(screen.getByTestId('versions-action-error'))).toContain(ERROR.code);
  });
});

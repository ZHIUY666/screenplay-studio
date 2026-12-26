// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Screenplay } from '@core/model/screenplay';
import type { ActiveDocument } from '@renderer/stores/app-store';
import type { EditorSelectionInfo } from '@renderer/features/script-editor';
import { EditorStatusBar } from '@renderer/pages/script-editor/editor-status-bar';

const SCREENPLAY: Screenplay = {
  schemaVersion: 1,
  id: 'sp1',
  meta: { title: '甲' },
  elements: [
    { id: 'e1', kind: 'action', text: '你好世界' },
    { id: 'e2', kind: 'sceneHeading', text: '第一场 内景' },
  ],
};

const ACTIVE: ActiveDocument = {
  fileName: 'a.screenplay',
  scriptId: 'sp_a',
  title: '甲',
  stamp: { mtimeMs: 1, size: 1 },
  documentKey: 'k1',
  initialScreenplay: SCREENPLAY,
  repair: null,
};

function renderBar(active: ActiveDocument | null, selection: EditorSelectionInfo | null) {
  const onOpenShortcuts = vi.fn();
  render(
    <EditorStatusBar active={active} selection={selection} screenplay={SCREENPLAY} onOpenShortcuts={onOpenShortcuts} />,
  );
  return onOpenShortcuts;
}

function labelText(): string {
  return screen.getByTestId('editor-status-label').textContent ?? '';
}

describe('EditorStatusBar', () => {
  it('无打开剧本时显示「未选择剧本」', () => {
    renderBar(null, null);
    expect(labelText()).toContain('未选择剧本');
    expect(screen.getByTestId('shortcuts-button')).toBeTruthy();
  });

  it('展示当前元素类型 / 场次 / 总字数（动作 · 未分场 · 9 字）', () => {
    const selection: EditorSelectionInfo = { elementId: 'e1', kind: 'action', gapIndex: null };
    renderBar(ACTIVE, selection);
    const label = labelText();
    expect(label).toContain('动作');
    expect(label).toContain('未分场');
    expect(label).toContain('9 字');
  });

  it('选中场景标题时展示对应场次', () => {
    const selection: EditorSelectionInfo = { elementId: 'e2', kind: 'sceneHeading', gapIndex: null };
    renderBar(ACTIVE, selection);
    expect(labelText()).toContain('第 1 场');
  });

  it('点击快捷键按钮打开快捷键对话框', () => {
    const onOpenShortcuts = renderBar(ACTIVE, { elementId: 'e1', kind: 'action', gapIndex: null });
    fireEvent.click(screen.getByTestId('shortcuts-button'));
    expect(onOpenShortcuts).toHaveBeenCalledTimes(1);
  });
});

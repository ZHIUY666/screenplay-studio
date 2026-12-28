// @vitest-environment jsdom
import { createRef, type RefObject } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElementKind, ScriptElement } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';
import { ScriptEditor, type ScriptEditorHandle } from '@renderer/features/script-editor';

// jsdom 不实现 elementFromPoint；PM 的 mousedown 定位需要它，补一个空实现兜底。
beforeEach(() => {
  if (typeof document.elementFromPoint !== 'function') {
    document.elementFromPoint = () => null;
  }
  if (typeof Range !== 'undefined') {
    if (typeof Range.prototype.getClientRects !== 'function') {
      Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    }
    if (typeof Range.prototype.getBoundingClientRect !== 'function') {
      Range.prototype.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
    }
  }
});

afterEach(cleanup);

const el = (id: string, kind: ElementKind, text: string, number?: string): ScriptElement =>
  number === undefined ? { id, kind, text } : { id, kind, text, number };

const screenplay: Screenplay = {
  schemaVersion: 1,
  id: 'doc-1',
  meta: { title: '测试剧本' },
  elements: [
    el('h1', 'sceneHeading', 'INT. 便利店 - 夜'),
    el('a1', 'action', '他走进巷口，巷口的灯亮着。'),
    el('a2', 'action', '巷口在街角。'),
  ],
};

function renderEditor(onChange?: (sp: Screenplay) => void) {
  const ref = createRef<ScriptEditorHandle>();
  const utils = render(
    <ScriptEditor
      ref={ref}
      screenplay={screenplay}
      documentKey="k1"
      {...(onChange ? { onChange } : {})}
    />,
  );
  return { ref, ...utils };
}

function matchCount(container: HTMLElement): number {
  return container.querySelectorAll('.sp-find-match, .sp-find-match-current').length;
}

function openFind(ref: RefObject<ScriptEditorHandle | null>): void {
  act(() => {
    ref.current?.executeCommand('view.find');
  });
}

describe('查找替换浮层', () => {
  it('view.find 打开浮层并聚焦查找框', () => {
    const { ref, container } = renderEditor();
    expect(screen.queryByTestId('find-replace-bar')).toBeNull();
    act(() => {
      expect(ref.current?.executeCommand('view.find')).toBe(true);
    });
    const bar = screen.getByTestId('find-replace-bar');
    expect(bar).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId('find-input'));
    expect(matchCount(container)).toBe(0);
  });

  it('输入查询后显示计数与高亮，上下跳转环绕', () => {
    const { ref, container } = renderEditor();
    openFind(ref);
    fireEvent.change(screen.getByTestId('find-input'), { target: { value: '巷口' } });
    expect(screen.getByTestId('find-count').textContent).toBe('1 / 3');
    expect(matchCount(container)).toBe(3);

    fireEvent.click(screen.getByTestId('find-next-button'));
    expect(screen.getByTestId('find-count').textContent).toBe('2 / 3');

    fireEvent.click(screen.getByTestId('find-next-button'));
    expect(screen.getByTestId('find-count').textContent).toBe('3 / 3');

    fireEvent.click(screen.getByTestId('find-next-button'));
    expect(screen.getByTestId('find-count').textContent).toBe('1 / 3');

    fireEvent.click(screen.getByTestId('find-prev-button'));
    expect(screen.getByTestId('find-count').textContent).toBe('3 / 3');
  });

  it('无匹配时显示空态提示', () => {
    const { ref } = renderEditor();
    openFind(ref);
    fireEvent.change(screen.getByTestId('find-input'), { target: { value: '不存在的词' } });
    expect(screen.getByTestId('find-empty-hint').textContent).toBe('未找到匹配内容');
    expect(screen.getByTestId('find-count').textContent).toBe('0 / 0');
  });

  it('替换当前匹配并通过 onChange 回传模型', () => {
    const onChange = vi.fn();
    const { ref } = renderEditor(onChange);
    openFind(ref);
    fireEvent.change(screen.getByTestId('find-input'), { target: { value: '巷口' } });
    fireEvent.change(screen.getByTestId('find-replace-input'), { target: { value: '商店' } });

    fireEvent.click(screen.getByTestId('find-replace-one-button'));
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements[1]?.text).toBe('他走进商店，巷口的灯亮着。');
  });

  it('全部替换后模型中不再保留查询词', () => {
    const onChange = vi.fn();
    const { ref } = renderEditor(onChange);
    openFind(ref);
    fireEvent.change(screen.getByTestId('find-input'), { target: { value: '巷口' } });
    fireEvent.change(screen.getByTestId('find-replace-input'), { target: { value: '商店' } });

    fireEvent.click(screen.getByTestId('find-replace-all-button'));
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements[1]?.text).toBe('他走进商店，商店的灯亮着。');
    expect(latest.elements[2]?.text).toBe('商店在街角。');
  });

  it('替换为一步撤销：undo 后模型恢复原文', () => {
    const onChange = vi.fn();
    const { ref } = renderEditor(onChange);
    openFind(ref);
    fireEvent.change(screen.getByTestId('find-input'), { target: { value: '巷口' } });
    fireEvent.change(screen.getByTestId('find-replace-input'), { target: { value: '商店' } });
    fireEvent.click(screen.getByTestId('find-replace-all-button'));

    act(() => {
      ref.current?.executeCommand('edit.undo');
    });
    const restored = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(restored.elements[1]?.text).toBe('他走进巷口，巷口的灯亮着。');
    expect(restored.elements[2]?.text).toBe('巷口在街角。');
  });

  it('Esc 关闭浮层并把焦点还给编辑器', () => {
    const { ref, container } = renderEditor();
    openFind(ref);
    fireEvent.keyDown(screen.getByTestId('find-input'), { key: 'Escape' });
    expect(screen.queryByTestId('find-replace-bar')).toBeNull();
    const editorDom = container.querySelector('.sp-editor');
    expect(editorDom?.contains(document.activeElement)).toBe(true);
  });

  it('documentKey 变化后浮层状态重置', () => {
    const { ref, rerender } = renderEditor();
    openFind(ref);
    fireEvent.change(screen.getByTestId('find-input'), { target: { value: '巷口' } });
    expect(screen.getByTestId('find-replace-bar')).toBeTruthy();

    rerender(<ScriptEditor ref={ref} screenplay={screenplay} documentKey="k2" />);
    expect(screen.queryByTestId('find-replace-bar')).toBeNull();
  });
});

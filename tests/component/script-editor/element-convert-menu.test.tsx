// @vitest-environment jsdom
import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ELEMENT_KINDS,
  ELEMENT_KIND_LABELS,
  type ElementKind,
  type ScriptElement,
} from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';
import { ScriptEditor, type ScriptEditorHandle } from '@renderer/features/script-editor';

afterEach(cleanup);

// jsdom 不实现 elementFromPoint / getClientRects；PM 的定位与撤销后滚动需要兜底桩实现。
beforeEach(() => {
  if (typeof document.elementFromPoint !== 'function') {
    document.elementFromPoint = () => null;
  }
  if (typeof Element.prototype.getClientRects !== 'function') {
    Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
  }
  if (typeof Range !== 'undefined' && typeof Range.prototype.getClientRects !== 'function') {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => ({
      top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0,
      toJSON: () => ({}),
    });
  }
});

function el(id: string, kind: ElementKind, text: string, number?: string): ScriptElement {
  const base = { kind, id, text };
  return number === undefined ? base : { ...base, number };
}

const sp = (elements: ScriptElement[]): Screenplay => ({
  schemaVersion: 1,
  id: 'doc-1',
  meta: { title: '测试剧本' },
  elements,
});

function blocks(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll('.sp-block')] as HTMLElement[];
}

function convertItem(kind: ElementKind): HTMLElement {
  return document.querySelector(
    `[data-testid="convert-menu-item"][data-kind="${kind}"]`,
  ) as HTMLElement;
}

describe('右键元素转换菜单', () => {
  it('右键块打开转换菜单：六项顺序/编号/标签/当前项标识正确', () => {
    render(
      <ScriptEditor
        screenplay={sp([el('e1', 'action', 'one'), el('e2', 'character', 'two')])}
        documentKey="k1"
      />,
    );
    fireEvent.contextMenu(blocks(document.body)[1]!);
    expect(screen.getByTestId('convert-menu')).toBeTruthy();
    expect(screen.queryByTestId('insert-gap-menu')).toBeNull();

    const items = screen.getAllByTestId('convert-menu-item');
    expect(items).toHaveLength(ELEMENT_KINDS.length);
    items.forEach((item, index) => {
      const kind = ELEMENT_KINDS[index]!;
      expect(item.getAttribute('data-kind')).toBe(kind);
      expect(item.getAttribute('data-index')).toBe(String(index + 1).padStart(2, '0'));
      expect(item.textContent).toBe(ELEMENT_KIND_LABELS[kind]);
      const current = kind === 'character';
      expect(item.getAttribute('aria-checked')).toBe(current ? 'true' : 'false');
      if (current) expect(item.getAttribute('data-current')).toBe('true');
      else expect(item.getAttribute('data-current')).toBeNull();
    });
  });

  it('右键第二个块转为目标类型：保留文本与 id，首块不受影响，菜单关闭并触发 onChange', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('e1', 'action', 'one'), el('e2', 'character', 'two')])}
        documentKey="k1"
        onChange={onChange}
      />,
    );
    fireEvent.contextMenu(blocks(container)[1]!);
    fireEvent.click(convertItem('dialogue'));
    expect(screen.queryByTestId('convert-menu')).toBeNull();
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements.map((e) => e.kind)).toEqual(['action', 'dialogue']);
    expect(latest.elements[1]?.text).toBe('two');
    expect(latest.elements[1]?.id).toBe('e2');
    expect(latest.elements[0]?.id).toBe('e1');
  });

  it('sceneHeading 的 number 转换后清空；转回 sceneHeading 由自动补齐获得顺序号', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('e1', 'sceneHeading', 'INT. BAR', '1')])}
        documentKey="k1"
        onChange={onChange}
      />,
    );
    fireEvent.contextMenu(blocks(container)[0]!);
    fireEvent.click(convertItem('action'));
    let latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    const firstAction = latest.elements[0] as ScriptElement & { number?: string };
    expect(firstAction.kind).toBe('action');
    expect(firstAction.number).toBeUndefined();
    expect(firstAction.text).toBe('INT. BAR');

    fireEvent.contextMenu(blocks(container)[0]!);
    fireEvent.click(convertItem('sceneHeading'));
    latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    const firstHeading = latest.elements[0] as ScriptElement & { number?: string };
    expect(firstHeading.kind).toBe('sceneHeading');
    // 自动补齐：空标题按出现顺序获得序号。
    expect(firstHeading.number).toBe('1');
  });

  it('一步撤销回到原类型与原 id/文本', () => {
    const ref = createRef<ScriptEditorHandle>();
    const { container } = render(
      <ScriptEditor
        ref={ref}
        screenplay={sp([el('e1', 'action', 'one'), el('e2', 'character', 'two')])}
        documentKey="k1"
      />,
    );
    fireEvent.contextMenu(blocks(container)[1]!);
    fireEvent.click(convertItem('dialogue'));
    ref.current?.executeCommand('edit.undo');
    const model = ref.current?.getScreenplay();
    expect(model?.elements.map((e) => e.kind)).toEqual(['action', 'character']);
    expect(model?.elements[1]?.id).toBe('e2');
    expect(model?.elements[1]?.text).toBe('two');
  });

  it('点击当前类型项：只关闭菜单，不触发 onChange、不改文档', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('e1', 'action', 'one'), el('e2', 'character', 'two')])}
        documentKey="k1"
        onChange={onChange}
      />,
    );
    fireEvent.contextMenu(blocks(container)[1]!);
    fireEvent.click(convertItem('character'));
    expect(screen.queryByTestId('convert-menu')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('只读：右键块与间隙都不打开菜单', () => {
    const { container } = render(
      <ScriptEditor readOnly screenplay={sp([el('e1', 'action', 'one')])} documentKey="k1" />,
    );
    fireEvent.contextMenu(blocks(container)[0]!);
    expect(screen.queryByTestId('convert-menu')).toBeNull();
    expect(screen.queryByTestId('insert-gap-menu')).toBeNull();
    const gap = container.querySelector('[data-testid="insert-gap"]')!;
    fireEvent.contextMenu(gap);
    expect(screen.queryByTestId('insert-gap-menu')).toBeNull();
  });

  it('两个菜单互斥：右键 gap 只开插入菜单；转换菜单开着右键 gap 关掉转换菜单；插入菜单开着右键块只开转换菜单', () => {
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('e1', 'action', 'one'), el('e2', 'character', 'two')])}
        documentKey="k1"
      />,
    );
    const gap = container.querySelectorAll('[data-testid="insert-gap"]')[1]!;
    fireEvent.contextMenu(gap);
    expect(screen.getByTestId('insert-gap-menu')).toBeTruthy();
    expect(screen.queryByTestId('convert-menu')).toBeNull();

    fireEvent.contextMenu(blocks(container)[1]!);
    expect(screen.getByTestId('convert-menu')).toBeTruthy();
    expect(screen.queryByTestId('insert-gap-menu')).toBeNull();

    fireEvent.contextMenu(gap);
    expect(screen.getByTestId('insert-gap-menu')).toBeTruthy();
    expect(screen.queryByTestId('convert-menu')).toBeNull();
  });

  it('Esc 关闭菜单；外部 mousedown 关闭菜单', () => {
    const { container } = render(
      <ScriptEditor screenplay={sp([el('e1', 'action', 'one')])} documentKey="k1" />,
    );
    fireEvent.contextMenu(blocks(container)[0]!);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('convert-menu')).toBeNull();

    fireEvent.contextMenu(blocks(container)[0]!);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('convert-menu')).toBeNull();
  });

  it('方向键移动活动项 + Enter 转换成功；ArrowUp 回绕', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('e1', 'action', 'one'), el('e2', 'character', 'two')])}
        documentKey="k1"
        onChange={onChange}
      />,
    );
    fireEvent.contextMenu(blocks(container)[1]!); // character = index 2
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    let latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements[1]?.kind).toBe('parenthetical');

    // 转换后 e2 为 parenthetical（index 3）；ArrowUp 连按四次回绕到末项 transition。
    fireEvent.contextMenu(blocks(container)[1]!);
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    fireEvent.keyDown(window, { key: 'Enter' });
    latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements[1]?.kind).toBe('transition');
  });
});

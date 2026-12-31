// @vitest-environment jsdom
import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// jsdom 不实现 elementFromPoint；PM 的 mousedown 定位需要它，补一个空实现兜底。
beforeEach(() => {
  if (typeof document.elementFromPoint !== 'function') {
    document.elementFromPoint = () => null;
  }
  // jsdom 的 Range 不实现布局矩形；PM 撤销后 scrollToSelection 会调用 getClientRects/getBoundingClientRect。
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
import {
  ELEMENT_KINDS,
  ELEMENT_KIND_LABELS,
  type ElementKind,
  type ScriptElement,
} from '@core/model/element';
import { validateScreenplayInvariants } from '@core/model/invariants';
import type { Screenplay } from '@core/model/screenplay';
import { ScriptEditor, type ScriptEditorHandle } from '@renderer/features/script-editor';

afterEach(cleanup);

function gapItem(kind: ElementKind): HTMLElement {
  return document.querySelector(
    `[data-testid="insert-gap-item"][data-kind="${kind}"]`,
  ) as HTMLElement;
}

const el = (id: string, kind: ElementKind, text: string, number?: string): ScriptElement =>
  number === undefined ? { id, kind, text } : { id, kind, text, number };
const sp = (elements: ScriptElement[]): Screenplay => ({
  schemaVersion: 1,
  id: 'doc-1',
  meta: { title: '测试剧本' },
  elements,
});

function gaps(container: HTMLElement): NodeListOf<Element> {
  return container.querySelectorAll('[data-testid="insert-gap"]');
}

describe('ScriptEditor 表面', () => {
  it('空文档显示占位提示，存在一个间隙挂件', () => {
    render(<ScriptEditor screenplay={sp([])} documentKey="k1" />);
    expect(screen.getByTestId('editor-empty-hint')).toBeTruthy();
    expect(screen.getByTestId('editor-surface')).toBeTruthy();
  });

  it('点击空文档后插入 action 并通过 onChange 回传模型，meta 保留', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor screenplay={sp([])} documentKey="k1" onChange={onChange} />,
    );
    const editorDom = container.querySelector('.sp-editor') as HTMLElement;
    fireEvent.mouseDown(editorDom);
    expect(onChange).toHaveBeenCalled();
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements).toHaveLength(1);
    expect(latest.elements[0]?.kind).toBe('action');
    expect(latest.meta.title).toBe('测试剧本');
    expect(latest.id).toBe('doc-1');
  });

  it('点击空文档白色页边（非可编辑区本身）也插入带有效 id 的 action', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor screenplay={sp([])} documentKey="k1" onChange={onChange} />,
    );
    const inner = container.querySelector('.sp-editor-host-inner') as HTMLElement;
    fireEvent.mouseDown(inner, { button: 0 });
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements).toHaveLength(1);
    expect(latest.elements[0]?.kind).toBe('action');
    expect(latest.elements[0]?.id).toMatch(/^action_/);
    expect(validateScreenplayInvariants(latest)).toEqual([]);
  });

  it('右键空文档间隙不会误插 action，仍由菜单按选择插入', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor screenplay={sp([])} documentKey="k1" onChange={onChange} />,
    );
    const inner = container.querySelector('.sp-editor-host-inner') as HTMLElement;
    fireEvent.mouseDown(inner, { button: 2 });
    expect(onChange).not.toHaveBeenCalled();
    const gap = gaps(container)[0] as HTMLElement;
    fireEvent.contextMenu(gap);
    fireEvent.click(gapItem('character'));
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements.map((e) => e.kind)).toEqual(['character']);
  });

  it('空文档获得焦点 / beforeinput / 文本按键时先建带 id 的 action 块', () => {
    for (const fire of [
      (editorDom: HTMLElement) => fireEvent.focus(editorDom),
      (editorDom: HTMLElement) =>
        fireEvent(editorDom, new Event('beforeinput', { bubbles: true, cancelable: true })),
      (editorDom: HTMLElement) => fireEvent.keyDown(editorDom, { key: '甲' }),
    ]) {
      const onChange = vi.fn();
      const { container, unmount } = render(
        <ScriptEditor screenplay={sp([])} documentKey={`k-${Math.random()}`} onChange={onChange} />,
      );
      const editorDom = container.querySelector('.sp-editor') as HTMLElement;
      fire(editorDom);
      const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
      expect(latest.elements).toHaveLength(1);
      expect(latest.elements[0]?.kind).toBe('action');
      expect(latest.elements[0]?.id).toMatch(/^action_/);
      expect(validateScreenplayInvariants(latest)).toEqual([]);
      unmount();
    }
  });

  it('空文档按 Enter 插入首个 action', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor screenplay={sp([])} documentKey="k1" onChange={onChange} />,
    );
    const editorDom = container.querySelector('.sp-editor') as HTMLElement;
    fireEvent.keyDown(editorDom, { key: 'Enter' });
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements).toHaveLength(1);
    expect(latest.elements[0]?.kind).toBe('action');
  });

  it('空文档右键间隙打开菜单：六项顺序固定，选择 character 插入并关闭菜单', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor screenplay={sp([])} documentKey="k1" onChange={onChange} />,
    );
    const gap = gaps(container)[0] as HTMLElement;
    fireEvent.contextMenu(gap);

    const menu = screen.getByTestId('insert-gap-menu');
    const items = screen.getAllByTestId('insert-gap-item');
    expect(items).toHaveLength(ELEMENT_KINDS.length);
    items.forEach((item, index) => {
      expect(item.getAttribute('data-kind')).toBe(ELEMENT_KINDS[index]);
      expect(item.textContent).toBe(ELEMENT_KIND_LABELS[ELEMENT_KINDS[index]!]);
    });

    fireEvent.click(menu.querySelector('[data-kind="character"]') as HTMLElement);
    expect(screen.queryByTestId('insert-gap-menu')).toBeNull();
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements).toHaveLength(1);
    expect(latest.elements[0]?.kind).toBe('character');
  });

  it('首块前 / 中间 / 末块后间隙均可插入', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('e1', 'action', 'one'), el('e2', 'dialogue', 'two')])}
        documentKey="k1"
        onChange={onChange}
      />,
    );
    const allGaps = gaps(container);
    expect(allGaps).toHaveLength(3);
    // 首块前插入 sceneHeading
    fireEvent.contextMenu(allGaps[0] as HTMLElement);
    fireEvent.click(gapItem('sceneHeading'));
    let latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements.map((e) => e.kind)).toEqual(['sceneHeading', 'action', 'dialogue']);

    // 中间插入 transition
    fireEvent.contextMenu(gaps(container)[1] as HTMLElement);
    fireEvent.click(gapItem('transition'));
    latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements.map((e) => e.kind)).toEqual([
      'sceneHeading',
      'transition',
      'action',
      'dialogue',
    ]);

    // 末块后插入 parenthetical
    fireEvent.contextMenu(gaps(container)[gaps(container).length - 1] as HTMLElement);
    fireEvent.click(gapItem('parenthetical'));
    latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements.map((e) => e.kind)).toEqual([
      'sceneHeading',
      'transition',
      'action',
      'dialogue',
      'parenthetical',
    ]);
  });

  it('文字/块上右键打开转换菜单且不打开间隙菜单', () => {
    const { container } = render(
      <ScriptEditor screenplay={sp([el('e1', 'action', 'hello world')])} documentKey="k1" />,
    );
    const block = container.querySelector('.sp-block') as HTMLElement;
    fireEvent.contextMenu(block);
    expect(screen.queryByTestId('insert-gap-menu')).toBeNull();
    expect(screen.getByTestId('convert-menu')).toBeTruthy();
  });

  it('间隙挂件按紧随块类型带 data-next-kind，末尾与空文档间隙无该属性', () => {
    const { container } = render(
      <ScriptEditor
        screenplay={sp([
          el('e1', 'sceneHeading', 'A'),
          el('e2', 'action', 'B'),
          el('e3', 'character', 'C'),
          el('e4', 'parenthetical', 'D'),
          el('e5', 'dialogue', 'E'),
          el('e6', 'transition', 'F'),
        ])}
        documentKey="k1"
      />,
    );
    const allGaps = [...gaps(container)];
    expect(allGaps).toHaveLength(7);
    expect(allGaps.map((g) => g.getAttribute('data-next-kind'))).toEqual([
      'sceneHeading',
      'action',
      'character',
      'parenthetical',
      'dialogue',
      'transition',
      null,
    ]);

    const empty = render(<ScriptEditor screenplay={sp([])} documentKey="k2" />);
    const emptyGaps = gaps(empty.container);
    expect(emptyGaps).toHaveLength(1);
    expect(emptyGaps[0]?.getAttribute('data-next-kind')).toBeNull();
    cleanup();
  });

  it('窗口失焦菜单保持，重新聚焦后仍按原间隙插入；Esc 关闭菜单', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('e1', 'action', 'one')])}
        documentKey="k1"
        onChange={onChange}
      />,
    );
    // 末块后间隙（index 1）打开菜单
    fireEvent.contextMenu(gaps(container)[1] as HTMLElement);
    fireEvent(window, new Event('blur'));
    expect(screen.getByTestId('insert-gap-menu')).toBeTruthy();
    fireEvent(window, new Event('focus'));
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    // ArrowDown 选中第二项（action），插在末块后
    expect(latest.elements.map((e) => e.kind)).toEqual(['action', 'action']);
    expect(screen.queryByTestId('insert-gap-menu')).toBeNull();

    // Esc 关闭
    fireEvent.contextMenu(gaps(container)[0] as HTMLElement);
    expect(screen.getByTestId('insert-gap-menu')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('insert-gap-menu')).toBeNull();
  });

  it('readOnly 下命令与间隙插入被拒绝', () => {
    const ref = createRef<ScriptEditorHandle>();
    render(
      <ScriptEditor
        ref={ref}
        readOnly
        screenplay={sp([el('e1', 'action', 'one')])}
        documentKey="k1"
      />,
    );
    expect(ref.current?.executeCommand('edit.undo')).toBe(false);
    expect(ref.current?.insertElementAt(0, 'character')).toBe(false);
  });

  it('documentKey 变化时按新 screenplay 重建文档', () => {
    const { rerender } = render(
      <ScriptEditor screenplay={sp([el('e1', 'action', 'one')])} documentKey="k1" />,
    );
    rerender(<ScriptEditor screenplay={sp([el('e2', 'dialogue', 'two')])} documentKey="k2" />);
    expect(screen.getByText('two')).toBeTruthy();
    expect(screen.queryByText('one')).toBeNull();
  });

  it('ref 命令式接口：getScreenplay 返回当前模型', () => {
    const ref = createRef<ScriptEditorHandle>();
    const { container } = render(
      <ScriptEditor ref={ref} screenplay={sp([el('e1', 'action', 'one')])} documentKey="k1" />,
    );
    // Round 9 行间距：编辑区宿主行内 --sp-line-height 为 24px（12pt × 1.5），字号保持 12pt。
    const host = container.querySelector('[data-testid="editor-surface"]') as HTMLElement;
    expect(host.style.getPropertyValue('--sp-line-height')).toBe('24px');
    expect(host.style.getPropertyValue('--sp-font-size')).toBe('12pt');
    const model = ref.current?.getScreenplay();
    expect(model?.elements).toHaveLength(1);
    expect(model?.elements[0]?.text).toBe('one');
  });

  it('documentKey 不变、仅 screenplay.meta 更新（重命名）：同步新 meta、保留元素与撤销历史且不重建视图', () => {
    const ref = createRef<ScriptEditorHandle>();
    const onChange = vi.fn();
    const initial: Screenplay = {
      schemaVersion: 1,
      id: 'doc-1',
      meta: { title: '旧标题', author: '林默' },
      elements: [el('e1', 'action', 'one')],
    };
    const { container, rerender } = render(
      <ScriptEditor ref={ref} screenplay={initial} documentKey="k1" onChange={onChange} />,
    );
    const blockBefore = container.querySelector('.sp-block');
    expect(blockBefore).not.toBeNull();

    // 重命名后父层传入新 meta（元素仍是旧 props，编辑器不应据此重建文档）。
    const renamed: Screenplay = {
      ...initial,
      meta: { title: '第1集 前情轮回·天台篇', author: '林默' },
    };
    rerender(<ScriptEditor ref={ref} screenplay={renamed} documentKey="k1" onChange={onChange} />);

    // 视图未重建：块节点仍是同一 DOM 节点。
    expect(container.querySelector('.sp-block')).toBe(blockBefore);
    // 尚未编辑：getScreenplay 已带新 meta，保留当前文档元素。
    const synced = ref.current?.getScreenplay();
    expect(synced?.meta).toEqual({ title: '第1集 前情轮回·天台篇', author: '林默' });
    expect(synced?.id).toBe('doc-1');
    expect(synced?.elements.map((e) => e.text)).toEqual(['one']);

    // 重命名后继续编辑：onChange 回传新标题且保留 author，元素正常新增。
    const inserted = ref.current?.insertElementAt(1, 'dialogue');
    expect(inserted).toBe(true);
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.meta).toEqual({ title: '第1集 前情轮回·天台篇', author: '林默' });
    expect(latest.elements.map((e) => e.kind)).toEqual(['action', 'dialogue']);

    // 撤销历史未被重置：撤销后回到重命名前的首个元素（仍带新 meta）。
    const undone = ref.current?.executeCommand('edit.undo');
    expect(undone).toBe(true);
    const afterUndo = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(afterUndo.elements.map((e) => e.kind)).toEqual(['action']);
    expect(afterUndo.meta.title).toBe('第1集 前情轮回·天台篇');
  });

  it('首次挂载不触发 onChange；场景标题悬挂编号按手写值与顺序号显示', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor
        screenplay={sp([
          el('h1', 'sceneHeading', '场一', '3'),
          el('a1', 'action', '动作'),
          el('h2', 'sceneHeading', '场二'),
        ])}
        documentKey="k1"
        onChange={onChange}
      />,
    );
    expect(onChange).not.toHaveBeenCalled();
    const blocks = [...container.querySelectorAll('.sp-block')] as HTMLElement[];
    const heading1 = blocks[0]!;
    const heading2 = blocks[2]!;
    expect(heading1.getAttribute('data-scene-number')).toBe('3');
    expect(heading2.getAttribute('data-scene-number')).toBe('2');
    expect(heading1.classList.contains('sp-kind-sceneHeading')).toBe(true);
  });

  it('当前块指示唯一，落在默认选区所在首块；只读视图同样指示', () => {
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('e1', 'action', '一'), el('e2', 'character', '二')])}
        documentKey="k1"
      />,
    );
    const blocks = [...container.querySelectorAll('.sp-block')] as HTMLElement[];
    expect(blocks).toHaveLength(2);
    const current = [...container.querySelectorAll('.sp-block-current')] as HTMLElement[];
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(blocks[0]);
    expect(current[0]!.classList.contains('sp-block-current')).toBe(true);
  });

  it('转换为场景标题后自动补齐顺序号，重排命令通过 ref 一步覆盖手写编号', () => {
    const ref = createRef<ScriptEditorHandle>();
    const onChange = vi.fn();
    const { container } = render(
      <ScriptEditor
        ref={ref}
        screenplay={sp([
          el('h1', 'sceneHeading', 'A', 'x'),
          el('a1', 'action', '动作'),
          el('h2', 'sceneHeading', 'B'),
          el('h3', 'sceneHeading', 'C', '20'),
        ])}
        documentKey="k1"
        onChange={onChange}
      />,
    );

    const ok = ref.current?.executeCommand('element.renumberScenes');
    expect(ok).toBe(true);
    const model = ref.current?.getScreenplay();
    expect(model?.elements.map((e) => (e as { number?: string }).number)).toEqual([
      '1',
      undefined,
      '2',
      '3',
    ]);
    const blocks = [...container.querySelectorAll('.sp-block')] as HTMLElement[];
    expect(blocks.map((b) => b.getAttribute('data-scene-number'))).toEqual(['1', null, '2', '3']);
    expect(onChange).toHaveBeenCalled();
  });

  it('readOnly 下当前块指示仍随选区渲染，命令被拒绝', () => {
    const ref = createRef<ScriptEditorHandle>();
    const { container } = render(
      <ScriptEditor
        ref={ref}
        readOnly
        screenplay={sp([el('e1', 'action', '一')])}
        documentKey="k1"
      />,
    );
    expect(ref.current?.executeCommand('element.renumberScenes')).toBe(false);
    expect(container.querySelectorAll('.sp-block-current')).toHaveLength(1);
  });
});

describe('ScriptEditor：Delete 删除显式块选择快捷键', () => {
  const elements = [
    el('a1', 'action', '第一段'),
    el('a2', 'action', '第二段'),
    el('a3', 'action', '第三段'),
  ];

  function mountEditor(readOnly = false) {
    const onChange = vi.fn();
    const ref = createRef<ScriptEditorHandle>();
    const renderResult = render(
      <ScriptEditor
        ref={ref}
        screenplay={sp(elements)}
        documentKey="k-delete-shortcut"
        readOnly={readOnly}
        onChange={onChange}
      />,
    );
    const blocks = () => [...renderResult.container.querySelectorAll('.sp-block')] as HTMLElement[];
    const editorDom = renderResult.container.querySelector('.sp-editor') as HTMLElement;
    return { onChange, ref, blocks, editorDom, ...renderResult };
  }

  function plainSelect(block: HTMLElement): void {
    fireEvent.mouseDown(block, { button: 0 });
  }

  function shiftSelect(block: HTMLElement): void {
    fireEvent.mouseDown(block, { button: 0, shiftKey: true });
  }

  it('显式选中单个块后按 Delete 删除该块（编辑区焦点路径）', () => {
    const { onChange, blocks, editorDom, ref } = mountEditor();
    const first = blocks()[0]!;
    plainSelect(first);
    shiftSelect(first);
    expect(document.querySelectorAll('.sp-block-multi-selected')).toHaveLength(1);

    fireEvent.keyDown(editorDom, { key: 'Delete' });
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements.map((e) => e.id)).toEqual(['a2', 'a3']);
    expect(ref.current?.getScreenplay().elements).toHaveLength(2);
  });

  it('显式选中多个块后按 Delete 删除全部所选（编辑器外兜底路径）', async () => {
    const { onChange, blocks, ref } = mountEditor();
    plainSelect(blocks()[0]!);
    shiftSelect(blocks()[1]!);
    await screen.findByTestId('batch-toolbar');
    expect(screen.getByTestId('batch-count-label').textContent).toBe('已选 2 个元素块');

    // 焦点回到 body，走 window keydown 兜底路径删除。
    fireEvent.keyDown(document.body, { key: 'Delete' });
    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements.map((e) => e.id)).toEqual(['a3']);
    expect(ref.current?.getScreenplay().elements).toHaveLength(1);
  });

  it('删除显式多选后一步撤销恢复全部块', async () => {
    const { blocks, ref } = mountEditor();
    plainSelect(blocks()[0]!);
    shiftSelect(blocks()[1]!);
    await screen.findByTestId('batch-toolbar');

    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(ref.current?.getScreenplay().elements).toHaveLength(1);

    expect(ref.current?.executeCommand('edit.undo')).toBe(true);
    expect(ref.current?.getScreenplay().elements.map((e) => e.id)).toEqual(['a1', 'a2', 'a3']);
  });

  it('无显式选择（普通光标）时按 Delete 不删除整块', () => {
    const { blocks, editorDom, ref } = mountEditor();
    const before = blocks().length;
    fireEvent.keyDown(editorDom, { key: 'Delete' });
    expect(blocks()).toHaveLength(before);
    expect(ref.current?.getScreenplay().elements).toHaveLength(3);
  });

  it('焦点位于输入框时按 Delete 不删除块', async () => {
    const { blocks, ref } = mountEditor();
    plainSelect(blocks()[0]!);
    shiftSelect(blocks()[1]!);
    await screen.findByTestId('batch-toolbar');

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { key: 'Delete' });
    expect(ref.current?.getScreenplay().elements).toHaveLength(3);
    input.remove();
  });

  it('模态对话框打开时按 Delete 不删除块', async () => {
    const { blocks, ref } = mountEditor();
    plainSelect(blocks()[0]!);
    shiftSelect(blocks()[1]!);
    await screen.findByTestId('batch-toolbar');

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(ref.current?.getScreenplay().elements).toHaveLength(3);
    dialog.remove();
  });

  it('只读态下按 Delete 不删除块', () => {
    const { onChange, editorDom, ref } = mountEditor(true);
    fireEvent.keyDown(editorDom, { key: 'Delete' });
    expect(onChange).not.toHaveBeenCalled();
    expect(ref.current?.getScreenplay().elements).toHaveLength(3);
  });

  it('Ctrl/Cmd/Alt/Shift + Delete 修饰键组合不触发删除', async () => {
    const { blocks, ref } = mountEditor();
    plainSelect(blocks()[0]!);
    shiftSelect(blocks()[1]!);
    await screen.findByTestId('batch-toolbar');

    for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const) {
      fireEvent.keyDown(document.body, { key: 'Delete', [mod]: true });
    }
    expect(ref.current?.getScreenplay().elements).toHaveLength(3);
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ElementKind, ScriptElement } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';
import { SceneNavigator } from '@renderer/features/script-editor/components/SceneNavigator';
import type { SceneDropPosition } from '@renderer/features/script-editor/scene-nav/scene-ops';

afterEach(cleanup);

const el = (id: string, kind: ElementKind, text: string, number?: string): ScriptElement =>
  number === undefined ? { id, kind, text } : { id, kind, text, number };

const screenplay: Screenplay = {
  schemaVersion: 1,
  id: 'doc-1',
  meta: { title: '测试剧本' },
  elements: [
    el('h1', 'sceneHeading', 'INT. 便利店 - 夜'),
    el('a1', 'action', '货架上摆着饮料'),
    el('h2', 'sceneHeading', 'INT. 后巷 - 日'),
    el('a2', 'action', '雨后的台阶'),
    el('h3', 'sceneHeading', 'EXT. 街道 - 夜'),
  ],
};

function dndTransfer() {
  return {
    setData: vi.fn(),
    getData: vi.fn(() => ''),
    effectAllowed: '',
    dropEffect: '',
  } as unknown as DataTransfer;
}

function renderNavigator(overrides?: Partial<Parameters<typeof SceneNavigator>[0]>) {
  const onJump = vi.fn();
  const onMoveUp = vi.fn();
  const onMoveDown = vi.fn();
  const onDuplicate = vi.fn();
  const onDelete = vi.fn();
  const onReorder = vi.fn();
  const onClose = vi.fn();
  const utils = render(
    <SceneNavigator
      screenplay={screenplay}
      activeElementId="h2"
      onJump={onJump}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
      onDuplicate={onDuplicate}
      onDelete={onDelete}
      onReorder={onReorder}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { onJump, onMoveUp, onMoveDown, onDuplicate, onDelete, onReorder, onClose, ...utils };
}

function rows(): HTMLElement[] {
  return screen.getAllByTestId('scene-nav-row');
}

describe('SceneNavigator 场景大纲', () => {
  it('按文档顺序列出场景，显示场号 / 标题 / 字数与计数', () => {
    renderNavigator();
    expect(screen.getByTestId('scene-nav-count').textContent).toBe('3 场');
    const list = screen.getByTestId('scene-nav-list');
    expect(list).toBeTruthy();
    expect(rows().map((row) => row.getAttribute('data-scene-index'))).toEqual(['0', '2', '4']);
    expect(rows().map((row) => row.getAttribute('data-scene-number'))).toEqual(['1', '2', '3']);
    expect(rows()[0]?.querySelector('.scene-nav-title')?.textContent).toBe('INT. 便利店 - 夜');
  });

  it('当前场高亮：仅活动行 data-active=true', () => {
    renderNavigator();
    const [first, second, third] = rows();
    expect(first?.getAttribute('data-active')).toBe('false');
    expect(second?.getAttribute('data-active')).toBe('true');
    expect(third?.getAttribute('data-active')).toBe('false');
  });

  it('点击场景行回调定位到标题元素', () => {
    const { onJump } = renderNavigator();
    fireEvent.click(rows()[1]!.querySelector('[data-testid="scene-nav-item"]')!);
    expect(onJump).toHaveBeenCalledWith('h2');
  });

  it('上移 / 下移 / 复制 / 删除按钮回调对应场景索引', () => {
    const { onMoveUp, onMoveDown, onDuplicate, onDelete } = renderNavigator();
    const [first, , third] = rows();

    fireEvent.click(first!.querySelector('[data-testid="scene-item-move-down"]')!);
    expect(onMoveDown).toHaveBeenCalledWith(0);

    fireEvent.click(third!.querySelector('[data-testid="scene-item-move-up"]')!);
    expect(onMoveUp).toHaveBeenCalledWith(4);

    fireEvent.click(rows()[1]!.querySelector('[data-testid="scene-item-duplicate"]')!);
    expect(onDuplicate).toHaveBeenCalledWith(2);

    fireEvent.click(rows()[1]!.querySelector('[data-testid="scene-item-delete"]')!);
    expect(onDelete).toHaveBeenCalledWith(2);
  });

  it('边界禁用：第一场不能上移，最后一场不能下移', () => {
    renderNavigator();
    const [first, , third] = rows();
    expect(
      (first!.querySelector('[data-testid="scene-item-move-up"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (third!.querySelector('[data-testid="scene-item-move-down"]') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('关闭按钮回调 onClose', () => {
    const { onClose } = renderNavigator();
    fireEvent.click(screen.getByTestId('scene-nav-close-button'));
    expect(onClose).toHaveBeenCalled();
  });

  it('拖拽排序：dragStart 写 mime，drop 回调 onReorder(源, 目标, 位置)', () => {
    const { onReorder } = renderNavigator();
    const transfer = dndTransfer();
    const [first, second] = rows();

    fireEvent.dragStart(first!, { dataTransfer: transfer });
    fireEvent.dragOver(second!, { dataTransfer: transfer });
    fireEvent.drop(second!, { dataTransfer: transfer });

    expect(onReorder).toHaveBeenCalledWith(0, 2, 'after' satisfies SceneDropPosition);
    expect(second!.classList.contains('is-drop-target')).toBe(false);
  });

  it('空文档：显示「打开剧本后显示场景」', () => {
    renderNavigator({ screenplay: null, activeElementId: null });
    expect(screen.getByTestId('scene-nav-empty').textContent).toBe('打开剧本后显示场景');
  });

  it('有元素但无场景标题：显示转换提示', () => {
    renderNavigator({
      screenplay: {
        schemaVersion: 1,
        id: 'doc-1',
        meta: { title: '测试剧本' },
        elements: [el('a1', 'action', '一段旁白')],
      },
      activeElementId: null,
    });
    expect(screen.getByTestId('scene-nav-empty').textContent).toBe(
      '还没有场景标题。把元素转换为「场景标题」后会在这里列出。',
    );
  });
});

// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Menu, type MenuEntry, type MenuProps } from '@renderer/ui/menu';

const ITEMS: MenuEntry[] = [
  { id: 'open', label: '打开' },
  { id: 'rename', label: '重命名' },
  { id: 'delete', label: '删除', danger: true, separatorBefore: true },
];

function renderMenu(items: readonly MenuEntry[], overrides?: Partial<MenuProps>) {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  render(
    <Menu
      items={items}
      onSelect={onSelect}
      onClose={onClose}
      position={{ x: 100, y: 100 }}
      testId="test-menu"
      {...overrides}
    />,
  );
  return { onSelect, onClose };
}

describe('Menu', () => {
  it('渲染菜单项与分隔线；点击项调用 onSelect 并关闭', () => {
    const { onSelect, onClose } = renderMenu(ITEMS);

    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(3);
    expect(screen.getByRole('separator')).toBeTruthy();

    fireEvent.click(items[1]!);
    expect(onSelect).toHaveBeenCalledWith('rename');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('方向键循环导航，Enter 选中当前高亮项', () => {
    const { onSelect, onClose } = renderMenu(ITEMS);

    const items = screen.getAllByRole('menuitem');
    fireEvent.keyDown(screen.getByTestId('test-menu'), { key: 'ArrowDown' });
    expect(items[1]!.dataset.selected).toBe('true');
    fireEvent.keyDown(screen.getByTestId('test-menu'), { key: 'ArrowDown' });
    expect(items[2]!.dataset.selected).toBe('true');

    fireEvent.keyDown(screen.getByTestId('test-menu'), { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('delete');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Home / End 跳转首尾项', () => {
    const { onSelect } = renderMenu(ITEMS);
    const items = screen.getAllByRole('menuitem');

    fireEvent.keyDown(screen.getByTestId('test-menu'), { key: 'End' });
    expect(items[2]!.dataset.selected).toBe('true');
    fireEvent.keyDown(screen.getByTestId('test-menu'), { key: 'Home' });
    expect(items[0]!.dataset.selected).toBe('true');

    fireEvent.keyDown(screen.getByTestId('test-menu'), { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('open');
  });

  it('Esc 关闭；点击菜单外部关闭', () => {
    const { onClose } = renderMenu(ITEMS);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    const outside = vi.fn();
    renderMenu(ITEMS, { onClose: outside });
    fireEvent.mouseDown(document.body);
    expect(outside).toHaveBeenCalledTimes(1);
  });

  it('禁用项被方向键跳过，点击不触发选择', () => {
    const items: MenuEntry[] = [
      { id: 'open', label: '打开' },
      { id: 'hidden', label: '不可用', disabled: true },
      { id: 'delete', label: '删除', danger: true },
    ];
    const { onSelect } = renderMenu(items);

    const rendered = screen.getAllByRole('menuitem');
    expect(rendered[1]!.getAttribute('aria-disabled')).toBe('true');

    fireEvent.keyDown(screen.getByTestId('test-menu'), { key: 'ArrowDown' });
    expect(rendered[2]!.dataset.selected).toBe('true');

    fireEvent.click(rendered[1]!);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('锚点超出视口时自动夹取到 8px 边距内', () => {
    renderMenu(ITEMS, { position: { x: 1200, y: 900 } });
    const menu = screen.getByTestId('test-menu');

    const estimatedWidth = 208;
    const estimatedHeight = ITEMS.length * 32 + 8;
    const expectedLeft = Math.min(
      Math.max(1200 - estimatedWidth - 8, 8),
      window.innerWidth - estimatedWidth - 8,
    );
    const expectedTop = Math.min(
      Math.max(900 - estimatedHeight - 8, 8),
      window.innerHeight - estimatedHeight - 8,
    );

    expect(menu.style.left).toBe(`${expectedLeft}px`);
    expect(menu.style.top).toBe(`${expectedTop}px`);
  });
});

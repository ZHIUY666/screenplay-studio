// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatchToolbar } from '@renderer/features/script-editor/multiselect/components/BatchToolbar';

afterEach(cleanup);

function renderToolbar(overrides: Partial<Parameters<typeof BatchToolbar>[0]> = {}) {
  const callbacks = {
    onMoveUp: vi.fn(),
    onMoveDown: vi.fn(),
    onDelete: vi.fn(),
    onConvert: vi.fn(),
    onClear: vi.fn(),
  };
  render(
    <BatchToolbar count={3} readOnly={false} canMoveUp canMoveDown {...callbacks} {...overrides} />,
  );
  return callbacks;
}

describe('批量工具条', () => {
  it('显示已选数量与各操作按钮', () => {
    renderToolbar();
    expect(screen.getByTestId('batch-count-label').textContent).toBe('已选 3 个元素块');
    expect(screen.getByTestId('batch-move-up-button')).toBeTruthy();
    expect(screen.getByTestId('batch-move-down-button')).toBeTruthy();
    expect(screen.getByTestId('batch-delete-button')).toBeTruthy();
    expect(screen.getByTestId('batch-clear-button')).toBeTruthy();
    expect(screen.getByTestId('batch-convert-sceneHeading')).toBeTruthy();
    expect(screen.getByTestId('batch-convert-action')).toBeTruthy();
    expect(screen.getByTestId('batch-convert-character')).toBeTruthy();
    expect(screen.getByTestId('batch-convert-parenthetical')).toBeTruthy();
    expect(screen.getByTestId('batch-convert-dialogue')).toBeTruthy();
    expect(screen.getByTestId('batch-convert-transition')).toBeTruthy();
  });

  it('点击上移 / 下移 / 清除触发对应回调', () => {
    const cb = renderToolbar();
    fireEvent.click(screen.getByTestId('batch-move-up-button'));
    expect(cb.onMoveUp).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('batch-move-down-button'));
    expect(cb.onMoveDown).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('batch-clear-button'));
    expect(cb.onClear).toHaveBeenCalledTimes(1);
  });

  it('点击转换按钮传入目标类型', () => {
    const cb = renderToolbar();
    fireEvent.click(screen.getByTestId('batch-convert-dialogue'));
    expect(cb.onConvert).toHaveBeenCalledWith('dialogue');
  });

  it('到达边界时上移 / 下移按钮禁用', () => {
    renderToolbar({ canMoveUp: false, canMoveDown: false });
    expect((screen.getByTestId('batch-move-up-button') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('batch-move-down-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('只读时操作按钮禁用', () => {
    renderToolbar({ readOnly: true });
    expect((screen.getByTestId('batch-delete-button') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('batch-convert-action') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('batch-move-up-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('显示 Delete 快捷键提示，删除按钮附带 title 说明', () => {
    renderToolbar();
    expect(screen.getByTestId('batch-delete-button').getAttribute('title')).toBe(
      '删除所选（Delete）',
    );
    expect(document.querySelector('.sp-batch-hint')?.textContent).toContain('Delete 删除所选');
  });
});

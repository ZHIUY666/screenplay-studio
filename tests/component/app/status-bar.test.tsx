// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createAppError } from '@application/errors';
import type { SaveStatus } from '@application/use-cases/script/autosave-script';
import { StatusBar } from '@renderer/ui/status-bar';

const TEXT: Record<SaveStatus, string> = {
  saved: '已保存',
  dirty: '待保存',
  saving: '保存中…',
  error: '保存失败',
  conflict: '外部已修改',
};

describe('StatusBar', () => {
  it.each(['saved', 'dirty', 'saving'] as const)('渲染 %s 状态文案与 data-status', (status) => {
    render(<StatusBar status={status} />);
    const bar = screen.getByTestId('save-status');
    expect(bar.dataset.status).toBe(status);
    expect(bar.textContent).toContain(TEXT[status]);
  });

  it('error 状态显示错误码、短编号与可点击的重试按钮', () => {
    const error = createAppError({ code: 'SAVE_FAILED', traceId: 'tr_123456789', retryable: true });
    const onRetry = vi.fn();
    render(<StatusBar status="error" error={error} onRetry={onRetry} />);
    const bar = screen.getByTestId('save-status');
    expect(bar.dataset.status).toBe('error');
    expect(bar.textContent).toContain('SAVE_FAILED');
    expect(bar.textContent).toContain('编号 456789');
    const retry = screen.getByTestId('retry-save-button');
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('conflict 状态显示处理冲突按钮', () => {
    const onOpenConflict = vi.fn();
    render(<StatusBar status="conflict" onOpenConflict={onOpenConflict} />);
    const bar = screen.getByTestId('save-status');
    expect(bar.dataset.status).toBe('conflict');
    expect(bar.textContent).toContain('外部已修改');
    fireEvent.click(screen.getByTestId('resolve-conflict-button'));
    expect(onOpenConflict).toHaveBeenCalledTimes(1);
  });
});

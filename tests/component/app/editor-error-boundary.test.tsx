// @vitest-environment jsdom
import { type ReactElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EditorErrorBoundary } from '@renderer/pages/script-editor/editor-error-boundary';
import { TEST_SCREENPLAY } from '../../fixtures/fake-services';

function Boom(): ReactElement {
  throw new Error('editor boom');
}

describe('EditorErrorBoundary（编辑器级兜底）', () => {
  it('渲染异常时显示兜底：重新加载回调、复制按钮存在', () => {
    const onReload = vi.fn();
    render(
      <EditorErrorBoundary getScreenplay={() => TEST_SCREENPLAY} onReload={onReload}>
        <Boom />
      </EditorErrorBoundary>,
    );

    expect(screen.getByTestId('editor-error-boundary').textContent).toContain('界面出现异常');
    fireEvent.click(screen.getByTestId('editor-error-reload'));
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('editor-error-copy')).toBeDefined();
  });

  it('复制当前全文：剪贴板可用时写入序列化文本', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    render(
      <EditorErrorBoundary getScreenplay={() => TEST_SCREENPLAY} onReload={() => undefined}>
        <Boom />
      </EditorErrorBoundary>,
    );

    fireEvent.click(screen.getByTestId('editor-error-copy'));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('%title 测试剧本'));
  });
});

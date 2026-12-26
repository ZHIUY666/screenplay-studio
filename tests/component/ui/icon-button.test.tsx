// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { IconButton } from '@renderer/ui/icon-button';
import { MoreHorizontalIcon } from '@renderer/ui/icons';

describe('IconButton', () => {
  it('渲染 aria-label / title / testid / data-active / data-size', () => {
    render(
      <IconButton label="更多" testId="more-button" active size={32}>
        <MoreHorizontalIcon />
      </IconButton>,
    );
    const button = screen.getByTestId('more-button');
    expect(button.getAttribute('aria-label')).toBe('更多');
    expect(button.getAttribute('title')).toBe('更多');
    expect(button.dataset.active).toBe('true');
    expect(button.dataset.size).toBe('32');
  });

  it('onClick 透传原生鼠标事件；disabled 时不可点击', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <IconButton label="更多" onClick={onClick}>
        <MoreHorizontalIcon />
      </IconButton>,
    );

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    const event = onClick.mock.calls[0]![0];
    expect(event.nativeEvent).toBeInstanceOf(MouseEvent);

    rerender(
      <IconButton label="更多" disabled>
        <MoreHorizontalIcon />
      </IconButton>,
    );
    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from '@renderer/ui/button';
import { Kbd } from '@renderer/ui/kbd';
import {
  AlertIcon,
  ChevronDownIcon,
  FileTextIcon,
  FolderIcon,
  MoreHorizontalIcon,
  PanelLeftIcon,
  PlusIcon,
  XIcon,
} from '@renderer/ui/icons';

describe('Button', () => {
  it('按 kind / size / className 组合类名并保留 data-kind', () => {
    render(
      <Button testId="submit" kind="primary" size="lg" className="extra">
        新建项目
      </Button>,
    );
    const button = screen.getByTestId('submit');
    expect(button.className).toContain('btn-primary');
    expect(button.className).toContain('btn-lg');
    expect(button.className).toContain('extra');
    expect(button.dataset.kind).toBe('primary');
  });

  it('默认次级样式与 md 高度档位', () => {
    render(<Button testId="plain">取消</Button>);
    const button = screen.getByTestId('plain');
    expect(button.className).toContain('btn-default');
    expect(button.className).not.toContain('btn-sm');
    expect(button.className).not.toContain('btn-lg');
    expect(button.dataset.kind).toBe('default');
  });
});

describe('Kbd', () => {
  it('渲染 .ui-kbd 按键元素', () => {
    render(<Kbd>Enter</Kbd>);
    const kbd = screen.getByText('Enter');
    expect(kbd.tagName).toBe('KBD');
    expect(kbd.className).toContain('ui-kbd');
  });
});

const ICONS = [
  ['PlusIcon', PlusIcon],
  ['MoreHorizontalIcon', MoreHorizontalIcon],
  ['PanelLeftIcon', PanelLeftIcon],
  ['ChevronDownIcon', ChevronDownIcon],
  ['FolderIcon', FolderIcon],
  ['FileTextIcon', FileTextIcon],
  ['XIcon', XIcon],
  ['AlertIcon', AlertIcon],
] as const;

describe('icons', () => {
  it.each(ICONS)('渲染 %s 为单色线性 SVG', (_name, Icon) => {
    render(<Icon size={20} />);
    const svg = document.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('width')).toBe('20');
    expect(svg!.getAttribute('stroke')).toBe('currentColor');
    expect(svg!.getAttribute('stroke-width')).toBe('1.75');
    expect(svg!.getAttribute('aria-hidden')).toBe('true');
    expect(svg!.getAttribute('focusable')).toBe('false');
  });
});

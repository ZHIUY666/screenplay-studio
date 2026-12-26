// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { US_FEATURE_PRESET, type LayoutDocument, type LayoutLine } from '@core/layout';
import { PaginatedPreview } from '@renderer/features/export/paginated-preview/PaginatedPreview';

function line(partial: Partial<LayoutLine>): LayoutLine {
  return {
    elementId: 'e1',
    kind: 'action',
    text: '动作行',
    xIn: 1.5,
    yIn: 1,
    widthIn: 6,
    fontFamily: 'Courier',
    fontSizePt: 12,
    alignment: 'left',
    lineIndexInElement: 0,
    ...partial,
  };
}

const DOC: LayoutDocument = {
  presetId: 'us-feature',
  pageWidthIn: 8.5,
  pageHeightIn: 11,
  pages: [
    { pageNumber: 1, lines: [line({ text: '第一页' })], pageNumberText: null },
    {
      pageNumber: 2,
      lines: [line({ elementId: 'e2', kind: 'dialogue', text: '第二页', xIn: 2.5, widthIn: 3.5 })],
      pageNumberText: '2',
    },
  ],
};

describe('PaginatedPreview', () => {
  it('渲染页面数量与行定位样式', () => {
    render(<PaginatedPreview layout={DOC} preset={US_FEATURE_PRESET} />);
    expect(screen.getByTestId('preview-pane')).toBeTruthy();
    expect(screen.getAllByTestId('preview-page')).toHaveLength(2);
    const lines = screen.getAllByTestId('preview-line');
    expect(lineStyle(lines[0]!)).toEqual({ left: '1.5in', top: '1in', width: '6in' });
    expect(lineStyle(lines[1]!)).toEqual({ left: '2.5in', top: '1in', width: '3.5in' });
  });

  it('页码文本仅出现在有 pageNumberText 的页面', () => {
    render(<PaginatedPreview layout={DOC} preset={US_FEATURE_PRESET} />);
    const pages = screen.getAllByTestId('preview-page');
    expect(pages[0]!.querySelector('[data-testid="preview-page-number"]')).toBeNull();
    expect(pages[1]!.querySelector('[data-testid="preview-page-number"]')?.textContent).toBe('2');
  });
});

function lineStyle(el: HTMLElement): { left: string; top: string; width: string } {
  return { left: el.style.left, top: el.style.top, width: el.style.width };
}

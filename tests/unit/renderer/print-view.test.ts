import { describe, expect, it } from 'vitest';
import { US_FEATURE_PRESET, type LayoutDocument, type LayoutLine } from '@core/layout';
import { renderPrintHtml, escapeHtml } from '@renderer/features/export/print-view';

function line(partial: Partial<LayoutLine>): LayoutLine {
  return {
    elementId: 'e1',
    kind: 'action',
    text: '动作',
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

function makeDocument(): LayoutDocument {
  return {
    presetId: 'us-feature',
    pageWidthIn: 8.5,
    pageHeightIn: 11,
    pages: [
      {
        pageNumber: 1,
        lines: [line({ text: '你好，世界' })],
        pageNumberText: null,
      },
      {
        pageNumber: 2,
        lines: [
          line({
            elementId: 'e',
            kind: 'dialogue',
            text: "<script>alert('x')</script>",
            xIn: 2.5,
            widthIn: 3.5,
          }),
        ],
        pageNumberText: '2',
      },
    ],
  };
}

const SECTION_MARKER = '<section class="sp-page';

describe('renderPrintHtml', () => {
  it('输出 @page 与纸张尺寸', () => {
    const html = renderPrintHtml(makeDocument(), US_FEATURE_PRESET);
    expect(html).toContain('@page');
    expect(html).toContain('8.5in 11in');
  });

  it('每页一个 section，数量与 LayoutDocument 一致', () => {
    const html = renderPrintHtml(makeDocument(), US_FEATURE_PRESET);
    const sectionCount = html.split(SECTION_MARKER).length - 1;
    expect(sectionCount).toBe(2);
  });

  it('行定位与字体样式写入内联样式', () => {
    const html = renderPrintHtml(makeDocument(), US_FEATURE_PRESET);
    expect(html).toContain('left:1.5in');
    expect(html).toContain('top:1in');
    expect(html).toContain('font-size:12pt');
    expect(html).toContain('width:6in');
  });

  it('转义 HTML 文本，不产生 script 标签', () => {
    const html = renderPrintHtml(makeDocument(), US_FEATURE_PRESET);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;/script&gt;');
    expect(html).not.toMatch(/<script/i);
  });

  it('页码仅在 pageNumberText 非空时出现', () => {
    const html = renderPrintHtml(makeDocument(), US_FEATURE_PRESET);
    const parts = html.split(SECTION_MARKER);
    const firstPage = parts[1] ?? '';
    const secondPage = parts[2] ?? '';
    expect(firstPage).not.toContain('sp-page-number');
    expect(secondPage).toContain('sp-page-number');
    expect(secondPage).toContain('>2<');
  });

  it('不含外部资源、脚本或远程引用', () => {
    const html = renderPrintHtml(makeDocument(), US_FEATURE_PRESET);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/\ssrc=/);
    expect(html).not.toMatch(/\shref=/);
    expect(html).not.toMatch(/url\(/i);
  });
});

describe('escapeHtml', () => {
  it('转义 & < > " 单引号', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});

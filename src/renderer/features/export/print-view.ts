import type { LayoutDocument, LayoutPreset } from '@core/layout/types';

/** 转义 HTML 正文与属性文本；必须覆盖 `& < > " '`，防止正文里的标签被解析。 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 由 LayoutDocument 生成自包含的只读打印 HTML（内联样式、无脚本、无外链、无远程字体）。
 * 只包含正文行与页码，不带剧本标题 / 作者等元数据。预览与 PDF 导出共用同一份排版结果。
 */
export function renderPrintHtml(layout: LayoutDocument, preset: LayoutPreset): string {
  const { page, font, pageNumber } = preset;

  const pagesHtml = layout.pages
    .map((p, index) => {
      const linesHtml = p.lines
        .map(
          (line) =>
            `<div class="sp-line sp-kind-${line.kind}" style="position:absolute;left:${line.xIn}in;top:${line.yIn}in;font-size:${line.fontSizePt}pt;white-space:pre;width:${line.widthIn}in;text-align:${line.alignment};">${escapeHtml(line.text)}</div>`,
        )
        .join('\n');
      const numberHtml = p.pageNumberText
        ? `<div class="sp-page-number" style="position:absolute;top:${pageNumber.topIn}in;right:${pageNumber.rightIn}in;font-size:${pageNumber.fontSizePt}pt;">${escapeHtml(p.pageNumberText)}</div>`
        : '';
      const lastClass = index === layout.pages.length - 1 ? ' sp-page-last' : '';
      return `<section class="sp-page${lastClass}" data-page="${p.pageNumber}">${linesHtml}${numberHtml}</section>`;
    })
    .join('\n');

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8" />',
    '<style>',
    `@page { size: ${layout.pageWidthIn}in ${layout.pageHeightIn}in; margin: 0; }`,
    'html,body{margin:0;padding:0;}',
    `.sp-page{position:relative;width:${page.widthIn}in;height:${page.heightIn}in;overflow:hidden;page-break-after:always;break-after:page;background:#fff;color:#000;font-family:${font.family};font-size:${font.sizePt}pt;}`,
    '.sp-page-last{page-break-after:auto;break-after:auto;}',
    '.sp-line.sp-kind-sceneHeading{font-weight:700;}',
    '.sp-page-number{position:absolute;}',
    '</style>',
    '</head>',
    `<body>${pagesHtml}</body>`,
    '</html>',
  ].join('\n');
}

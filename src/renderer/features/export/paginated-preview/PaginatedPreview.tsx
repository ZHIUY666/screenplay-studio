import type { LayoutDocument, LayoutPreset } from '@core/layout/types';

export interface PaginatedPreviewProps {
  readonly layout: LayoutDocument;
  readonly preset: LayoutPreset;
}

/**
 * 分页预览：直接消费 LayoutDocument，按英寸坐标绝对定位每行；
 * 与 PDF 打印 HTML 共用同一排版结果，不另写缩进 / 分页规则。
 */
export function PaginatedPreview({ layout, preset }: PaginatedPreviewProps) {
  return (
    <div className="preview-pane" data-testid="preview-pane">
      {layout.pages.map((page) => (
        <section
          key={page.pageNumber}
          data-testid="preview-page"
          className="sp-page-preview"
          style={{ width: `${layout.pageWidthIn}in`, height: `${layout.pageHeightIn}in` }}
        >
          {page.lines.map((line) => (
            <div
              key={line.elementId}
              data-testid="preview-line"
              className={`sp-line-preview sp-kind-${line.kind}`}
              style={{
                left: `${line.xIn}in`,
                top: `${line.yIn}in`,
                width: `${line.widthIn}in`,
                fontFamily: line.fontFamily,
                fontSize: `${line.fontSizePt}pt`,
                textAlign: line.alignment,
                whiteSpace: 'pre',
              }}
            >
              {line.text}
            </div>
          ))}
          {page.pageNumberText ? (
            <div
              data-testid="preview-page-number"
              className="sp-page-preview-number"
              style={{
                top: `${preset.pageNumber.topIn}in`,
                right: `${preset.pageNumber.rightIn}in`,
                fontSize: `${preset.pageNumber.fontSizePt}pt`,
              }}
            >
              {page.pageNumberText}
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}

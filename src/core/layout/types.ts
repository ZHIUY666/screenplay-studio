import type { ElementKind } from '../model/element';

/** 长度单位：英寸（排版层所有坐标/尺寸字段都带 In 后缀，表示英寸）。 */
export type Inches = number;

/** 文本测量的样式输入（字体族为 CSS font-family 栈，可能包含 CJK 回退字体）。 */
export interface MeasureStyle {
  readonly fontFamily: string;
  readonly fontSizePt: number;
}

/**
 * 注入式文本测量：返回文本在给定样式下的排版宽度（单位：英寸）。
 * 生产环境使用 CanvasTextMeasurer；测试使用固定宽度表，保证排版确定、快速。
 * 禁止在排版引擎里用 `text.length * 常数` 估算（CJK 回退字体不是等宽 10 CPI）。
 */
export type MeasureText = (text: string, style: MeasureStyle) => number;

export interface ElementIndent {
  /** 距纸张左边缘的缩进（英寸）。 */
  readonly leftIn: Inches;
  /** 文本栏宽度（英寸）。 */
  readonly widthIn: Inches;
  readonly alignment: 'left' | 'right';
}

export interface LayoutFont {
  /** CSS font-family 栈（主字体 + 拉丁回退 + 等宽 CJK 回退 + monospace）。 */
  readonly family: string;
  readonly sizePt: number;
  /** 行高（英寸）。12pt 行高 = 1/6 in。 */
  readonly lineHeightIn: Inches;
}

export interface PageMetrics {
  readonly widthIn: Inches;
  readonly heightIn: Inches;
  readonly marginTopIn: Inches;
  readonly marginBottomIn: Inches;
  readonly marginLeftIn: Inches;
  readonly marginRightIn: Inches;
}

export interface PageNumberStyle {
  /** 从第几页开始显示页码（第 2 页起，即 startOnPage = 2）。 */
  readonly startOnPage: number;
  readonly topIn: Inches;
  readonly rightIn: Inches;
  readonly fontSizePt: number;
}

export interface KeepRules {
  /** 跨页拆分时页底至少保留的行数。 */
  readonly minLinesAtPageBottom: number;
  /** 跨页拆分时页顶至少保留的行数。 */
  readonly minLinesAtPageTop: number;
  /** 场景标题至少与下一个块的首几行同页。 */
  readonly headingWithNextLines: number;
  /** 角色名与后续台词至少同页的行数（角色名 + 前两行）。 */
  readonly characterWithNextLines: number;
  /** 表演提示至少与后续对白同页的行数。 */
  readonly parentheticalWithNextLines: number;
}

export interface LayoutPreset {
  readonly id: string;
  readonly name: string;
  readonly page: PageMetrics;
  readonly font: LayoutFont;
  readonly indents: Readonly<Record<ElementKind, ElementIndent>>;
  /** 每类元素前的段前空行数（页首不叠加空行，由分页器丢弃）。 */
  readonly spacingBeforeLines: Readonly<Record<ElementKind, number>>;
  readonly pageNumber: PageNumberStyle;
  readonly keepRules: KeepRules;
}

/** 分页后的一行文本。坐标为英寸，原点为纸张左上角，`yIn` 是行盒顶部。 */
export interface LayoutLine {
  readonly elementId: string;
  readonly kind: ElementKind;
  readonly text: string;
  readonly xIn: Inches;
  readonly yIn: Inches;
  /** 该行文本测量宽度（英寸）。 */
  readonly widthIn: Inches;
  readonly fontFamily: string;
  readonly fontSizePt: number;
  readonly alignment: 'left' | 'right';
  /** 该行在该元素内的行序号（从 0 开始）。 */
  readonly lineIndexInElement: number;
}

export interface LayoutPage {
  /** 从 1 开始的页码。 */
  readonly pageNumber: number;
  readonly lines: readonly LayoutLine[];
  /** 右上角页码文本（按预设从第 N 页起显示）；不显示时为 null。 */
  readonly pageNumberText: string | null;
}

/** 分页结果：预览与 PDF 导出必须消费同一份 LayoutDocument。 */
export interface LayoutDocument {
  readonly presetId: string;
  readonly pageWidthIn: Inches;
  readonly pageHeightIn: Inches;
  readonly pages: readonly LayoutPage[];
}
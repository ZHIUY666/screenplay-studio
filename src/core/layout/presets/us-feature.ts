import type { LayoutPreset } from '../types';

/**
 * 美式电影剧本默认预设（规格见 docs/spec/us-feature-layout.md）。
 *
 * 所有数值是预设默认值，不散落成组件里的魔法数：
 * - 纸张：US Letter 8.5 × 11 in；边距 上 1.0 / 下 1.0 / 左 1.5 / 右 1.0 in
 * - 字体：Courier Prime / Courier New 12pt，中文回退等宽 CJK 字体；行高 12pt (1/6 in)
 * - 场景标题、动作：左 1.5 in，宽 6.0 in；角色名：左 3.7 in，宽 2.3 in；
 *   表演提示：左 3.1 in，宽 2.0 in；对白：左 2.5 in，宽 3.5 in；
 *   转场：在内容区（左 1.5 in，宽 6.0 in）内右对齐到 7.5 in
 * - 页码：从第 2 页开始，右上角距顶 0.5 in
 * - 垂直排版：从顶边距 1.0 in 起，内容区高 9.0 in（= 54 行/页）
 */
export const US_FEATURE_FONT_FAMILY =
  '"Courier Prime", "Courier New", "Sarasa Mono SC", "Noto Sans Mono CJK SC", "Microsoft YaHei", monospace';

export const US_FEATURE_PRESET: LayoutPreset = {
  id: 'us-feature',
  name: '美式电影剧本（US Feature）',
  page: {
    widthIn: 8.5,
    heightIn: 11,
    marginTopIn: 1.0,
    marginBottomIn: 1.0,
    marginLeftIn: 1.5,
    marginRightIn: 1.0,
  },
  font: {
    family: US_FEATURE_FONT_FAMILY,
    sizePt: 12,
    lineHeightIn: 1 / 6,
  },
  indents: {
    sceneHeading: { leftIn: 1.5, widthIn: 6.0, alignment: 'left' },
    action: { leftIn: 1.5, widthIn: 6.0, alignment: 'left' },
    character: { leftIn: 3.7, widthIn: 2.3, alignment: 'left' },
    parenthetical: { leftIn: 3.1, widthIn: 2.0, alignment: 'left' },
    dialogue: { leftIn: 2.5, widthIn: 3.5, alignment: 'left' },
    transition: { leftIn: 1.5, widthIn: 6.0, alignment: 'right' },
  },
  spacingBeforeLines: {
    sceneHeading: 1,
    action: 1,
    character: 1,
    parenthetical: 0,
    dialogue: 0,
    transition: 1,
  },
  pageNumber: {
    startOnPage: 2,
    topIn: 0.5,
    rightIn: 1.0,
    fontSizePt: 12,
  },
  keepRules: {
    minLinesAtPageBottom: 2,
    minLinesAtPageTop: 2,
    headingWithNextLines: 1,
    characterWithNextLines: 2,
    parentheticalWithNextLines: 1,
  },
};
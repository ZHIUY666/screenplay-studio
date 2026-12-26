import type { ElementKind, ScriptElement } from '../model/element';
import type { Screenplay } from '../model/screenplay';
import type {
  LayoutDocument,
  LayoutLine,
  LayoutPage,
  LayoutPreset,
  MeasureStyle,
  MeasureText,
} from './types';
import { wrapElementText, type WrappedLine } from './wrap-text';

/** 一个可参与分页决策的排版块：空文本元素不构成为块。 */
interface Block {
  readonly element: ScriptElement;
  readonly kind: ElementKind;
  /** 段前空行数（页首由分页器丢弃，不产生行）。 */
  readonly spacingBefore: number;
  readonly lines: readonly WrappedLine[];
}

/** 块在当前页的放置决策：整放 / 拆分 / 移到下一页。 */
type Placement =
  | { readonly action: 'whole' }
  | { readonly action: 'split'; readonly splitCount: number }
  | { readonly action: 'next' };

/**
 * 分页引擎（纯函数，不碰 DOM / Canvas / PDF / 时间 / 随机数）。
 *
 * 输入：领域剧本、排版预设、注入式文本测量。输出带英寸坐标的 `LayoutDocument`，
 * 预览与 PDF 导出必须消费同一份结果。
 *
 * 必备分页规则（都有单元测试）：
 * 1. 场景标题不能孤零零留在页底，至少与后一个块的首行同页（headingWithNextLines）；
 * 2. 角色名与后续台词的前两行同页（characterWithNextLines）；表演提示不与后面的对白分开；
 * 3. 动作和对白跨页拆分时，页底与页顶都至少保留 minLinesAtPageBottom / Top 行；
 *    小于两者之和的块永不拆分；
 * 4. 页首不出现无意义的段前空行；块因 keep 规则整体下移时，前导空行不留在上一页页尾；
 * 5. 空剧本返回 1 页空白页（pages 长度至少为 1）；
 * 6. 页码从预设 pageNumber.startOnPage 起显示（pageNumberText）。
 *
 * 约束：行宽超过栏宽时按字符/词贪心换行（优先在空格处断行，CJK 可在任意字符处断行）；
 * 文本中的 `\n` 是块内硬换行，不做合并；空文本元素不产生行、不占行槽。
 */
export function paginate(
  screenplay: Screenplay,
  preset: LayoutPreset,
  measureText: MeasureText,
): LayoutDocument {
  const { page, font, pageNumber } = preset;
  const style: MeasureStyle = { fontFamily: font.family, fontSizePt: font.sizePt };
  const linesPerPage = Math.max(
    1,
    Math.floor(
      (page.heightIn - page.marginTopIn - page.marginBottomIn) / font.lineHeightIn + 1e-9,
    ),
  );

  const blocks = buildBlocks(screenplay.elements, preset, measureText, style);

  if (blocks.length === 0) {
    return {
      presetId: preset.id,
      pageWidthIn: page.widthIn,
      pageHeightIn: page.heightIn,
      pages: [makeEmptyPage(1, pageNumber.startOnPage)],
    };
  }

  const pages: LayoutPage[] = [];
  let current = { slotsUsed: 0, lines: [] as LayoutLine[] };
  let currentPageNumber = 1;

  const openNewPage = (): void => {
    pages.push(makePage(current, currentPageNumber, pageNumber.startOnPage));
    current = { slotsUsed: 0, lines: [] };
    currentPageNumber += 1;
  };

  let blockIndex = 0;
  while (blockIndex < blocks.length) {
    const block = blocks[blockIndex]!;
    const placement = decidePlacement(
      block,
      blocks,
      blockIndex,
      current.slotsUsed,
      linesPerPage,
      preset,
    );
    if (placement.action === 'next') {
      openNewPage();
      continue;
    }
    if (placement.action === 'split') {
      placeLines(
        block,
        block.lines.slice(0, placement.splitCount),
        current,
        preset,
        style,
        measureText,
      );
      openNewPage();
      placeLines(
        block,
        block.lines.slice(placement.splitCount),
        current,
        preset,
        style,
        measureText,
        /* continuation: 跨页续接不再叠加段前空行 */ false,
      );
      blockIndex += 1;
      continue;
    }
    placeLines(block, block.lines, current, preset, style, measureText);
    blockIndex += 1;
  }
  pages.push(makePage(current, currentPageNumber, pageNumber.startOnPage));

  return {
    presetId: preset.id,
    pageWidthIn: page.widthIn,
    pageHeightIn: page.heightIn,
    pages,
  };
}

function buildBlocks(
  elements: readonly ScriptElement[],
  preset: LayoutPreset,
  measureText: MeasureText,
  style: MeasureStyle,
): Block[] {
  const blocks: Block[] = [];
  for (const element of elements) {
    if (element.text === '') {
      continue;
    }
    const indent = preset.indents[element.kind];
    const lines = wrapElementText(element.text, indent.widthIn, measureText, style);
    blocks.push({
      element,
      kind: element.kind,
      spacingBefore: preset.spacingBeforeLines[element.kind],
      lines,
    });
  }
  return blocks;
}

function decidePlacement(
  block: Block,
  blocks: readonly Block[],
  index: number,
  slotsUsed: number,
  linesPerPage: number,
  preset: LayoutPreset,
): Placement {
  const { keepRules } = preset;
  const spacing = slotsUsed === 0 ? 0 : block.spacingBefore;
  const available = linesPerPage - slotsUsed;
  const keepFollow = countKeepFollowingLines(blocks, index, keepRules);
  const wholeNeeded = spacing + block.lines.length + keepFollow;

  if (available >= wholeNeeded) {
    return { action: 'whole' };
  }

  const nonSplittable =
    block.lines.length < keepRules.minLinesAtPageBottom + keepRules.minLinesAtPageTop;
  if (!nonSplittable && keepFollow === 0) {
    const availAfterSpacing = available - spacing;
    if (
      availAfterSpacing >= keepRules.minLinesAtPageBottom &&
      availAfterSpacing < block.lines.length
    ) {
      return { action: 'split', splitCount: availAfterSpacing };
    }
  }

  // 新页面仍放不下整块（单块长于一页）：兜底整放，避免无限换页；属异常输入。
  if (slotsUsed === 0) {
    return { action: 'whole' };
  }
  return { action: 'next' };
}

/** 统计必须与当前块留在同一页的后续块行数（keep 规则前瞻，不放置这些行）。 */
function countKeepFollowingLines(
  blocks: readonly Block[],
  index: number,
  keepRules: LayoutPreset['keepRules'],
): number {
  const block = blocks[index]!;
  switch (block.kind) {
    case 'sceneHeading': {
      const next = blocks[index + 1];
      if (!next) {
        return 0;
      }
      return Math.min(keepRules.headingWithNextLines, next.lines.length);
    }
    case 'character': {
      let total = 0;
      let next = index + 1;
      while (
        next < blocks.length &&
        (blocks[next]!.kind === 'parenthetical' || blocks[next]!.kind === 'dialogue')
      ) {
        total += blocks[next]!.lines.length;
        if (total >= keepRules.characterWithNextLines) {
          return keepRules.characterWithNextLines;
        }
        next += 1;
      }
      return Math.min(total, keepRules.characterWithNextLines);
    }
    case 'parenthetical': {
      const next = blocks[index + 1];
      if (!next || next.kind !== 'dialogue') {
        return 0;
      }
      return Math.min(keepRules.parentheticalWithNextLines, next.lines.length);
    }
    default:
      return 0;
  }
}

function placeLines(
  block: Block,
  lines: readonly WrappedLine[],
  current: { slotsUsed: number; lines: LayoutLine[] },
  preset: LayoutPreset,
  style: MeasureStyle,
  measureText: MeasureText,
  applySpacing: boolean = true,
): void {
  if (applySpacing && current.slotsUsed > 0) {
    current.slotsUsed += block.spacingBefore;
  }
  for (const wrapped of lines) {
    current.lines.push(createLine(block, wrapped, current.slotsUsed, preset, style, measureText));
    current.slotsUsed += 1;
  }
}

function createLine(
  block: Block,
  wrapped: WrappedLine,
  slot: number,
  preset: LayoutPreset,
  style: MeasureStyle,
  measureText: MeasureText,
): LayoutLine {
  const indent = preset.indents[block.kind];
  const widthIn = measureText(wrapped.text, style);
  const xIn =
    indent.alignment === 'right'
      ? Math.max(indent.leftIn, indent.leftIn + indent.widthIn - widthIn)
      : indent.leftIn;
  return {
    elementId: block.element.id,
    kind: block.kind,
    text: wrapped.text,
    xIn,
    yIn: preset.page.marginTopIn + slot * preset.font.lineHeightIn,
    widthIn,
    fontFamily: preset.font.family,
    fontSizePt: preset.font.sizePt,
    alignment: indent.alignment,
    lineIndexInElement: wrapped.lineIndexInElement,
  };
}

function makePage(
  current: { slotsUsed: number; lines: LayoutLine[] },
  pageNumber: number,
  startOnPage: number,
): LayoutPage {
  return {
    pageNumber,
    lines: current.lines,
    pageNumberText: pageNumber >= startOnPage ? String(pageNumber) : null,
  };
}

function makeEmptyPage(pageNumber: number, startOnPage: number): LayoutPage {
  return {
    pageNumber,
    lines: [],
    pageNumberText: pageNumber >= startOnPage ? String(pageNumber) : null,
  };
}

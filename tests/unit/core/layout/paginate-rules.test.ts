import { describe, expect, it } from 'vitest';
import { paginate } from '@core/layout/paginate';
import { US_FEATURE_PRESET } from '@core/layout/presets/us-feature';
import type { LayoutDocument, LayoutPreset } from '@core/layout/types';
import { createFixedMeasurer } from '../../../fixtures/fixed-measure';
import { makeElement, makeScreenplay } from './layout-test-helpers';

const measure = createFixedMeasurer();

/** 构造一个指定每页行数的测试预设（保持 US 边距 / 字体，只调整纸张高度与 keep 规则）。 */
function presetWithLinesPerPage(
  lines: number,
  keepRules?: Partial<LayoutPreset['keepRules']>,
): LayoutPreset {
  const lineHeight = US_FEATURE_PRESET.font.lineHeightIn;
  return {
    ...US_FEATURE_PRESET,
    page: {
      ...US_FEATURE_PRESET.page,
      heightIn:
        US_FEATURE_PRESET.page.marginTopIn + lines * lineHeight + US_FEATURE_PRESET.page.marginBottomIn,
    },
    keepRules: { ...US_FEATURE_PRESET.keepRules, ...keepRules },
  };
}

/** 返回包含指定元素 id 的页码（0 起）列表。 */
function pageIndicesFor(doc: LayoutDocument, elementId: string): number[] {
  const indices: number[] = [];
  doc.pages.forEach((page, index) => {
    if (page.lines.some((line) => line.elementId === elementId)) {
      indices.push(index);
    }
  });
  return indices;
}

function linesOf(doc: LayoutDocument, pageIndex: number, elementId: string) {
  return doc.pages[pageIndex]!.lines.filter((line) => line.elementId === elementId);
}

describe('分页规则', () => {
  it('页首不叠加段前空行：第一个元素的首行落在内容区顶部', () => {
    const doc = paginate(
      makeScreenplay([makeElement('a1', 'action', '首行动作')]),
      presetWithLinesPerPage(6),
      measure,
    );
    const first = doc.pages[0]!.lines[0]!;
    expect(first.yIn).toBeCloseTo(US_FEATURE_PRESET.page.marginTopIn, 9);
  });

  it('场景标题页底保护：标题不与后续动作分离，放不下则整体移到下一页', () => {
    const doc = paginate(
      makeScreenplay([
        makeElement('f1', 'action', '填充动作'),
        makeElement('h1', 'sceneHeading', 'INT. 便利店 - 夜'),
        makeElement('a1', 'action', '后续动作描述'),
      ]),
      presetWithLinesPerPage(3),
      measure,
    );
    expect(pageIndicesFor(doc, 'f1')).toEqual([0]);
    expect(pageIndicesFor(doc, 'h1')).toEqual([1]);
    expect(pageIndicesFor(doc, 'a1')).toEqual([1]);
  });

  it('角色名与前两行台词保护：页底放不下角色名 + 两行台词时整体移到下一页', () => {
    const doc = paginate(
      makeScreenplay([
        makeElement('f1', 'action', '填充动作'),
        makeElement('c1', 'character', '店员'),
        makeElement('d1', 'dialogue', '第一行台词\n第二行台词\n第三行台词'),
      ]),
      presetWithLinesPerPage(4),
      measure,
    );
    expect(pageIndicesFor(doc, 'f1')).toEqual([0]);
    expect(pageIndicesFor(doc, 'c1')).toEqual([1]);
    expect(pageIndicesFor(doc, 'd1')).toEqual([1]);
    expect(linesOf(doc, 1, 'd1')).toHaveLength(3);
  });

  it('parenthetical 与后续对白首行同页；连带角色名放不下时一起下移', () => {
    const doc = paginate(
      makeScreenplay([
        makeElement('f1', 'action', '填充动作'),
        makeElement('p1', 'parenthetical', '（头也不抬）'),
        makeElement('d1', 'dialogue', '一句台词'),
      ]),
      presetWithLinesPerPage(2),
      measure,
    );
    expect(pageIndicesFor(doc, 'f1')).toEqual([0]);
    expect(pageIndicesFor(doc, 'p1')).toEqual([1]);
    expect(pageIndicesFor(doc, 'd1')).toEqual([1]);

    const withCharacter = paginate(
      makeScreenplay([
        makeElement('f1', 'action', '填充动作'),
        makeElement('c1', 'character', '店员'),
        makeElement('p1', 'parenthetical', '（头也不抬）'),
        makeElement('d1', 'dialogue', '一句台词'),
      ]),
      presetWithLinesPerPage(3),
      measure,
    );
    expect(pageIndicesFor(withCharacter, 'c1')).toEqual([1]);
    expect(pageIndicesFor(withCharacter, 'p1')).toEqual([1]);
    expect(pageIndicesFor(withCharacter, 'd1')).toEqual([1]);
  });

  it('4 行以上普通块可跨页拆分，页底 / 页顶各保留至少 2 行', () => {
    const doc = paginate(
      makeScreenplay([
        makeElement('f1', 'action', '填充动作'),
        makeElement('a1', 'action', '一\n二\n三\n四\n五\n六'),
      ]),
      presetWithLinesPerPage(5),
      measure,
    );
    const bottom = linesOf(doc, 0, 'a1');
    const top = linesOf(doc, 1, 'a1');
    expect(bottom).toHaveLength(3);
    expect(top).toHaveLength(3);
    expect(bottom.length).toBeGreaterThanOrEqual(2);
    expect(top.length).toBeGreaterThanOrEqual(2);
    expect(bottom.map((line) => line.lineIndexInElement)).toEqual([0, 1, 2]);
    expect(top.map((line) => line.lineIndexInElement)).toEqual([3, 4, 5]);
  });

  it('不超过 3 行的块永不拆分，放不下整块下移', () => {
    const doc = paginate(
      makeScreenplay([
        makeElement('f1', 'action', '填充动作'),
        makeElement('a1', 'action', '一\n二\n三'),
      ]),
      presetWithLinesPerPage(4),
      measure,
    );
    expect(pageIndicesFor(doc, 'f1')).toEqual([0]);
    expect(pageIndicesFor(doc, 'a1')).toEqual([1]);
    expect(linesOf(doc, 1, 'a1')).toHaveLength(3);
  });

  it('块剩余 1 行槽位时整块下移，不留 1 行孤行在页底', () => {
    const doc = paginate(
      makeScreenplay([
        makeElement('f1', 'action', '填充动作'),
        makeElement('f2', 'action', '填充动作二'),
        makeElement('a1', 'action', '一\n二\n三\n四'),
      ]),
      presetWithLinesPerPage(4),
      measure,
    );
    expect(pageIndicesFor(doc, 'f1')).toEqual([0]);
    expect(pageIndicesFor(doc, 'f2')).toEqual([0]);
    expect(pageIndicesFor(doc, 'a1')).toEqual([1]);
    expect(linesOf(doc, 1, 'a1')).toHaveLength(4);
  });

  it('长对白跨页拆分', () => {
    const doc = paginate(
      makeScreenplay([
        makeElement('f1', 'action', '填充动作'),
        makeElement('d1', 'dialogue', '一\n二\n三\n四\n五\n六'),
      ]),
      presetWithLinesPerPage(4),
      measure,
    );
    expect(linesOf(doc, 0, 'd1')).toHaveLength(3);
    expect(linesOf(doc, 1, 'd1')).toHaveLength(3);
  });

  it('多页连续排版，每页行数不超过行槽数', () => {
    const elements = Array.from({ length: 20 }, (_, i) =>
      makeElement(`f${i}`, 'action', `填充动作 ${i}`),
    );
    const doc = paginate(makeScreenplay(elements), presetWithLinesPerPage(6), measure);
    expect(doc.pages.length).toBeGreaterThanOrEqual(3);
    for (const page of doc.pages) {
      expect(page.lines.length).toBeLessThanOrEqual(6);
    }
  });

  it('空剧本返回 1 页空白页', () => {
    const doc = paginate(makeScreenplay([]), US_FEATURE_PRESET, measure);
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0]!.lines).toEqual([]);
    expect(doc.pages[0]!.pageNumberText).toBeNull();
  });

  it('全部为空文本元素时仍返回 1 页空白页', () => {
    const doc = paginate(
      makeScreenplay([
        makeElement('e1', 'action', ''),
        makeElement('e2', 'dialogue', ''),
        makeElement('e3', 'transition', ''),
      ]),
      US_FEATURE_PRESET,
      measure,
    );
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0]!.lines).toEqual([]);
  });

  it('页码从第 2 页起显示：第 1 页 null，其后为页码字符串', () => {
    const elements = Array.from({ length: 20 }, (_, i) =>
      makeElement(`f${i}`, 'action', `填充动作 ${i}`),
    );
    const doc = paginate(makeScreenplay(elements), presetWithLinesPerPage(6), measure);
    expect(doc.pages[0]!.pageNumberText).toBeNull();
    expect(doc.pages[1]!.pageNumberText).toBe('2');
    expect(doc.pages[2]!.pageNumberText).toBe('3');
  });
});

describe('几何不变量', () => {
  it('每页行 yIn 不重叠且落在内容区内，行序号与槽位一致', () => {
    const elements = [
      makeElement('h1', 'sceneHeading', 'INT. 便利店 - 夜'),
      makeElement('a1', 'action', '白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。'),
      makeElement('c1', 'character', '店员'),
      makeElement('p1', 'parenthetical', '（头也不抬）'),
      makeElement('d1', 'dialogue', '欢迎光临。\n第二句对白'),
      makeElement('t1', 'transition', 'CUT TO:'),
      ...Array.from({ length: 12 }, (_, i) => makeElement(`f${i}`, 'action', `填充 ${i}`)),
    ];
    const doc = paginate(makeScreenplay(elements), presetWithLinesPerPage(6), measure);
    const { page: metrics, font } = US_FEATURE_PRESET;
    for (const layoutPage of doc.pages) {
      let previousY = -Infinity;
      for (const line of layoutPage.lines) {
        expect(line.yIn).toBeGreaterThanOrEqual(metrics.marginTopIn - 1e-9);
        expect(line.yIn + font.lineHeightIn).toBeLessThanOrEqual(
          metrics.heightIn - metrics.marginBottomIn + 1e-9,
        );
        expect(line.yIn).toBeGreaterThan(previousY);
        previousY = line.yIn;
      }
    }
  });
});

describe('纯函数与确定性', () => {
  it('同样输入两次调用结果深度相等，且不修改入参元素流', () => {
    const elements = [
      makeElement('h1', 'sceneHeading', 'INT. 便利店 - 夜'),
      makeElement('a1', 'action', '白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。'),
      makeElement('c1', 'character', '店员'),
      makeElement('d1', 'dialogue', '欢迎光临。'),
      makeElement('t1', 'transition', 'CUT TO:'),
    ];
    const screenplay = makeScreenplay(elements);
    const first = paginate(screenplay, US_FEATURE_PRESET, measure);
    const second = paginate(screenplay, US_FEATURE_PRESET, measure);
    expect(second).toEqual(first);
    expect(screenplay.elements).toHaveLength(elements.length);
  });
});

describe('性能', () => {
  it('3000 个动作元素排版在 1500ms 内完成，页数与槽位公式一致', () => {
    const elements = Array.from({ length: 3000 }, (_, i) =>
      makeElement(`a${i}`, 'action', '填充动作'),
    );
    const start = Date.now();
    const doc = paginate(makeScreenplay(elements), US_FEATURE_PRESET, measure);
    const elapsed = Date.now() - start;

    const linesPerPage = Math.floor(
      (US_FEATURE_PRESET.page.heightIn -
        US_FEATURE_PRESET.page.marginTopIn -
        US_FEATURE_PRESET.page.marginBottomIn) /
        US_FEATURE_PRESET.font.lineHeightIn,
    );
    // 首个块段前空行被丢弃，其后每个动作占 1 空行 + 1 文本行。
    const totalSlots = 1 + 2 * (elements.length - 1);
    expect(doc.pages).toHaveLength(Math.ceil(totalSlots / linesPerPage));
    expect(elapsed).toBeLessThan(1500);
  });
});

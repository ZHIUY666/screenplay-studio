import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { paginate } from '@core/layout/paginate';
import { US_FEATURE_PRESET } from '@core/layout/presets/us-feature';
import { parseScreenplay } from '@core/screenplay-format/parser';
import { createFixedMeasurer } from '../../../fixtures/fixed-measure';
import type { ElementKind } from '@core/model/element';
import { makeElement, makeScreenplay } from './layout-test-helpers';

/**
 * 与 examples/night-shift.screenplay 等价的手写元素流（Part 1 解析器并行期间先用手写对象；
 * 解析器落地后可补一条从文件解析的用例）。
 */
function nightShiftElements() {
  return [
    makeElement('s01', 'sceneHeading', 'INT. 便利店 - 夜', { number: '1' }),
    makeElement('a01', 'action', '白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。'),
    makeElement('c01', 'character', '店员'),
    makeElement('p01', 'parenthetical', '（头也不抬）'),
    makeElement('d01', 'dialogue', '欢迎光临。'),
    makeElement('a02', 'action', '门铃响。没有人进来。'),
    makeElement('c02', 'character', '店员'),
    makeElement('d02', 'dialogue', '……有人吗？'),
    makeElement('t01', 'transition', 'CUT TO:'),
  ];
}

describe('美式版式黄金快照（固定测量表）', () => {
  const measure = createFixedMeasurer();
  const doc = paginate(makeScreenplay(nightShiftElements()), US_FEATURE_PRESET, measure);

  it('US 预设每页 54 行槽，文档携带预设 id 与纸张尺寸', () => {
    const { page, font } = US_FEATURE_PRESET;
    const linesPerPage = Math.floor(
      (page.heightIn - page.marginTopIn - page.marginBottomIn) / font.lineHeightIn,
    );
    expect(linesPerPage).toBe(54);
    expect(doc.presetId).toBe(US_FEATURE_PRESET.id);
    expect(doc.pageWidthIn).toBe(page.widthIn);
    expect(doc.pageHeightIn).toBe(page.heightIn);
  });

  it('短剧本全部落在第 1 页', () => {
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0]!.lines).toHaveLength(9);
  });

  it('首行坐标：场景标题 x=1.5、y=1.0', () => {
    const first = doc.pages[0]!.lines[0]!;
    expect(first.kind).toBe('sceneHeading');
    expect(first.xIn).toBeCloseTo(1.5, 9);
    expect(first.yIn).toBeCloseTo(1.0, 9);
  });

  it('各类角色元素缩进符合预设：character 3.7 / parenthetical 3.1 / dialogue 2.5', () => {
    const lineOf = (kind: ElementKind) =>
      doc.pages[0]!.lines.find((line) => line.kind === kind)!;
    expect(lineOf('character').xIn).toBeCloseTo(3.7, 9);
    expect(lineOf('parenthetical').xIn).toBeCloseTo(3.1, 9);
    expect(lineOf('dialogue').xIn).toBeCloseTo(2.5, 9);
  });

  it('转场右对齐到内容右边界 7.5 in', () => {
    const transition = doc.pages[0]!.lines.find((line) => line.kind === 'transition')!;
    expect(transition.alignment).toBe('right');
    expect(transition.xIn + transition.widthIn).toBeCloseTo(7.5, 9);
  });

  it('相邻行 yIn 差为行高整数倍（中间可隔段前空行），字体族与字号来自预设', () => {
    const lines = doc.pages[0]!.lines;
    const lineHeight = US_FEATURE_PRESET.font.lineHeightIn;
    for (let i = 1; i < lines.length; i += 1) {
      const delta = lines[i]!.yIn - lines[i - 1]!.yIn;
      const slots = Math.round(delta / lineHeight);
      expect(slots).toBeGreaterThanOrEqual(1);
      expect(delta).toBeCloseTo(slots * lineHeight, 9);
    }
    for (const line of lines) {
      expect(line.fontFamily).toBe(US_FEATURE_PRESET.font.family);
      expect(line.fontSizePt).toBe(US_FEATURE_PRESET.font.sizePt);
    }
  });

  it('第 1 页不显示页码', () => {
    expect(doc.pages[0]!.pageNumberText).toBeNull();
  });

  it('从 examples/night-shift.screenplay 解析后排版与手写等价快照一致', () => {
    const text = readFileSync(
      new URL('../../../../examples/night-shift.screenplay', import.meta.url),
      'utf8',
    );
    const parsed = parseScreenplay(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.screenplay.elements).toHaveLength(nightShiftElements().length);

    const parsedDoc = paginate(parsed.screenplay, US_FEATURE_PRESET, measure);
    const handWrittenDoc = paginate(makeScreenplay(nightShiftElements()), US_FEATURE_PRESET, measure);
    expect(parsedDoc).toEqual(handWrittenDoc);
  });
});

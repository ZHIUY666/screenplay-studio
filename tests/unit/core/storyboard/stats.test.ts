import { describe, expect, it } from 'vitest';
import { buildStoryboardView } from '@core/storyboard/scene-link';
import {
  formatDurationHuman,
  storyboardDurationStats,
  sumShotDuration,
  UNLINKED_DURATION_KEY,
} from '@core/storyboard/stats';
import { makeScreenplay, heading, makeShot, makeStoryboard } from './helpers';

describe('formatDurationHuman', () => {
  it('0 / 不足 1 分钟输出秒', () => {
    expect(formatDurationHuman(0)).toBe('0 秒');
    expect(formatDurationHuman(45)).toBe('45 秒');
  });

  it('分钟以上秒补零到 2 位', () => {
    expect(formatDurationHuman(65)).toBe('1 分 05 秒');
    expect(formatDurationHuman(125)).toBe('2 分 05 秒');
  });

  it('小时以上时分秒均补零', () => {
    expect(formatDurationHuman(3723)).toBe('1 小时 02 分 03 秒');
    expect(formatDurationHuman(3603)).toBe('1 小时 00 分 03 秒');
  });

  it('非有限数 / 负数按 0，四舍五入到整秒', () => {
    expect(formatDurationHuman(-10)).toBe('0 秒');
    expect(formatDurationHuman(Number.NaN)).toBe('0 秒');
    expect(formatDurationHuman(Number.POSITIVE_INFINITY)).toBe('0 秒');
    expect(formatDurationHuman(59.4)).toBe('59 秒');
    expect(formatDurationHuman(59.6)).toBe('1 分 00 秒');
  });
});

describe('sumShotDuration', () => {
  it('合计合法时长，忽略非有限数与负数', () => {
    expect(
      sumShotDuration([
        { durationSec: 3 },
        { durationSec: 5 },
        { durationSec: -2 },
        { durationSec: Number.NaN },
      ]),
    ).toBe(8);
  });

  it('空列表合计为 0', () => {
    expect(sumShotDuration([])).toBe(0);
  });
});

describe('storyboardDurationStats', () => {
  it('关联 / 未关联合计与各场景时长分组', () => {
    const screenplay = makeScreenplay([heading('h1', '场一'), heading('h2', '场二')]);
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', durationSec: 4 }),
      makeShot({ id: 'b', sceneRef: 'h1', durationSec: 6 }),
      makeShot({ id: 'c', sceneRef: 'h2', durationSec: 5 }),
      makeShot({ id: 'u', sceneRef: null, durationSec: 3 }),
    ]);
    const view = buildStoryboardView(screenplay, storyboard);
    const stats = storyboardDurationStats(view);
    expect(stats.linkedSec).toBe(15);
    expect(stats.unlinkedSec).toBe(3);
    expect(stats.totalSec).toBe(18);
    expect(stats.sceneDurations.get('h1')).toBe(10);
    expect(stats.sceneDurations.get('h2')).toBe(5);
    expect(stats.sceneDurations.get(UNLINKED_DURATION_KEY)).toBe(3);
  });

  it('空场景组记 0；全部关联时不设未关联键', () => {
    const screenplay = makeScreenplay([heading('h1', '场一'), heading('h2', '场二')]);
    const storyboard = makeStoryboard([makeShot({ id: 'a', sceneRef: 'h1', durationSec: 4 })]);
    const view = buildStoryboardView(screenplay, storyboard);
    const stats = storyboardDurationStats(view);
    expect(stats.sceneDurations.get('h2')).toBe(0);
    expect(stats.sceneDurations.has(UNLINKED_DURATION_KEY)).toBe(false);
    expect(stats.unlinkedSec).toBe(0);
  });
});

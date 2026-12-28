import { describe, expect, it } from 'vitest';
import {
  DAILY_GOAL_DEFAULT,
  DAILY_GOAL_MAX,
  DAILY_GOAL_MIN,
  emptyDailyWriting,
  localDateKey,
  normalizeDailyGoal,
  normalizeDailyWriting,
  recordDailyWords,
  type DailyWritingRecord,
} from '@core/stats/daily-writing';

const TODAY = '2026-12-28';

describe('localDateKey', () => {
  it('返回本地时区 YYYY-MM-DD，补零', () => {
    const key = localDateKey(new Date(2026, 11, 28, 9, 30).getTime());
    expect(key).toBe('2026-12-28');
  });
});

describe('normalizeDailyWriting', () => {
  it('保留当日合法基线', () => {
    const record: DailyWritingRecord = { date: TODAY, baselines: { 'p:1': 120 } };
    expect(normalizeDailyWriting(record, TODAY)).toEqual(record);
  });

  it('损坏结构 / 缺字段归一为空记录', () => {
    expect(normalizeDailyWriting(null, TODAY)).toEqual(emptyDailyWriting(TODAY));
    expect(normalizeDailyWriting({ date: TODAY }, TODAY)).toEqual(emptyDailyWriting(TODAY));
    expect(normalizeDailyWriting({ date: TODAY, baselines: { a: 'x' } }, TODAY)).toEqual({
      date: TODAY,
      baselines: {},
    });
  });

  it('跨日记录不保留旧基线', () => {
    const record: DailyWritingRecord = { date: '2026-12-27', baselines: { 'p:1': 120 } };
    expect(normalizeDailyWriting(record, TODAY)).toEqual(emptyDailyWriting(TODAY));
  });
});

describe('recordDailyWords', () => {
  it('首次记录建立基线，今日字数为 0（打开旧文件不计入）', () => {
    const record = emptyDailyWriting(TODAY);
    const next = recordDailyWords(record, { today: TODAY, key: 'p:1', currentWords: 120 });
    expect(next.todayWords).toBe(0);
    expect(next.record.baselines['p:1']).toBe(120);
  });

  it('同日字数增长计入净增量，回退夹到 0', () => {
    const record: DailyWritingRecord = { date: TODAY, baselines: { 'p:1': 120 } };
    const grown = recordDailyWords(record, { today: TODAY, key: 'p:1', currentWords: 150 });
    expect(grown.todayWords).toBe(30);
    const dropped = recordDailyWords(grown.record, { today: TODAY, key: 'p:1', currentWords: 100 });
    expect(dropped.todayWords).toBe(0);
  });

  it('不同文档 key 互不影响基线', () => {
    const record: DailyWritingRecord = { date: TODAY, baselines: { 'p:1': 120 } };
    const next = recordDailyWords(record, { today: TODAY, key: 'p:2', currentWords: 80 });
    expect(next.record.baselines['p:1']).toBe(120);
    expect(next.record.baselines['p:2']).toBe(80);
  });

  it('跨日滚动为新记录，基线重置', () => {
    const record: DailyWritingRecord = { date: '2026-12-27', baselines: { 'p:1': 120 } };
    const next = recordDailyWords(record, { today: TODAY, key: 'p:1', currentWords: 200 });
    expect(next.todayWords).toBe(0);
    expect(next.record.date).toBe(TODAY);
    expect(next.record.baselines['p:1']).toBe(200);
  });
});

describe('normalizeDailyGoal', () => {
  it('保留区间内合法整数', () => {
    expect(normalizeDailyGoal(1000)).toBe(1000);
    expect(normalizeDailyGoal(String(800))).toBe(800);
    expect(normalizeDailyGoal(DAILY_GOAL_MIN)).toBe(DAILY_GOAL_MIN);
    expect(normalizeDailyGoal(DAILY_GOAL_MAX)).toBe(DAILY_GOAL_MAX);
  });

  it('越界 / 小数 / 非法值回落默认', () => {
    expect(normalizeDailyGoal(20)).toBe(DAILY_GOAL_DEFAULT);
    expect(normalizeDailyGoal(6000)).toBe(DAILY_GOAL_DEFAULT);
    expect(normalizeDailyGoal(3.5)).toBe(DAILY_GOAL_DEFAULT);
    expect(normalizeDailyGoal('abc')).toBe(DAILY_GOAL_DEFAULT);
    expect(normalizeDailyGoal(undefined)).toBe(DAILY_GOAL_DEFAULT);
  });
});

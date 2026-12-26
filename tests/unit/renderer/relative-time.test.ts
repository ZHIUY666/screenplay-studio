import { describe, expect, it } from 'vitest';
import { formatRelativeTime } from '@renderer/pages/project-home/relative-time';

const NOW = 1_700_000_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('formatRelativeTime', () => {
  it('不足 1 分钟显示「刚刚」', () => {
    expect(formatRelativeTime(NOW - 30_000, NOW)).toBe('刚刚');
    expect(formatRelativeTime(NOW - 59_999, NOW)).toBe('刚刚');
  });

  it('恰好 60 秒进入分钟档', () => {
    expect(formatRelativeTime(NOW - MINUTE, NOW)).toBe('1 分钟前');
  });

  it('分钟档边界：59 分钟仍在分钟档，60 分钟进入小时档', () => {
    expect(formatRelativeTime(NOW - (59 * MINUTE + 1_000), NOW)).toBe('59 分钟前');
    expect(formatRelativeTime(NOW - HOUR, NOW)).toBe('1 小时前');
  });

  it('小时档边界：23 小时仍在小时档，24 小时进入天档', () => {
    expect(formatRelativeTime(NOW - (23 * HOUR + 1_000), NOW)).toBe('23 小时前');
    expect(formatRelativeTime(NOW - DAY, NOW)).toBe('1 天前');
  });

  it('天档边界：29 天仍在天档，30 天进入日期档', () => {
    expect(formatRelativeTime(NOW - (29 * DAY + 1_000), NOW)).toBe('29 天前');
    expect(formatRelativeTime(NOW - 30 * DAY, NOW)).toBe(toDateString(NOW - 30 * DAY));
  });

  it('超过 30 天返回 YYYY-MM-DD', () => {
    const old = NOW - 40 * DAY;
    expect(formatRelativeTime(old, NOW)).toBe(toDateString(old));
  });

  it('未来时间按「刚刚」处理', () => {
    expect(formatRelativeTime(NOW + 60_000, NOW)).toBe('刚刚');
  });
});

function toDateString(timestampMs: number): string {
  const date = new Date(timestampMs);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

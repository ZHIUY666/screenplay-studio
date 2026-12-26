/**
 * 相对时间格式化：按时间差分档输出中文文案；基准时间可注入，便于单测固定边界。
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const THIRTY_DAYS_MS = 30 * DAY_MS;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toDateString(timestampMs: number): string {
  const date = new Date(timestampMs);
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
}

/**
 * 将毫秒时间戳转换为相对时间文案。
 *
 * 分档：不足 1 分钟「刚刚」；不足 1 小时「N 分钟前」；不足 1 天「N 小时前」；
 * 不足 30 天「N 天前」；否则返回本地日期 `YYYY-MM-DD`。
 *
 * @param timestampMs 待格式化的毫秒时间戳。
 * @param nowMs 当前基准毫秒时间戳；不传时由调用方保证传入。
 */
export function formatRelativeTime(timestampMs: number, nowMs: number): string {
  const diff = nowMs - timestampMs;
  if (diff < MINUTE_MS) return '刚刚';
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)} 分钟前`;
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)} 小时前`;
  if (diff < THIRTY_DAYS_MS) return `${Math.floor(diff / DAY_MS)} 天前`;
  return toDateString(timestampMs);
}

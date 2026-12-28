/**
 * 每日写作统计纯函数（Round 9）：当日字数基线、每日目标与记录归一化。
 *
 * 纯函数：不读取 localStorage、不访问 IO、不依赖当前时间（时间由调用方以毫秒时间戳传入）。
 * 今日字数口径：`max(0, currentWords - baseline)`；当日首次打开/记录某剧本时
 * 基线 = 当前字数（打开旧文件当天从 0 计）；同日重开沿用已存基线；跨日自动滚动为新记录。
 */

export const DAILY_GOAL_MIN = 50;
export const DAILY_GOAL_MAX = 5000;
export const DAILY_GOAL_DEFAULT = 500;

/** 当日各文档（`${projectId}:${scriptId}`）的字数基线记录。 */
export interface DailyWritingRecord {
  /** 本地时区日期键（YYYY-MM-DD）。 */
  readonly date: string;
  /** key → 当日建立基线时的剧本总字数。 */
  readonly baselines: Readonly<Record<string, number>>;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** 本地时区 YYYY-MM-DD。 */
export function localDateKey(nowMs: number): string {
  const date = new Date(nowMs);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 空记录：当日无任何基线。 */
export function emptyDailyWriting(date: string): DailyWritingRecord {
  return { date, baselines: {} };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * 归一化持久化记录：结构损坏、缺字段或跨日 → 返回当日空记录。
 * 跨日记录不保留旧基线（跨日自动重置，今日从 0 计）。
 */
export function normalizeDailyWriting(value: unknown, today: string): DailyWritingRecord {
  if (typeof value !== 'object' || value === null) return emptyDailyWriting(today);
  const raw = value as Record<string, unknown>;
  if (raw.date !== today || typeof raw.baselines !== 'object' || raw.baselines === null) {
    return emptyDailyWriting(today);
  }
  const baselines: Record<string, number> = {};
  const rawBaselines = raw.baselines as Record<string, unknown>;
  for (const [key, baseline] of Object.entries(rawBaselines)) {
    if (key !== '' && isFiniteNumber(baseline) && baseline >= 0) {
      baselines[key] = baseline;
    }
  }
  return { date: today, baselines };
}

/**
 * 记录一次有效文档变更后的字数；返回更新后的记录与今日字数。
 * - 跨日：滚动为新记录，当前字数作为该 key 基线，今日字数为 0；
 * - 当日无基线：以当前字数建立基线，今日字数为 0；
 * - 当日已有基线：保留基线，今日字数 = `max(0, currentWords - baseline)`；
 *   撤销回退使字数下降时净增量夹到 0。
 */
export function recordDailyWords(
  record: DailyWritingRecord,
  input: { readonly today: string; readonly key: string; readonly currentWords: number },
): { readonly record: DailyWritingRecord; readonly todayWords: number } {
  const { today, key, currentWords } = input;
  const words = Math.max(0, Math.floor(currentWords));

  if (record.date !== today) {
    const baselines: Record<string, number> = { [key]: words };
    return { record: { date: today, baselines }, todayWords: 0 };
  }

  const existing = record.baselines[key];
  if (existing === undefined) {
    const baselines: Record<string, number> = { ...record.baselines, [key]: words };
    return { record: { date: today, baselines }, todayWords: 0 };
  }

  const todayWords = Math.max(0, words - existing);
  return { record: { date: today, baselines: record.baselines }, todayWords };
}

/**
 * 归一化每日目标：正整数且在 [50, 5000] 区间内保留；字符串数字也接受；
 * 非法值（小数、越界、NaN、字符串乱码等）回落默认 500。
 */
export function normalizeDailyGoal(value: unknown): number {
  const num = typeof value === 'string' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isFinite(num)) return DAILY_GOAL_DEFAULT;
  if (!Number.isInteger(num)) return DAILY_GOAL_DEFAULT;
  if (num < DAILY_GOAL_MIN || num > DAILY_GOAL_MAX) return DAILY_GOAL_DEFAULT;
  return num;
}

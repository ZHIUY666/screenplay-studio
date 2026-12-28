/**
 * 编辑器偏好本地存储 helper（Round 9）：字号档位、每日目标、当日写作记录。
 *
 * 全部读写 try/catch 容错：localStorage 不可用（隐私模式、被禁用）时回退内存默认值，
 * 不阻塞写作。不进日志、不写正文/标题。
 */
import {
  emptyDailyWriting,
  localDateKey,
  normalizeDailyGoal,
  normalizeDailyWriting,
  recordDailyWords,
  type DailyWritingRecord,
} from '@core/stats/daily-writing';
import { normalizeEditorFontScale, type EditorFontScale } from './typography';

const FONT_SCALE_KEY = 'screenplay.editorFontScale';
const DAILY_GOAL_KEY = 'screenplay.dailyWordGoal';
const DAILY_WRITING_KEY = 'screenplay.dailyWriting';

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* 存储不可用时忽略，偏好只保留在内存。 */
  }
}

/** 读取字号档位；非法值回落 100。 */
export function readFontScale(): EditorFontScale {
  return normalizeEditorFontScale(readRaw(FONT_SCALE_KEY));
}

/** 写回字号档位。 */
export function writeFontScale(scale: EditorFontScale): void {
  writeRaw(FONT_SCALE_KEY, String(scale));
}

/** 读取每日目标；非法值回落默认 500。 */
export function readDailyGoal(): number {
  const raw = readRaw(DAILY_GOAL_KEY);
  if (raw === null) return normalizeDailyGoal(undefined);
  let parsed: unknown = raw;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    parsed = raw;
  }
  return normalizeDailyGoal(parsed);
}

/** 写回每日目标（仅保存归一化后的合法整数）。 */
export function writeDailyGoal(goal: number): void {
  writeRaw(DAILY_GOAL_KEY, JSON.stringify(normalizeDailyGoal(goal)));
}

/** 读取当日写作记录；损坏/跨日归一为当日空记录。 */
export function readDailyWriting(): DailyWritingRecord {
  const today = localDateKey(Date.now());
  const raw = readRaw(DAILY_WRITING_KEY);
  if (raw === null) return emptyDailyWriting(today);
  try {
    return normalizeDailyWriting(JSON.parse(raw) as unknown, today);
  } catch {
    return emptyDailyWriting(today);
  }
}

/** 写回当日写作记录。 */
export function writeDailyWriting(record: DailyWritingRecord): void {
  writeRaw(DAILY_WRITING_KEY, JSON.stringify(record));
}

/**
 * 便捷封装：按当前字数记录一次变更，返回新记录与今日字数，并写回 localStorage。
 * 供壳层在有效文档变更后调用；调用方负责传入文档 key 与当前总字数。
 */
export function persistDailyWords(
  record: DailyWritingRecord,
  input: { readonly today: string; readonly key: string; readonly currentWords: number },
): { readonly record: DailyWritingRecord; readonly todayWords: number } {
  const next = recordDailyWords(record, input);
  writeDailyWriting(next.record);
  return next;
}

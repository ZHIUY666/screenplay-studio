import type { Clock } from '@application/ports/clock';

/** 系统时钟实现；测试改用注入的假时钟。 */
export const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
};

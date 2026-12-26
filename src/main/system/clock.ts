import type { Clock } from '@application/ports/clock';

/** 系统时钟：直接读取本机时间。 */
export const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
};

/** 固定时钟：测试用，时间不随真实时钟流逝。 */
export function createFixedClock(nowMs: number): Clock {
  return {
    nowMs: () => nowMs,
    nowIso: () => new Date(nowMs).toISOString(),
  };
}

/** 时钟端口：隔离系统时间，保证用例与核心逻辑可测试。 */
export interface Clock {
  /** 毫秒时间戳（UTC 纪元毫秒）。 */
  nowMs(): number;
  /** ISO-8601 时间戳字符串。 */
  nowIso(): string;
}
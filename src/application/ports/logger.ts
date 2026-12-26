import type { LogEventInput } from '@shared/types';

/**
 * 日志端口。业务层只提交结构化事件（禁止携带正文、标题、作者、绝对路径）；
 * ts 与 appVersion 由适配器补齐。
 */
export interface Logger {
  log(event: LogEventInput): void;
}
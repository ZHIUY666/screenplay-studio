import type { Logger } from '@application/ports/logger';

/**
 * 主进程崩溃与未处理拒绝兜底：记录结构化 error 日志（traceId 为 `main`），
 * 不退出进程；短时间内重复异常做节流，防止日志风暴。
 */

const STORM_WINDOW_MS = 1000;

export function attachCrashHandlers(logger: Logger): void {
  let lastLoggedAt = 0;

  function guard(event: 'main.uncaught_exception' | 'main.unhandled_rejection', error: unknown): void {
    const now = Date.now();
    if (now - lastLoggedAt < STORM_WINDOW_MS) return;
    lastLoggedAt = now;
    const err =
      error instanceof Error
        ? {
            name: error.name,
            message: error.message,
            ...(error.stack !== undefined ? { stack: error.stack } : {}),
          }
        : { name: 'Unknown', message: String(error) };
    logger.log({ level: 'error', event, traceId: 'main', err });
  }

  process.on('uncaughtException', (error) => guard('main.uncaught_exception', error));
  process.on('unhandledRejection', (reason) => guard('main.unhandled_rejection', reason));
}

import type { AppError } from '@shared/errors';

/**
 * 远程错误上报端口。默认关闭：只有用户在设置中显式开启后适配器才真正上报；
 * 只允许白名单字段（指纹、release、OS、traceId、脱敏 breadcrumbs），禁止正文/路径/标题。
 */
export interface ErrorReporter {
  captureException(
    error: AppError,
    extra?: Readonly<Record<string, string | number | boolean>>,
  ): void;
}

/** 记录型测试替身 / 未开启时的空实现。 */
export function createNoopErrorReporter(): ErrorReporter {
  return {
    captureException: () => undefined,
  };
}
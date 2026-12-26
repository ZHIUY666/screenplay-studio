import type { AppError, ErrorCode } from '@shared/errors';
import { USER_MESSAGES } from './user-messages';

/**
 * 构造统一 AppError：`message` 缺省取用户文案标题，`retryable` 缺省取文案表。
 */
export function createAppError(input: {
  readonly code: ErrorCode;
  readonly traceId: string;
  readonly message?: string;
  readonly retryable?: boolean;
  readonly cause?: unknown;
}): AppError {
  const spec = USER_MESSAGES[input.code];
  const base = {
    code: input.code,
    message: input.message ?? spec.title,
    traceId: input.traceId,
    retryable: input.retryable ?? spec.retryable,
  };
  return input.cause === undefined ? base : { ...base, cause: input.cause };
}

/** 判断任意值是否形如 AppError（用于边界兜底）。 */
export function isAppError(value: unknown): value is AppError {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { code?: unknown; message?: unknown; traceId?: unknown; retryable?: unknown };
  return (
    typeof candidate.code === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.traceId === 'string' &&
    typeof candidate.retryable === 'boolean'
  );
}

/** 把任意意外异常收敛为 AppError（原始异常放 cause，仅供本地日志）。 */
export function toAppError(error: unknown, traceId: string, code: ErrorCode = 'SYSTEM_UNEXPECTED'): AppError {
  if (isAppError(error)) return error;
  const message = error instanceof Error ? error.message : String(error);
  return createAppError({ code, traceId, message, cause: error });
}
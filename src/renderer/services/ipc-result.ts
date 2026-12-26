import { createAppError } from '@application/errors';
import type { AppError } from '@shared/errors';
import type { IpcResponse } from '@shared/ipc';
import { err, ok, type Result } from '@shared/types';

/**
 * 把 IPC 统一封套转成 Result。缺少 bridge（浏览器开发模式）时返回 `IPC_UNAVAILABLE`；
 * 失败封套保留原始 traceId，不携带 cause / 堆栈。
 */
export function unwrapIpcResponse<T>(resp: IpcResponse<T> | null, traceId: string): Result<T, AppError> {
  if (resp === null) {
    return err(createAppError({ code: 'IPC_UNAVAILABLE', traceId }));
  }
  if (resp.ok) {
    return ok(resp.value);
  }
  return err(
    createAppError({
      code: resp.error.code,
      message: resp.error.message,
      traceId: resp.error.traceId,
      retryable: resp.error.retryable,
    }),
  );
}

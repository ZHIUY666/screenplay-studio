import { createAppError } from '@application/errors/app-error';
import type { AppError, ErrorCode } from '@shared/errors';

/**
 * 文件系统错误映射：把 Node `ErrnoException` 收敛为项目错误码。
 * 只在这里做 errno → ErrorCode 映射，仓库其余部分不重复判断系统错误名。
 */

interface ErrnoLike {
  readonly code?: string;
  readonly message?: string;
}

function readCode(code: string | undefined): ErrorCode {
  switch (code) {
    case 'ENOENT':
      return 'FS_NOT_FOUND';
    case 'EACCES':
    case 'EPERM':
      return 'FS_PERMISSION_DENIED';
    case 'ENOSPC':
      return 'FS_DISK_FULL';
    case 'EEXIST':
      return 'FS_ALREADY_EXISTS';
    case 'EISDIR':
    case 'ENOTDIR':
    case 'ENAMETOOLONG':
    case 'EINVAL':
      return 'FS_INVALID_PATH';
    default:
      return 'FS_READ_FAILED';
  }
}

function writeCode(code: string | undefined): ErrorCode {
  switch (code) {
    case 'ENOENT':
      return 'FS_NOT_FOUND';
    case 'EACCES':
    case 'EPERM':
      return 'FS_PERMISSION_DENIED';
    case 'ENOSPC':
      return 'FS_DISK_FULL';
    case 'EEXIST':
      return 'FS_ALREADY_EXISTS';
    case 'EISDIR':
    case 'ENOTDIR':
    case 'ENAMETOOLONG':
    case 'EINVAL':
      return 'FS_INVALID_PATH';
    default:
      return 'FS_WRITE_FAILED';
  }
}

/** 把读取类系统错误映射为 AppError（不携带原始系统消息给 UI）。 */
export function mapReadError(error: unknown, traceId: string): AppError {
  const errno = (error as ErrnoLike | null)?.code;
  return createAppError({ code: readCode(errno), traceId, cause: error });
}

/** 把写入类系统错误映射为 AppError（不携带原始系统消息给 UI）。 */
export function mapWriteError(error: unknown, traceId: string): AppError {
  const errno = (error as ErrnoLike | null)?.code;
  return createAppError({ code: writeCode(errno), traceId, cause: error });
}

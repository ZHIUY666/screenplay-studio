import type { ErrorCode } from '@shared/errors';

/**
 * 仓库错误到日志级别的统一映射：冲突 / 已存在 / 输入问题视为可恢复的用户侧问题记 warn，
 * 其余环境或未知失败记 error。同一映射不得在各用例手抄第二份。
 */
export function levelForRepoError(code: ErrorCode): 'warn' | 'error' {
  return code === 'FS_ALREADY_EXISTS' || code === 'SYSTEM_INVALID_INPUT' || code === 'SAVE_CONFLICT'
    ? 'warn'
    : 'error';
}

import { describe, expect, it } from 'vitest';
import { ERROR_CODES, isErrorCode, type ErrorCode } from '@shared/errors';
import {
  USER_MESSAGES,
  describeAppError,
  formatShortTraceId,
} from '@application/errors/user-messages';
import { createAppError, isAppError, toAppError } from '@application/errors/app-error';

describe('错误文案覆盖', () => {
  it('ERROR_CODES 每个码都有文案条目，title/hint 非空，retryable 为布尔', () => {
    for (const code of ERROR_CODES) {
      const spec = USER_MESSAGES[code];
      expect(spec, `缺少文案：${code}`).toBeDefined();
      expect(spec.title, `${code} title 为空`).toBeTruthy();
      expect(spec.hint, `${code} hint 为空`).toBeTruthy();
      expect(typeof spec.retryable, `${code} retryable 非布尔`).toBe('boolean');
    }
  });

  it('ERROR_CODES 不包含重复码', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
  });
});

describe('createAppError', () => {
  it('缺省 message 取文案标题，retryable 取文案表', () => {
    const error = createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId: 'tr_default' });
    expect(error.message).toBe(USER_MESSAGES.SYSTEM_INVALID_INPUT.title);
    expect(error.retryable).toBe(USER_MESSAGES.SYSTEM_INVALID_INPUT.retryable);
    expect(error.traceId).toBe('tr_default');
    expect('cause' in error).toBe(false);
  });

  it('显式 message / retryable 覆盖缺省，cause 仅在传入时保留', () => {
    const cause = new Error('底层异常');
    const error = createAppError({
      code: 'FS_DISK_FULL',
      traceId: 'tr_full',
      message: '磁盘已满',
      retryable: false,
      cause,
    });
    expect(error.message).toBe('磁盘已满');
    expect(error.retryable).toBe(false);
    expect(error.cause).toBe(cause);
  });
});

describe('describeAppError', () => {
  it('返回短 traceId（后 6 位）与文案，不带原始堆栈', () => {
    const error = createAppError({ code: 'SAVE_CONFLICT', traceId: 'tr_abcdef123456' });
    const described = describeAppError(error);
    expect(described.shortTraceId).toBe('123456');
    expect(described.code).toBe('SAVE_CONFLICT');
    expect(described.title).toBe(USER_MESSAGES.SAVE_CONFLICT.title);
    expect(described.hint).toBe(USER_MESSAGES.SAVE_CONFLICT.hint);
    expect(described.retryable).toBe(error.retryable);
    expect(JSON.stringify(described)).not.toContain('stack');
  });
});

describe('formatShortTraceId', () => {
  it('长度不超过 6 时原样返回，超过时取后 6 位', () => {
    expect(formatShortTraceId('abc')).toBe('abc');
    expect(formatShortTraceId('tr_0123456789')).toBe('23456789'.slice(-6));
    expect(formatShortTraceId('  tr_0123456789  ')).toBe('23456789'.slice(-6));
  });
});

describe('toAppError', () => {
  it('Error 实例：保留 message，code 缺省 SYSTEM_UNEXPECTED，cause 保存原异常', () => {
    const original = new Error('boom');
    const converted = toAppError(original, 'tr_x');
    expect(converted.code).toBe('SYSTEM_UNEXPECTED');
    expect(converted.message).toBe('boom');
    expect(converted.cause).toBe(original);
    expect(converted.traceId).toBe('tr_x');
  });

  it('非 Error 值：转成字符串作为 message', () => {
    const converted = toAppError('some string failure', 'tr_y', 'FS_WRITE_FAILED');
    expect(converted.code).toBe('FS_WRITE_FAILED');
    expect(converted.message).toBe('some string failure');
    expect(converted.cause).toBe('some string failure');
  });

  it('已是 AppError 时原样返回', () => {
    const existing = createAppError({ code: 'FS_NOT_FOUND', traceId: 'tr_existing' });
    expect(toAppError(existing, 'tr_new')).toBe(existing);
    expect(isAppError(existing)).toBe(true);
  });

  it('isAppError 拒绝非对象与残缺对象', () => {
    expect(isAppError(null)).toBe(false);
    expect(isAppError('nope')).toBe(false);
    expect(isAppError({ code: 'FS_NOT_FOUND' })).toBe(false);
  });
});

describe('isErrorCode 类型守卫', () => {
  it('已知码返回 true，未知值返回 false', () => {
    expect(isErrorCode('SAVE_CONFLICT')).toBe(true);
    expect(isErrorCode('NOT_A_CODE')).toBe(false);
    expect(isErrorCode(42)).toBe(false);
  });

  it('所有 ERROR_CODES 都通过 isErrorCode', () => {
    for (const code of ERROR_CODES as readonly ErrorCode[]) {
      expect(isErrorCode(code)).toBe(true);
    }
  });
});

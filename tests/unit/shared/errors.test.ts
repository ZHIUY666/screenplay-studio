import { describe, expect, it } from 'vitest';
import { ERROR_CODES, isErrorCode } from '@shared/errors';

describe('ERROR_CODES', () => {
  it('错误码唯一', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
  });

  it('isErrorCode 识别已知与未知码', () => {
    expect(isErrorCode('FORMAT_DUPLICATE_ID')).toBe(true);
    expect(isErrorCode('NOT_A_CODE')).toBe(false);
  });
});

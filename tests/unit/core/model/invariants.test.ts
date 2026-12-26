import { describe, expect, it } from 'vitest';
import { assertValidScreenplay, validateScreenplayInvariants } from '@core/model/invariants';
import type { Screenplay } from '@core/model/screenplay';

function validScreenplay(): Screenplay {
  return {
    schemaVersion: 1,
    id: 'sp_01',
    meta: { title: '测试' },
    elements: [
      { kind: 'action', id: 'a1', text: '' },
      { kind: 'sceneHeading', id: 'h1', text: 'INT. 场 - 夜', number: '1' },
    ],
  };
}

describe('validateScreenplayInvariants', () => {
  it('合法文档无违规', () => {
    expect(validateScreenplayInvariants(validScreenplay())).toEqual([]);
  });

  it('空文本合法', () => {
    const screenplay = validScreenplay();
    expect(validateScreenplayInvariants(screenplay)).toEqual([]);
  });

  it('重复 id 报 FORMAT_DUPLICATE_ID', () => {
    const screenplay: Screenplay = {
      ...validScreenplay(),
      elements: [
        { kind: 'action', id: 'dup', text: '一' },
        { kind: 'action', id: 'dup', text: '二' },
      ],
    };
    const violations = validateScreenplayInvariants(screenplay);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.code).toBe('FORMAT_DUPLICATE_ID');
    expect(violations[0]?.elementIndex).toBe(1);
  });

  it('空 id 报违规', () => {
    const screenplay: Screenplay = {
      ...validScreenplay(),
      elements: [{ kind: 'action', id: '', text: 'x' }],
    };
    const violations = validateScreenplayInvariants(screenplay);
    expect(violations.some((v) => v.code === 'FORMAT_INVALID_SCREENPLAY')).toBe(true);
  });

  it('非法 kind 报违规（用 as unknown as 构造）', () => {
    const bad = { kind: 'bogus', id: 'x1', text: 'x' };
    const screenplay: Screenplay = {
      ...validScreenplay(),
      elements: [bad as unknown as Screenplay['elements'][number]],
    };
    const violations = validateScreenplayInvariants(screenplay);
    expect(violations.some((v) => v.code === 'FORMAT_INVALID_SCREENPLAY')).toBe(true);
  });

  it('非场景标题携带 number 报违规', () => {
    const bad = { kind: 'action', id: 'x1', text: 'x', number: '1' };
    const screenplay: Screenplay = {
      ...validScreenplay(),
      elements: [bad as unknown as Screenplay['elements'][number]],
    };
    const violations = validateScreenplayInvariants(screenplay);
    expect(violations.some((v) => v.message.includes('number'))).toBe(true);
  });

  it('场景标题 number 为空串报违规', () => {
    const screenplay: Screenplay = {
      ...validScreenplay(),
      elements: [{ kind: 'sceneHeading', id: 'h1', text: 'x', number: '' }],
    };
    expect(validateScreenplayInvariants(screenplay).length).toBe(1);
  });

  it('高 schemaVersion 报违规', () => {
    const screenplay = { ...validScreenplay(), schemaVersion: 99 } as unknown as Screenplay;
    const violations = validateScreenplayInvariants(screenplay);
    expect(violations.some((v) => v.code === 'FORMAT_INVALID_SCREENPLAY')).toBe(true);
  });

  it('剧本 id 为空报违规', () => {
    const screenplay: Screenplay = { ...validScreenplay(), id: '' };
    expect(validateScreenplayInvariants(screenplay).length).toBe(1);
  });
});

describe('assertValidScreenplay', () => {
  it('合法文档不抛异常', () => {
    expect(() => assertValidScreenplay(validScreenplay())).not.toThrow();
  });

  it('违规文档抛出含明细的 Error', () => {
    const screenplay: Screenplay = {
      ...validScreenplay(),
      elements: [
        { kind: 'action', id: 'dup', text: '一' },
        { kind: 'action', id: 'dup', text: '二' },
      ],
    };
    expect(() => assertValidScreenplay(screenplay)).toThrow(/FORMAT_DUPLICATE_ID/);
  });
});

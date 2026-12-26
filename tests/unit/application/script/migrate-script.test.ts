import { describe, expect, it } from 'vitest';
import { migrateScriptText } from '@application/use-cases/script/migrate-script';

const VALID_TEXT = ['%screenplay 1', '%id sp_01', '%title 夜班', '', '@action{id=a01} 开场。', ''].join('\n');

describe('migrateScriptText', () => {
  it('版本 1 文本：成功且 migratedFrom 为 null', () => {
    const result = migrateScriptText(VALID_TEXT);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.migratedFrom).toBe(null);
      expect(result.screenplay.id).toBe('sp_01');
    }
  });

  it('高版本：返回诊断 FORMAT_UNSUPPORTED_VERSION，不抛异常', () => {
    const result = migrateScriptText('%screenplay 9\n%id sp_01\n');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics.some((d) => d.code === 'FORMAT_UNSUPPORTED_VERSION')).toBe(true);
    }
  });
});

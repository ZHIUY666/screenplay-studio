import { describe, expect, it } from 'vitest';
import { migrateScreenplayToCurrent } from '@core/screenplay-format/migrations';

describe('migrateScreenplayToCurrent', () => {
  it('版本 1 直接解析，migratedFrom 为 null，警告保留', () => {
    const result = migrateScreenplayToCurrent('%screenplay 1\n@action{}\n');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.migratedFrom).toBeNull();
    expect(result.screenplay.elements).toHaveLength(1);
    expect(result.warnings).toHaveLength(1);
  });

  it('高版本返回 FORMAT_UNSUPPORTED_VERSION，不猜测字段', () => {
    const result = migrateScreenplayToCurrent('%screenplay 3\n@action{id=x} 文本\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.code).toBe('FORMAT_UNSUPPORTED_VERSION');
  });

  it('解析失败时诊断原样透传', () => {
    const result = migrateScreenplayToCurrent('%screenplay 1\n@foo{}\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics.some((d) => d.code === 'FORMAT_UNKNOWN_TAG')).toBe(true);
  });

  it('版本缺失走解析器报 FORMAT_MISSING_VERSION', () => {
    const result = migrateScreenplayToCurrent('');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.code).toBe('FORMAT_MISSING_VERSION');
  });
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { US_FEATURE_PRESET } from '@core/layout/presets/us-feature';
import { AUTO_VERSION_FILE_NAME, DEFAULT_AUTOSAVE_MS } from '@shared/constants';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const layoutDoc = readFileSync(
  path.join(repoRoot, 'docs', 'spec', 'us-feature-layout.md'),
  'utf8',
);
const scopeDoc = readFileSync(
  path.join(repoRoot, 'docs', 'product', 'scope-and-acceptance.md'),
  'utf8',
);

const EXPECTED_TOKENS = [
  '8.5',
  '11',
  '1.0',
  '1.5',
  '9.0',
  '12pt',
  '54',
  '3.7',
  '3.1',
  '2.5',
  '3.5',
  '7.5',
  '0.5',
  '6.0',
  '2.3',
  '2.0',
] as const;

describe('版式规范与 us-feature 预设一致性', () => {
  it('规范文档包含预设关键数值', () => {
    for (const token of EXPECTED_TOKENS) {
      expect(layoutDoc.includes(token), `缺少数值 ${token}`).toBe(true);
    }
  });

  it('纸张尺寸与预设一致', () => {
    expect(String(US_FEATURE_PRESET.page.widthIn)).toBe('8.5');
    expect(String(US_FEATURE_PRESET.page.heightIn)).toBe('11');
    expect(layoutDoc.includes('8.5')).toBe(true);
    expect(layoutDoc.includes('11')).toBe(true);
  });

  it('缩进表与预设一致（角色名 / 对白 / 转场边界）', () => {
    expect(US_FEATURE_PRESET.indents.character.leftIn).toBe(3.7);
    expect(US_FEATURE_PRESET.indents.dialogue.leftIn).toBe(2.5);
    expect(US_FEATURE_PRESET.indents.transition.alignment).toBe('right');
    expect(layoutDoc.includes('3.7')).toBe(true);
    expect(layoutDoc.includes('2.5')).toBe(true);
  });

  it('范围文档包含持久化基线常量值（1200ms / 唯一自动快照 autosave.screenplay / 5MB / 7 天日志）', () => {
    expect(scopeDoc.includes('1200')).toBe(true);
    expect(scopeDoc.includes('AUTO_VERSION_FILE_NAME')).toBe(true);
    expect(scopeDoc.includes(AUTO_VERSION_FILE_NAME)).toBe(true);
    expect(scopeDoc.includes('5 MB')).toBe(true);
    expect(scopeDoc.includes('7 天')).toBe(true);
    // Round 7 起不再有 20 份 / 7 天自动备份轮转常量。
    expect(scopeDoc.includes('BACKUP_RETENTION_COUNT')).toBe(false);
    expect(scopeDoc.includes('BACKUP_RETENTION_DAYS')).toBe(false);
    expect(DEFAULT_AUTOSAVE_MS).toBe(1200);
    expect(AUTO_VERSION_FILE_NAME).toBe('autosave.screenplay');
  });
});

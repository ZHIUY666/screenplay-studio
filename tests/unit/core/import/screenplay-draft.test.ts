import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { convertScreenplayToDraft } from '@core/import';
import { countTextChars } from '@core/model/word-count';

const fixtureUrl = new URL('../../../../examples/night-shift.screenplay', import.meta.url);
const canonical = readFileSync(fileURLToPath(fixtureUrl), 'utf8');

describe('convertScreenplayToDraft：原生剧本转预览结果', () => {
  it('成功：保留标题、元素类型 / 文本 / 顺序与统计', () => {
    const result = convertScreenplayToDraft(canonical);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { elements, stats, suggestedTitle } = result.draft;
    expect(suggestedTitle).toBe('夜班');
    expect(elements.map((element) => element.kind)).toEqual([
      'sceneHeading',
      'action',
      'character',
      'parenthetical',
      'dialogue',
      'action',
      'character',
      'dialogue',
      'transition',
    ]);
    expect(elements.map((element) => element.text)).toEqual([
      'INT. 便利店 - 夜',
      '白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。',
      '店员',
      '（头也不抬）',
      '欢迎光临。',
      '门铃响。没有人进来。',
      '店员',
      '……有人吗？',
      'CUT TO:',
    ]);
    // 原生解析无启发式猜测，置信度恒为 1。
    expect(elements.every((element) => element.confidence === 1)).toBe(true);
    // 元素行号按标签出现顺序回标（1 起算）。
    expect(elements.map((element) => element.sourceLine)).toEqual([6, 8, 10, 12, 14, 16, 18, 20, 22]);

    const characterCount = elements.reduce((sum, element) => sum + countTextChars(element.text), 0);
    expect(stats).toEqual({
      elementCount: 9,
      sceneCount: 1,
      characterCount,
      wordCount: characterCount,
    });
  });

  it('无 %title 时建议标题为 null，由预览层回退到文件名', () => {
    const text = [
      '%screenplay 1',
      '',
      '@scene{id=s01} INT. 便利店 - 夜',
      '',
      '@action{id=a01} 白炽灯嗡嗡作响。',
    ].join('\n');
    const result = convertScreenplayToDraft(text);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.draft.suggestedTitle).toBeNull();
  });

  it('id 由应用补齐的警告作为 issues 带出，不阻断预览', () => {
    const text = [
      '%screenplay 1',
      '',
      '@scene{} INT. 便利店 - 夜',
      '',
      '@action{} 白炽灯嗡嗡作响。',
    ].join('\n');
    const result = convertScreenplayToDraft(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.elements).toHaveLength(2);
    expect(result.draft.issues.some((issue) => issue.code === 'FORMAT_IDS_ASSIGNED')).toBe(true);
  });
});

describe('convertScreenplayToDraft：解析失败', () => {
  it('缺版本头：返回可读错误与逐条诊断，不产出元素', () => {
    const result = convertScreenplayToDraft('这只是一段普通文字，不是剧本。');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain('原生剧本解析失败');
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.issues.some((issue) => issue.code === 'FORMAT_MISSING_VERSION')).toBe(true);
  });

  it('未知标签：诊断带上行号，错误文案可读', () => {
    const text = ['%screenplay 1', '', '@bogus{id=x} 未知元素'].join('\n');
    const result = convertScreenplayToDraft(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues[0]).toMatchObject({ code: 'FORMAT_UNKNOWN_TAG', line: 3 });
    expect(result.message).toContain('第 3 行');
  });
});

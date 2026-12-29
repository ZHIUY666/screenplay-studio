import { describe, expect, it } from 'vitest';
import {
  clipToolResultForModel,
  CONTEXT_LIMITS,
  shortHash,
  truncateTextForContext,
} from '@core/agent/context-budget';

describe('上下文预算（context-budget）', () => {
  describe('truncateTextForContext', () => {
    it('短文本原样保留，不标记截断', () => {
      const text = '这是一段很短的文本。';
      const result = truncateTextForContext(text, 2_000);
      expect(result.text).toBe(text);
      expect(result.truncated).toBe(false);
      expect(result.originalLength).toBe(text.length);
      expect(result.keptLength).toBe(text.length);
      expect(result.hash).toBe(shortHash(text));
    });

    it('空文本原样返回', () => {
      const result = truncateTextForContext('', 100);
      expect(result.text).toBe('');
      expect(result.truncated).toBe(false);
      expect(result.originalLength).toBe(0);
    });

    it('长文本保留首尾部分，中间插入截断标记', () => {
      const original = '前'.repeat(200) + '中'.repeat(600) + '后'.repeat(200);
      const result = truncateTextForContext(original, 300);
      expect(result.truncated).toBe(true);
      expect(result.originalLength).toBe(original.length);
      // 头部保留原文前缀
      expect(result.text.startsWith('前'.repeat(60))).toBe(true);
      // 尾部保留原文后缀
      expect(result.text.endsWith('后'.repeat(60))).toBe(true);
      expect(result.text).toContain('内容过长已截断');
      // 截断后长度不超过上限（标记 + 首尾）
      expect(result.keptLength).toBeLessThanOrEqual(300 + 50);
      expect(result.hash).toBe(shortHash(original));
    });

    it('哈希稳定：相同文本得到相同哈希', () => {
      const a = truncateTextForContext('稳定内容', 10);
      const b = truncateTextForContext('稳定内容', 10);
      expect(a.hash).toBe(b.hash);
    });

    it('maxChars <= 0 时返回空文本', () => {
      const result = truncateTextForContext('任意内容', 0);
      expect(result.text).toBe('');
      expect(result.truncated).toBe(true);
      expect(result.keptLength).toBe(0);
    });
  });

  describe('clipToolResultForModel', () => {
    it('序列化普通对象并按字符上限截断', () => {
      const value = { scriptId: 'sp_1', scenes: [{ id: 's1', heading: '开场' }] };
      const result = clipToolResultForModel(value, CONTEXT_LIMITS.toolResultChars);
      expect(result.truncated).toBe(false);
      expect(JSON.parse(result.text)).toEqual(value);
    });

    it('超长结果被截断并保留原文本哈希', () => {
      const value = { body: '字'.repeat(10_000) };
      const serialized = JSON.stringify(value);
      const result = clipToolResultForModel(value, 500);
      expect(result.truncated).toBe(true);
      expect(result.text).toContain('内容过长已截断');
      expect(result.hash).toBe(shortHash(serialized));
    });

    it('无法序列化（循环引用）时回退到错误占位对象', () => {
      const circular: Record<string, unknown> = { name: 'x' };
      circular.self = circular;
      const result = clipToolResultForModel(circular, 1_000);
      expect(() => JSON.parse(result.text)).not.toThrow();
      const parsed = JSON.parse(result.text) as { error: string };
      expect(typeof parsed.error).toBe('string');
    });
  });
});

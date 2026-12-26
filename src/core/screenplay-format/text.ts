/**
 * 文本预处理：解析前统一编码与换行。行列号基于规范化后的文本计算。
 */

/** 去掉开头的 UTF-8 BOM，把 `\r\n` 与孤立 `\r` 统一为 `\n`。 */
export function normalizeScreenplayText(text: string): string {
  let normalized = text;
  if (normalized.charCodeAt(0) === 0xfeff) normalized = normalized.slice(1);
  return normalized.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

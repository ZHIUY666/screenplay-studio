/**
 * 粘贴文本智能识别（Round 9）：把剪贴板纯文本归一化后判断为「内联粘贴」还是
 * 「结构化多元素粘贴」。纯函数：不读 DOM、不访问 IO、不使用时间与随机数。
 *
 * - 单行 / 空文本 → `inline`，沿用编辑器默认内联粘贴（软换行写入当前块）；
 * - 多行优先复用粗稿解析器；解析出 ≥2 个元素 → `structured`（置信度高）；
 * - 解析不出足够结构 → 按非空行拆为动作元素（`fallback: true`）；
 * - 解析异常安全回退 `inline`。
 */
import type { ElementKind } from '../model/element';
import { parseRoughDraft } from './index';

/** 识别出的单个待粘贴元素。 */
export interface PastedElement {
  readonly kind: ElementKind;
  readonly text: string;
}

/** 粘贴识别结果。 */
export interface PasteRecognitionResult {
  /** `inline` = 内联粘贴；`structured` = 按多元素结构化插入。 */
  readonly mode: 'inline' | 'structured';
  /** mode 为 `structured` 时非空；否则为空数组。 */
  readonly elements: readonly PastedElement[];
  /** true 表示未识别出足够结构，按普通多段文本兜底拆分。 */
  readonly fallback: boolean;
}

/** 零宽字符 / 方向标记 / BOM 的码点（不在源码内书写不可见字符）。 */
const ZERO_WIDTH_CODES = new Set([0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0xfeff]);
/** 不换行空格。 */
const NBSP_PATTERN = /\u00A0/g;

function stripZeroWidth(text: string): string {
  return Array.from(text)
    .filter((char) => !ZERO_WIDTH_CODES.has(char.codePointAt(0) ?? 0))
    .join('');
}

/** 归一化粘贴文本：换行统一、去 BOM/零宽字符、NBSP 转空格、去首尾空行。 */
function normalizePasted(raw: string): string {
  let text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  text = text.replace(NBSP_PATTERN, ' ');
  text = stripZeroWidth(text);
  const lines = text.split('\n');
  let first = 0;
  let last = lines.length - 1;
  while (first <= last && lines[first]!.trim() === '') first += 1;
  while (last >= first && lines[last]!.trim() === '') last -= 1;
  if (first > last) return '';
  return lines.slice(first, last + 1).join('\n');
}

function inlineResult(fallback: boolean): PasteRecognitionResult {
  return { mode: 'inline', elements: [], fallback };
}

/**
 * 识别粘贴文本。`raw` 为剪贴板 `text/plain` 原始内容。
 */
export function recognizePastedText(raw: string): PasteRecognitionResult {
  if (typeof raw !== 'string') return inlineResult(true);
  const normalized = normalizePasted(raw);
  if (normalized === '' || normalized.trim() === '') return inlineResult(false);
  if (!normalized.includes('\n')) return inlineResult(false);

  let parsed: ReturnType<typeof parseRoughDraft>;
  try {
    parsed = parseRoughDraft(normalized, { format: 'txt' });
  } catch {
    return inlineResult(true);
  }

  if (parsed.elements.length >= 2) {
    const elements: PastedElement[] = [];
    for (const element of parsed.elements) {
      const text = element.text.trim();
      if (text === '') continue;
      elements.push({ kind: element.kind, text });
    }
    if (elements.length >= 2) {
      return { mode: 'structured', elements, fallback: false };
    }
  }

  const nonEmptyLines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

  if (nonEmptyLines.length >= 2) {
    return {
      mode: 'structured',
      elements: nonEmptyLines.map((text) => ({ kind: 'action' as ElementKind, text })),
      fallback: true,
    };
  }

  // 单段折行（归一后仍含换行但只有一段非空文本）：作为单个动作元素，内部换行保留。
  return {
    mode: 'structured',
    elements: [{ kind: 'action' as ElementKind, text: normalized.trim() }],
    fallback: true,
  };
}

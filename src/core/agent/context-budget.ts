/** 上下文预算：长剧本 / 长工具结果发送给模型前截断，避免把整本大剧本无上限塞入请求。 */

export interface TruncationResult {
  readonly text: string;
  readonly truncated: boolean;
  readonly originalLength: number;
  readonly keptLength: number;
  /** 原文本的稳定短哈希，用于会话摘要标识内容版本（不保存正文）。 */
  readonly hash: string;
}

export const CONTEXT_LIMITS = {
  /** 单个工具结果（如 read_script / read_storyboard）进入模型上下文的最大字符数。 */
  toolResultChars: 24_000,
  /** 活动上下文中选中文本最大字符数。 */
  selectionChars: 2_000,
  /** 系统提示中活动上下文整体最大字符数。 */
  activeContextChars: 4_000,
} as const;

/** 稳定 FNV-1a 32 位哈希（hex），纯函数、不依赖 Node/Web Crypto。 */
export function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * 按字符上限截断文本：保留头部与尾部各一部分（长剧本结尾同样重要），
 * 中间插入明确截断标记，并返回原长度与短哈希。
 */
export function truncateTextForContext(text: string, maxChars: number): TruncationResult {
  const originalLength = text.length;
  const hash = shortHash(text);
  if (maxChars <= 0) {
    return { text: '', truncated: originalLength > 0, originalLength, keptLength: 0, hash };
  }
  if (originalLength <= maxChars) {
    return { text, truncated: false, originalLength, keptLength: originalLength, hash };
  }
  const marker = `\n…[内容过长已截断：原文 ${originalLength} 字符，仅保留首尾部分]…\n`;
  const budget = Math.max(0, maxChars - marker.length);
  const headLength = Math.ceil(budget * 0.7);
  const tailLength = budget - headLength;
  const head = text.slice(0, headLength);
  const tail = tailLength > 0 ? text.slice(originalLength - tailLength) : '';
  const result = `${head}${marker}${tail}`;
  return {
    text: result,
    truncated: true,
    originalLength,
    keptLength: result.length,
    hash,
  };
}

/** JSON 序列化后截断工具结果（保持纯文本，模型可读）。 */
export function clipToolResultForModel(value: unknown, maxChars: number): TruncationResult {
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    serialized = JSON.stringify({ error: '结果无法序列化' });
  }
  return truncateTextForContext(serialized ?? 'null', maxChars);
}
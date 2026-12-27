/**
 * 行首转义与属性值包裹规则（可逆往返）。
 * 内容行以 `@`、`%`、`\` 开头时序列化在行首加 `\`；解析时还原 `\\`、`\@`、`\%`。
 */

/** 解析：把行首转义序列还原为字面字符；其他反斜杠序列按字面保留。 */
export function unescapeContentLine(line: string): string {
  if (line.startsWith('\\@')) return '@' + line.slice(2);
  if (line.startsWith('\\%')) return '%' + line.slice(2);
  if (line.startsWith('\\\\')) return '\\' + line.slice(2);
  return line;
}

/** 序列化：行首为 `@`、`%`、`\` 时补一个反斜杠转义。 */
export function escapeContentLine(line: string): string {
  const first = line[0];
  if (first === '@' || first === '%' || first === '\\') return '\\' + line;
  return line;
}

/** 裸值中出现这些字符时必须用双引号包裹；空值同样必须包裹。 */
const ATTR_NEEDS_QUOTE = /[\s,="{}]/;

/**
 * 序列化为属性值：含空白/逗号/引号/等号/花括号或为空时双引号包裹，
 * 转义 `\` 与 `"`；否则裸写。
 */
export function quoteAttributeValue(value: string): string {
  if (value === '' || ATTR_NEEDS_QUOTE.test(value)) {
    const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `"${escaped}"`;
  }
  return value;
}

/**
 * 解析：把 `quoteAttributeValue` 产生的完整双引号值还原为原始文本。
 * - 仅当整个值以 `"` 开头、以 `"` 结尾且内部不含未转义的 `"` 时视为合法引号值；
 *   否则原样返回（未闭合/不完整引号不被误吞）。
 * - 引号内按逆规则还原 `\"` → `"`、`\\` → `\`；其他反斜杠序列按字面保留。
 */
export function unquoteAttributeValue(value: string): string {
  if (value.length < 2 || value[0] !== '"' || value[value.length - 1] !== '"') return value;
  let unescaped = '';
  let index = 1;
  while (index < value.length) {
    const char = value[index] ?? '';
    if (char === '"') {
      // 只有位于末尾的引号才是合法闭合；内部出现未转义引号 → 不视为单个合法引号值。
      return index === value.length - 1 ? unescaped : value;
    }
    if (char === '\\') {
      const next = value[index + 1] ?? '';
      if (next === '"' || next === '\\') {
        unescaped += next;
        index += 2;
        continue;
      }
      if (next === '') return value;
      unescaped += char;
      index += 1;
      continue;
    }
    unescaped += char;
    index += 1;
  }
  return value;
}

/** 历史重复转义的最大解码层数（防病态输入死循环）。 */
const MAX_HEADER_UNQUOTE_DEPTH = 16;

/**
 * 解析头部指令 `%title` / `%author` 的值（序列化侧用 `quoteAttributeValue`）：
 * - 裸写整行原样返回；
 * - 完整双引号值按 `unquoteAttributeValue` 还原；
 * - 兼容历史版本被重复转义的标题（每轮保存叠加一层引号/反斜杠），递归解码至稳定，最多 16 层。
 */
export function unquoteHeaderValue(value: string): string {
  let current = value;
  for (let depth = 0; depth < MAX_HEADER_UNQUOTE_DEPTH; depth += 1) {
    const next = unquoteAttributeValue(current);
    if (next === current) break;
    current = next;
  }
  return current;
}

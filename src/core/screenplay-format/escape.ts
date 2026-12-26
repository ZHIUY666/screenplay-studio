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

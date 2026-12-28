/**
 * 查找替换纯函数（无 DOM / IO / 随机数）：字面量子串匹配，非重叠，大小写可选。
 * 匹配与替换均按文本偏移（UTF-16 码元，end 开区间）返回；不使用正则，`$&`/`$1` 等按字面处理。
 */

export interface FindTextOptions {
  /** 区分大小写；默认 false（不区分）。 */
  readonly caseSensitive?: boolean;
}

/** 一个文本匹配区间：`start` 含，`end` 不含。 */
export interface TextMatch {
  readonly start: number;
  readonly end: number;
}

/** 单字符折叠键：不区分大小写时按逐字符 `toLowerCase` 比较；折叠后长度变化的字符按原样比较。 */
function charKey(ch: string, caseSensitive: boolean): string {
  if (caseSensitive) return ch;
  const folded = ch.toLowerCase();
  return folded.length === 1 ? folded : ch;
}

/**
 * 在 `text` 中查找 `query` 的全部非重叠出现位置。
 * `query === ''`、空文本或无匹配时返回 `[]`。
 */
export function findTextMatches(
  text: string,
  query: string,
  options?: FindTextOptions,
): readonly TextMatch[] {
  const caseSensitive = options?.caseSensitive === true;
  if (query === '' || text === '') return [];

  const queryLen = query.length;
  const matches: TextMatch[] = [];
  let i = 0;
  while (i <= text.length - queryLen) {
    let j = 0;
    while (j < queryLen) {
      if (charKey(text[i + j]!, caseSensitive) !== charKey(query[j]!, caseSensitive)) break;
      j += 1;
    }
    if (j === queryLen) {
      matches.push({ start: i, end: i + queryLen });
      i += queryLen;
    } else {
      i += 1;
    }
  }
  return matches;
}

/**
 * 把 `text` 中全部 `query` 出现替换为 `replacement`（单次扫描拼装，不触发 `String.replace`
 * 的 `$` 语义）；无匹配时原样返回。
 */
export function replaceAllInText(
  text: string,
  query: string,
  replacement: string,
  options?: FindTextOptions,
): string {
  const matches = findTextMatches(text, query, options);
  if (matches.length === 0) return text;
  const parts: string[] = [];
  let cursor = 0;
  for (const match of matches) {
    parts.push(text.slice(cursor, match.start));
    parts.push(replacement);
    cursor = match.end;
  }
  parts.push(text.slice(cursor));
  return parts.join('');
}

/** 统计多段文本中 `query` 的匹配总数（段间不跨段匹配）。 */
export function countTextMatches(
  texts: readonly string[],
  query: string,
  options?: FindTextOptions,
): number {
  let total = 0;
  for (const text of texts) {
    total += findTextMatches(text, query, options).length;
  }
  return total;
}

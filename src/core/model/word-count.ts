import type { Screenplay } from './screenplay';

/**
 * 文本字符计数：去掉所有空白字符后按 Unicode code point 计数。
 * 不做分词、不区分中英文；空白包含空格、制表符、换行与全角空格等。
 */
export function countTextChars(text: string): number {
  let count = 0;
  for (const ch of text) {
    if (!/\s/.test(ch)) count += 1;
  }
  return count;
}

/** 剧本字数：所有元素 `text` 的非空白字符数之和。 */
export function countScreenplayWords(screenplay: Screenplay): number {
  let total = 0;
  for (const element of screenplay.elements) {
    total += countTextChars(element.text);
  }
  return total;
}

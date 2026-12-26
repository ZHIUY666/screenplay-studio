import type { ScriptElement } from '../model/element';
import type { Screenplay } from '../model/screenplay';
import { tagForKind } from './grammar';
import { escapeContentLine, quoteAttributeValue } from './escape';

/** 序列化元素正文：逐行转义行首特殊字符，软换行用 `\n` 保留。 */
function serializeText(text: string): string {
  return text.split('\n').map(escapeContentLine).join('\n');
}

function serializeElement(element: ScriptElement): string {
  const tag = tagForKind(element.kind);
  const attributes: string[] = [`id=${quoteAttributeValue(element.id)}`];
  if (element.kind === 'sceneHeading' && element.number !== undefined && element.number !== '') {
    attributes.push(`number=${quoteAttributeValue(element.number)}`);
  }
  const head = `@${tag}{${attributes.join(', ')}}`;
  const body = serializeText(element.text);
  if (body === '') return head;
  // 正文首行可能为空（text 以 \n 开头），保留分隔空格作为首行标记。
  return `${head} ${body}`;
}

/**
 * 把领域模型序列化为确定性的标准文本：
 * - UTF-8（无 BOM 概念，返回字符串）、LF 换行、文件末尾有换行；
 * - 头部固定顺序：`%screenplay 1`、`%id`、`%title`（`%author` 仅当存在时输出）；
 * - 空行后按 `elements` 顺序输出元素，元素之间恰有一个空行；
 * - 属性固定顺序：`id` 在前，`number` 紧随其后；
 * - 内容行行首为 `@`、`%`、`\` 时加 `\` 转义；空元素输出 `@tag{id=...}` 且不附带空格。
 *
 * 纯函数；不修改入参。
 */
export function serializeScreenplay(screenplay: Screenplay): string {
  const headerLines: string[] = ['%screenplay 1', `%id ${quoteAttributeValue(screenplay.id)}`];
  if (screenplay.meta.title !== '') {
    headerLines.push(`%title ${quoteAttributeValue(screenplay.meta.title)}`);
  }
  if (screenplay.meta.author !== undefined && screenplay.meta.author !== '') {
    headerLines.push(`%author ${quoteAttributeValue(screenplay.meta.author)}`);
  }

  const chunks: string[] = [headerLines.join('\n')];
  if (screenplay.elements.length > 0) {
    chunks.push('');
    chunks.push(screenplay.elements.map(serializeElement).join('\n\n'));
  }
  return chunks.join('\n') + '\n';
}

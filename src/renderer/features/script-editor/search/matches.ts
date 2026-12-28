import type { Node as PMNode } from 'prosemirror-model';
import { findTextMatches, type FindTextOptions } from '@core/editor-text/find-replace';

/** 编辑器内一个匹配：顶层块索引 + 文档绝对位置（from 含，to 不含）。 */
export interface EditorMatch {
  readonly blockIndex: number;
  readonly from: number;
  readonly to: number;
}

/** 块内文本提取：硬换行映射为 `\n`，与模型文本口径一致。 */
function blockText(node: PMNode): string {
  return node.textBetween(0, node.content.size, '\n', (leaf) =>
    leaf.type.name === 'hard_break' ? '\n' : '',
  );
}

/**
 * 在各顶层块的文本内查找匹配；匹配不跨顶层块。
 * 文本偏移与文档位置一一对应：`from = blockStart + 1 + start`，`to = blockStart + 1 + end`。
 */
export function collectEditorMatches(
  doc: PMNode,
  query: string,
  options?: FindTextOptions,
): readonly EditorMatch[] {
  const matches: EditorMatch[] = [];
  if (query === '') return matches;

  let blockStart = 0;
  for (let i = 0; i < doc.childCount; i += 1) {
    const node = doc.child(i);
    const text = blockText(node);
    for (const match of findTextMatches(text, query, options)) {
      matches.push({
        blockIndex: i,
        from: blockStart + 1 + match.start,
        to: blockStart + 1 + match.end,
      });
    }
    blockStart += node.nodeSize;
  }
  return matches;
}

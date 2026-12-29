import type { ReactNode } from 'react';

/**
 * 安全的基础 Markdown 渲染：仅支持段落 / 无序列表 / 有序列表 / 围栏代码块 / 行内代码 / 粗体。
 * 全程只产出 React 文本节点，不使用 dangerouslySetInnerHTML；源码中的原始 HTML（如 `<img onerror>`）
 * 会按纯文本转义显示，绝不解析为 DOM。
 */

type InlineToken =
  | { readonly type: 'text'; readonly value: string }
  | { readonly type: 'code'; readonly value: string }
  | { readonly type: 'bold'; readonly value: string };

const INLINE_TOKEN_RE = /`([^`]+)`|\*\*([^*]+)\*\*/g;

/** 把一段行内文本切分为普通文本 / 行内代码 / 粗体片段。 */
function tokenizeInline(text: string): readonly InlineToken[] {
  const tokens: InlineToken[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(INLINE_TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > lastIndex) tokens.push({ type: 'text', value: text.slice(lastIndex, index) });
    const code = match[1];
    const bold = match[2];
    if (code !== undefined) tokens.push({ type: 'code', value: code });
    else if (bold !== undefined) tokens.push({ type: 'bold', value: bold });
    lastIndex = index + match[0].length;
  }
  if (lastIndex < text.length) tokens.push({ type: 'text', value: text.slice(lastIndex) });
  return tokens;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  return tokenizeInline(text).map((token, index) => {
    const key = `${keyPrefix}-${index}`;
    if (token.type === 'code') {
      return (
        <code key={key} className="agent-md-code">
          {token.value}
        </code>
      );
    }
    if (token.type === 'bold') {
      return (
        <strong key={key} className="agent-md-bold">
          {token.value}
        </strong>
      );
    }
    return <span key={key}>{token.value}</span>;
  });
}

interface CodeBlock {
  readonly kind: 'code';
  readonly text: string;
}

interface ParagraphBlock {
  readonly kind: 'paragraph';
  readonly text: string;
}

interface ListBlock {
  readonly kind: 'list';
  readonly ordered: boolean;
  readonly items: readonly string[];
}

type Block = CodeBlock | ParagraphBlock | ListBlock;

const BULLET_RE = /^\s*[-*]\s+(.*)$/;
const ORDERED_RE = /^\s*\d+\.\s+(.*)$/;

/** 把纯文本拆成块级结构；围栏代码块之外的内容不做任何 HTML 解析。 */
function parseBlocks(source: string): readonly Block[] {
  const blocks: Block[] = [];
  const lines = source.split(/\r?\n/);
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let codeText: string[] | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list !== null) {
      blocks.push({ kind: 'list', ordered: list.ordered, items: list.items });
      list = null;
    }
  };

  for (const line of lines) {
    if (codeText !== null) {
      if (/^\s*```/.test(line)) {
        blocks.push({ kind: 'code', text: codeText.join('\n') });
        codeText = null;
      } else {
        codeText.push(line);
      }
      continue;
    }
    if (/^\s*```/.test(line)) {
      flushParagraph();
      flushList();
      codeText = [];
      continue;
    }
    const bullet = BULLET_RE.exec(line);
    if (bullet !== null) {
      flushParagraph();
      if (list === null || list.ordered) list = { ordered: false, items: [] };
      list.items.push(bullet[1] ?? '');
      continue;
    }
    const ordered = ORDERED_RE.exec(line);
    if (ordered !== null) {
      flushParagraph();
      if (list === null || !list.ordered) list = { ordered: true, items: [] };
      list.items.push(ordered[1] ?? '');
      continue;
    }
    if (line.trim() === '') {
      flushParagraph();
      flushList();
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  if (codeText !== null) blocks.push({ kind: 'code', text: codeText.join('\n') });
  return blocks;
}

export function Markdown({ text, testId }: { readonly text: string; readonly testId?: string }) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) return null;
  return (
    <div className="agent-md" data-testid={testId}>
      {blocks.map((block, index) => {
        const key = `block-${index}`;
        if (block.kind === 'code') {
          return (
            <pre key={key} className="agent-md-pre">
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.kind === 'paragraph') {
          return <p key={key}>{renderInline(block.text, key)}</p>;
        }
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag key={key} className="agent-md-list">
            {block.items.map((item, itemIndex) => (
              <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>
            ))}
          </ListTag>
        );
      })}
    </div>
  );
}

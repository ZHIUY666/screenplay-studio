import type { DraftParseOptions, DraftSourceFormat } from './draft-types';

/** 建议标题最大长度（字符数）。 */
const TITLE_MAX_LENGTH = 200;

/** 粗稿来源文件可识别的扩展名（用于标题回退时剥离）。 */
const DRAFT_EXTENSIONS = ['.markdown', '.txt', '.md', '.docx', '.screenplay'];

export interface NormalizedLine {
  /** 清理排版噪声后的可读文本；空行不出现在列表中。 */
  readonly text: string;
  /** 原始输入中的 1 起算行号。 */
  readonly sourceLine: number;
}

export interface NormalizedDraft {
  readonly lines: readonly NormalizedLine[];
  readonly suggestedTitle: string | null;
  readonly isBinary: boolean;
  readonly isEmpty: boolean;
}

/** 按扩展名推断来源格式；无文件名时按纯文本处理。 */
export function resolveDraftFormat(options?: DraftParseOptions): DraftSourceFormat {
  const explicit = options?.format;
  if (explicit !== undefined) return explicit;
  const fileName = options?.fileName;
  if (fileName === undefined) return 'txt';
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const lower = base.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.screenplay')) return 'screenplay';
  return 'txt';
}

/**
 * 二进制/乱码检测：含 NUL 直接判定；其余 C0 控制字符（不含制表/换行/回车）
 * 在非空白字符中占比超过 25% 时判定为二进制。
 */
function looksBinary(text: string): boolean {
  if (text.includes('\u0000')) return true;
  let nonSpace = 0;
  let controls = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13) continue;
    nonSpace += 1;
    if (code < 32 || code === 127) controls += 1;
  }
  return nonSpace > 0 && controls / nonSpace > 0.25;
}

const H1_RE = /^#\s+(.+?)\s*#*$/;
const HEADING_RE = /^#{1,6}\s+/;
const HORIZONTAL_RULE_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const QUOTE_PREFIX_RE = /^\s*>\s?/;
const LIST_PREFIX_RE = /^\s*(?:[-*+]|\d+[.)])\s+/;

/** 剥离 Markdown 行内标记；链接保留显示文字，其余标记去除。 */
function stripMarkdownInline(line: string): string {
  return line
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`+/g, '')
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .replace(/__([^_]*)__/g, '$1')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
    .replace(/(^|[^_])_([^_\n]+)_/g, '$1$2')
    .replace(/[*_]/g, '')
    .trim();
}

function clampTitle(title: string): string | null {
  const trimmed = title.trim();
  if (trimmed === '') return null;
  return trimmed.slice(0, TITLE_MAX_LENGTH);
}

/** 从文件名回退标题：去路径、去粗稿扩展名，空结果返回 `null`。 */
function titleFromFileName(fileName: string | undefined): string | null {
  if (fileName === undefined) return null;
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  let name = base;
  for (const ext of DRAFT_EXTENSIONS) {
    if (name.toLowerCase().endsWith(ext)) {
      name = name.slice(0, -ext.length);
      break;
    }
  }
  return clampTitle(name);
}

/**
 * 输入预处理：BOM 剥离、换行规范化、Markdown 标记清理、空白折叠。
 * `sourceLine` 在清理前按原始行记录，保证行号不被 Markdown 清理错位。
 */
export function normalizeDraft(input: string, options?: DraftParseOptions): NormalizedDraft {
  const format = resolveDraftFormat(options);
  let text = input;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const isBinary = looksBinary(text);
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const isMarkdown = format === 'md';

  const lines: NormalizedLine[] = [];
  let h1Title: string | null = null;

  rawLines.forEach((raw, index) => {
    const sourceLine = index + 1;
    let line = raw;
    if (isMarkdown) {
      if (HORIZONTAL_RULE_RE.test(line)) return;
      const h1Match = H1_RE.exec(line);
      if (h1Match !== null && h1Match[1] !== undefined && h1Title === null) {
        h1Title = clampTitle(h1Match[1]);
        // 一级标题作为标题候选，不进入正文元素；其余标题级别剥离 `#` 后保留为正文。
        return;
      }
      line = line.replace(HEADING_RE, '');
      line = line.replace(QUOTE_PREFIX_RE, '');
      line = line.replace(LIST_PREFIX_RE, '');
      line = stripMarkdownInline(line);
    }
    line = line.replace(/\s+/g, ' ').trim();
    if (line === '') return;
    lines.push({ text: line, sourceLine });
  });

  const suggestedTitle = h1Title ?? titleFromFileName(options?.fileName);
  return { lines, suggestedTitle, isBinary, isEmpty: lines.length === 0 };
}

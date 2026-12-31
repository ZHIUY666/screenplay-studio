import path from 'node:path';
import { unzipSync } from 'fflate';
import { createAppError } from '@application/errors/app-error';
import type { AppError } from '@shared/errors';
import { err, type DraftFilePayload, type Result } from '@shared/types';

/**
 * 粗稿文件纯解析层：不依赖 Electron / fs，可在 vitest 中直接单测。
 * 主进程 IO（对话框、readFile）在组合根收口；这里只做扩展名白名单、大小上限、
 * 编码探测、NUL / 二进制拦截与 DOCX 文本提取。
 */

export type DraftFileFormat = 'txt' | 'md' | 'docx' | 'screenplay';

/** 文本类粗稿上限：2MB（2 * 1024 * 1024 字节）。 */
export const DRAFT_TEXT_MAX_BYTES = 2 * 1024 * 1024;
/** DOCX 粗稿上限：10MB。 */
export const DRAFT_DOCX_MAX_BYTES = 10 * 1024 * 1024;

export interface ParseDraftFileInput {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly traceId: string;
}

/** 按扩展名（大小写不敏感）判定格式；不在白名单返回 null。 */
export function draftFormatFromFileName(fileName: string): DraftFileFormat | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.txt')) return 'txt';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.screenplay')) return 'screenplay';
  return null;
}

interface DecodedText {
  readonly text: string;
  readonly encoding: DraftFilePayload['encoding'];
}

/** 解码 XML 实体：命名字体 + 数字实体（十进制 / 十六进制）；`&amp;` 最后解码。 */
function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_match, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

/** 段落正则：自闭合 `<w:p/>` 或 `<w:p ...>...</w:p>`；线性惰性匹配，不做回溯嵌套。 */
const PARAGRAPH_RE = /<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;

/** 解析单段 XML：只收 `<w:t>` 文本，`<w:br/>` → 换行，`<w:tab/>` → 制表符；忽略 instrText / delText。 */
function extractParagraphText(paragraphXml: string): string {
  const tokens = paragraphXml.match(/<[^>]*>|[^<]+/g) ?? [];
  let output = '';
  let inText = false;
  let skip = false;

  for (const token of tokens) {
    if (!token.startsWith('<')) {
      if (inText && !skip) output += decodeXmlEntities(token);
      continue;
    }
    const rawTag = token.slice(1, -1).trim();
    const closing = rawTag.startsWith('/');
    const noSlash = (closing ? rawTag.slice(1) : rawTag).replace(/\/$/, '');
    const [firstName = ''] = noSlash.split(/\s/, 1);
    const tagName = firstName.toLowerCase();
    if (tagName === 'w:t') {
      inText = !closing;
    } else if (tagName === 'w:instrText' || tagName === 'w:delText') {
      skip = !closing;
    } else if (tagName === 'w:br') {
      output += '\n';
    } else if (tagName === 'w:tab') {
      output += '\t';
    }
  }
  return output;
}

/** 从 DOCX（zip）解压并提取正文纯文本；解压失败 / 缺 word/document.xml 视为无效 DOCX。 */
function extractDocxText(bytes: Uint8Array, traceId: string): Result<string, AppError> {
  let zip: Record<string, Uint8Array>;
  try {
    zip = unzipSync(bytes);
  } catch {
    return err(createAppError({ code: 'IMPORT_INVALID_DOCX', traceId }));
  }

  const entry = zip['word/document.xml'];
  if (entry === undefined) {
    return err(createAppError({ code: 'IMPORT_INVALID_DOCX', traceId }));
  }
  const xml = typeof entry === 'string' ? entry : new TextDecoder('utf-8').decode(entry);

  const paragraphs = xml.match(PARAGRAPH_RE) ?? [];
  const lines = paragraphs
    .map((paragraph) => extractParagraphText(paragraph))
    .filter((line) => line.trim() !== '');
  return { ok: true, value: lines.join('\n') };
}

/** 文本解码：BOM 优先 → UTF-8 fatal → GB18030 回退；两者都失败视为读取失败。 */
function decodeText(bytes: Uint8Array, traceId: string): Result<DecodedText, AppError> {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return {
      ok: true,
      value: { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' },
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return {
      ok: true,
      value: { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' },
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return {
      ok: true,
      value: { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' },
    };
  }

  try {
    return {
      ok: true,
      value: { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' },
    };
  } catch {
    // 继续尝试 GB18030。
  }
  try {
    return {
      ok: true,
      value: { text: new TextDecoder('gb18030', { fatal: true }).decode(bytes), encoding: 'gb18030' },
    };
  } catch {
    return err(createAppError({ code: 'IMPORT_READ_FAILED', traceId }));
  }
}

/**
 * 解析粗稿文件字节：返回可直接交给上层解析的文本载荷（不含绝对路径）。
 * 所有预期失败通过 Result 返回，不抛异常。
 */
export function parseDraftFile(input: ParseDraftFileInput): Result<DraftFilePayload, AppError> {
  const { fileName, bytes, traceId } = input;

  const format = draftFormatFromFileName(fileName);
  if (format === null) {
    return err(createAppError({ code: 'IMPORT_UNSUPPORTED_FORMAT', traceId }));
  }
  if (bytes.length === 0) {
    return err(createAppError({ code: 'IMPORT_EMPTY_FILE', traceId }));
  }

  const limit = format === 'docx' ? DRAFT_DOCX_MAX_BYTES : DRAFT_TEXT_MAX_BYTES;
  if (bytes.length > limit) {
    return err(createAppError({ code: 'IMPORT_FILE_TOO_LARGE', traceId }));
  }

  if (format === 'docx') {
    const textResult = extractDocxText(bytes, traceId);
    if (!textResult.ok) return textResult;
    if (textResult.value.trim() === '') {
      return err(createAppError({ code: 'IMPORT_EMPTY_FILE', traceId }));
    }
    return {
      ok: true,
      value: {
        fileName: path.basename(fileName),
        format,
        text: textResult.value,
        sizeBytes: bytes.length,
        encoding: 'docx',
      },
    };
  }

  const decoded = decodeText(bytes, traceId);
  if (!decoded.ok) return decoded;
  if (decoded.value.text.includes('\u0000')) {
    return err(createAppError({ code: 'IMPORT_READ_FAILED', traceId }));
  }
  if (decoded.value.text.trim() === '') {
    return err(createAppError({ code: 'IMPORT_EMPTY_FILE', traceId }));
  }
  return {
    ok: true,
    value: {
      fileName: path.basename(fileName),
      format,
      text: decoded.value.text,
      sizeBytes: bytes.length,
      encoding: decoded.value.encoding,
    },
  };
}

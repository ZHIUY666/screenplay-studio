import type { Diagnostic } from '../screenplay-format/diagnostics';
import { parseScreenplay } from '../screenplay-format/parser';
import { normalizeScreenplayText } from '../screenplay-format/text';
import { countTextChars } from '../model/word-count';
import type {
  DraftElement,
  DraftParseIssue,
  DraftParseResult,
  DraftParseStats,
} from './draft-types';

/** 建议标题最大长度（与粗稿解析口径一致）。 */
const TITLE_MAX_LENGTH = 200;

/** 原生元素标签行：行首 `@<tag>{...}`，用于回标元素在原文中的行号。 */
const TAG_LINE_RE = /^@(?:scene|action|character|parenthetical|dialogue|transition)\b/;

/**
 * 原生 `.screenplay` 解析结果转粗稿预览结果。
 * - 成功：保留标题、元素类型 / 文本 / 顺序与统计，元素置信度恒为 1（原生解析无启发式猜测）；
 * - 失败：返回可读错误文案与逐条诊断，不退回粗稿解析器乱解析。
 */
export type ScreenplayDraftResult =
  | { readonly ok: true; readonly draft: DraftParseResult }
  | { readonly ok: false; readonly message: string; readonly issues: readonly DraftParseIssue[] };

function clampTitle(title: string): string | null {
  const trimmed = title.trim();
  if (trimmed === '') return null;
  return trimmed.slice(0, TITLE_MAX_LENGTH);
}

/** 按出现顺序扫描标签所在行号（1 起算），与解析出的元素顺序一一对应。 */
function scanTagLines(text: string): readonly number[] {
  const lines = normalizeScreenplayText(text).split('\n');
  const tagLines: number[] = [];
  lines.forEach((line, index) => {
    if (TAG_LINE_RE.test(line.trimStart())) tagLines.push(index + 1);
  });
  return tagLines;
}

function diagnosticToIssue(diagnostic: Diagnostic): DraftParseIssue {
  return {
    code: diagnostic.code,
    message: diagnostic.message,
    line: diagnostic.line,
  };
}

function buildStats(elements: readonly DraftElement[]): DraftParseStats {
  let characterCount = 0;
  for (const element of elements) {
    characterCount += countTextChars(element.text);
  }
  return {
    elementCount: elements.length,
    sceneCount: elements.filter((element) => element.kind === 'sceneHeading').length,
    characterCount,
    wordCount: characterCount,
  };
}

/**
 * 把原生 `.screenplay` 文本转换为导入预览用的粗稿结果。
 * 纯函数：不修改入参；不读取文件、不访问网络。
 */
export function convertScreenplayToDraft(text: string): ScreenplayDraftResult {
  const parsed = parseScreenplay(text);

  if (!parsed.ok) {
    const issues = parsed.diagnostics.map(diagnosticToIssue);
    const first = parsed.diagnostics[0];
    const detail = first === undefined ? '无法识别文件内容' : `${first.message}（第 ${first.line} 行）`;
    return {
      ok: false,
      message: `原生剧本解析失败：${detail}`,
      issues,
    };
  }

  const tagLines = scanTagLines(text);
  const elements: DraftElement[] = parsed.screenplay.elements.map((element, index) => ({
    kind: element.kind,
    text: element.text,
    confidence: 1,
    sourceLine: tagLines[index] ?? index + 1,
  }));

  const issues: DraftParseIssue[] = parsed.warnings.map(diagnosticToIssue);
  const suggestedTitle = clampTitle(parsed.screenplay.meta.title);

  return {
    ok: true,
    draft: {
      elements,
      issues,
      stats: buildStats(elements),
      suggestedTitle,
    },
  };
}

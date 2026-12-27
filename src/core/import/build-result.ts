import { countTextChars } from '../model/word-count';
import type {
  DraftElement,
  DraftParseIssue,
  DraftParseResult,
  DraftParseStats,
} from './draft-types';
import { parseDraftLines } from './heuristic-parser';
import type { NormalizedDraft } from './normalize';

const EMPTY_STATS: DraftParseStats = {
  elementCount: 0,
  sceneCount: 0,
  characterCount: 0,
  wordCount: 0,
};

function buildStats(elements: readonly DraftElement[]): DraftParseStats {
  let characterCount = 0;
  for (const element of elements) {
    characterCount += countTextChars(element.text);
  }
  // 词数口径复用 `countScreenplayWords`：底层为 `countTextChars` 非空白字符数之和，
  // 中英文混排均按非空白字符计数，故与 characterCount 同值。
  return {
    elementCount: elements.length,
    sceneCount: elements.filter((element) => element.kind === 'sceneHeading').length,
    characterCount,
    wordCount: characterCount,
  };
}

function buildIssues(elements: readonly DraftElement[]): readonly DraftParseIssue[] {
  const issues: DraftParseIssue[] = [];
  if (elements.length > 0 && !elements.some((element) => element.kind === 'sceneHeading')) {
    issues.push({
      code: 'NO_SCENE_HEADING',
      message: '未识别到场景标题，可在预览中把某行改为场景标题',
    });
  }
  if (elements.some((element) => element.confidence < 0.55)) {
    issues.push({
      code: 'LOW_CONFIDENCE',
      message: '部分元素置信度较低，建议在预览中核对类型与文本',
    });
  }
  return issues;
}

/** 由预处理结果组装解析结果；空输入 / 二进制返回空元素、全 0 统计与 null 标题。 */
export function buildDraftResult(normalized: NormalizedDraft): DraftParseResult {
  if (normalized.isBinary) {
    return {
      elements: [],
      issues: [{ code: 'BINARY_CONTENT', message: '输入内容疑似二进制或乱码，无法解析为剧本文本' }],
      stats: EMPTY_STATS,
      suggestedTitle: null,
    };
  }
  if (normalized.isEmpty) {
    return {
      elements: [],
      issues: [{ code: 'EMPTY_INPUT', message: '输入内容为空或仅含空白' }],
      stats: EMPTY_STATS,
      suggestedTitle: null,
    };
  }

  const elements = parseDraftLines(normalized.lines);
  return {
    elements,
    issues: buildIssues(elements),
    stats: buildStats(elements),
    suggestedTitle: normalized.suggestedTitle,
  };
}

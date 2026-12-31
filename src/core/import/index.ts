import type { DraftParseOptions, DraftParseResult } from './draft-types';
import { buildDraftResult } from './build-result';
import { normalizeDraft } from './normalize';

export * from './draft-types';
export { resolveDraftFormat, normalizeDraft } from './normalize';
export { parseDraftLines } from './heuristic-parser';
export { buildDraftResult } from './build-result';
export {
  convertScreenplayToDraft,
  type ScreenplayDraftResult,
} from './screenplay-draft';

/**
 * 粗稿解析入口：把 txt / md / docx 提取出的纯文本（或预览转换前的 `.screenplay` 文本）解析为结构化草稿元素。
 *
 * 纯函数：不修改入参；不读取文件、不访问网络、不使用时间与随机数。
 * `docx` 传入时按纯文本规则解析（DOCX 解压与文本提取由主进程负责）。
 *
 * @param input 粗稿纯文本。
 * @param options 可选来源格式与文件名；格式缺省时按文件名扩展名推断。
 */
export function parseRoughDraft(input: string, options?: DraftParseOptions): DraftParseResult {
  const normalized = normalizeDraft(input, options);
  return buildDraftResult(normalized);
}

import type { ElementKind } from '../model/element';

/**
 * 粗稿来源格式。`docx` 由主进程先解压提取为纯文本后再传入解析器，
 * 解析器内部对 `docx` 与 `txt` 采用同一套纯文本规则；
 * `screenplay` 为原生 `.screenplay`，由专用转换模块交给原生解析器处理。
 */
export type DraftSourceFormat = 'txt' | 'md' | 'docx' | 'screenplay';

/**
 * 粗稿解析产出的单个草稿元素。`kind` 为六类领域元素之一；
 * `confidence` 为规则判定置信度（0..1），供预览界面分级高亮。
 */
export interface DraftElement {
  readonly kind: ElementKind;
  /** 清理排版噪声后的可读文本；保留原始中文标点与用词，不擅自改写。 */
  readonly text: string;
  /** 置信度，取值范围 [0, 1]。 */
  readonly confidence: number;
  /** 原始输入中的 1 起算行号；空行/被丢弃的标记行不占用元素行号。 */
  readonly sourceLine: number;
}

/** 粗稿解析过程中的提示项（空输入、二进制、无场景标题、低置信度等）。 */
export interface DraftParseIssue {
  /** 大写蛇形错误/提示码，见 `docs/spec/draft-import.md` issues 表。 */
  readonly code: string;
  /** 面向用户的中文可读说明。 */
  readonly message: string;
  /** 关联的原始行号（1 起算）；文档级问题可缺省。 */
  readonly line?: number;
}

/** 粗稿解析统计口径，与领域模型派生统计保持一致。 */
export interface DraftParseStats {
  /** 元素总数 = `elements.length`。 */
  readonly elementCount: number;
  /** 场景标题（`sceneHeading`）元素数。 */
  readonly sceneCount: number;
  /** 所有元素文本去掉空白后的 Unicode code point 数（对齐 `deriveScenes` 口径）。 */
  readonly characterCount: number;
  /** 词数：复用 `core/model/word-count` 现有口径（非空白字符数之和）。 */
  readonly wordCount: number;
}

/** 粗稿解析结果。纯函数产出，不修改入参。 */
export interface DraftParseResult {
  readonly elements: readonly DraftElement[];
  readonly issues: readonly DraftParseIssue[];
  readonly stats: DraftParseStats;
  /** 建议剧本标题；无候选时为 `null`。 */
  readonly suggestedTitle: string | null;
}

/** `parseRoughDraft` 可选选项。 */
export interface DraftParseOptions {
  /** 显式指定来源格式；缺省时按 `fileName` 扩展名推断。 */
  readonly format?: DraftSourceFormat;
  /** 原始文件名（仅用于格式推断与标题回退；不接收绝对路径）。 */
  readonly fileName?: string;
}

/**
 * 可选增强器扩展点：默认离线解析不调用；后续若接入可选 AI / 规则增强，
 * 由调用方显式注入并自行负责联网、隐私告知与输出校验。
 *
 * 核心解析器本身不持有网络依赖、不读取 API key、不发起任何网络请求；
 * 未经用户明确开启，不得调用此接口。
 */
export interface DraftEnhancer {
  /**
   * 对离线解析出的草稿元素做二次增强，返回调整后的元素列表。
   * 实现方必须自行保证：不泄露正文到未授权渠道、输出仍满足 `DraftElement` 形状。
   */
  enhance(input: {
    readonly format: DraftSourceFormat;
    readonly elements: readonly DraftElement[];
  }): Promise<readonly DraftElement[]>;
}

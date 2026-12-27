import type { ElementKind, ScriptElement } from '../model/element';
import type { Screenplay } from '../model/screenplay';
import { ALL_FORMAT_TAGS, FORMAT_VERSION, KIND_BY_TAG } from './grammar';
import type { FormatTag } from './grammar';
import { errorDiagnostic, warningDiagnostic } from './diagnostics';
import type { Diagnostic, ParseResult } from './diagnostics';
import { parseAttributeBlock } from './attributes';
import { unescapeContentLine, unquoteHeaderValue } from './escape';
import { createDeterministicIdSource } from './auto-ids';
import { normalizeScreenplayText } from './text';

/**
 * 缺失 id 时的 ID 来源（注入以避免 core 直接使用随机数）。
 * `parseScreenplay` 未传 `options.ids` 时，必须使用确定性的自动 ID（前缀 `auto_`），
 * 且不得与文件中已出现的 id 冲突。
 */
export interface IdSource {
  scriptId(): string;
  elementId(kind: ElementKind): string;
}

export interface ParseOptions {
  readonly ids?: IdSource;
}

/** 不透明 id 字符集：字母、数字、`_`、`.`、`:`、`-`。 */
const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;
const DIRECTIVE_RE = /^%([A-Za-z0-9_-]*)(?:[ \t]+(.*))?$/;

interface ParseState {
  readonly errors: Diagnostic[];
  readonly warnings: Diagnostic[];
  readonly elements: ScriptElement[];
  readonly seenDirectives: Set<string>;
  readonly seenIds: Set<string>;
  scriptId: string | undefined;
  metaTitle: string;
  metaAuthor: string | undefined;
  assigned: boolean;
  firstAssignLine: number;
  versionLine: number;
  hasVersion: boolean;
  elementsStarted: boolean;
}

function noteAssignment(state: ParseState, lineNumber: number): void {
  state.assigned = true;
  if (lineNumber < state.firstAssignLine) state.firstAssignLine = lineNumber;
}

function parseDirective(line: string, lineNumber: number, state: ParseState): void {
  const match = DIRECTIVE_RE.exec(line);
  const name = match?.[1] ?? '';
  const rest = match?.[2] ?? '';

  if (name !== 'screenplay' && name !== 'id' && name !== 'title' && name !== 'author') {
    state.errors.push(
      errorDiagnostic('FORMAT_UNKNOWN_DIRECTIVE', `未知指令 %${name}`, lineNumber, 1),
    );
    return;
  }
  if (state.seenDirectives.has(name)) {
    state.errors.push(
      errorDiagnostic('FORMAT_INVALID_DIRECTIVE', `指令 %${name} 重复`, lineNumber, 1),
    );
    return;
  }
  state.seenDirectives.add(name);

  if (name === 'screenplay') {
    const trimmed = rest.trim();
    const versionMatch = /^(\d+)$/.exec(trimmed);
    if (!versionMatch) {
      state.errors.push(
        errorDiagnostic(
          'FORMAT_INVALID_DIRECTIVE',
          '%screenplay 缺少合法正整数版本号',
          lineNumber,
          1,
        ),
      );
      return;
    }
    const version = Number(versionMatch[1]);
    if (version <= 0) {
      state.errors.push(
        errorDiagnostic(
          'FORMAT_INVALID_DIRECTIVE',
          '%screenplay 版本号必须为正整数',
          lineNumber,
          1,
        ),
      );
      return;
    }
    if (version !== FORMAT_VERSION) {
      state.errors.push(
        errorDiagnostic(
          'FORMAT_UNSUPPORTED_VERSION',
          '格式版本高于当前应用支持版本',
          lineNumber,
          1,
        ),
      );
      return;
    }
    state.hasVersion = true;
    state.versionLine = lineNumber;
    return;
  }

  if (name === 'id') {
    if (rest === '' || /\s/.test(rest)) {
      state.errors.push(
        errorDiagnostic('FORMAT_INVALID_DIRECTIVE', '%id 值必须非空且不含空白', lineNumber, 1),
      );
      return;
    }
    state.scriptId = rest;
    state.seenIds.add(rest);
    return;
  }

  // `%title` / `%author`：必须有空格分隔；值可裸写整行，或按 §3.2 的属性值引号规则用双引号包裹并转义。
  // 解析兼容裸写、引号值及历史重复转义值（unquoteHeaderValue 递归还原至稳定）。
  const hasSeparator = /^%[A-Za-z0-9_-]*[ \t]/.test(line);
  if (!hasSeparator) {
    state.errors.push(
      errorDiagnostic('FORMAT_INVALID_DIRECTIVE', `%${name} 后缺少空格与值`, lineNumber, 1),
    );
    return;
  }
  const decoded = unquoteHeaderValue(rest);
  if (name === 'title') {
    state.metaTitle = decoded;
  } else if (decoded !== '') {
    state.metaAuthor = decoded;
  }
}

function parseElement(
  line: string,
  lineIndex: number,
  lines: readonly string[],
  state: ParseState,
  source: IdSource,
): number {
  const lineNumber = lineIndex + 1;
  const braceIndex = line.indexOf('{');
  const rawTag = braceIndex === -1 ? line.slice(1) : line.slice(1, braceIndex);
  const tagName = rawTag.split(/\s/)[0] ?? '';

  if (!ALL_FORMAT_TAGS.includes(tagName as FormatTag)) {
    state.errors.push(errorDiagnostic('FORMAT_UNKNOWN_TAG', `未知标签 @${tagName}`, lineNumber, 1));
    return lineIndex + 1;
  }
  const kind = KIND_BY_TAG[tagName as FormatTag];
  state.elementsStarted = true;

  if (braceIndex === -1) {
    state.errors.push(
      errorDiagnostic('FORMAT_INVALID_ATTRIBUTE', '缺少属性块 {...}', lineNumber, 1),
    );
    return lineIndex + 1;
  }

  const block = parseAttributeBlock(line, braceIndex, lineNumber);
  state.errors.push(...block.errors);
  if (block.closeBraceIndex === -1) return lineIndex + 1;

  const afterBlock = line.slice(block.closeBraceIndex + 1);
  if (afterBlock !== '' && afterBlock[0] !== ' ') {
    state.errors.push(
      errorDiagnostic(
        'FORMAT_INVALID_ATTRIBUTE',
        '属性块后应是单个空格或行尾',
        lineNumber,
        block.closeBraceIndex + 2,
      ),
    );
    return lineIndex + 1;
  }
  const firstLine = afterBlock.startsWith(' ') ? afterBlock.slice(1) : afterBlock;

  let id: string | undefined;
  let number: string | undefined;
  for (const attr of block.attributes) {
    if (attr.key === 'id') {
      if (!ID_PATTERN.test(attr.value)) {
        state.errors.push(
          errorDiagnostic('FORMAT_INVALID_ATTRIBUTE', 'id 格式非法', lineNumber, 1),
        );
      } else {
        id = attr.value;
      }
    } else if (attr.key === 'number') {
      if (kind !== 'sceneHeading') {
        state.errors.push(
          errorDiagnostic('FORMAT_UNKNOWN_ATTRIBUTE', 'number 仅允许用于场景标题', lineNumber, 1),
        );
      } else if (attr.value === '') {
        state.errors.push(
          errorDiagnostic('FORMAT_INVALID_ATTRIBUTE', 'number 不能为空', lineNumber, 1),
        );
      } else {
        number = attr.value;
      }
    } else {
      state.errors.push(
        errorDiagnostic('FORMAT_UNKNOWN_ATTRIBUTE', `未知属性 ${attr.key}`, lineNumber, 1),
      );
    }
  }

  let elementId = id;
  if (elementId === undefined) {
    elementId = source.elementId(kind);
    noteAssignment(state, lineNumber);
  }
  if (state.seenIds.has(elementId)) {
    state.errors.push(
      errorDiagnostic('FORMAT_DUPLICATE_ID', `元素 id 重复：${elementId}`, lineNumber, 1),
    );
  } else {
    state.seenIds.add(elementId);
  }

  const bodyLines: string[] = [firstLine];
  let cursor = lineIndex + 1;
  while (cursor < lines.length) {
    const nextLine = lines[cursor] ?? '';
    if (nextLine[0] === '@' || nextLine[0] === '%') break;
    bodyLines.push(nextLine);
    cursor += 1;
  }
  while (bodyLines.length > 0 && (bodyLines[bodyLines.length - 1] ?? '').trim() === '') {
    bodyLines.pop();
  }
  const text = bodyLines.map(unescapeContentLine).join('\n');

  const element: ScriptElement =
    kind === 'sceneHeading'
      ? { kind, id: elementId, text, ...(number === undefined ? {} : { number }) }
      : { kind, id: elementId, text };
  state.elements.push(element);

  return cursor;
}

/**
 * 解析 `.screenplay` 文本。
 *
 * 规则摘要（完整规范见 docs/spec/screenplay-format.md）：
 * - 接受 CRLF / LF 与 UTF-8 BOM；`%screenplay <主版本>` 必须存在且位于首个有效行；
 * - 头部指令 `%id`、`%title`、`%author` 可选（顺序任意，必须位于所有元素之前）；
 * - 元素标签 `@scene/@action/@character/@parenthetical/@dialogue/@transition` 必须从第 0 列开始；
 * - 标签行 `}` 之后的文本为首行，后续直到下一个第 0 列的 `@` / `%` 行之前都属于该元素；
 *   保留块内软换行与段内空行，去掉末尾空行；
 * - 行首转义：内容行以 `@`、`%`、`\` 开头时在行首加 `\`；解析时行首 `\\`、`\@`、`\%` 还原；
 * - 属性 `{key=value, key="带空格的值"}`，未知指令/标签/属性、重复 id、非法语法都返回带行列的 error；
 * - 缺失的 `%id` 或元素 `id` 通过 `options.ids` 或确定性 `auto_` 前缀补齐，不视为错误；
 * - 空元素（`@action{id=a03}`）合法并原样保留。
 *
 * 不抛异常；错误作为 `diagnostics` 返回。
 */
export function parseScreenplay(text: string, options?: ParseOptions): ParseResult {
  const lines = normalizeScreenplayText(text).split('\n');
  const state: ParseState = {
    errors: [],
    warnings: [],
    elements: [],
    seenDirectives: new Set<string>(),
    seenIds: new Set<string>(),
    scriptId: undefined,
    metaTitle: '',
    metaAuthor: undefined,
    assigned: false,
    firstAssignLine: Number.POSITIVE_INFINITY,
    versionLine: 1,
    hasVersion: false,
    elementsStarted: false,
  };
  const source: IdSource = options?.ids ?? createDeterministicIdSource(state.seenIds);

  let cursor = 0;
  while (cursor < lines.length) {
    const line = lines[cursor] ?? '';
    if (line.trim() === '') {
      cursor += 1;
      continue;
    }
    if (line.startsWith('%')) {
      if (state.elementsStarted) {
        state.errors.push(
          errorDiagnostic('FORMAT_INVALID_DIRECTIVE', '头部指令不能出现在元素之后', cursor + 1, 1),
        );
      } else {
        parseDirective(line, cursor + 1, state);
      }
      cursor += 1;
      continue;
    }
    if (line.startsWith('@')) {
      cursor = parseElement(line, cursor, lines, state, source);
      continue;
    }
    state.errors.push(
      errorDiagnostic('FORMAT_UNKNOWN_TAG', '元素之前出现无法识别的内容', cursor + 1, 1),
    );
    cursor += 1;
  }

  if (!state.hasVersion) {
    state.errors.push(errorDiagnostic('FORMAT_MISSING_VERSION', '缺少 %screenplay 版本声明', 1, 1));
  }

  if (state.errors.length > 0) {
    const sorted = [...state.errors].sort((a, b) => a.line - b.line || a.column - b.column);
    return { ok: false, diagnostics: sorted };
  }

  if (state.scriptId === undefined) {
    state.scriptId = source.scriptId();
    state.seenIds.add(state.scriptId);
    noteAssignment(state, state.versionLine);
  }
  if (state.assigned) {
    state.warnings.push(
      warningDiagnostic('FORMAT_IDS_ASSIGNED', '缺失的 id 已由应用补齐', state.firstAssignLine, 1),
    );
  }

  const screenplay: Screenplay = {
    schemaVersion: FORMAT_VERSION,
    id: state.scriptId,
    meta:
      state.metaAuthor === undefined
        ? { title: state.metaTitle }
        : { title: state.metaTitle, author: state.metaAuthor },
    elements: state.elements,
  };
  return { ok: true, screenplay, warnings: state.warnings };
}

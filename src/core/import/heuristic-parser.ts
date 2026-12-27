import type { ElementKind } from '../model/element';
import type { DraftElement } from './draft-types';
import type { NormalizedLine } from './normalize';

/** 内部临时记录：逐行初判结果，对白组归并在状态机阶段完成。 */
interface Provisional {
  readonly kind: ElementKind;
  readonly text: string;
  readonly confidence: number;
  readonly sourceLine: number;
}

const TRANSITION_EN_RE =
  /^(?:CUT TO|FADE IN|FADE OUT|FADE TO BLACK|FADE TO|SMASH CUT TO|DISSOLVE TO|MATCH CUT TO)[\s:.:：。]*$/i;
const TRANSITION_CN_RE = /^(?:切至|切到|淡出|淡入|黑屏|叠化|渐隐|渐显|黑场)[\s:：.。]*$/;

const SCENE_EN_RE = /^(?:INT\.?\/EXT\.?|I\/E\.?|I\.\/E\.?|INT\.?|EXT\.?|EST\.?)\b/i;
const SCENE_CN_RE = /^(?:内景|外景|内外景|内\/外)/;
const SCENE_NUMBER_RE = /^第\s*[0-9一二三四五六七八九十百零]+\s*(?:场|幕)/;
const SCENE_CN_NUMBER_RE = /^场景\s*[0-9一二三四五六七八九十百零]+/;

const PAREN_RE = /^[（(【[](.+)[）)】\]]$/;
const PAREN_MAX_CODE_POINTS = 40;

const COLON_RE = /^([^:：]{1,24})[:：]\s*(.*)$/;
const TIME_NAME_RE = /^\d{1,2}:\d{2}$/;
const NAME_PUNCT_RE = /[，。！？；,.;!?、]/;

const ALL_CAPS_NAME_RE = /^[A-Z][A-Z0-9 .'’&/_-]{1,31}$/;
const CN_NAME_RE = /^[一-龥A-Za-z0-9·.]{2,12}$/;
const SLUGLINE_RE = /^[A-Z0-9 .'’&/_-]{2,40}$/;

const NAME_PAREN_RE = /^([^（(]+)[（(]([^）)]*)[）)]$/;
const LEADING_PAREN_RE = /^[（(]([^）)]*)[）)]\s*(.*)$/;

/** 全角标点转半角，仅用于匹配判定；原文标点保留在元素文本中。 */
function toHalfWidth(line: string): string {
  return line
    .replace(/：/g, ':')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ',')
    .replace(/！/g, '!')
    .replace(/？/g, '?')
    .replace(/；/g, ';');
}

function codePointCount(text: string): number {
  return [...text].length;
}

function isValidCharacterName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > 12) return false;
  if (TIME_NAME_RE.test(trimmed)) return false;
  if (!/[A-Za-z一-龥]/.test(trimmed)) return false;
  if (NAME_PUNCT_RE.test(trimmed)) return false;
  return true;
}

function isTransition(half: string): boolean {
  return TRANSITION_EN_RE.test(half) || TRANSITION_CN_RE.test(half);
}

function isSceneHeading(half: string): boolean {
  return (
    SCENE_EN_RE.test(half) ||
    SCENE_CN_RE.test(half) ||
    SCENE_NUMBER_RE.test(half) ||
    SCENE_CN_NUMBER_RE.test(half)
  );
}

function isWeakSlugline(half: string): boolean {
  return half.includes(' - ') && SLUGLINE_RE.test(half) && /[A-Z]/.test(half);
}

function isParenthetical(line: string): boolean {
  const match = PAREN_RE.exec(line);
  if (match === null || match[1] === undefined) return false;
  return codePointCount(match[1]) <= PAREN_MAX_CODE_POINTS;
}

/** 拆分「角色：台词」冒号行；不合法时返回 `null` 交兜底规则。 */
function parseColonLine(line: string, sourceLine: number): Provisional[] | null {
  const match = COLON_RE.exec(line);
  if (match === null) return null;
  const rawName = (match[1] ?? '').trim();
  let dialogue = (match[2] ?? '').trim();
  const name = rawName.replace(/^@+/, '').trim();
  if (!isValidCharacterName(name)) return null;

  const out: Provisional[] = [];
  const nameParen = NAME_PAREN_RE.exec(name);
  if (nameParen) {
    const mainName = (nameParen[1] ?? '').trim();
    if (!isValidCharacterName(mainName)) return null;
    out.push({ kind: 'character', text: mainName, confidence: 0.9, sourceLine });
    const parenText = (nameParen[2] ?? '').trim();
    if (parenText !== '') {
      out.push({ kind: 'parenthetical', text: `（${parenText}）`, confidence: 0.85, sourceLine });
    }
  } else {
    out.push({ kind: 'character', text: name, confidence: 0.9, sourceLine });
  }

  const leadParen = LEADING_PAREN_RE.exec(dialogue);
  if (leadParen) {
    const parenText = (leadParen[1] ?? '').trim();
    dialogue = (leadParen[2] ?? '').trim();
    if (parenText !== '') {
      out.push({ kind: 'parenthetical', text: `（${parenText}）`, confidence: 0.85, sourceLine });
    }
  }
  if (dialogue !== '') {
    out.push({ kind: 'dialogue', text: dialogue, confidence: 0.85, sourceLine });
  }
  return out;
}

function characterKind(line: string, half: string): 'en' | 'cn' | null {
  if (ALL_CAPS_NAME_RE.test(half) && !/[.!?]$/.test(half)) return 'en';
  if (CN_NAME_RE.test(line) && !NAME_PUNCT_RE.test(line)) return 'cn';
  return null;
}

function actionConfidence(line: string): number {
  const cp = codePointCount(line);
  const hasSentencePunct = /[。！？.!?]/.test(line);
  return cp >= 15 || hasSentencePunct ? 0.7 : 0.55;
}

/** 归并连续同类型记录：对白/动作多行用 `\n` 连接，行号取首行，置信度取最小值。 */
function mergeRun(run: Provisional[], kind: ElementKind): DraftElement {
  const text = run.map((record) => record.text).join('\n');
  const confidence = Math.max(0, Math.min(1, ...run.map((record) => record.confidence)));
  return { kind, text, confidence, sourceLine: run[0]?.sourceLine ?? 1 };
}

/**
 * 逐行规则分类 + 对白组状态机归并。
 * 纯函数：不修改入参，不依赖 IO / 时间 / 随机数。
 */
export function parseDraftLines(lines: readonly NormalizedLine[]): DraftElement[] {
  const provisional: Provisional[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const current = lines[i];
    if (current === undefined) continue;
    const half = toHalfWidth(current.text);

    if (isTransition(half)) {
      provisional.push({
        kind: 'transition',
        text: current.text,
        confidence: 0.95,
        sourceLine: current.sourceLine,
      });
      continue;
    }

    if (isSceneHeading(half)) {
      provisional.push({
        kind: 'sceneHeading',
        text: current.text,
        confidence: 0.95,
        sourceLine: current.sourceLine,
      });
      continue;
    }

    if (isParenthetical(current.text)) {
      provisional.push({
        kind: 'parenthetical',
        text: current.text,
        confidence: 0.9,
        sourceLine: current.sourceLine,
      });
      continue;
    }

    const colon = parseColonLine(current.text, current.sourceLine);
    if (colon !== null) {
      provisional.push(...colon);
      continue;
    }

    const next = lines[i + 1] ?? null;
    const charKind = characterKind(current.text, half);
    const nextIsStructural =
      next !== null &&
      (isSceneHeading(toHalfWidth(next.text)) || isTransition(toHalfWidth(next.text)));
    if (charKind !== null && next !== null && !nextIsStructural) {
      const confidence = charKind === 'en' ? 0.75 : 0.65;
      provisional.push({
        kind: 'character',
        text: current.text,
        confidence,
        sourceLine: current.sourceLine,
      });
      continue;
    }

    if (isWeakSlugline(half)) {
      provisional.push({
        kind: 'sceneHeading',
        text: current.text,
        confidence: 0.5,
        sourceLine: current.sourceLine,
      });
      continue;
    }

    provisional.push({
      kind: 'action',
      text: current.text,
      confidence: actionConfidence(current.text),
      sourceLine: current.sourceLine,
    });
  }

  // 对白组状态机：character / parenthetical 之后的连续行归入对白；空行与结构行关闭对白组。
  const elements: DraftElement[] = [];
  let speechOpen = false;
  let dialogueRun: Provisional[] = [];
  let actionRun: Provisional[] = [];
  let lastSourceLine: number | undefined;

  const flushDialogue = (): void => {
    let run: Provisional[] = [];
    for (const record of dialogueRun) {
      if (record.kind === 'dialogue') {
        run.push(record);
      } else {
        if (run.length > 0) elements.push(mergeRun(run, 'dialogue'));
        elements.push({
          kind: record.kind,
          text: record.text,
          confidence: record.confidence,
          sourceLine: record.sourceLine,
        });
        run = [];
      }
    }
    if (run.length > 0) elements.push(mergeRun(run, 'dialogue'));
    dialogueRun = [];
    speechOpen = false;
  };

  const flushAction = (): void => {
    if (actionRun.length > 0) elements.push(mergeRun(actionRun, 'action'));
    actionRun = [];
  };

  for (const record of provisional) {
    const hasGap = lastSourceLine !== undefined && record.sourceLine > lastSourceLine + 1;
    lastSourceLine = record.sourceLine;
    if (hasGap) {
      // 空行（或被丢弃的标记行）构成段落边界：关闭对白组与动作段。
      flushDialogue();
      flushAction();
    }
    if (record.kind === 'sceneHeading' || record.kind === 'transition') {
      flushDialogue();
      flushAction();
      elements.push({ ...record });
      speechOpen = false;
      continue;
    }
    if (record.kind === 'character') {
      flushDialogue();
      flushAction();
      elements.push({ ...record });
      speechOpen = true;
      continue;
    }
    if (record.kind === 'parenthetical') {
      flushAction();
      dialogueRun.push(record);
      continue;
    }
    if (record.kind === 'dialogue') {
      flushAction();
      dialogueRun.push(record);
      speechOpen = true;
      continue;
    }
    // 兜底动作行：对白组开启时归入对白，否则进入动作段。
    if (speechOpen) {
      flushAction();
      dialogueRun.push({
        ...record,
        kind: 'dialogue',
        confidence: Math.min(record.confidence, 0.7),
      });
    } else {
      flushDialogue();
      actionRun.push(record);
    }
  }
  flushDialogue();
  flushAction();

  return elements;
}

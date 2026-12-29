import type { Screenplay } from '@core/model/screenplay';
import { parseStoryboard, type StoryboardDiagnostic } from './format';
import { parseStoryboardCsv } from './csv';
import { listSceneHeadings } from './scene-link';
import { nextShotNo, UNLINKED_GROUP_KEY } from './operations';
import {
  STORYBOARD_LIMITS,
  type CameraMove,
  type ShotSize,
  type Storyboard,
  type StoryboardImportDiagnostic,
  type StoryboardShot,
} from './types';

/** 导入镜头草稿（尚未分配稳定 id、尚未落盘）。 */
export interface ImportShotDraft {
  /** 0 起源顺序。 */
  readonly sourceIndex: number;
  /** 同源场次分组的键。 */
  readonly sceneKey: string;
  /** 原生文件里的 heading id；CSV 为 `null`。 */
  readonly sceneRef: string | null;
  readonly sceneTitle: string;
  readonly sceneOrdinal: number;
  readonly shotNo: string;
  readonly title: string;
  readonly shotSize: ShotSize;
  readonly cameraMove: CameraMove;
  readonly durationSec: number;
  readonly description: string;
  readonly dialogue: string;
  readonly note: string;
  /** 源文件引用的图片文件名（basename）。 */
  readonly imageRef: string | null;
}

/** 解析成功的导入内容。 */
export interface ParsedStoryboardImport {
  readonly format: 'storyboard' | 'csv';
  readonly drafts: readonly ImportShotDraft[];
  /** 仅 warning（error 时 `ok: false`）。 */
  readonly diagnostics: readonly StoryboardImportDiagnostic[];
}

/** 导入解析结果：成功返回解析内容，失败返回全部诊断。 */
export type ParseStoryboardImportResult =
  | { readonly ok: true; readonly value: ParsedStoryboardImport }
  | { readonly ok: false; readonly diagnostics: readonly StoryboardImportDiagnostic[] };

/** 导入场次匹配结果（预览可逐组改派）。 */
export interface ImportSceneMatch {
  readonly sceneKey: string;
  readonly sceneTitle: string;
  readonly sceneOrdinal: number;
  readonly shotCount: number;
  /** 自动匹配到的场景 id；未匹配为 `null`。 */
  readonly matchedSceneId: string | null;
  readonly matchReason: 'ref' | 'title' | 'ordinal' | 'none';
}

/** 导入产生的图片请求：目标资产文件名 + 源引用文件名。 */
export interface AppliedImageRequest {
  readonly assetFileName: string;
  readonly sourceRef: string;
}

/** 应用导入后的结果。 */
export interface AppliedStoryboardImport {
  readonly storyboard: Storyboard;
  readonly importedCount: number;
  readonly imageRequests: readonly AppliedImageRequest[];
  /** warning（如缺失图片）。 */
  readonly diagnostics: readonly StoryboardImportDiagnostic[];
}

/** 把原生分镜诊断映射为导入诊断（文件级，无行号）。 */
function mapStoryboardDiagnostic(diag: StoryboardDiagnostic): StoryboardImportDiagnostic {
  return { severity: 'error', code: diag.code, row: null, message: diag.message };
}

/** 收尾校验：空文件 / 超镜头数给出错误诊断。 */
function finalizeParse(
  drafts: readonly ImportShotDraft[],
  format: 'storyboard' | 'csv',
  warnings: readonly StoryboardImportDiagnostic[],
): ParseStoryboardImportResult {
  if (drafts.length === 0) {
    return {
      ok: false,
      diagnostics: [
        { severity: 'error', code: 'IMPORT_EMPTY', row: null, message: '导入文件没有镜头内容' },
      ],
    };
  }
  if (drafts.length > STORYBOARD_LIMITS.maxShots) {
    return {
      ok: false,
      diagnostics: [
        {
          severity: 'error',
          code: 'IMPORT_TOO_MANY_SHOTS',
          row: null,
          message: '镜头数超过单分镜上限',
        },
      ],
    };
  }
  return { ok: true, value: { format, drafts, diagnostics: warnings } };
}

/**
 * 解析外部分镜导入文件（原生 `.storyboard`、CSV 或 `.xlsx`）。一次性收集全部错误；
 * `xlsx` 与 `csv` 走完全相同的文本解析路径，返回草稿的 `format` 标记为 `csv`。
 *
 * @param input.format 来源格式。
 * @param input.text 文件原文（xlsx 为已转换的 CSV 文本）。
 * @returns 成功为解析后的草稿集合；失败为错误诊断。
 */
export function parseStoryboardImport(input: {
  readonly format: 'storyboard' | 'csv' | 'xlsx';
  readonly text: string;
}): ParseStoryboardImportResult {
  if (input.format === 'storyboard') {
    const parsed = parseStoryboard(input.text);
    if (!parsed.ok)
      return { ok: false, diagnostics: parsed.diagnostics.map(mapStoryboardDiagnostic) };

    const drafts: ImportShotDraft[] = parsed.storyboard.shots.map((shot, sourceIndex) => ({
      sourceIndex,
      sceneKey: shot.sceneRef ?? `snap:${shot.sceneOrdinal}:${shot.sceneTitle.trim()}`,
      sceneRef: shot.sceneRef,
      sceneTitle: shot.sceneTitle,
      sceneOrdinal: shot.sceneOrdinal,
      shotNo: shot.shotNo,
      title: shot.title,
      shotSize: shot.shotSize,
      cameraMove: shot.cameraMove,
      durationSec: shot.durationSec,
      description: shot.description,
      dialogue: shot.dialogue,
      note: shot.note,
      imageRef: shot.image,
    }));
    return finalizeParse(drafts, 'storyboard', []);
  }

  const csv = parseStoryboardCsv(input.text);
  if (csv.diagnostics.some((diag) => diag.severity === 'error')) {
    return { ok: false, diagnostics: csv.diagnostics };
  }
  const drafts: ImportShotDraft[] = csv.records.map((record, sourceIndex) => ({
    sourceIndex,
    sceneKey: `csv:${record.sceneOrdinal}:${record.sceneTitle.trim()}`,
    sceneRef: null,
    sceneTitle: record.sceneTitle,
    sceneOrdinal: record.sceneOrdinal,
    shotNo: record.shotNo,
    title: record.title,
    shotSize: record.shotSize,
    cameraMove: record.cameraMove,
    durationSec: record.durationSec,
    description: record.description,
    dialogue: record.dialogue,
    note: record.note,
    imageRef: record.imageRef,
  }));
  return finalizeParse(drafts, 'csv', csv.diagnostics);
}

type ResolvedMatch = {
  readonly id: string | null;
  readonly reason: ImportSceneMatch['matchReason'];
};

/** 单组匹配：ref → title（同名优先同序号）→ ordinal → none。 */
function matchDraftScene(
  draft: ImportShotDraft,
  headings: readonly { readonly id: string; readonly ordinal: number; readonly title: string }[],
): ResolvedMatch {
  if (draft.sceneRef !== null) {
    const refHit = headings.find((heading) => heading.id === draft.sceneRef);
    if (refHit !== undefined) return { id: refHit.id, reason: 'ref' };
  }

  const trimmedTitle = draft.sceneTitle.trim();
  if (trimmedTitle !== '') {
    const sameTitle = headings.filter((heading) => heading.title.trim() === trimmedTitle);
    if (sameTitle.length > 0) {
      const preferOrdinal = sameTitle.find((heading) => heading.ordinal === draft.sceneOrdinal);
      return { id: (preferOrdinal ?? sameTitle[0]!).id, reason: 'title' };
    }
    // 标题非空但无同名场景：不退回序号，避免误归场。
    return { id: null, reason: 'none' };
  }

  if (draft.sceneOrdinal >= 1 && draft.sceneOrdinal <= headings.length) {
    const ordinalHit = headings[draft.sceneOrdinal - 1];
    if (ordinalHit !== undefined) return { id: ordinalHit.id, reason: 'ordinal' };
  }
  return { id: null, reason: 'none' };
}

/**
 * 按 `sceneKey` 首次出现顺序分组，逐组自动匹配当前剧本场景。
 *
 * @param drafts 导入草稿。
 * @param screenplay 当前剧本。
 * @returns 各场次匹配结果（顺序与草稿分组首次出现顺序一致）。
 */
export function matchImportScenes(
  drafts: readonly ImportShotDraft[],
  screenplay: Screenplay,
): readonly ImportSceneMatch[] {
  const groups: ImportShotDraft[][] = [];
  const keyIndex = new Map<string, number>();
  for (const draft of drafts) {
    const existing = keyIndex.get(draft.sceneKey);
    if (existing === undefined) {
      keyIndex.set(draft.sceneKey, groups.length);
      groups.push([draft]);
    } else {
      groups[existing]!.push(draft);
    }
  }

  const headings = listSceneHeadings(screenplay);
  return groups.map((group) => {
    const first = group[0]!;
    const resolved = matchDraftScene(first, headings);
    return {
      sceneKey: first.sceneKey,
      sceneTitle: first.sceneTitle,
      sceneOrdinal: first.sceneOrdinal,
      shotCount: group.length,
      matchedSceneId: resolved.id,
      matchReason: resolved.reason,
    };
  });
}

/**
 * 把导入草稿应用到当前分镜：分配全新 id、解析目标场景、处理图片请求与镜号冲突，
 * 按 append / replace 生成新分镜。不写盘、不做备份。
 *
 * @param input.current 当前分镜。
 * @param input.screenplay 当前剧本。
 * @param input.parsed 已解析的导入内容。
 * @param input.sceneChoices 预览改派：sceneKey → 目标场景 id 或 `null`（未关联）；缺省用自动匹配。
 * @param input.mode `append` 追加到末尾；`replace` 替换全部现有镜头。
 * @param input.availableImageRefs 可随导入获得的图片文件名集合。
 * @param input.newId 注入的镜头 id 生成器。
 * @param input.nowMs 注入的更新时间戳。
 * @returns 应用后的分镜、导入数量、图片请求与 warning。
 */
export function applyStoryboardImport(input: {
  readonly current: Storyboard;
  readonly screenplay: Screenplay;
  readonly parsed: ParsedStoryboardImport;
  readonly sceneChoices?: Readonly<Record<string, string | null>>;
  readonly mode: 'append' | 'replace';
  readonly availableImageRefs: readonly string[];
  readonly newId: () => string;
  readonly nowMs: number;
}): AppliedStoryboardImport {
  const { current, screenplay, parsed, sceneChoices, mode, availableImageRefs, newId, nowMs } =
    input;

  const headings = listSceneHeadings(screenplay);
  const headingMap = new Map(headings.map((heading) => [heading.id, heading]));
  const matches = matchImportScenes(parsed.drafts, screenplay);
  const matchByKey = new Map(matches.map((match) => [match.sceneKey, match]));
  const availableImages = new Set(availableImageRefs);

  const diagnostics: StoryboardImportDiagnostic[] = [];
  const imageRequests: AppliedImageRequest[] = [];

  const groupKeyOf = (sceneRef: string | null): string => sceneRef ?? UNLINKED_GROUP_KEY;
  const occupiedByGroup = new Map<string, Set<string>>();
  const currentByGroup = new Map<string, StoryboardShot[]>();
  for (const shot of current.shots) {
    const groupKey = groupKeyOf(shot.sceneRef);
    let occupied = occupiedByGroup.get(groupKey);
    if (occupied === undefined) {
      occupied = new Set<string>();
      occupiedByGroup.set(groupKey, occupied);
    }
    occupied.add(shot.shotNo);
    const bucket = currentByGroup.get(groupKey) ?? [];
    bucket.push(shot);
    currentByGroup.set(groupKey, bucket);
  }

  const newShots: StoryboardShot[] = [];
  for (const draft of parsed.drafts) {
    const choice = sceneChoices?.[draft.sceneKey];
    let targetRef: string | null;
    let targetTitle: string;
    let targetOrdinal: number;

    if (choice !== undefined) {
      targetRef = choice;
      const heading = choice === null ? undefined : headingMap.get(choice);
      if (heading !== undefined) {
        targetTitle = heading.title;
        targetOrdinal = heading.ordinal;
      } else {
        targetTitle = draft.sceneTitle;
        targetOrdinal = draft.sceneOrdinal;
      }
    } else {
      const match = matchByKey.get(draft.sceneKey);
      if (match !== undefined && match.matchedSceneId !== null) {
        const heading = headingMap.get(match.matchedSceneId)!;
        targetRef = heading.id;
        targetTitle = heading.title;
        targetOrdinal = heading.ordinal;
      } else {
        targetRef = null;
        targetTitle = draft.sceneTitle;
        targetOrdinal = draft.sceneOrdinal;
      }
    }

    const shotId = newId();
    let image: string | null = null;
    if (draft.imageRef !== null) {
      if (availableImages.has(draft.imageRef)) {
        const ext = draft.imageRef.slice(draft.imageRef.lastIndexOf('.') + 1).toLowerCase();
        image = `${shotId}.${ext}`;
        imageRequests.push({ assetFileName: image, sourceRef: draft.imageRef });
      } else {
        image = null;
        diagnostics.push({
          severity: 'warning',
          code: 'IMPORT_IMAGE_MISSING',
          row: null,
          message: '导入镜头引用的图片缺失，该镜头保留但无图',
        });
      }
    }

    const groupKey = groupKeyOf(targetRef);
    const occupied = occupiedByGroup.get(groupKey) ?? new Set<string>();
    if (!occupiedByGroup.has(groupKey)) occupiedByGroup.set(groupKey, occupied);
    let shotNo = draft.shotNo.trim();
    if (shotNo === '' || occupied.has(shotNo)) {
      const existing = [
        ...(currentByGroup.get(groupKey) ?? []),
        ...newShots.filter((shot) => groupKeyOf(shot.sceneRef) === groupKey),
      ];
      shotNo = nextShotNo(existing);
    }
    occupied.add(shotNo);

    newShots.push({
      id: shotId,
      sceneRef: targetRef,
      sceneTitle: targetTitle,
      sceneOrdinal: targetOrdinal,
      shotNo,
      title: draft.title,
      shotSize: draft.shotSize,
      cameraMove: draft.cameraMove,
      durationSec: draft.durationSec,
      description: draft.description,
      dialogue: draft.dialogue,
      note: draft.note,
      image,
    });
  }

  const shots = mode === 'append' ? [...current.shots, ...newShots] : [...newShots];
  const storyboard: Storyboard = {
    ...current,
    scriptTitle: screenplay.meta.title || current.scriptTitle,
    title: current.title,
    updatedAtMs: nowMs,
    shots,
  };

  return { storyboard, importedCount: newShots.length, imageRequests, diagnostics };
}

import type { Screenplay } from '@core/model/screenplay';
import type { Storyboard, StoryboardShot } from './types';

/** 场景分组视图：剧本每个场景一组（含空组），未关联镜头附在末尾。 */
export interface StoryboardSceneGroup {
  readonly kind: 'scene';
  /** 场景标题元素 id（heading）。 */
  readonly sceneId: string;
  /** 场次序号（1 起）。 */
  readonly ordinal: number;
  /** 显示场号：heading.number 非空则用之，否则 `String(ordinal)`。 */
  readonly displayNumber: string;
  /** 场景标题文本（可为空串）。 */
  readonly heading: string;
  readonly shots: readonly StoryboardShot[];
}

/** 未关联分组：`sceneRef` 为 null 或指向已删除场景标题的镜头。 */
export interface StoryboardUnlinkedGroup {
  readonly kind: 'unlinked';
  readonly shots: readonly StoryboardShot[];
}

export type StoryboardGroup = StoryboardSceneGroup | StoryboardUnlinkedGroup;

/** 分镜视图派生结果。 */
export interface StoryboardView {
  /** 全部剧本场景分组（含空组），必要时末尾附未关联组。 */
  readonly groups: readonly StoryboardGroup[];
  readonly totalShots: number;
  readonly linkedShots: number;
  readonly unlinkedShots: number;
  /** 剧本场景数。 */
  readonly sceneCount: number;
}

/** 剧本场景标题摘要（供视图派生与导入匹配共用）。 */
export interface SceneHeadingSummary {
  readonly id: string;
  readonly ordinal: number;
  readonly number: string | undefined;
  readonly title: string;
}

/** 按元素流顺序列出剧本全部场景标题，ordinal 从 1 起。 */
function listHeadings(screenplay: Screenplay): readonly SceneHeadingSummary[] {
  const headings: SceneHeadingSummary[] = [];
  screenplay.elements.forEach((element) => {
    if (element.kind === 'sceneHeading') {
      headings.push({
        id: element.id,
        ordinal: headings.length + 1,
        number: element.number,
        title: element.text,
      });
    }
  });
  return headings;
}

/**
 * 列出剧本全部场景标题摘要（按元素流顺序，ordinal 从 1 起）。
 *
 * @param screenplay 当前剧本。
 * @returns 场景标题摘要列表。
 */
export function listSceneHeadings(screenplay: Screenplay): readonly SceneHeadingSummary[] {
  return listHeadings(screenplay);
}

/**
 * 由剧本与分镜派生展示视图：场景分组顺序＝场景顺序，组内镜头保持全局数组相对顺序；
 * 未关联镜头（null 或指向已删除场景）按相对顺序归入末尾未关联组，该组仅在有镜头时出现。
 *
 * @param screenplay 当前剧本。
 * @param storyboard 当前分镜。
 * @returns 视图数据；`linkedShots + unlinkedShots === totalShots`。
 */
export function buildStoryboardView(
  screenplay: Screenplay,
  storyboard: Storyboard,
): StoryboardView {
  const headings = listHeadings(screenplay);
  const headingIds = new Set(headings.map((h) => h.id));

  const groups: StoryboardGroup[] = headings.map((heading) => ({
    kind: 'scene' as const,
    sceneId: heading.id,
    ordinal: heading.ordinal,
    displayNumber:
      heading.number !== undefined && heading.number.trim() !== ''
        ? heading.number
        : String(heading.ordinal),
    heading: heading.title,
    shots: storyboard.shots.filter((shot) => shot.sceneRef === heading.id),
  }));

  const unlinked: StoryboardShot[] = [];
  storyboard.shots.forEach((shot) => {
    if (shot.sceneRef === null || !headingIds.has(shot.sceneRef)) {
      unlinked.push(shot);
    }
  });
  if (unlinked.length > 0) {
    groups.push({ kind: 'unlinked', shots: unlinked });
  }

  const totalShots = storyboard.shots.length;
  const unlinkedShots = unlinked.length;
  return {
    groups,
    totalShots,
    linkedShots: totalShots - unlinkedShots,
    unlinkedShots,
    sceneCount: headings.length,
  };
}

/**
 * 把仍能在当前剧本找到场景的镜头快照（标题、序号）刷新为当前值；失联 / null 镜头保持快照不变。
 * 不修改 `updatedAtMs`；无任何镜头变化时返回原分镜引用。
 *
 * @param storyboard 当前分镜。
 * @param screenplay 当前剧本。
 * @returns 快照同步后的新分镜（或原引用）。
 */
export function syncStoryboardWithScreenplay(
  storyboard: Storyboard,
  screenplay: Screenplay,
): Storyboard {
  const headings = listHeadings(screenplay);
  const headingMap = new Map<string, { readonly title: string; readonly ordinal: number }>();
  headings.forEach((h) => headingMap.set(h.id, { title: h.title, ordinal: h.ordinal }));

  let changed = false;
  const shots = storyboard.shots.map((shot) => {
    if (shot.sceneRef === null) return shot;
    const info = headingMap.get(shot.sceneRef);
    if (info === undefined) return shot;
    if (shot.sceneTitle === info.title && shot.sceneOrdinal === info.ordinal) return shot;
    changed = true;
    return { ...shot, sceneTitle: info.title, sceneOrdinal: info.ordinal };
  });

  return changed ? { ...storyboard, shots } : storyboard;
}

/**
 * 取剧本中指定场景标题的当前快照。
 *
 * @param screenplay 当前剧本。
 * @param headingId 场景标题元素 id。
 * @returns 场景快照；标题不存在时返回 `null`。
 */
export function sceneSnapshotFor(
  screenplay: Screenplay,
  headingId: string,
): {
  readonly sceneRef: string;
  readonly sceneTitle: string;
  readonly sceneOrdinal: number;
} | null {
  const heading = listHeadings(screenplay).find((h) => h.id === headingId);
  if (heading === undefined) return null;
  return { sceneRef: heading.id, sceneTitle: heading.title, sceneOrdinal: heading.ordinal };
}

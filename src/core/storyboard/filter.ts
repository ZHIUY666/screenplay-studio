import type { CameraMove, ShotSize, StoryboardShot } from './types';
import type { StoryboardGroup, StoryboardView } from './scene-link';

/** 图片筛选取值。 */
export type StoryboardImageFilter = 'all' | 'withImage' | 'withoutImage';

/** 分镜视图筛选条件；全部字段缺省表示不过滤。 */
export interface StoryboardFilter {
  /** 文本关键词（匹配镜名 / 画面 / 台词 / 备注 / 镜号），trim 后为空不过滤。 */
  readonly query: string;
  readonly shotSize: ShotSize | 'all';
  readonly cameraMove: CameraMove | 'all';
  readonly image: StoryboardImageFilter;
}

/** 空筛选条件（全部不激活）。 */
export const EMPTY_STORYBOARD_FILTER: StoryboardFilter = {
  query: '',
  shotSize: 'all',
  cameraMove: 'all',
  image: 'all',
};

/**
 * 判断筛选条件是否处于激活状态：关键词 trim 后非空，或任一景别 / 运镜 / 图片筛选不是 `all`。
 *
 * @param filter 待判断的筛选条件。
 * @returns 有任一条件生效返回 `true`。
 */
export function isStoryboardFilterActive(filter: StoryboardFilter): boolean {
  return (
    filter.query.trim() !== '' ||
    filter.shotSize !== 'all' ||
    filter.cameraMove !== 'all' ||
    filter.image !== 'all'
  );
}

/** 关键词大小写不敏感匹配镜名 / 画面 / 台词 / 备注 / 镜号；空关键词视为通过。 */
function shotMatchesQuery(shot: StoryboardShot, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  const haystack = [shot.title, shot.description, shot.dialogue, shot.note, shot.shotNo]
    .join('\n')
    .toLowerCase();
  return haystack.includes(needle);
}

/**
 * 判断单个镜头是否满足筛选条件。
 *
 * @param shot 待判定镜头。
 * @param filter 筛选条件。
 * @returns 全部条件均满足返回 `true`。
 */
export function matchesStoryboardFilter(shot: StoryboardShot, filter: StoryboardFilter): boolean {
  if (!shotMatchesQuery(shot, filter.query)) return false;
  if (filter.shotSize !== 'all' && shot.shotSize !== filter.shotSize) return false;
  if (filter.cameraMove !== 'all' && shot.cameraMove !== filter.cameraMove) return false;
  if (filter.image === 'withImage' && shot.image === null) return false;
  if (filter.image === 'withoutImage' && shot.image !== null) return false;
  return true;
}

/** 筛选后的视图结果。 */
export interface FilteredStoryboardView {
  /** 仅保留含匹配镜头的分组（未激活时原样返回全部分组，含空组）。 */
  readonly groups: readonly StoryboardGroup[];
  /** 当前可见匹配镜头数。 */
  readonly visibleShots: number;
  /** 镜头总数（不随筛选变化）。 */
  readonly totalShots: number;
  /** 筛选是否处于激活状态。 */
  readonly active: boolean;
}

/**
 * 按筛选条件过滤分镜视图。未激活时原样返回全部分组与镜头；激活时隐藏没有匹配镜头的分组
 * （未关联组同理），分组内镜头保持原相对顺序。
 *
 * @param storyboardView 原始场次分组视图。
 * @param filter 筛选条件。
 * @returns 筛选后的分组与可见 / 总数计数。
 */
export function filterStoryboardView(
  storyboardView: StoryboardView,
  filter: StoryboardFilter,
): FilteredStoryboardView {
  if (!isStoryboardFilterActive(filter)) {
    return {
      groups: storyboardView.groups,
      visibleShots: storyboardView.totalShots,
      totalShots: storyboardView.totalShots,
      active: false,
    };
  }

  const groups: StoryboardGroup[] = [];
  let visibleShots = 0;
  for (const group of storyboardView.groups) {
    const shots = group.shots.filter((shot) => matchesStoryboardFilter(shot, filter));
    if (shots.length === 0) continue;
    visibleShots += shots.length;
    groups.push(group.kind === 'scene' ? { ...group, shots } : { ...group, shots });
  }

  return {
    groups,
    visibleShots,
    totalShots: storyboardView.totalShots,
    active: true,
  };
}

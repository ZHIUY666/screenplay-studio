import type { StoryboardShot } from './types';
import type { StoryboardView } from './scene-link';

/** 未关联镜头在时长统计 `sceneDurations` 中的固定键。 */
export const UNLINKED_DURATION_KEY = 'unlinked' as const;

/**
 * 把总秒数格式化为人类可读时长。非有限数 / 负数按 0 处理；四舍五入到整秒。
 *
 * @param totalSec 总时长（秒）。
 * @returns 形如 `0 秒`、`45 秒`、`1 分 05 秒`、`1 小时 02 分 03 秒`；
 *   有分钟时秒补零到 2 位，有小时时分与秒均补零到 2 位。
 */
export function formatDurationHuman(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) totalSec = 0;
  const total = Math.round(totalSec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad2 = (value: number): string => String(value).padStart(2, '0');
  if (hours > 0) return `${hours} 小时 ${pad2(minutes)} 分 ${pad2(seconds)} 秒`;
  if (minutes > 0) return `${minutes} 分 ${pad2(seconds)} 秒`;
  return `${seconds} 秒`;
}

/**
 * 汇总镜头时长之和；忽略非有限数与负数时长。
 *
 * @param shots 只需可读 `durationSec` 的镜头列表。
 * @returns 合法时长合计（秒）。
 */
export function sumShotDuration(shots: readonly Pick<StoryboardShot, 'durationSec'>[]): number {
  return shots.reduce((sum, shot) => {
    const duration = shot.durationSec;
    return Number.isFinite(duration) && duration >= 0 ? sum + duration : sum;
  }, 0);
}

/** 分镜时长统计结果。 */
export interface StoryboardDurationStats {
  /** 全部镜头时长合计（秒）。 */
  readonly totalSec: number;
  /** 已关联场次镜头时长合计（秒）。 */
  readonly linkedSec: number;
  /** 未关联镜头时长合计（秒）。 */
  readonly unlinkedSec: number;
  /** 各场景时长：场景组键为 `sceneId`，空组记 0；未关联组键为 `UNLINKED_DURATION_KEY`。 */
  readonly sceneDurations: ReadonlyMap<string, number>;
}

/**
 * 由分镜视图派生时长统计：按视图分组顺序汇总，场景空组记 0；
 * 视图中不存在未关联分组时不写入 `UNLINKED_DURATION_KEY` 键。
 *
 * @param storyboardView 场次分组视图（由 `buildStoryboardView` 派生）。
 * @returns 总时长 / 关联 / 未关联与各场景时长。
 */
export function storyboardDurationStats(storyboardView: StoryboardView): StoryboardDurationStats {
  const sceneDurations = new Map<string, number>();
  let linkedSec = 0;
  let unlinkedSec = 0;

  for (const group of storyboardView.groups) {
    if (group.kind === 'scene') {
      const sceneSec = sumShotDuration(group.shots);
      sceneDurations.set(group.sceneId, sceneSec);
      linkedSec += sceneSec;
    } else {
      const unlinkedSecValue = sumShotDuration(group.shots);
      sceneDurations.set(UNLINKED_DURATION_KEY, unlinkedSecValue);
      unlinkedSec += unlinkedSecValue;
    }
  }

  return {
    totalSec: linkedSec + unlinkedSec,
    linkedSec,
    unlinkedSec,
    sceneDurations,
  };
}

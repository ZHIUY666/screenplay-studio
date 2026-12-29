import type { Screenplay } from '@core/model/screenplay';
import { buildStoryboardView } from './scene-link';
import {
  CAMERA_MOVES,
  SHOT_SIZES,
  STORYBOARD_LIMITS,
  isSafeStoryboardId,
  isStoryboardAssetFileName,
  type Storyboard,
  type StoryboardShot,
} from './types';

/** 分组键：场景 id；未关联统一使用 `__unlinked__`。 */
export type ShotGroupKey = string;

/** 未关联分组的固定键（与场景 id 命名空间区分）。 */
export const UNLINKED_GROUP_KEY = '__unlinked__';

/**
 * 计算镜头所属分组键：有效 `sceneRef` 用场景 id；null 或失联归入未关联组。
 *
 * @param shot 只需可读 `sceneRef`。
 * @param sceneIds 当前剧本场景标题 id 集合。
 * @returns 分组键。
 */
export function shotGroupKey(
  shot: Pick<StoryboardShot, 'sceneRef'>,
  sceneIds: ReadonlySet<string>,
): ShotGroupKey {
  return shot.sceneRef !== null && sceneIds.has(shot.sceneRef) ? shot.sceneRef : UNLINKED_GROUP_KEY;
}

/**
 * 计算组内下一个整数镜号：现有镜号中可解析出的最大整数 + 1，最小为 1。
 * 纯数字（`12`）与数字加尾字母（`12A`）都解析前导整数。
 *
 * @param shotsInGroup 同组现有镜头。
 * @returns 下一个镜号字符串。
 */
export function nextShotNo(shotsInGroup: readonly StoryboardShot[]): string {
  let max = 0;
  for (const shot of shotsInGroup) {
    const match = /^(\d+)/u.exec(shot.shotNo.trim());
    const leading = match?.[1];
    if (leading !== undefined) {
      const parsed = Number.parseInt(leading, 10);
      if (Number.isFinite(parsed) && parsed > max) max = parsed;
    }
  }
  return String(max + 1);
}

/**
 * 新建镜头并追加到全局末尾（即目标分组末尾）。
 * 其余字段取默认值；`shotNo` 取该组下一个整数镜号。
 *
 * @param storyboard 当前分镜。
 * @param input.sceneRef 关联场景 id，未关联传 `null`。
 * @param input.sceneTitle 场次标题快照。
 * @param input.sceneOrdinal 场次序号快照（0 = 未知）。
 * @param input.newId 注入的 id 生成器（返回全新 `sh_...`）。
 * @param input.nowMs 注入的更新时间戳。
 * @returns 新分镜与新镜头 id。
 */
export function createShot(
  storyboard: Storyboard,
  input: {
    readonly sceneRef: string | null;
    readonly sceneTitle: string;
    readonly sceneOrdinal: number;
    readonly newId: () => string;
    readonly nowMs: number;
  },
): { readonly storyboard: Storyboard; readonly shotId: string } {
  const groupShots = storyboard.shots.filter((shot) => shot.sceneRef === input.sceneRef);
  const shotId = input.newId();
  const shot: StoryboardShot = {
    id: shotId,
    sceneRef: input.sceneRef,
    sceneTitle: input.sceneTitle,
    sceneOrdinal: input.sceneOrdinal,
    shotNo: nextShotNo(groupShots),
    title: '',
    shotSize: 'unspecified',
    cameraMove: 'unspecified',
    durationSec: 0,
    description: '',
    dialogue: '',
    note: '',
    image: null,
  };
  return {
    storyboard: { ...storyboard, shots: [...storyboard.shots, shot], updatedAtMs: input.nowMs },
    shotId,
  };
}

/**
 * 更新指定镜头字段。镜头不存在时返回原分镜引用；更新为不可变对象。
 *
 * @param storyboard 当前分镜。
 * @param shotId 目标镜头 id。
 * @param patch 待合并字段（不含 `id`）。
 * @param nowMs 注入的更新时间戳。
 * @returns 更新后的分镜（或原引用）。
 */
export function updateShot(
  storyboard: Storyboard,
  shotId: string,
  patch: Partial<Omit<StoryboardShot, 'id'>>,
  nowMs: number,
): Storyboard {
  const index = storyboard.shots.findIndex((shot) => shot.id === shotId);
  if (index === -1) return storyboard;
  const oldShot = storyboard.shots[index]!;
  const merged: StoryboardShot = { ...oldShot, ...patch, id: oldShot.id };
  const shots = storyboard.shots.map((shot, i) => (i === index ? merged : shot));
  return { ...storyboard, shots, updatedAtMs: nowMs };
}

/**
 * 批量删除镜头（按 id 集合）。未删除任何镜头时返回原引用。
 *
 * @param storyboard 当前分镜。
 * @param shotIds 待删除镜头 id 列表。
 * @param nowMs 注入的更新时间戳。
 * @returns 删除后的分镜（或原引用）。
 */
export function deleteShots(
  storyboard: Storyboard,
  shotIds: readonly string[],
  nowMs: number,
): Storyboard {
  const removed = new Set(shotIds);
  if (removed.size === 0 || !storyboard.shots.some((shot) => removed.has(shot.id))) {
    return storyboard;
  }
  const shots = storyboard.shots.filter((shot) => !removed.has(shot.id));
  return { ...storyboard, shots, updatedAtMs: nowMs };
}

/**
 * 复制镜头：副本紧插在源镜头之后，使用新 id、同场次；标题为空时副本名也为空，
 * 否则为「源标题 副本」并截断到镜名上限；图片引用原样复用。副本 `shotNo` 取目标组下一个整数。
 *
 * @param storyboard 当前分镜。
 * @param shotId 源镜头 id。
 * @param newId 注入的 id 生成器。
 * @param nowMs 注入的更新时间戳。
 * @returns 新分镜与副本 id；源镜头不存在返回 `null`。
 */
export function duplicateShot(
  storyboard: Storyboard,
  shotId: string,
  newId: () => string,
  nowMs: number,
): { readonly storyboard: Storyboard; readonly shotId: string } | null {
  const from = storyboard.shots.findIndex((shot) => shot.id === shotId);
  if (from === -1) return null;
  const source = storyboard.shots[from]!;
  const groupShots = storyboard.shots.filter((shot) => shot.sceneRef === source.sceneRef);
  const copyId = newId();
  const title =
    source.title.trim() === ''
      ? ''
      : `${source.title} 副本`.slice(0, STORYBOARD_LIMITS.shotTitleMax);
  const copy: StoryboardShot = {
    ...source,
    id: copyId,
    title,
    shotNo: nextShotNo(groupShots),
    image: source.image,
  };
  const shots = [...storyboard.shots.slice(0, from + 1), copy, ...storyboard.shots.slice(from + 1)];
  return { storyboard: { ...storyboard, shots, updatedAtMs: nowMs }, shotId: copyId };
}

/** 返回镜头在同组内的下标序列（组按 `sceneRef` 相等划分，null 统一为未关联组）。 */
function groupIndices(storyboard: Storyboard, shot: StoryboardShot): readonly number[] {
  return storyboard.shots
    .map((candidate, index) => ({ index, shot: candidate }))
    .filter(({ shot: candidate }) => candidate.sceneRef === shot.sceneRef)
    .map(({ index }) => index);
}

/**
 * 镜头在同组内上移 / 下移，与相邻同组镜头交换位置；跨组不交换。
 * 已在组首（上移）或组尾（下移）返回 `null`。
 *
 * @param storyboard 当前分镜。
 * @param shotId 目标镜头 id。
 * @param direction `up` / `down`。
 * @param nowMs 注入的更新时间戳。
 * @returns 重排后的分镜；边界或镜头不存在返回 `null`。
 */
export function moveShotWithinGroup(
  storyboard: Storyboard,
  shotId: string,
  direction: 'up' | 'down',
  nowMs: number,
): Storyboard | null {
  const from = storyboard.shots.findIndex((shot) => shot.id === shotId);
  if (from === -1) return null;
  const source = storyboard.shots[from]!;
  const indices = groupIndices(storyboard, source);
  const position = indices.indexOf(from);
  if (direction === 'up' && position === 0) return null;
  if (direction === 'down' && position === indices.length - 1) return null;
  const targetIndex = (direction === 'up' ? indices[position - 1] : indices[position + 1])!;

  const shots = storyboard.shots.slice();
  const swapped = shots[from]!;
  shots[from] = shots[targetIndex]!;
  shots[targetIndex] = swapped;
  return { ...storyboard, shots, updatedAtMs: nowMs };
}

/**
 * 拖拽排序：把 `fromShotId` 移动到 `targetShotId` 的前 / 后。
 * 同组内直接调整顺序；跨组时把镜头迁入目标镜头所在场次并更新场次快照，
 * 镜号为空或与目标组冲突时按目标组补号。自身或目标不存在返回 `null`。
 *
 * @param storyboard 当前分镜。
 * @param fromShotId 被移动镜头 id。
 * @param targetShotId 目标镜头 id。
 * @param position `before` / `after`。
 * @param nowMs 注入的更新时间戳。
 * @returns 重排后的分镜；不可重排返回 `null`。
 */
export function reorderShot(
  storyboard: Storyboard,
  fromShotId: string,
  targetShotId: string,
  position: 'before' | 'after',
  nowMs: number,
): Storyboard | null {
  if (fromShotId === targetShotId) return null;
  const from = storyboard.shots.findIndex((shot) => shot.id === fromShotId);
  const to = storyboard.shots.findIndex((shot) => shot.id === targetShotId);
  if (from === -1 || to === -1) return null;
  const fromShot = storyboard.shots[from]!;
  const targetShot = storyboard.shots[to]!;
  const remaining = storyboard.shots.filter((shot) => shot.id !== fromShotId);
  let insertAt = remaining.findIndex((shot) => shot.id === targetShotId);
  if (position === 'after') insertAt += 1;

  if (fromShot.sceneRef !== targetShot.sceneRef) {
    const targetGroupRest = remaining.filter((shot) => shot.sceneRef === targetShot.sceneRef);
    const trimmed = fromShot.shotNo.trim();
    const shotNo =
      trimmed === '' || targetGroupRest.some((shot) => shot.shotNo === trimmed)
        ? nextShotNo(targetGroupRest)
        : trimmed;
    const moved: StoryboardShot = {
      ...fromShot,
      sceneRef: targetShot.sceneRef,
      sceneTitle: targetShot.sceneTitle,
      sceneOrdinal: targetShot.sceneOrdinal,
      shotNo,
    };
    return {
      ...storyboard,
      shots: [...remaining.slice(0, insertAt), moved, ...remaining.slice(insertAt)],
      updatedAtMs: nowMs,
    };
  }

  const shots = [...remaining.slice(0, insertAt), fromShot, ...remaining.slice(insertAt)];
  return { ...storyboard, shots, updatedAtMs: nowMs };
}

/**
 * 批量把选中镜头按原相对顺序移到目标分组末尾，更新场次归属；镜号保留原值，
 * 若为空或与目标组已有镜号冲突则分配该组下一个整数。
 *
 * @param storyboard 当前分镜。
 * @param shotIds 待移动镜头 id 列表（按列表顺序处理）。
 * @param target 目标场景（未关联传 `sceneRef: null`）。
 * @param nowMs 注入的更新时间戳。
 * @returns 移动后的分镜；未选中任何镜头返回原引用。
 */
export function moveShotsToScene(
  storyboard: Storyboard,
  shotIds: readonly string[],
  target: {
    readonly sceneRef: string | null;
    readonly sceneTitle: string;
    readonly sceneOrdinal: number;
  },
  nowMs: number,
): Storyboard {
  const selected = new Set(shotIds);
  if (selected.size === 0 || !storyboard.shots.some((shot) => selected.has(shot.id))) {
    return storyboard;
  }
  const moved = storyboard.shots.filter((shot) => selected.has(shot.id));
  const rest = storyboard.shots.filter((shot) => !selected.has(shot.id));
  const targetRest = rest.filter((shot) => shot.sceneRef === target.sceneRef);
  const occupied = new Set(targetRest.map((shot) => shot.shotNo));
  const next: StoryboardShot[] = [];

  for (const source of moved) {
    const trimmed = source.shotNo.trim();
    let shotNo = trimmed;
    if (trimmed === '' || occupied.has(shotNo)) {
      shotNo = nextShotNo([...targetRest, ...next]);
    }
    occupied.add(shotNo);
    next.push({
      ...source,
      sceneRef: target.sceneRef,
      sceneTitle: target.sceneTitle,
      sceneOrdinal: target.sceneOrdinal,
      shotNo,
    });
  }

  const shots = [...rest, ...next];
  return { ...storyboard, shots, updatedAtMs: nowMs };
}

/**
 * 多选相对移动：把有效源镜头（去重、保持输入顺序）整组移动到目标镜头前 / 后，保持源镜头相对顺序。
 * 同组重排保持原镜号；跨组时每个源镜头迁入目标镜头所在场次并刷新场次快照，
 * 镜号为空或与目标组剩余镜头 / 已分配新镜号冲突时按目标组顺序补号。
 *
 * @param storyboard 当前分镜。
 * @param shotIds 待移动镜头 id 列表（按列表顺序处理）。
 * @param targetShotId 锚点镜头 id。
 * @param position `before` / `after`。
 * @param nowMs 注入的更新时间戳。
 * @returns 移动后的分镜；目标不存在、列表为空、包含目标自身或无有效源时返回 `null`。
 */
export function moveShotsRelative(
  storyboard: Storyboard,
  shotIds: readonly string[],
  targetShotId: string,
  position: 'before' | 'after',
  nowMs: number,
): Storyboard | null {
  const target = storyboard.shots.find((shot) => shot.id === targetShotId);
  if (target === undefined) return null;
  if (shotIds.length === 0) return null;
  if (shotIds.includes(targetShotId)) return null;

  const sourceIds: string[] = [];
  const seen = new Set<string>();
  for (const id of shotIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (storyboard.shots.some((shot) => shot.id === id)) sourceIds.push(id);
  }
  if (sourceIds.length === 0) return null;

  const sourceSet = new Set(sourceIds);
  const rest = storyboard.shots.filter((shot) => !sourceSet.has(shot.id));
  const sourceById = new Map(storyboard.shots.map((shot) => [shot.id, shot]));
  const targetGroupRest = rest.filter((shot) => shot.sceneRef === target.sceneRef);
  const assigned: StoryboardShot[] = [];

  const moved: StoryboardShot[] = sourceIds.map((id) => {
    const source = sourceById.get(id)!;
    if (source.sceneRef === target.sceneRef) return source;
    const trimmed = source.shotNo.trim();
    const occupied = [...targetGroupRest, ...assigned];
    const shotNo =
      trimmed === '' || occupied.some((shot) => shot.shotNo === trimmed)
        ? nextShotNo(occupied)
        : trimmed;
    const movedShot: StoryboardShot = {
      ...source,
      sceneRef: target.sceneRef,
      sceneTitle: target.sceneTitle,
      sceneOrdinal: target.sceneOrdinal,
      shotNo,
    };
    assigned.push(movedShot);
    return movedShot;
  });

  let insertAt = rest.findIndex((shot) => shot.id === targetShotId);
  if (position === 'after') insertAt += 1;
  const shots = [...rest.slice(0, insertAt), ...moved, ...rest.slice(insertAt)];
  return { ...storyboard, shots, updatedAtMs: nowMs };
}

/**
 * 按视图分组与组内顺序把各组镜号重写为 `1..n`；未关联组同样从 1 起。
 *
 * @param storyboard 当前分镜。
 * @param screenplay 当前剧本。
 * @param nowMs 注入的更新时间戳。
 * @returns 重排镜号后的分镜。
 */
export function renumberShots(
  storyboard: Storyboard,
  screenplay: Screenplay,
  nowMs: number,
): Storyboard {
  const view = buildStoryboardView(screenplay, storyboard);
  const shotNumber = new Map<string, string>();
  for (const group of view.groups) {
    group.shots.forEach((shot, index) => shotNumber.set(shot.id, String(index + 1)));
  }
  const shots = storyboard.shots.map((shot) => {
    const nextNo = shotNumber.get(shot.id);
    return nextNo === undefined ? shot : { ...shot, shotNo: nextNo };
  });
  return { ...storyboard, shots, updatedAtMs: nowMs };
}

/**
 * 修改分镜标题：去首尾空白并截断到标题上限。
 *
 * @param storyboard 当前分镜。
 * @param title 新标题。
 * @param nowMs 注入的更新时间戳。
 * @returns 更新后的分镜。
 */
export function setStoryboardTitle(
  storyboard: Storyboard,
  title: string,
  nowMs: number,
): Storyboard {
  const normalized = title.trim().slice(0, STORYBOARD_LIMITS.titleMax).trimEnd();
  return { ...storyboard, title: normalized, updatedAtMs: nowMs };
}

/**
 * 校验分镜不变量：镜头 id 唯一且合法、枚举合法、数值在范围内、字符串长度受限、
 * 资产文件名合法、镜头数不超上限。返回问题列表（空数组 = 通过）。
 *
 * @param storyboard 待校验分镜。
 * @returns 问题描述列表；消息不含分镜正文与资产文件名。
 */
export function validateStoryboardInvariants(storyboard: Storyboard): readonly string[] {
  const issues: string[] = [];
  if (!isSafeStoryboardId(storyboard.id)) issues.push('分镜 id 非法');
  if (storyboard.shots.length > STORYBOARD_LIMITS.maxShots) issues.push('镜头数超过单分镜上限');

  const seenIds = new Set<string>();
  for (const shot of storyboard.shots) {
    if (!isSafeStoryboardId(shot.id)) {
      issues.push('镜头 id 非法');
    } else if (seenIds.has(shot.id)) {
      issues.push('镜头 id 重复');
    } else {
      seenIds.add(shot.id);
    }

    if (!(SHOT_SIZES as readonly string[]).includes(shot.shotSize)) issues.push('镜头景别枚举非法');
    if (!(CAMERA_MOVES as readonly string[]).includes(shot.cameraMove))
      issues.push('镜头运镜枚举非法');
    if (
      !Number.isFinite(shot.durationSec) ||
      shot.durationSec < 0 ||
      shot.durationSec > STORYBOARD_LIMITS.durationMaxSec
    ) {
      issues.push('镜头时长超出合法范围');
    }
    if (shot.title.length > STORYBOARD_LIMITS.shotTitleMax) issues.push('镜名超出长度上限');
    if (shot.shotNo.length > STORYBOARD_LIMITS.shotNoMax) issues.push('镜号超出长度上限');
    for (const field of [shot.description, shot.dialogue, shot.note]) {
      if (field.length > STORYBOARD_LIMITS.textFieldMax) issues.push('文本字段超出长度上限');
    }
    if (
      shot.sceneRef !== null &&
      (typeof shot.sceneRef !== 'string' || shot.sceneRef.length > 80)
    ) {
      issues.push('镜头 sceneRef 非法');
    }
    if (shot.image !== null && !isStoryboardAssetFileName(shot.image))
      issues.push('镜头图片资产文件名非法');
  }

  return issues;
}

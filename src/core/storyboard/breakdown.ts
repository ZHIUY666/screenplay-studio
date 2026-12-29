import type { Screenplay } from '@core/model/screenplay';
import type { ScriptElement } from '@core/model/element';
import { STORYBOARD_LIMITS, type CameraMove, type ShotSize } from './types';

/**
 * 规则化拆镜候选镜头（尚未分配稳定 id、尚未落盘）。字段与镜头对应，
 * 不含 `id` / `image`；`sceneOrdinal` 1 起，0 表示未知。
 */
export interface ShotCandidate {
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
}

/** 单场景拆镜候选上限（同时不超过全局镜头上限）。 */
const BREAKDOWN_PER_SCENE_LIMIT = 50;

/** 取前 `max` 个字符：超出截断并加省略号；空串原样返回。 */
function truncateHead(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed === '') return '';
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

/**
 * 由动作文本关键词推断景别；按 `特写 → 近景 → 中景 → 全景/远景 → 空镜` 顺序首命中，
 * 均不命中返回 `medium`。
 *
 * 注意：现有标签表中「特写」对应 `extremeCloseUp`，此处按拆镜规则约定映射到 `closeUp`。
 */
function inferShotSize(text: string): ShotSize {
  if (text.includes('特写')) return 'closeUp';
  if (text.includes('近景')) return 'mediumCloseUp';
  if (text.includes('中景')) return 'medium';
  if (text.includes('全景') || text.includes('远景')) return 'full';
  if (text.includes('空镜')) return 'empty';
  return 'medium';
}

/**
 * 由动作文本关键词推断运镜。
 *
 * 设计文档曾写作 `dolly`，但 `CAMERA_MOVES` 枚举中不存在该成员，横移统一使用 `track`；
 * `推 → push`、`拉 → pull`、`摇 → pan`、`移 → track`、`跟 → follow`、`升/降 → crane`、
 * `环绕 → orbit`，均不命中返回 `static`。
 */
function inferCameraMove(text: string): CameraMove {
  if (text.includes('推')) return 'push';
  if (text.includes('拉')) return 'pull';
  if (text.includes('摇')) return 'pan';
  if (text.includes('移')) return 'track';
  if (text.includes('跟')) return 'follow';
  if (text.includes('升') || text.includes('降')) return 'crane';
  if (text.includes('环绕')) return 'orbit';
  return 'static';
}

/** 从文本中解析「N 秒」时长：第一个匹配四舍五入后钳制在 1..60；未命中返回默认 3 秒。 */
function inferDurationSec(text: string): number {
  const match = /(\d+(?:\.\d+)?)\s*秒/u.exec(text);
  if (match === null) return 3;
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed)) return 3;
  return Math.min(60, Math.max(1, Math.round(parsed)));
}

/** 统计目标下标之前（含）的场景标题数量，作为场次序号（1 起）。 */
function ordinalAt(elements: readonly ScriptElement[], headingIndex: number): number {
  let ordinal = 0;
  for (let index = 0; index <= headingIndex; index += 1) {
    if (elements[index]!.kind === 'sceneHeading') ordinal += 1;
  }
  return ordinal;
}

/**
 * 规则化拆镜：把指定场景内的元素流转换为候选镜头。
 *
 * - `action`：非空动作各生成 1 个候选，`description` 为原文，`title` 取前 16 字（空则「动作镜头」），
 *   景别 / 运镜 / 时长由文本关键词推断，台词与备注为空。
 * - `dialogue`：每条对白生成 1 个候选，`description` 取之前最近一条非空动作前 16 字（无则「对白镜头」），
 *   `title` 固定「对白镜头」，景别 `closeUp`、运镜 `static`、时长 3 秒。
 * - 其他元素（角色名 / 表演提示 / 转场等）不单独生成候选。
 *
 * @param screenplay 当前剧本。
 * @param sceneRef 场景标题元素 id；`null` 或找不到返回 `[]`。
 * @returns 候选镜头（按场景内元素顺序），单场景超出 `Math.min(50, maxShots)` 截断。
 */
export function breakdownScene(
  screenplay: Screenplay,
  sceneRef: string | null,
): readonly ShotCandidate[] {
  if (sceneRef === null) return [];
  const headingIndex = screenplay.elements.findIndex(
    (element) => element.kind === 'sceneHeading' && element.id === sceneRef,
  );
  if (headingIndex === -1) return [];

  const heading = screenplay.elements[headingIndex]!;
  const sceneTitle = heading.text;
  const sceneOrdinal = ordinalAt(screenplay.elements, headingIndex);
  const limit = Math.min(BREAKDOWN_PER_SCENE_LIMIT, STORYBOARD_LIMITS.maxShots);

  const elements: ScriptElement[] = [];
  for (let index = headingIndex + 1; index < screenplay.elements.length; index += 1) {
    const element = screenplay.elements[index]!;
    if (element.kind === 'sceneHeading') break;
    elements.push(element);
  }

  const candidates: ShotCandidate[] = [];
  let lastAction = '';

  for (const element of elements) {
    if (element.kind === 'action') {
      const description = element.text.trim();
      if (description === '') continue;
      lastAction = description;
      const title = truncateHead(description, 16).slice(0, STORYBOARD_LIMITS.shotTitleMax);
      candidates.push({
        sceneRef,
        sceneTitle,
        sceneOrdinal,
        shotNo: '',
        title: title === '' ? '动作镜头' : title,
        shotSize: inferShotSize(description),
        cameraMove: inferCameraMove(description),
        durationSec: inferDurationSec(description),
        description,
        dialogue: '',
        note: '',
      });
    } else if (element.kind === 'dialogue') {
      const dialogue = element.text.trim();
      const actionHead = truncateHead(lastAction, 16);
      candidates.push({
        sceneRef,
        sceneTitle,
        sceneOrdinal,
        shotNo: '',
        title: '对白镜头',
        shotSize: 'closeUp',
        cameraMove: 'static',
        durationSec: 3,
        description: actionHead === '' ? '对白镜头' : actionHead,
        dialogue,
        note: '',
      });
    }
  }

  return candidates.slice(0, limit);
}

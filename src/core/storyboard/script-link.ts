import type { Screenplay } from '@core/model/screenplay';
import type { ElementKind } from '@core/model/element';
import type { StoryboardShot } from './types';

/** 剧本原文中的一行：元素类型 + 原文文本。 */
export interface SceneScriptLine {
  readonly kind: ElementKind;
  readonly text: string;
}

/**
 * 取指定场景标题所属段落的全部剧本元素：从该 `sceneHeading`（含）到下一个 `sceneHeading`
 * （不含）之间的元素；`sceneRef` 为 `null` 或找不到对应标题时返回 `[]`。
 *
 * @param screenplay 当前剧本。
 * @param sceneRef 场景标题元素 id。
 * @returns 场景段落内的元素行（按元素流顺序）。
 */
export function sceneScriptLines(
  screenplay: Screenplay,
  sceneRef: string | null,
): readonly SceneScriptLine[] {
  if (sceneRef === null) return [];
  const startIndex = screenplay.elements.findIndex(
    (element) => element.kind === 'sceneHeading' && element.id === sceneRef,
  );
  if (startIndex === -1) return [];

  const lines: SceneScriptLine[] = [];
  for (let index = startIndex; index < screenplay.elements.length; index += 1) {
    const element = screenplay.elements[index]!;
    if (index > startIndex && element.kind === 'sceneHeading') break;
    lines.push({ kind: element.kind, text: element.text });
  }
  return lines;
}

/** 镜头与剧本场景的关联状态：已关联 / 标题已缺失 / 未关联。 */
export type ShotSceneStatus = 'linked' | 'missing' | 'unlinked';

/**
 * 判断镜头与剧本场景的关联状态：`sceneRef === null` 为 `unlinked`；
 * 能在剧本中找到对应场景标题为 `linked`；否则为 `missing`。
 *
 * @param screenplay 当前剧本。
 * @param shot 只需可读 `sceneRef` 的镜头。
 * @returns 关联状态。
 */
export function shotSceneStatus(
  screenplay: Screenplay,
  shot: Pick<StoryboardShot, 'sceneRef'>,
): ShotSceneStatus {
  if (shot.sceneRef === null) return 'unlinked';
  const found = screenplay.elements.some(
    (element) => element.kind === 'sceneHeading' && element.id === shot.sceneRef,
  );
  return found ? 'linked' : 'missing';
}

import type { Screenplay } from '@core/model/screenplay';
import type { ScriptElement } from '@core/model/element';
import type { Storyboard, StoryboardShot } from '@core/storyboard/types';

/** 构造剧本测试夹具。 */
export function makeScreenplay(
  elements: readonly ScriptElement[],
  meta: { readonly title?: string } = {},
): Screenplay {
  return {
    schemaVersion: 1,
    id: 'sp_1',
    meta: { title: meta.title ?? '测试剧本' },
    elements: [...elements],
  };
}

/** 场景标题元素夹具。 */
export function heading(id: string, text: string, number?: string): ScriptElement {
  return { kind: 'sceneHeading', id, text, ...(number === undefined ? {} : { number }) };
}

/** 普通动作元素夹具。 */
export function action(id: string, text: string): ScriptElement {
  return { kind: 'action', id, text };
}

/** 镜头夹具：缺省字段取合法默认值。 */
export function makeShot(over: Partial<StoryboardShot> = {}): StoryboardShot {
  return {
    id: 'sh_1',
    sceneRef: null,
    sceneTitle: '',
    sceneOrdinal: 0,
    shotNo: '1',
    title: '',
    shotSize: 'unspecified',
    cameraMove: 'unspecified',
    durationSec: 0,
    description: '',
    dialogue: '',
    note: '',
    image: null,
    ...over,
  };
}

/** 分镜夹具：缺省字段取合法默认值。 */
export function makeStoryboard(
  shots: readonly StoryboardShot[],
  over: Partial<Storyboard> = {},
): Storyboard {
  return {
    format: 'storyboard',
    version: 1,
    id: 'sb_1',
    scriptId: 'sp_1',
    scriptTitle: '测试剧本',
    title: '测试剧本 分镜',
    updatedAtMs: 1000,
    shots: [...shots],
    ...over,
  };
}

/** 顺序 id 生成器（确定性，供 newId 注入）。 */
export function sequenceIds(prefix: string): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `${prefix}_${n}`;
  };
}

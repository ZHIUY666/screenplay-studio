import type { ScriptElement } from './element';

export const SCREENPLAY_SCHEMA_VERSION = 1 as const;

export interface ScriptMeta {
  readonly title: string;
  readonly author?: string;
}

/**
 * 领域文档模型：一条扁平、有序的元素流。
 * 场次、对白组、分页均由只读派生函数计算，不写回文件。
 */
export interface Screenplay {
  readonly schemaVersion: typeof SCREENPLAY_SCHEMA_VERSION;
  readonly id: string;
  readonly meta: ScriptMeta;
  readonly elements: readonly ScriptElement[];
}

/** 创建一个空剧本。`author` 缺省时不写该字段（序列化时不输出 `%author`）。 */
export function createEmptyScreenplay(input: {
  readonly id: string;
  readonly title: string;
  readonly author?: string;
}): Screenplay {
  const meta: ScriptMeta =
    input.author === undefined
      ? { title: input.title }
      : { title: input.title, author: input.author };
  return {
    schemaVersion: SCREENPLAY_SCHEMA_VERSION,
    id: input.id,
    meta,
    elements: [],
  };
}
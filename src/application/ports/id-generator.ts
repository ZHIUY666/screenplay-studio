import type { ElementKind } from '@core/model/element';

/**
 * ID 生成端口：隔离随机性。实现应保证返回的 ID 为不透明字符串：
 * 项目 `prj_*`、剧本 `sp_*`、元素 `${kindPrefix}_*`、trace `tr_*`、
 * 分镜 `sb_*`、镜头 `sh_*`。
 */
export interface IdGenerator {
  nextProjectId(): string;
  nextScriptId(): string;
  nextElementId(kind: ElementKind): string;
  /** 分镜文档 id（`sb_...`）。 */
  nextStoryboardId(): string;
  /** 镜头 id（`sh_...`）。 */
  nextShotId(): string;
  /** 每次用户动作（打开、保存、导出、插入等）生成的关联 ID。 */
  nextTraceId(): string;
}
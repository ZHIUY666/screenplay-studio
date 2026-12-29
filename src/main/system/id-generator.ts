import { randomBytes } from 'node:crypto';
import type { IdGenerator } from '@application/ports/id-generator';
import type { ElementKind } from '@core/model/element';

/**
 * 系统 ID 生成器：前缀区分类型，随机段为 hex，保证不透明且不可猜测。
 * 项目 `prj_`、剧本 `sp_`、元素按类别前缀、分镜 `sb_`、镜头 `sh_`、trace `tr_`。
 */

const KIND_PREFIX: Readonly<Record<ElementKind, string>> = {
  sceneHeading: 's_',
  action: 'a_',
  character: 'c_',
  parenthetical: 'p_',
  dialogue: 'd_',
  transition: 't_',
};

function randomHex(bytes: number): string {
  return randomBytes(bytes).toString('hex');
}

export function createSystemIdGenerator(): IdGenerator {
  return {
    nextProjectId: () => `prj_${randomHex(6)}`,
    nextScriptId: () => `sp_${randomHex(6)}`,
    nextElementId: (kind) => `${KIND_PREFIX[kind]}${randomHex(5)}`,
    nextStoryboardId: () => `sb_${randomHex(6)}`,
    nextShotId: () => `sh_${randomHex(6)}`,
    nextTraceId: () => `tr_${randomHex(6)}`,
  };
}

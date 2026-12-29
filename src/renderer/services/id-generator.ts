import type { IdGenerator } from '@application/ports/id-generator';
import type { ElementKind } from '@core/model/element';

const ELEMENT_PREFIX: Readonly<Record<ElementKind, string>> = {
  sceneHeading: 's',
  action: 'a',
  character: 'c',
  parenthetical: 'p',
  dialogue: 'd',
  transition: 't',
};

function randomPart(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') {
    return c.randomUUID().replace(/-/g, '');
  }
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 渲染进程 ID 生成器：前缀区分领域（项目 prj_ / 剧本 sp_ / 元素 kind_ / 分镜 sb_ / 镜头 sh_ / 关联 tr_），
 * 主体为去连字符的随机 UUID，保证不透明且唯一。
 */
export class RendererIdGenerator implements IdGenerator {
  nextProjectId(): string {
    return `prj_${randomPart()}`;
  }

  nextScriptId(): string {
    return `sp_${randomPart()}`;
  }

  nextElementId(kind: ElementKind): string {
    return `${ELEMENT_PREFIX[kind]}_${randomPart()}`;
  }

  nextStoryboardId(): string {
    return `sb_${randomPart()}`;
  }

  nextShotId(): string {
    return `sh_${randomPart()}`;
  }

  nextTraceId(): string {
    return `tr_${randomPart()}`;
  }
}

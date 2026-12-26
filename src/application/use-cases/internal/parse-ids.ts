import type { IdSource } from '@core/screenplay-format/parser';
import type { IdGenerator } from '../../ports/id-generator';

/**
 * 把用例注入的 IdGenerator 适配为解析器所需的 IdSource：
 * 仅在文件缺失 `%id` / 元素 id 时由解析器回调。
 */
export function createParseIds(ids: IdGenerator): IdSource {
  return {
    scriptId: () => ids.nextScriptId(),
    elementId: (kind) => ids.nextElementId(kind),
  };
}

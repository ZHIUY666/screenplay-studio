/**
 * 粘贴插件（Round 9）：拦截结构化多元素粘贴，调用事务构造层替换 / 插入；
 * 单行 / 空文本 / 识别失败交由 PM 默认内联粘贴。只读不拦截。
 */
import { Plugin } from 'prosemirror-state';
import { buildPasteTransaction } from './smart-paste';

/**
 * 插件工厂：`onNotify` 用于回传「已识别粘贴 N 个元素」提示（由编辑器表面注入）。
 */
export function smartPastePlugin(onNotify?: (message: string) => void) {
  return new Plugin({
    props: {
      handlePaste(view, event) {
        if (!view.editable) return false;
        const clipboard = event.clipboardData;
        if (clipboard === null) return false;
        const text = clipboard.getData('text/plain');
        const result = buildPasteTransaction(view.state, text);
        if (result === null) return false;
        event.preventDefault();
        view.dispatch(result.tr);
        onNotify?.(`已识别粘贴 ${result.count} 个元素`);
        return true;
      },
    },
  });
}

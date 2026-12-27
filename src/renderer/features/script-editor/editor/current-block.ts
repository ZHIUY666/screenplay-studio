import { Plugin, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { findBlockAt } from './mapping';

/**
 * 当前块指示：从选区纯派生当前光标所在顶层块，挂 `sp-block-current` class。
 * 选区跨块时只标 `$from` 所在块；空文档 / 无块时无装饰；只读视图同样按选区指示。
 * 不另存 state，菜单打开、失焦、撤销重做、转换/移动/Enter/点击/方向键移动、
 * 文档重建与只读切换后都由 `props.decorations(state)` 重新派生。
 */
export const currentBlockPlugin = new Plugin({
  props: {
    decorations(state: EditorState): DecorationSet {
      const loc = findBlockAt(state);
      if (!loc) return DecorationSet.empty;
      return DecorationSet.create(state.doc, [
        Decoration.node(loc.start, loc.end, { class: 'sp-block-current' }),
      ]);
    },
  },
});

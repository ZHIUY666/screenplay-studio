import { closeHistory } from 'prosemirror-history';
import type { Command } from 'prosemirror-state';
import { sceneNumberEntries } from '../editor/scene-number';

/**
 * 重排场号：遍历全部 sceneHeading 块，按出现顺序把 `number` 覆盖为 `1..N`，
 * 覆盖手写编号；整次重排通过 `closeHistory` 合并为一步可撤销操作。
 * 无 sceneHeading 时返回 false，不产生事务。
 */
export const renumberScenes: Command = (state, dispatch) => {
  const entries = sceneNumberEntries(state.doc);
  if (entries.length === 0) return false;

  if (dispatch) {
    const tr = state.tr;
    for (const entry of entries) {
      tr.setNodeMarkup(entry.pos, entry.node.type, {
        ...entry.node.attrs,
        number: String(entry.ordinal),
      });
    }
    closeHistory(tr);
    dispatch(tr);
  }
  return true;
};

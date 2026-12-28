import { redo, undo } from 'prosemirror-history';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  COMMAND_CATALOG,
  COMMAND_META_BY_ID,
  ELEMENT_CONVERT_COMMANDS,
  type CommandId,
} from '@shared/command-catalog';
import { insertMenuPluginKey } from '../editor/plugins';
import { openFindBarCommand } from '../search/find-plugin';
import { cycleBlockKind, convertBlockKind } from './convert-kind';
import { computeGapBelowCurrent, insertActionBelow, insertElementAt } from './insert-between';
import { moveBlock } from './move-block';
import { renumberScenes } from './renumber-scenes';
import { smartNew, softBreak } from './smart-enter';

/** 打开插入菜单：记录当前块下方间隙；无 view 的无头场景仅计算可执行性。 */
const openInsertMenu: Command = (state, dispatch, view) => {
  const gapIndex = computeGapBelowCurrent(state);
  if (dispatch) {
    const tr = state.tr;
    tr.setMeta(insertMenuPluginKey, { gapIndex, x: 20, y: 20 });
    dispatch(tr);
  }
  return view !== undefined;
};

const editorCommands: Partial<Record<CommandId, Command>> = {};

for (const { kind, commandId } of ELEMENT_CONVERT_COMMANDS) {
  editorCommands[commandId] = (state, dispatch) => convertBlockKind(state, dispatch, kind);
}

editorCommands['element.cycleKindForward'] = (state, dispatch) =>
  cycleBlockKind(state, dispatch, 1);
editorCommands['element.cycleKindBackward'] = (state, dispatch) =>
  cycleBlockKind(state, dispatch, -1);
editorCommands['element.smartNew'] = smartNew;
editorCommands['element.softBreak'] = softBreak;
editorCommands['element.insertActionBelow'] = insertActionBelow;
editorCommands['element.insertBetween'] = openInsertMenu;
editorCommands['element.moveUp'] = (state, dispatch) => moveBlock(state, dispatch, -1);
editorCommands['element.moveDown'] = (state, dispatch) => moveBlock(state, dispatch, 1);
editorCommands['element.renumberScenes'] = renumberScenes;
editorCommands['edit.undo'] = undo;
editorCommands['edit.redo'] = redo;
editorCommands['view.find'] = openFindBarCommand;

/** 命令 ID 是否属于 editor 作用域（app 作用域由壳层分发）。 */
export function isEditorCommand(commandId: CommandId): boolean {
  return COMMAND_META_BY_ID[commandId].scope === 'editor';
}

/** 注册表内全部 editor 作用域命令 ID（目录顺序）。 */
export function getRegisteredCommandIds(): CommandId[] {
  return COMMAND_CATALOG.filter((meta) => meta.scope === 'editor').map((meta) => meta.id);
}

/**
 * 执行 editor 命令；非 editor 作用域或未注册返回 false。
 * `dispatch` 缺省时命令只判断可执行性（PM Command 约定）。
 */
export function executeEditorCommand(
  commandId: CommandId,
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  view?: EditorView,
): boolean {
  if (!isEditorCommand(commandId)) return false;
  const handler = editorCommands[commandId];
  if (!handler) return false;
  return handler(state, dispatch, view);
}

/** 供组件层直接调用的间隙插入（readOnly 检查在组件层完成）。 */
export { insertElementAt };

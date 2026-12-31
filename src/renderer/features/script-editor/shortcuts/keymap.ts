import { keymap } from 'prosemirror-keymap';
import type { Command, Plugin } from 'prosemirror-state';
import {
  COMMAND_CATALOG,
  type CommandId,
} from '@shared/command-catalog';
import { isBindingAvailableOn, type ShortcutBinding } from '@shared/shortcut';
import { executeEditorCommand } from '../commands/registry';
import { deleteBackward } from '../commands/delete-backward';
import { detectPlatform } from './labels';

/**
 * 目录之外的非命令按键：
 * - `Escape`：焦点移出编辑器；
 * - `Backspace`：块首合并/删除的自定义行为；
 * - `Delete`：删除显式块选择由 `EditorSurface` 的 handleDOMEvents / window 兜底处理（不在本 keymap 注册）。
 * 其余键位一律由命令目录推导，不在本文件手抄快捷键表。
 */

function pmKeyName(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

function pmKey(binding: ShortcutBinding): string {
  const parts: string[] = [];
  if (binding.mod === true) parts.push('Mod');
  if (binding.alt === true) parts.push('Alt');
  if (binding.shift === true) parts.push('Shift');
  parts.push(pmKeyName(binding.key));
  return parts.join('-');
}

/** 目录 → ProseMirror keymap 绑定；按平台过滤 `onlyOn` 绑定。 */
function buildEditorKeymap(): Record<string, Command> {
  const platform = detectPlatform();
  const bindings: Record<string, Command> = {};
  for (const meta of COMMAND_CATALOG) {
    if (meta.scope !== 'editor') continue;
    for (const binding of meta.shortcuts) {
      if (!isBindingAvailableOn(binding, platform)) continue;
      const commandId: CommandId = meta.id;
      bindings[pmKey(binding)] = (state, dispatch, view) =>
        executeEditorCommand(commandId, state, dispatch, view);
    }
  }
  bindings['Escape'] = (_state, _dispatch, view) => {
    view?.dom.blur();
    return true;
  };
  bindings['Backspace'] = (state, dispatch) => deleteBackward(state, dispatch);
  return bindings;
}

/** 编辑器 keymap 插件。 */
export function editorKeymapPlugin(): Plugin {
  return keymap(buildEditorKeymap());
}

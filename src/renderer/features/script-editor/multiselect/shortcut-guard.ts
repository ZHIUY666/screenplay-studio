/**
 * Delete 删除显式块选择快捷键的共享守卫（纯函数，便于单测）。
 * 口径与分镜工作台 Delete 快捷键一致：仅「显式块选择」（Shift+点击保存的元素 id 集合）触发；
 * 跨块文本选区派生的多选不算显式选择，Delete 保持 ProseMirror 原生删字符行为。
 */
import type { EditorState } from 'prosemirror-state';
import { blockMultiSelectPluginKey } from './selection';

/** 当前是否存在显式块选择：只读多选插件状态中的 id 集合（含仅 1 块）；派生选区不算。 */
export function hasExplicitBlockSelection(state: EditorState): boolean {
  const explicit = blockMultiSelectPluginKey.getState(state) as readonly string[] | null;
  return explicit !== null && explicit.length > 0;
}

/** Delete 快捷键不响应任何修饰键组合（Ctrl/Cmd/Alt/Shift + Delete 均交还原生行为）。 */
export function hasDeleteShortcutModifier(event: KeyboardEvent): boolean {
  return Boolean(event.ctrlKey || event.metaKey || event.altKey || event.shiftKey);
}

/**
 * 事件目标是否位于可编辑控件（输入框 / 文本域 / 下拉 / 富文本）。
 * 这类控件内保留原生按键行为，不触发编辑器整块删除。
 */
export function isEditableShortcutTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (el === null) return false;
  return (
    el.isContentEditable ||
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT'
  );
}

/** 是否存在打开的模态对话框（按 ARIA `role="dialog"` / `aria-modal="true"` 兜底拦截）。 */
export function hasOpenModalDialog(): boolean {
  return document.querySelector('[role="dialog"], [aria-modal="true"]') !== null;
}

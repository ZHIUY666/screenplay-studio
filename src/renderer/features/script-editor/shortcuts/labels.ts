import { COMMAND_META_BY_ID, type CommandId } from '@shared/command-catalog';
import { displayShortcuts, type Platform } from '@shared/shortcut';

export type { Platform };

/** 探测当前平台；非浏览器 / 无法判定时按 win32（设计约定）。 */
export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'win32';
  const probe = `${navigator.platform} ${navigator.userAgent}`;
  if (/Mac/i.test(probe)) return 'darwin';
  if (/Linux/i.test(probe)) return 'linux';
  return 'win32';
}

/** 命令的面向用户快捷键文案（平台不可用的绑定自动跳过）。 */
export function getCommandShortcutLabel(commandId: CommandId): string {
  const meta = COMMAND_META_BY_ID[commandId];
  return displayShortcuts(meta.shortcuts, detectPlatform());
}

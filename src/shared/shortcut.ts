/**
 * 快捷键绑定模型与纯函数（主进程菜单、渲染进程键盘处理、帮助页共用同一套定义）。
 */

export type Platform = 'darwin' | 'win32' | 'linux';

export interface ShortcutBinding {
  /** 规范化键名：单字符用小写字母/数字（如 's'、'1'）；命名键用 'Enter' | 'Tab' | 'ArrowUp' | 'ArrowDown' | 'Escape'。 */
  readonly key: string;
  /** Mod：macOS 为 Cmd，Windows/Linux 为 Ctrl。 */
  readonly mod?: boolean;
  readonly alt?: boolean;
  readonly shift?: boolean;
  /** 仅在指定平台生效（例如 Ctrl+Y 只在非 macOS 上作为重做）。 */
  readonly onlyOn?: 'mac' | 'nonMac';
}

export interface ShortcutEventLike {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}

function normalizeKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

function isMac(platform: Platform): boolean {
  return platform === 'darwin';
}

/** 当前平台是否为该绑定适用的平台。 */
export function isBindingAvailableOn(binding: ShortcutBinding, platform: Platform): boolean {
  if (binding.onlyOn === undefined) return true;
  return binding.onlyOn === 'mac' ? isMac(platform) : !isMac(platform);
}

/** 判断一次键盘事件是否精确匹配绑定（不允许多余修饰键）。 */
export function matchesShortcut(
  event: ShortcutEventLike,
  binding: ShortcutBinding,
  platform: Platform,
): boolean {
  if (!isBindingAvailableOn(binding, platform)) return false;
  const wantMod = binding.mod === true;
  const wantAlt = binding.alt === true;
  const wantShift = binding.shift === true;
  const expectMeta = wantMod && isMac(platform);
  const expectCtrl = wantMod && !isMac(platform);
  if (event.metaKey !== expectMeta) return false;
  if (event.ctrlKey !== expectCtrl) return false;
  if (event.altKey !== wantAlt) return false;
  if (event.shiftKey !== wantShift) return false;
  return normalizeKey(event.key) === normalizeKey(binding.key);
}

const KEY_SYMBOLS: Readonly<Record<string, string>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Enter: 'Enter',
  Tab: 'Tab',
  Escape: 'Esc',
  ' ': 'Space',
};

/** 面向用户展示的按键文案，例如 Windows: `Ctrl+Alt+1`，macOS: `⌘+⌥+1`。 */
export function displayShortcut(binding: ShortcutBinding, platform: Platform): string {
  const parts: string[] = [];
  const mac = isMac(platform);
  if (binding.mod === true) parts.push(mac ? '⌘' : 'Ctrl');
  if (binding.alt === true) parts.push(mac ? '⌥' : 'Alt');
  if (binding.shift === true) parts.push(mac ? '⇧' : 'Shift');
  const key = binding.key.length === 1 ? binding.key.toUpperCase() : (KEY_SYMBOLS[binding.key] ?? binding.key);
  parts.push(key);
  return parts.join('+');
}

const ELECTRON_KEY_NAMES: Readonly<Record<string, string>> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Enter: 'Enter',
  Tab: 'Tab',
  Escape: 'Esc',
  ' ': 'Space',
};

/** 转成 Electron Menu accelerator 字符串，例如 `CmdOrCtrl+Shift+E`。 */
export function toElectronAccelerator(binding: ShortcutBinding): string {
  const parts: string[] = [];
  if (binding.mod === true) parts.push('CmdOrCtrl');
  if (binding.alt === true) parts.push('Alt');
  if (binding.shift === true) parts.push('Shift');
  const key = binding.key.length === 1 ? binding.key.toUpperCase() : (ELECTRON_KEY_NAMES[binding.key] ?? binding.key);
  parts.push(key);
  return parts.join('+');
}

/** 把一组绑定格式化为提示文案（不可用平台绑定会被跳过），用 ` / ` 分隔。 */
export function displayShortcuts(bindings: readonly ShortcutBinding[], platform: Platform): string {
  return bindings
    .filter((binding) => isBindingAvailableOn(binding, platform))
    .map((binding) => displayShortcut(binding, platform))
    .join(' / ');
}

/** 当前平台可用的第一个绑定。 */
export function primaryShortcut(
  bindings: readonly ShortcutBinding[],
  platform: Platform,
): ShortcutBinding | null {
  return bindings.find((binding) => isBindingAvailableOn(binding, platform)) ?? null;
}
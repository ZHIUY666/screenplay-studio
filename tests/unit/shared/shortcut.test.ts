import { describe, expect, it } from 'vitest';
import {
  displayShortcut,
  displayShortcuts,
  matchesShortcut,
  primaryShortcut,
  toElectronAccelerator,
} from '@shared/shortcut';
import type { ShortcutBinding, ShortcutEventLike } from '@shared/shortcut';

function event(key: string, patches: Partial<ShortcutEventLike> = {}): ShortcutEventLike {
  return { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...patches };
}

const binding: ShortcutBinding = { key: '1', mod: true, alt: true };

describe('matchesShortcut', () => {
  it('win32：Mod 映射为 Ctrl', () => {
    expect(matchesShortcut(event('1', { ctrlKey: true, altKey: true }), binding, 'win32')).toBe(true);
    expect(matchesShortcut(event('1', { metaKey: true, altKey: true }), binding, 'win32')).toBe(false);
  });

  it('darwin：Mod 映射为 Cmd（meta）', () => {
    expect(matchesShortcut(event('1', { metaKey: true, altKey: true }), binding, 'darwin')).toBe(true);
    expect(matchesShortcut(event('1', { ctrlKey: true, altKey: true }), binding, 'darwin')).toBe(false);
  });

  it('多余修饰键不匹配', () => {
    expect(
      matchesShortcut(event('1', { ctrlKey: true, altKey: true, shiftKey: true }), binding, 'win32'),
    ).toBe(false);
  });

  it('缺失修饰键不匹配', () => {
    expect(matchesShortcut(event('1', { ctrlKey: true }), binding, 'win32')).toBe(false);
  });

  it('onlyOn=mac 仅在 macOS 可用', () => {
    const macOnly: ShortcutBinding = { key: 'y', mod: true, onlyOn: 'mac' };
    expect(matchesShortcut(event('y', { metaKey: true }), macOnly, 'darwin')).toBe(true);
    expect(matchesShortcut(event('y', { ctrlKey: true }), macOnly, 'win32')).toBe(false);
  });

  it('onlyOn=nonMac 仅在非 macOS 可用', () => {
    const nonMac: ShortcutBinding = { key: 'y', mod: true, onlyOn: 'nonMac' };
    expect(matchesShortcut(event('y', { ctrlKey: true }), nonMac, 'win32')).toBe(true);
    expect(matchesShortcut(event('y', { metaKey: true }), nonMac, 'darwin')).toBe(false);
  });

  it('按键大小写不敏感', () => {
    expect(matchesShortcut(event('S', { ctrlKey: true }), { key: 's', mod: true }, 'win32')).toBe(true);
  });
});

describe('displayShortcut', () => {
  it('Windows 展示 Ctrl+Alt+1', () => {
    expect(displayShortcut(binding, 'win32')).toBe('Ctrl+Alt+1');
  });

  it('macOS 展示 ⌘+⌥+1', () => {
    expect(displayShortcut(binding, 'darwin')).toBe('⌘+⌥+1');
  });

  it('Shift 与命名键展示', () => {
    expect(displayShortcut({ key: 'Tab', shift: true }, 'win32')).toBe('Shift+Tab');
  });
});

describe('displayShortcuts', () => {
  it('跳过当前平台不可用的绑定', () => {
    const bindings: ShortcutBinding[] = [
      { key: 'z', mod: true, shift: true },
      { key: 'y', mod: true, onlyOn: 'nonMac' },
    ];
    expect(displayShortcuts(bindings, 'darwin')).toBe('⌘+⇧+Z');
    expect(displayShortcuts(bindings, 'win32')).toBe('Ctrl+Shift+Z / Ctrl+Y');
  });
});

describe('toElectronAccelerator', () => {
  it('转为 CmdOrCtrl+Alt+1', () => {
    expect(toElectronAccelerator(binding)).toBe('CmdOrCtrl+Alt+1');
  });
});

describe('primaryShortcut', () => {
  it('返回当前平台第一个可用绑定', () => {
    const bindings: ShortcutBinding[] = [
      { key: 'y', mod: true, onlyOn: 'nonMac' },
      { key: 'z', mod: true, shift: true },
    ];
    expect(primaryShortcut(bindings, 'darwin')?.key).toBe('z');
    expect(primaryShortcut(bindings, 'win32')?.key).toBe('y');
    expect(primaryShortcut([], 'win32')).toBeNull();
  });
});

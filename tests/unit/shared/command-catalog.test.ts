import { describe, expect, it } from 'vitest';
import { ELEMENT_KINDS } from '@core/model/element';
import {
  COMMAND_CATALOG,
  COMMAND_IDS,
  COMMAND_META_BY_ID,
  CONVERT_COMMAND_BY_KIND,
  ELEMENT_CONVERT_COMMANDS,
  KIND_BY_CONVERT_COMMAND,
} from '@shared/command-catalog';
import type { CommandMeta } from '@shared/command-catalog';
import type { ShortcutBinding } from '@shared/shortcut';
import type { Platform } from '@shared/shortcut';

function signature(binding: ShortcutBinding): string {
  const key = binding.key.length === 1 ? binding.key.toLowerCase() : binding.key;
  return [binding.mod === true, binding.alt === true, binding.shift === true, key].join('|');
}

describe('命令目录完整性', () => {
  it('COMMAND_IDS 唯一', () => {
    expect(new Set(COMMAND_IDS).size).toBe(COMMAND_IDS.length);
  });

  it('目录内命令 id 唯一且与 COMMAND_IDS 一致', () => {
    const catalogIds = COMMAND_CATALOG.map((meta) => meta.id);
    expect(new Set(catalogIds).size).toBe(catalogIds.length);
    expect(catalogIds).toEqual(expect.arrayContaining([...COMMAND_IDS]));
  });

  it('每个命令都有 title / description / scope', () => {
    for (const meta of COMMAND_CATALOG) {
      expect(meta.title.length).toBeGreaterThan(0);
      expect(meta.description.length).toBeGreaterThan(0);
      expect(['editor', 'app']).toContain(meta.scope);
    }
  });

  it('转换命令按 ELEMENT_KINDS 顺序对应 1..6', () => {
    expect(ELEMENT_CONVERT_COMMANDS.map((item) => item.kind)).toEqual([...ELEMENT_KINDS]);
    ELEMENT_CONVERT_COMMANDS.forEach((item, index) => {
      expect(item.commandId).toBe(CONVERT_COMMAND_BY_KIND[item.kind]);
      expect(KIND_BY_CONVERT_COMMAND[item.commandId]).toBe(item.kind);
      expect(item.shortcut.key).toBe(String(index + 1));
    });
  });

  it('ELEMENT_CONVERT_COMMANDS 与目录条目一致', () => {
    for (const item of ELEMENT_CONVERT_COMMANDS) {
      const meta: CommandMeta = COMMAND_META_BY_ID[item.commandId];
      expect(meta.shortcuts).toEqual([item.shortcut]);
      expect(meta.id).toBe(item.commandId);
    }
  });

  it('每个转换命令的 shortcut 与 kind 映射闭环', () => {
    for (const kind of ELEMENT_KINDS) {
      const commandId = CONVERT_COMMAND_BY_KIND[kind];
      expect(KIND_BY_CONVERT_COMMAND[commandId]).toBe(kind);
    }
  });
});

describe('快捷键冲突（win32 / darwin）', () => {
  const platforms: readonly Platform[] = ['win32', 'darwin', 'linux'];

  for (const platform of platforms) {
    it(`在 ${platform} 上同平台无重复触发签名`, () => {
      const seen = new Map<string, string>();
      for (const meta of COMMAND_CATALOG) {
        for (const binding of meta.shortcuts) {
          if (binding.onlyOn === 'mac' && platform !== 'darwin') continue;
          if (binding.onlyOn === 'nonMac' && platform === 'darwin') continue;
          const sig = signature(binding);
          const previous = seen.get(sig);
          expect(previous).toBeUndefined();
          seen.set(sig, meta.id);
        }
      }
    });
  }
});

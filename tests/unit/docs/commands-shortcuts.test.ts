import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMMAND_CATALOG,
  COMMAND_IDS,
  isCommandId,
  type CommandId,
} from '@shared/command-catalog';
import { displayShortcuts } from '@shared/shortcut';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const doc = readFileSync(
  path.join(repoRoot, 'docs', 'spec', 'editor-and-shortcuts.md'),
  'utf8',
);

const COMMAND_ID_RE = /^[a-z]+\.[a-zA-Z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)*$/;

/** 文档中所有反引号包裹的命令形态 token。 */
function extractBacktickTokens(text: string): string[] {
  const tokens: string[] = [];
  const re = /`([^`]+)`/g;
  let match = re.exec(text);
  while (match !== null) {
    const token = match[1] ?? '';
    if (COMMAND_ID_RE.test(token)) tokens.push(token);
    match = re.exec(text);
  }
  return tokens;
}

/** 解析快捷键表行：| `command.id` | `快捷键文案` | scope | */
function extractShortcutRows(text: string): Array<{ id: string; shortcut: string }> {
  const rows: Array<{ id: string; shortcut: string }> = [];
  const re = /^\|\s*`([^`]+)`\s*\|\s*`([^`]*)`\s*\|/gm;
  let match = re.exec(text);
  while (match !== null) {
    const id = match[1] ?? '';
    if (COMMAND_ID_RE.test(id)) rows.push({ id, shortcut: (match[2] ?? '').trim() });
    match = re.exec(text);
  }
  return rows;
}

describe('交互规范命令目录一致性', () => {
  const tokens = extractBacktickTokens(doc);

  it('文档出现的命令 ID 全部存在于命令目录', () => {
    for (const token of tokens) {
      expect(isCommandId(token)).toBe(true);
    }
  });

  it('目录中每个有快捷键的命令都在文档中出现', () => {
    const ids = new Set(tokens);
    for (const meta of COMMAND_CATALOG) {
      if (meta.shortcuts.length === 0) continue;
      expect(ids.has(meta.id), `缺少命令 ${meta.id}`).toBe(true);
    }
  });

  it('命令目录与 COMMAND_IDS 一致（防止文档引用废弃 ID）', () => {
    expect(COMMAND_CATALOG.map((m) => m.id).sort()).toEqual([...COMMAND_IDS].sort());
  });

  it('快捷键表逐行与目录生成的 Windows/Linux 文案一致', () => {
    const rows = extractShortcutRows(doc);
    expect(rows.length).toBeGreaterThan(0);
    const byId = new Map<string, (typeof COMMAND_CATALOG)[number]>(
      COMMAND_CATALOG.map((meta) => [meta.id, meta]),
    );
    for (const row of rows) {
      const meta = byId.get(row.id);
      expect(meta, `未知命令行 ${row.id}`).toBeDefined();
      if (meta === undefined) continue;
      const expected = displayShortcuts(meta.shortcuts, 'win32');
      expect(row.shortcut, `命令 ${meta.id} 快捷键文案不一致`).toBe(expected);
    }
  });

  it('文档覆盖目录全部命令 ID（含无快捷键的 help.shortcuts）', () => {
    const ids = new Set(tokens);
    for (const id of COMMAND_IDS as readonly CommandId[]) {
      expect(ids.has(id), `文档未覆盖 ${id}`).toBe(true);
    }
  });
});

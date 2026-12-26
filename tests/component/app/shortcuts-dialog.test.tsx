// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG } from '@shared/command-catalog';
import { displayShortcuts } from '@shared/shortcut';
import { ShortcutsDialog } from '@renderer/features/project/shortcuts-dialog';

describe('ShortcutsDialog', () => {
  it('从命令目录推导全部命令标题与快捷键文案', () => {
    render(<ShortcutsDialog onClose={() => undefined} />);

    const rows = screen.getAllByTestId('shortcut-row');
    expect(rows.length).toBe(COMMAND_CATALOG.length);

    for (const meta of COMMAND_CATALOG) {
      const row = document.querySelector(`[data-command-id="${meta.id}"]`);
      expect(row).not.toBeNull();
      expect(row?.querySelector('.shortcut-title')?.textContent).toBe(meta.title);
      const expected = displayShortcuts(meta.shortcuts, 'win32');
      expect(row?.querySelector('.shortcut-keys')?.textContent).toBe(expected.length > 0 ? expected : '—');
    }
  });
});

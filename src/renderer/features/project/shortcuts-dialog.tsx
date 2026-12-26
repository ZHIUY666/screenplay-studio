import { COMMAND_CATALOG } from '@shared/command-catalog';
import { displayShortcuts, type Platform } from '@shared/shortcut';
import { Dialog } from '@renderer/ui/dialog';

export interface ShortcutsDialogProps {
  readonly onClose: () => void;
  readonly platform?: Platform;
}

/** 快捷键对话框：命令标题与快捷键全部从命令目录推导，不在组件内手抄。 */
export function ShortcutsDialog({ onClose, platform = 'win32' }: ShortcutsDialogProps) {
  return (
    <Dialog testId="shortcuts-dialog" title="键盘快捷键" onClose={onClose}>
      <ul className="shortcut-list">
        {COMMAND_CATALOG.map((meta) => {
          const shortcut = displayShortcuts(meta.shortcuts, platform);
          return (
            <li
              key={meta.id}
              data-testid="shortcut-row"
              data-command-id={meta.id}
              className="shortcut-row"
            >
              <span className="shortcut-title">{meta.title}</span>
              <span data-testid="shortcut-keys" className="shortcut-keys">
                {shortcut.length > 0 ? shortcut : '—'}
              </span>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

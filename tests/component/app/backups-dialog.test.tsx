// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BackupInfo } from '@shared/types';
import { BackupsDialog } from '@renderer/features/project/backups-dialog';

const BACKUPS: BackupInfo[] = [
  { fileName: '1700000000000.screenplay', savedAtMs: 1700000000000, sizeBytes: 128 },
  { fileName: '1699999999999.screenplay', savedAtMs: 1699999999999, sizeBytes: 96 },
];

describe('BackupsDialog', () => {
  it('空列表显示空态提示', () => {
    render(<BackupsDialog backups={[]} onRestore={() => undefined} onClose={() => undefined} />);
    expect(screen.getByTestId('backups-empty')).toBeTruthy();
    expect(screen.queryByTestId('backup-item')).toBeNull();
  });

  it('有数据时列出备份，恢复按钮调用 onRestore', () => {
    const onRestore = vi.fn();
    render(<BackupsDialog backups={BACKUPS} onRestore={onRestore} onClose={() => undefined} />);
    const items = screen.getAllByTestId('backup-item');
    expect(items).toHaveLength(2);
    const firstFile = BACKUPS[0]!.fileName;
    expect(items[0]!.dataset.backupFile).toBe(firstFile);

    fireEvent.click(screen.getAllByTestId('restore-backup-button')[0]!);
    expect(onRestore).toHaveBeenCalledWith(firstFile);
  });
});

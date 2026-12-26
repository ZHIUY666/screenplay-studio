import type { AppError } from '@shared/errors';
import type { BackupInfo } from '@shared/types';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { ErrorBanner } from '@renderer/ui/error-banner';

export interface BackupsDialogProps {
  readonly backups: readonly BackupInfo[];
  readonly error?: AppError | null;
  readonly restoring?: boolean;
  readonly onRestore: (backupFileName: string) => void;
  readonly onClose: () => void;
}

/** 历史备份对话框：列出备份文件，恢复动作由壳层用例执行。 */
export function BackupsDialog({ backups, error, restoring, onRestore, onClose }: BackupsDialogProps) {
  return (
    <Dialog testId="backups-dialog" title="历史备份" onClose={onClose}>
      {error !== null && error !== undefined ? <ErrorBanner error={error} /> : null}
      {backups.length === 0 ? (
        <p className="dialog-hint" data-testid="backups-empty">暂无历史备份。</p>
      ) : (
        <ul className="backup-list">
          {backups.map((backup) => (
            <li key={backup.fileName} data-testid="backup-item" data-backup-file={backup.fileName} className="backup-item">
              <div className="backup-meta">
                <span className="backup-file-name">{backup.fileName}</span>
                <span className="backup-detail">
                  {new Date(backup.savedAtMs).toLocaleString()} · {backup.sizeBytes} B
                </span>
              </div>
              <Button
                testId="restore-backup-button"
                disabled={restoring === true}
                onClick={() => onRestore(backup.fileName)}
              >
                恢复此备份
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

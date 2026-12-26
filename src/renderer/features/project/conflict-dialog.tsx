import { useState } from 'react';
import type { AppError } from '@shared/errors';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { ErrorBanner } from '@renderer/ui/error-banner';

export interface ConflictDialogProps {
  readonly error?: AppError | null;
  readonly suggestedCopyName: string;
  readonly onReload: () => void;
  readonly onOverwrite: () => void;
  readonly onSaveCopy: (newFileName: string) => void;
  readonly onClose: () => void;
}

/**
 * 冲突处理对话框：磁盘版本被外部修改后三选一 —— 重新加载、当前版本覆盖、另存副本。
 * 选择哪个动作由壳层用例执行；本组件只负责收集意图与副本文件名。
 */
export function ConflictDialog({
  error,
  suggestedCopyName,
  onReload,
  onOverwrite,
  onSaveCopy,
  onClose,
}: ConflictDialogProps) {
  const [copyName, setCopyName] = useState(suggestedCopyName);
  const [editingCopy, setEditingCopy] = useState(false);

  const handleConfirmCopy = () => {
    const trimmed = copyName.trim();
    if (trimmed.length === 0) return;
    onSaveCopy(trimmed);
  };

  return (
    <Dialog testId="conflict-dialog" title="文件已被外部修改" onClose={onClose}>
      <p className="dialog-hint">文件在本应用之外被修改或移动。请选择保留磁盘版本、用当前版本覆盖（覆盖前仍会备份），或另存为副本。</p>
      {error !== null && error !== undefined ? <ErrorBanner error={error} /> : null}
      <div className="conflict-actions">
        <Button testId="reload-script-button" onClick={onReload}>
          重新加载磁盘版本
        </Button>
        <Button testId="overwrite-script-button" kind="danger" onClick={onOverwrite}>
          用当前版本覆盖
        </Button>
        {editingCopy ? (
          <div className="form-row">
            <input
              data-testid="save-copy-input"
              value={copyName}
              onChange={(event) => setCopyName(event.target.value)}
            />
            <Button testId="save-copy-confirm" kind="primary" onClick={handleConfirmCopy}>
              另存副本
            </Button>
          </div>
        ) : (
          <Button testId="save-copy-button" onClick={() => setEditingCopy(true)}>
            另存副本
          </Button>
        )}
      </div>
    </Dialog>
  );
}

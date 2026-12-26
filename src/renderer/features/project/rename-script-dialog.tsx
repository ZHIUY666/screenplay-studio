import { useState } from 'react';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { stripScriptExtension, uniqueScriptFileName } from './file-name-utils';

export interface RenameScriptDialogProps {
  readonly currentTitle: string;
  readonly currentFileName: string;
  readonly existingNames: readonly string[];
  readonly onConfirm: (newTitle: string, newFileName: string) => void;
  readonly onCancel: () => void;
  readonly busy?: boolean;
}

/** 重命名对话框：标题默认取当前去扩展名文件名；文件名按新标题去重（保留自身原名）。 */
export function RenameScriptDialog({
  currentTitle,
  currentFileName,
  existingNames,
  onConfirm,
  onCancel,
  busy,
}: RenameScriptDialogProps) {
  const [title, setTitle] = useState(currentTitle || stripScriptExtension(currentFileName));
  const trimmed = title.trim();
  const invalid = trimmed.length === 0;
  const otherNames = existingNames.filter((name) => name !== currentFileName);

  const handleConfirm = () => {
    if (invalid) return;
    const newFileName = uniqueScriptFileName(trimmed, otherNames);
    onConfirm(trimmed, newFileName);
  };

  return (
    <Dialog
      testId="rename-script-dialog"
      title="重命名剧本"
      onClose={onCancel}
      footer={
        <>
          <Button testId="rename-script-cancel" onClick={onCancel}>
            取消
          </Button>
          <Button testId="rename-script-confirm" kind="primary" disabled={busy || invalid} onClick={handleConfirm}>
            确认
          </Button>
        </>
      }
    >
      <label className="form-field">
        <span className="form-label">新标题</span>
        <input
          data-testid="rename-script-input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
    </Dialog>
  );
}

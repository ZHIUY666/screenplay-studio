import { useState } from 'react';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { uniqueScriptFileName } from './file-name-utils';

export interface NewScriptDialogProps {
  readonly existingNames: readonly string[];
  readonly onCreate: (title: string, fileName: string) => void;
  readonly onCancel: () => void;
  readonly busy?: boolean;
}

/** 新建剧本对话框：标题非空方可提交；文件名按标题去重生成。 */
export function NewScriptDialog({ existingNames, onCreate, onCancel, busy }: NewScriptDialogProps) {
  const [title, setTitle] = useState('');
  const trimmed = title.trim();
  const invalid = trimmed.length === 0;

  const handleConfirm = () => {
    if (invalid) return;
    onCreate(trimmed, uniqueScriptFileName(trimmed, existingNames));
  };

  return (
    <Dialog
      testId="new-script-dialog"
      title="新建剧本"
      onClose={onCancel}
      footer={
        <>
          <Button testId="new-script-cancel" onClick={onCancel}>
            取消
          </Button>
          <Button testId="new-script-confirm" kind="primary" disabled={busy || invalid} onClick={handleConfirm}>
            创建
          </Button>
        </>
      }
    >
      <label className="form-field">
        <span className="form-label">标题</span>
        <input
          data-testid="new-script-title-input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="剧本标题"
        />
      </label>
    </Dialog>
  );
}

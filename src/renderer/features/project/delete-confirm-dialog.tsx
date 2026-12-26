import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';

export interface DeleteConfirmDialogProps {
  readonly fileName: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly busy?: boolean;
}

/** 删除确认：剧本会被移入 `.trash/`，可恢复；不物理删除。 */
export function DeleteConfirmDialog({ fileName, onConfirm, onCancel, busy }: DeleteConfirmDialogProps) {
  return (
    <Dialog
      testId="confirm-dialog"
      title="删除剧本"
      onClose={onCancel}
      footer={
        <>
          <Button testId="delete-script-cancel" onClick={onCancel}>
            取消
          </Button>
          <Button testId="delete-script-confirm" kind="danger" disabled={busy} onClick={onConfirm}>
            删除
          </Button>
        </>
      }
    >
      <p className="dialog-hint">
        确定删除「{fileName}」吗？文件将移入项目的 <code>.trash/</code> 目录，仍可恢复。
      </p>
    </Dialog>
  );
}

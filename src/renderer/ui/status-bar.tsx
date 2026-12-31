import { describeAppError } from '@application/errors';
import type { SaveStatus } from '@application/use-cases/script/autosave-script';
import type { AppError } from '@shared/errors';
import { Button } from '@renderer/ui/button';

export interface StatusBarProps {
  readonly status: SaveStatus;
  readonly error?: AppError | null | undefined;
  readonly fileName?: string | undefined;
  readonly title?: string | undefined;
  readonly elementCount?: number | undefined;
  readonly sceneCount?: number | undefined;
  readonly selectionLabel?: string | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly onOpenConflict?: (() => void) | undefined;
}

const STATUS_TEXT: Readonly<Record<SaveStatus, string>> = {
  saved: '已保存',
  dirty: '待保存',
  saving: '保存中…',
  error: '保存失败',
  conflict: '外部已修改',
};

/** 保存状态与文档摘要：6px 状态圆点 + 文本；error / conflict 提供对应动作与错误码短编号。 */
export function StatusBar({
  status,
  error,
  fileName,
  title,
  elementCount,
  sceneCount,
  selectionLabel,
  onRetry,
  onOpenConflict,
}: StatusBarProps) {
  const desc = error !== null && error !== undefined ? describeAppError(error) : null;
  return (
    <div className="status-bar" data-testid="save-status" data-status={status}>
      <span className={`status-dot status-dot-${status}`} aria-hidden="true" />
      <span className="status-text">{STATUS_TEXT[status]}</span>
      {status === 'error' && desc !== null ? (
        <span className="status-error-meta">
          {desc.code} · 编号 {desc.shortTraceId}
        </span>
      ) : null}
      {status === 'error' && onRetry !== undefined ? (
        <Button testId="retry-save-button" kind="primary" size="sm" onClick={onRetry}>
          重试
        </Button>
      ) : null}
      {status === 'conflict' && onOpenConflict !== undefined ? (
        <Button testId="resolve-conflict-button" kind="primary" size="sm" onClick={onOpenConflict}>
          处理冲突
        </Button>
      ) : null}
      <span className="status-meta status-meta-title">
        {title ?? fileName ?? ''}
        {selectionLabel ? ` · ${selectionLabel}` : ''}
      </span>
      {elementCount !== undefined ? <span className="status-meta">元素 {elementCount}</span> : null}
      {sceneCount !== undefined ? <span className="status-meta">场次 {sceneCount}</span> : null}
    </div>
  );
}

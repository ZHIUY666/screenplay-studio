import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppError } from '@shared/errors';
import type { TrashedScriptSummary } from '@shared/types';
import { useServices } from '@renderer/services/services-context';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { ErrorBanner } from '@renderer/ui/error-banner';
import './script-trash-dialog.css';

export interface ScriptTrashDialogProps {
  readonly dir: string;
  readonly onClose: () => void;
  /** 恢复成功后刷新侧栏剧本列表（不切换当前文档）。 */
  readonly onRestored: () => void;
  readonly onToast: (message: string, kind: 'info' | 'error') => void;
}

type ListStatus = 'loading' | 'error' | 'ready';

/** 字节数转可读尺寸：小于 1 KB 按字节，否则按 KB（一位小数）。 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/**
 * 剧本回收站对话框：列出项目 `.trash/` 中的剧本条目，支持恢复回 `scripts/`。
 * 只刷新列表与侧栏，不切换当前活动文档、不触发离开保护。
 */
export function ScriptTrashDialog({ dir, onClose, onRestored, onToast }: ScriptTrashDialogProps) {
  const services = useServices();
  const [status, setStatus] = useState<ListStatus>('loading');
  const [items, setItems] = useState<readonly TrashedScriptSummary[]>([]);
  const [listError, setListError] = useState<AppError | null>(null);
  const [actionError, setActionError] = useState<AppError | null>(null);
  const [restoringTrashName, setRestoringTrashName] = useState<string | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    setStatus('loading');
    setListError(null);
    setActionError(null);
    const result = await services.useCases.listTrashedScripts(dir);
    if (seq !== seqRef.current) return;
    if (!result.ok) {
      setListError(result.error);
      setStatus('error');
      return;
    }
    setItems(result.value);
    setStatus('ready');
  }, [services, dir]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handleRestore = useCallback(
    async (trashName: string) => {
      if (restoringTrashName !== null) return;
      setActionError(null);
      setRestoringTrashName(trashName);
      const result = await services.useCases.restoreTrashedScript({ dir, trashName });
      setRestoringTrashName(null);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      onToast('已恢复剧本', 'info');
      onRestored();
      await load();
    },
    [restoringTrashName, services, dir, onToast, onRestored, load],
  );

  return (
    <Dialog
      testId="script-trash-dialog"
      title="剧本回收站"
      size="form"
      onClose={onClose}
      footer={
        <Button testId="script-trash-close-button" onClick={onClose}>
          关闭
        </Button>
      }
    >
      {actionError !== null ? (
        <ErrorBanner testId="script-trash-action-error" error={actionError} />
      ) : null}

      {status === 'loading' ? (
        <p className="script-trash-hint" data-testid="script-trash-loading">
          正在加载回收站…
        </p>
      ) : status === 'error' ? (
        <div data-testid="script-trash-error">
          {listError !== null ? <ErrorBanner error={listError} /> : null}
          <Button testId="script-trash-retry-button" size="sm" onClick={() => void load()}>
            重试
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="script-trash-hint" data-testid="script-trash-empty">
          当前项目没有已删除的剧本
        </p>
      ) : (
        <ul className="script-trash-list" data-testid="script-trash-list">
          {items.map((item) => (
            <li
              key={item.trashName}
              className="script-trash-item"
              data-testid="script-trash-item"
              data-trash-name={item.trashName}
            >
              <div className="script-trash-item-main">
                <span className="script-trash-item-name" data-testid="script-trash-item-name">
                  {item.originalFileName}
                </span>
                <span className="script-trash-item-meta">
                  <span data-testid="script-trash-item-time">
                    {new Date(item.deletedAtMs).toLocaleString()}
                  </span>
                  <span data-testid="script-trash-item-size">{formatBytes(item.sizeBytes)}</span>
                  <span
                    className="script-trash-item-status"
                    data-testid="script-trash-item-status"
                    data-recoverable={item.recoverable ? 'true' : 'false'}
                  >
                    {item.recoverable ? '可恢复' : '不可恢复'}
                  </span>
                </span>
              </div>
              <Button
                testId="script-trash-restore-button"
                size="sm"
                disabled={!item.recoverable || restoringTrashName !== null}
                onClick={() => void handleRestore(item.trashName)}
              >
                {restoringTrashName === item.trashName ? '恢复中…' : '恢复'}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

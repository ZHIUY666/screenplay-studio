export interface ToastItem {
  readonly id: string;
  readonly kind: 'info' | 'error';
  readonly message: string;
}

export interface ToastQueueProps {
  readonly toasts: readonly ToastItem[];
  readonly onDismiss: (id: string) => void;
}

/** 轻量 Toast 队列：info 用 status，error 用 alert；自动消失由调用方定时器控制。 */
export function ToastQueue({ toasts, onDismiss }: ToastQueueProps) {
  return (
    <div className="toast-stack" data-testid="toast-stack">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.kind === 'error' ? 'alert' : 'status'}
          data-testid="toast"
          data-kind={toast.kind}
          className={`toast toast-${toast.kind}`}
        >
          <span>{toast.message}</span>
          <button type="button" className="toast-close" onClick={() => onDismiss(toast.id)} aria-label="关闭提示">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

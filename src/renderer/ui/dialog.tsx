import { useEffect, type ReactNode } from 'react';

export interface DialogProps {
  readonly testId: string;
  readonly title: string;
  readonly onClose?: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  /** 宽度档位：confirm=420px（默认），form=480–560px，wide=760px（双栏列表/预览类）。 */
  readonly size?: 'confirm' | 'form' | 'wide';
}

/**
 * 模态对话框原语：半透明遮罩、`role="dialog" aria-modal="true"`，Esc 与点击遮罩关闭。
 * 关闭由调用方决定是否允许（onClose 缺省即不可经 Esc / 遮罩关闭）。
 */
export function Dialog({
  testId,
  title,
  onClose,
  children,
  footer,
  size = 'confirm',
}: DialogProps) {
  useEffect(() => {
    if (onClose === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div role="dialog" aria-modal="true" data-testid={testId} data-size={size} className="dialog">
        <div className="dialog-header">
          <h2 className="dialog-title">{title}</h2>
        </div>
        <div className="dialog-body">{children}</div>
        {footer !== undefined ? <div className="dialog-footer">{footer}</div> : null}
      </div>
    </div>
  );
}

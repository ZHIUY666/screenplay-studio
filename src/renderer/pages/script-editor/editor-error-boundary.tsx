import { Component, type ContextType, type ErrorInfo, type ReactNode } from 'react';
import { createAppError, describeAppError, toAppError } from '@application/errors';
import type { Screenplay } from '@core/model/screenplay';
import { serializeScreenplay } from '@core/screenplay-format';
import { ServicesContext } from '@renderer/services/services-context';
import { Button } from '@renderer/ui/button';

interface EditorErrorBoundaryProps {
  readonly children: ReactNode;
  /** 读取当前最新剧本（用于兜底时复制全文）；可能为 null。 */
  readonly getScreenplay: () => Screenplay | null;
  /** 重新加载当前剧本：丢弃编辑器异常态，按当前文件重建。 */
  readonly onReload: () => void;
}

interface EditorErrorBoundaryState {
  readonly hasError: boolean;
  readonly error: ReturnType<typeof toAppError> | null;
}

/**
 * 编辑器级错误边界：只包住编辑器区域，避免单个编辑器异常拖垮整个工作区。
 * 日志只记录错误名与占位 message，不写剧本正文 / 标题 / 路径；兜底提供复制全文与重新加载。
 */
export class EditorErrorBoundary extends Component<EditorErrorBoundaryProps, EditorErrorBoundaryState> {
  static override contextType = ServicesContext;
  declare context: ContextType<typeof ServicesContext>;

  override state: EditorErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: unknown): EditorErrorBoundaryState {
    const fallback = createAppError({ code: 'SYSTEM_UNEXPECTED', traceId: 'tr_editor_boundary' });
    return { hasError: true, error: toAppError(error, fallback.traceId) };
  }

  override componentDidCatch(error: Error, _info: ErrorInfo): void {
    const services = this.context;
    const traceId = services?.ids.nextTraceId() ?? 'tr_editor_boundary';
    services?.logger.log({
      level: 'error',
      event: 'ui.error_boundary',
      traceId,
      errorCode: 'SYSTEM_UNEXPECTED',
      err: { name: error.name, message: 'renderer_error_boundary' },
    });
  }

  override componentDidUpdate(prevProps: EditorErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.children !== this.props.children) {
      this.setState({ hasError: false, error: null });
    }
  }

  private handleCopy = async () => {
    const screenplay = this.props.getScreenplay();
    if (screenplay === null) return;
    const text = serializeScreenplay(screenplay);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined) {
        await navigator.clipboard.writeText(text);
        return;
      }
      fallbackCopy(text);
    } catch {
      fallbackCopy(text);
    }
  };

  private handleReload = () => {
    this.props.onReload();
  };

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    const desc = this.state.error ? describeAppError(this.state.error) : null;
    return (
      <div className="editor-error-boundary" data-testid="editor-error-boundary">
        <h2>界面出现异常</h2>
        {desc !== null ? (
          <p className="error-boundary-meta">
            {desc.code} · 编号 {desc.shortTraceId}
          </p>
        ) : null}
        <div className="repair-actions">
          <Button testId="editor-error-copy" onClick={this.handleCopy}>
            复制当前全文
          </Button>
          <Button testId="editor-error-reload" kind="primary" onClick={this.handleReload}>
            重新加载
          </Button>
        </div>
      </div>
    );
  }
}

function fallbackCopy(text: string): void {
  if (typeof document === 'undefined') return;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand('copy');
  } catch {
    // 剪贴板不可用：交给用户手动复制兜底文案。
  }
  document.body.removeChild(textarea);
}

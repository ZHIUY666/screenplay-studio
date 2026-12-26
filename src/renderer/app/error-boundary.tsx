import { Component, type ContextType, type ErrorInfo, type ReactNode } from 'react';
import { createAppError, toAppError } from '@application/errors';
import { ServicesContext } from '@renderer/services/services-context';
import { Button } from '@renderer/ui/button';

interface ErrorBoundaryState {
  readonly hasError: boolean;
  readonly error: ReturnType<typeof toAppError> | null;
}

/**
 * 应用级错误边界：捕获意外渲染异常，只记录不透明错误码与名称（不写正文 / message 原文），
 * 提供最小兜底界面。编辑器级包装由工作区在编辑器外再包一层。
 */
export class AppErrorBoundary extends Component<{ readonly children: ReactNode }, ErrorBoundaryState> {
  static override contextType = ServicesContext;
  declare context: ContextType<typeof ServicesContext>;

  override state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const fallback = createAppError({ code: 'SYSTEM_UNEXPECTED', traceId: 'tr_boundary' });
    return { hasError: true, error: toAppError(error, fallback.traceId) };
  }

  override componentDidCatch(error: Error, _info: ErrorInfo): void {
    const services = this.context;
    const traceId = services?.ids.nextTraceId() ?? 'tr_boundary';
    services?.logger.log({
      level: 'error',
      event: 'ui.error_boundary',
      traceId,
      errorCode: 'SYSTEM_UNEXPECTED',
      err: { name: error.name, message: 'renderer_error_boundary' },
    });
  }

  override componentDidUpdate(prevProps: { readonly children: ReactNode }): void {
    if (this.state.hasError && prevProps.children !== this.props.children) {
      this.setState({ hasError: false, error: null });
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="error-boundary" data-testid="error-boundary">
        <h2>界面出现异常</h2>
        <p>{this.state.error?.code ?? 'SYSTEM_UNEXPECTED'}</p>
        <div className="repair-actions">
          <Button testId="error-boundary-reload" kind="primary" onClick={this.handleReload}>
            重新加载
          </Button>
        </div>
      </div>
    );
  }
}

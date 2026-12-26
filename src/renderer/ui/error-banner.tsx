import { describeAppError } from '@application/errors';
import type { AppError } from '@shared/errors';
import { Button } from './button';

export interface ErrorBannerProps {
  readonly error: AppError;
  readonly onRetry?: () => void;
  readonly testId?: string;
}

/** 可行动错误横幅：标题 + 错误码 + 提示 + 短编号；可重试时给重试按钮。 */
export function ErrorBanner({ error, onRetry, testId = 'error-banner' }: ErrorBannerProps) {
  const desc = describeAppError(error);
  return (
    <div data-testid={testId} className="error-banner" role="alert">
      <div className="error-banner-title">
        {desc.title} · {desc.code}
      </div>
      <div className="error-banner-hint">{desc.hint}</div>
      <div className="error-banner-meta">编号 {desc.shortTraceId}</div>
      {desc.retryable && onRetry !== undefined ? (
        <Button testId="error-banner-retry" onClick={onRetry}>
          重试
        </Button>
      ) : null}
    </div>
  );
}

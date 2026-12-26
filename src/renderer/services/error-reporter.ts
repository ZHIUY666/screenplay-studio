import type { ErrorReporter } from '@application/ports/error-reporter';
import type { Logger } from '@application/ports/logger';
import type { AppError } from '@shared/errors';

export interface RendererErrorReporterDeps {
  readonly logger: Logger;
  /** 远程上报是否启用（读取本地 settings）；默认关闭。 */
  readonly isEnabled: () => boolean;
  readonly appVersion: string;
  readonly platform: string;
}

/**
 * 渲染进程错误上报适配器。一期无真实后端：未开启时 no-op；开启后只把白名单字段
 * （指纹=错误码、release=版本、platform、traceId）写入本地日志事件 `error_report.queued`，
 * 不记录正文、标题、路径与原始 message。
 */
export class RendererErrorReporter implements ErrorReporter {
  constructor(private readonly deps: RendererErrorReporterDeps) {}

  captureException(
    error: AppError,
    _extra?: Readonly<Record<string, string | number | boolean>>,
  ): void {
    if (!this.deps.isEnabled()) return;
    this.deps.logger.log({
      level: 'error',
      event: 'error_report.queued',
      traceId: error.traceId,
      errorCode: error.code,
      err: { name: error.code, message: 'renderer_error_report_queued' },
    });
  }
}

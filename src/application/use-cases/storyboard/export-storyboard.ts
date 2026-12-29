import type { Result, StoryboardExportFormat, StoryboardExportPayload } from '@shared/types';
import type { StoryboardUseCaseDeps } from '../deps';

export interface ExportStoryboardInput {
  readonly fileName: string;
  readonly format: StoryboardExportFormat;
  readonly text: string;
  readonly traceId: string;
}

/**
 * 导出分镜用例：调用仓库把原生文本、CSV 文本或 xlsx base64 内容交给主进程落盘。
 * - `format:'xlsx'` 时 `text` 为 base64 编码的 `.xlsx` 二进制内容，用例原样透传；
 * - 用户取消（`filePath === null`）不是错误，记 info `storyboard.export_cancelled`；
 * - 成功记 info `storyboard.exported`（traceId / durationMs）；
 * - 失败记 error `storyboard.export_failed`（errorCode + err 摘要）。
 * 日志不含正文、标题、文件名或路径；失败一律返回 Result，不抛异常。
 */
export async function exportStoryboard(
  input: ExportStoryboardInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<StoryboardExportPayload>> {
  const start = deps.clock.nowMs();
  const result = await deps.storyboards.exportStoryboard({
    fileName: input.fileName,
    format: input.format,
    text: input.text,
    traceId: input.traceId,
  });

  if (result.ok) {
    if (result.value.filePath === null) {
      deps.logger.log({
        level: 'info',
        event: 'storyboard.export_cancelled',
        traceId: input.traceId,
      });
    } else {
      deps.logger.log({
        level: 'info',
        event: 'storyboard.exported',
        traceId: input.traceId,
        durationMs: Math.max(0, deps.clock.nowMs() - start),
      });
    }
    return result;
  }

  deps.logger.log({
    level: 'error',
    event: 'storyboard.export_failed',
    traceId: input.traceId,
    errorCode: result.error.code,
    err: { name: 'AppError', message: result.error.message },
  });
  return result;
}

import type { Storyboard } from '@core/storyboard/types';
import { serializeStoryboard } from '@core/storyboard/format';
import type {
  FileStamp,
  Result,
  StoryboardSaveAsset,
  StoryboardSavePayload,
} from '@shared/types';
import type { StoryboardUseCaseDeps } from '../deps';

export interface SaveStoryboardInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly storyboard: Storyboard;
  readonly expectedStamp: FileStamp | null;
  readonly allowOverwrite?: boolean;
  readonly createBackup?: boolean;
  readonly assets?: readonly StoryboardSaveAsset[];
  readonly projectId?: string;
  readonly traceId: string;
}

/**
 * 保存分镜用例：
 * 1. `serializeStoryboard` 生成确定性原生文本（与剧本场次的快照同步由调用方完成）；
 * 2. 调用仓库 `saveStoryboard`，透传 expectedStamp / allowOverwrite / createBackup / assets；
 * 3. 成功记 `storyboard.saved`（info + durationMs）；失败记 `storyboard.save_failed`（error + errorCode + err 摘要）。
 * 日志不包含正文、标题、文件名或路径；失败一律返回 Result，不抛异常。
 */
export async function saveStoryboard(
  input: SaveStoryboardInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<StoryboardSavePayload>> {
  const text = serializeStoryboard(input.storyboard);
  const start = deps.clock.nowMs();
  const result = await deps.storyboards.saveStoryboard({
    dir: input.dir,
    scriptId: input.scriptId,
    text,
    expectedStamp: input.expectedStamp,
    allowOverwrite: input.allowOverwrite === true,
    createBackup: input.createBackup === true,
    assets: input.assets ?? [],
    traceId: input.traceId,
  });

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'storyboard.saved',
      traceId: input.traceId,
      ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
      scriptId: input.scriptId,
      durationMs: Math.max(0, deps.clock.nowMs() - start),
    });
    return result;
  }

  deps.logger.log({
    level: 'error',
    event: 'storyboard.save_failed',
    traceId: input.traceId,
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    scriptId: input.scriptId,
    errorCode: result.error.code,
    err: { name: 'AppError', message: result.error.message },
  });
  return result;
}

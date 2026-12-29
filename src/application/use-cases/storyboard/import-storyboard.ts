import type { Storyboard } from '@core/storyboard/types';
import type {
  FileStamp,
  Result,
  StoryboardImportPayload,
  StoryboardSaveAsset,
  StoryboardSavePayload,
} from '@shared/types';
import type { StoryboardUseCaseDeps } from '../deps';
import { saveStoryboard } from './save-storyboard';

export interface PickStoryboardImportInput {
  readonly traceId: string;
}

/**
 * 选择外部导入文件用例：透传端口结果。用户取消 → `ok(null)`，不记错误日志；
 * 端口失败记 warn `storyboard.import_pick_failed`（仅 traceId / errorCode），原样返回错误。
 */
export async function pickStoryboardImport(
  input: PickStoryboardImportInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<StoryboardImportPayload | null>> {
  const result = await deps.storyboards.pickImport({ traceId: input.traceId });
  if (!result.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'storyboard.import_pick_failed',
      traceId: input.traceId,
      errorCode: result.error.code,
    });
  }
  return result;
}

export interface ConfirmStoryboardImportInput {
  readonly dir: string;
  readonly scriptId: string;
  /** 已合并好的目标分镜（由调用方经纯函数 `applyStoryboardImport` 生成）。 */
  readonly storyboard: Storyboard;
  readonly expectedStamp: FileStamp | null;
  readonly mode: 'append' | 'replace';
  readonly assets?: readonly StoryboardSaveAsset[];
  readonly projectId?: string;
  readonly traceId: string;
}

/**
 * 确认导入用例：把合并好的分镜落盘。
 * - `replace`：`allowOverwrite: true`、`createBackup: true`（覆盖前自动备份）；
 * - `append`：`allowOverwrite: false`、`createBackup: false`（外部变更返回冲突，不覆盖）。
 * 成功记 `storyboard.imported`（scriptId / traceId / durationMs），失败记 `storyboard.import_failed`。
 * 日志不含正文、标题、文件名或路径；失败一律返回 Result，不抛异常。
 */
export async function confirmStoryboardImport(
  input: ConfirmStoryboardImportInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<StoryboardSavePayload>> {
  const replace = input.mode === 'replace';
  const start = deps.clock.nowMs();
  const result = await saveStoryboard(
    {
      dir: input.dir,
      scriptId: input.scriptId,
      storyboard: input.storyboard,
      expectedStamp: input.expectedStamp,
      allowOverwrite: replace,
      createBackup: replace,
      assets: input.assets ?? [],
      ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
      traceId: input.traceId,
    },
    deps,
  );

  if (result.ok) {
    deps.logger.log({
      level: 'info',
      event: 'storyboard.imported',
      traceId: input.traceId,
      scriptId: input.scriptId,
      durationMs: Math.max(0, deps.clock.nowMs() - start),
    });
    return result;
  }

  deps.logger.log({
    level: 'error',
    event: 'storyboard.import_failed',
    traceId: input.traceId,
    scriptId: input.scriptId,
    errorCode: result.error.code,
    err: { name: 'AppError', message: result.error.message },
  });
  return result;
}

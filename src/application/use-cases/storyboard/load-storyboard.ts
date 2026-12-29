import { createEmptyStoryboard, type Storyboard } from '@core/storyboard/types';
import { parseStoryboard, type StoryboardDiagnostic } from '@core/storyboard/format';
import type { FileStamp, Result } from '@shared/types';
import type { StoryboardUseCaseDeps } from '../deps';

export interface LoadStoryboardInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly scriptTitle: string;
  readonly traceId: string;
}

export type LoadStoryboardOutcome =
  | { readonly status: 'loaded'; readonly storyboard: Storyboard; readonly stamp: FileStamp }
  | { readonly status: 'empty'; readonly storyboard: Storyboard; readonly stamp: null }
  | {
      readonly status: 'parse-error';
      readonly rawText: string;
      readonly stamp: FileStamp;
      readonly diagnostics: readonly StoryboardDiagnostic[];
    };

/**
 * 加载分镜用例：
 * - 仓库读取失败 → 原样透传错误，记 `storyboard.load_failed`；
 * - 文件不存在 → `empty`：用注入的 id 与时钟构造空白分镜，不写盘、不覆盖；
 * - 解析失败 → `parse-error`：返回原文、版本戳与诊断，不写盘、不覆盖；
 * - 解析成功 → `loaded`：返回领域模型与版本戳。
 * 日志只携带 scriptId / traceId / durationMs，不含正文、标题或路径。
 */
export async function loadStoryboard(
  input: LoadStoryboardInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<LoadStoryboardOutcome>> {
  const readResult = await deps.storyboards.readStoryboard({
    dir: input.dir,
    scriptId: input.scriptId,
    traceId: input.traceId,
  });

  if (!readResult.ok) {
    deps.logger.log({
      level: 'error',
      event: 'storyboard.load_failed',
      traceId: input.traceId,
      scriptId: input.scriptId,
      errorCode: readResult.error.code,
    });
    return readResult;
  }

  const file = readResult.value;
  if (file === null) {
    const storyboard = createEmptyStoryboard({
      id: deps.ids.nextStoryboardId(),
      scriptId: input.scriptId,
      scriptTitle: input.scriptTitle,
      nowMs: deps.clock.nowMs(),
    });
    deps.logger.log({
      level: 'info',
      event: 'storyboard.opened',
      traceId: input.traceId,
      scriptId: input.scriptId,
      durationMs: 0,
    });
    return { ok: true, value: { status: 'empty', storyboard, stamp: null } };
  }

  const start = deps.clock.nowMs();
  const parsed = parseStoryboard(file.text);
  if (!parsed.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'storyboard.parse_failed',
      traceId: input.traceId,
      scriptId: input.scriptId,
    });
    return {
      ok: true,
      value: {
        status: 'parse-error',
        rawText: file.text,
        stamp: file.stamp,
        diagnostics: parsed.diagnostics,
      },
    };
  }

  const durationMs = Math.max(0, deps.clock.nowMs() - start);
  deps.logger.log({
    level: 'info',
    event: 'storyboard.opened',
    traceId: input.traceId,
    scriptId: input.scriptId,
    durationMs,
  });
  return { ok: true, value: { status: 'loaded', storyboard: parsed.storyboard, stamp: file.stamp } };
}

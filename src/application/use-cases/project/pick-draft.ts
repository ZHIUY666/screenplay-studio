import type { DraftPicker } from '../../ports/draft-picker';
import type { Logger } from '../../ports/logger';
import type { DraftFilePayload, Result } from '@shared/types';

export interface PickDraftInput {
  readonly traceId: string;
}

export interface PickDraftDeps {
  readonly draftPicker: DraftPicker;
  readonly logger: Logger;
}

/**
 * 选择粗稿文件用例：透传端口结果。
 * - 用户取消 → `{ ok: true, value: null }`，不记错误日志；
 * - 端口失败 → 记 warn `draft.pick_failed`（仅安全字段：traceId / errorCode，不含文件名 / 路径 / 正文），原样返回错误。
 */
export async function pickDraft(
  input: PickDraftInput,
  deps: PickDraftDeps,
): Promise<Result<DraftFilePayload | null>> {
  const result = await deps.draftPicker.pickDraft({ traceId: input.traceId });

  if (!result.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'draft.pick_failed',
      traceId: input.traceId,
      errorCode: result.error.code,
    });
  }
  return result;
}

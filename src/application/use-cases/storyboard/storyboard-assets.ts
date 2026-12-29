import type {
  Result,
  StoryboardAssetPayload,
  StoryboardImagePayload,
} from '@shared/types';
import type { StoryboardUseCaseDeps } from '../deps';

export interface PickStoryboardImageInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly shotId: string;
  readonly traceId: string;
}

/**
 * 为镜头选择图片用例：透传端口结果。用户取消 → `ok(null)`，不记错误日志；
 * 端口失败记 warn `storyboard.image_pick_failed`（仅 traceId / errorCode），原样返回错误。
 */
export async function pickStoryboardImage(
  input: PickStoryboardImageInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<StoryboardImagePayload | null>> {
  const result = await deps.storyboards.pickImage({
    dir: input.dir,
    scriptId: input.scriptId,
    shotId: input.shotId,
    traceId: input.traceId,
  });
  if (!result.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'storyboard.image_pick_failed',
      traceId: input.traceId,
      scriptId: input.scriptId,
      errorCode: result.error.code,
    });
  }
  return result;
}

export interface ReadStoryboardAssetInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly assetFileName: string;
  readonly traceId: string;
}

/** 读取镜头图片资产用例：透传端口结果；失败记 warn `storyboard.asset_read_failed`，原样返回错误。 */
export async function readStoryboardAsset(
  input: ReadStoryboardAssetInput,
  deps: StoryboardUseCaseDeps,
): Promise<Result<StoryboardAssetPayload>> {
  const result = await deps.storyboards.readAsset({
    dir: input.dir,
    scriptId: input.scriptId,
    assetFileName: input.assetFileName,
    traceId: input.traceId,
  });
  if (!result.ok) {
    deps.logger.log({
      level: 'warn',
      event: 'storyboard.asset_read_failed',
      traceId: input.traceId,
      scriptId: input.scriptId,
      errorCode: result.error.code,
    });
  }
  return result;
}

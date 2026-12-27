import type { DraftPicker } from '@application/ports/draft-picker';
import type { ScreenplayBridge } from '@shared/bridge';
import { unwrapIpcResponse } from './ipc-result';

/**
 * IPC 粗稿文件选择适配器：把端口方法转发到 preload 桥接的 `draft.pick`，
 * 响应经 `unwrapIpcResponse` 收敛为 Result；缺少 bridge（浏览器开发模式）返回 IPC_UNAVAILABLE。
 */
export class IpcDraftPicker implements DraftPicker {
  constructor(private readonly bridge: ScreenplayBridge | null) {}

  pickDraft(input: { readonly traceId: string }) {
    const resp = this.bridge ? this.bridge.draft.pick(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }
}

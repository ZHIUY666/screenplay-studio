import type { StoryboardRepository } from '@application/ports/storyboard-repository';
import type { ScreenplayBridge } from '@shared/bridge';
import type { StoryboardExportFormat } from '@shared/types';
import { unwrapIpcResponse } from './ipc-result';

/**
 * IPC 分镜仓库适配器：把端口方法转发到 preload 桥接的 `storyboard` 命名方法，
 * 响应经 `unwrapIpcResponse` 收敛为 Result；不暴露 fs / IPC 细节。
 * 缺少 bridge（浏览器开发模式）时返回 IPC_UNAVAILABLE。
 */
export class IpcStoryboardRepository implements StoryboardRepository {
  constructor(private readonly bridge: ScreenplayBridge | null) {}

  readStoryboard(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.read(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  saveStoryboard(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly text: string;
    readonly expectedStamp: { readonly mtimeMs: number; readonly size: number } | null;
    readonly allowOverwrite: boolean;
    readonly createBackup: boolean;
    readonly assets: readonly { readonly fileName: string; readonly base64: string }[];
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.save(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  readAsset(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly assetFileName: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.readAsset(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  pickImport(input: { readonly traceId: string }) {
    const resp = this.bridge ? this.bridge.storyboard.pickImport(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  pickImage(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly shotId: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.pickImage(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  exportStoryboard(input: {
    readonly fileName: string;
    readonly format: StoryboardExportFormat;
    readonly text: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.export(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  listVersions(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.listVersions(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  readVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.readVersion(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  createVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly label: string | null;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.createVersion(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  deleteVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.deleteVersion(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  restoreVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.storyboard.restoreVersion(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }
}

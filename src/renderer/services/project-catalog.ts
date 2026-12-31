import type { ProjectCatalog } from '@application/ports/project-catalog';
import type { ScreenplayBridge } from '@shared/bridge';
import type {
  ManagedProjectSummary,
  Result,
  TrashProjectPayload,
  TrashedProjectSummary,
} from '@shared/types';
import { unwrapIpcResponse } from './ipc-result';

/**
 * IPC 项目目录注册表适配器：把 `ProjectCatalog` 方法转发到 preload 桥接的命名方法，
 * 响应经 `unwrapIpcResponse` 收敛为 Result；bridge 缺失（浏览器开发模式）时返回
 * `IPC_UNAVAILABLE`，不暴露 fs / IPC 细节。
 */
export class IpcProjectCatalog implements ProjectCatalog {
  constructor(private readonly bridge: ScreenplayBridge | null) {}

  listProjects(input: { readonly traceId: string }): Promise<Result<readonly ManagedProjectSummary[]>> {
    const resp = this.bridge ? this.bridge.project.list(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  registerProject(input: {
    readonly dir: string;
    readonly traceId: string;
  }): Promise<Result<ManagedProjectSummary>> {
    const resp = this.bridge ? this.bridge.project.register(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  renameProject(input: {
    readonly dir: string;
    readonly name: string;
    readonly traceId: string;
  }): Promise<Result<ManagedProjectSummary>> {
    const resp = this.bridge ? this.bridge.project.rename(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  trashProject(input: {
    readonly dir: string;
    readonly traceId: string;
  }): Promise<Result<TrashProjectPayload>> {
    const resp = this.bridge ? this.bridge.project.trash(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  revealProject(input: { readonly dir: string; readonly traceId: string }): Promise<Result<null>> {
    const resp = this.bridge ? this.bridge.project.reveal(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  listTrashedProjects(input: {
    readonly traceId: string;
  }): Promise<Result<readonly TrashedProjectSummary[]>> {
    const resp = this.bridge ? this.bridge.project.listTrashed(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  restoreTrashedProject(input: {
    readonly trashedId: string;
    readonly traceId: string;
  }): Promise<Result<ManagedProjectSummary>> {
    const resp = this.bridge ? this.bridge.project.restoreTrashed(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }
}

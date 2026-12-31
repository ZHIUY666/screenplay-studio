import type { ProjectRepository } from '@application/ports/project-repository';
import type { ScreenplayBridge } from '@shared/bridge';
import { unwrapIpcResponse } from './ipc-result';

/**
 * IPC 项目仓库适配器：把端口方法转发到 preload 桥接的命名方法，
 * 响应经 `unwrapIpcResponse` 收敛为 Result；不暴露 fs / IPC 细节。
 */
export class IpcProjectRepository implements ProjectRepository {
  constructor(private readonly bridge: ScreenplayBridge | null) {}

  createProject(input: {
    readonly parentDir: string;
    readonly name: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.project.create(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  openProject(input: { readonly dir: string; readonly traceId: string }) {
    const resp = this.bridge ? this.bridge.project.open(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  listScripts(input: { readonly dir: string; readonly traceId: string }) {
    const resp = this.bridge ? this.bridge.script.list(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  listTrashedScripts(input: { readonly dir: string; readonly traceId: string }) {
    const resp = this.bridge ? this.bridge.script.listTrashed(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  restoreTrashedScript(input: {
    readonly dir: string;
    readonly trashName: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.script.restoreTrashed(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  createScript(input: {
    readonly dir: string;
    readonly fileName: string;
    readonly text: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.script.create(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  deleteScript(input: {
    readonly dir: string;
    readonly fileName: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.script.remove(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  renameScript(input: {
    readonly dir: string;
    readonly fileName: string;
    readonly newFileName: string;
    readonly text: string;
    readonly expectedStamp: { readonly mtimeMs: number; readonly size: number };
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.script.rename(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  readScript(input: { readonly dir: string; readonly fileName: string; readonly traceId: string }) {
    const resp = this.bridge ? this.bridge.script.read(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  saveScript(input: {
    readonly dir: string;
    readonly fileName: string;
    readonly scriptId: string;
    readonly text: string;
    readonly expectedStamp: { readonly mtimeMs: number; readonly size: number } | null;
    readonly allowOverwrite: boolean;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.script.save(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  listBackups(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.script.backups(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  readBackup(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly backupFileName: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.script.readBackup(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  createVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly fileName: string;
    readonly label: string | null;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.script.versionCreate(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }

  deleteVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.script.versionDelete(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }
}

import type { Logger } from '@application/ports/logger';
import { createAppError } from '@application/errors';
import type { Screenplay } from '@core/model/screenplay';
import { createEmptyScreenplay } from '@core/model/screenplay';
import type { Storyboard } from '@core/storyboard/types';
import { ok, err, type Result, type ScriptSummary } from '@shared/types';
import type { ScreenplayBridge } from '@shared/bridge';
import type { AppError } from '@shared/errors';
import { createServices, type Services } from '@renderer/services/services';
import { unwrapIpcResponse } from '@renderer/services/ipc-result';
import type { UseCases } from '@renderer/services/use-cases';
import { createFakeBridge, type FakeBridgeOverrides } from './fake-bridge';

export const TEST_SCREENPLAY: Screenplay = createEmptyScreenplay({ id: 'sp_test', title: '测试剧本' });

const FAKE_STORYBOARD: Storyboard = {
  format: 'storyboard',
  version: 1,
  id: 'sb_fake',
  scriptId: 'sp_test',
  scriptTitle: '测试剧本',
  title: '测试剧本 分镜',
  updatedAtMs: 0,
  shots: [],
};

const TRACE = 'tr_test';

function fallbackSummary(fileName: string): ScriptSummary {
  return {
    fileName,
    scriptId: 'sp_test',
    title: fileName,
    sizeBytes: 1,
    modifiedAtMs: 0,
    createdAtMs: 0,
    parseOk: true,
  };
}

function defaultUseCases(bridge: ScreenplayBridge): UseCases {
  return {
    async createProject({ parentDir, name }) {
      return unwrapIpcResponse(await bridge.project.create({ parentDir, name, traceId: TRACE }), TRACE);
    },
    async openProject({ dir }) {
      return unwrapIpcResponse(await bridge.project.open({ dir, traceId: TRACE }), TRACE);
    },
    async listProjects() {
      return unwrapIpcResponse(await bridge.project.list({ traceId: TRACE }), TRACE);
    },
    async renameProject({ dir, name }) {
      return unwrapIpcResponse(await bridge.project.rename({ dir, name, traceId: TRACE }), TRACE);
    },
    async trashProject({ dir }) {
      return unwrapIpcResponse(await bridge.project.trash({ dir, traceId: TRACE }), TRACE);
    },
    async revealProject({ dir }) {
      return unwrapIpcResponse(await bridge.project.reveal({ dir, traceId: TRACE }), TRACE);
    },
    async listTrashedProjects() {
      return unwrapIpcResponse(await bridge.project.listTrashed({ traceId: TRACE }), TRACE);
    },
    async restoreTrashedProject({ trashedId }) {
      return unwrapIpcResponse(await bridge.project.restoreTrashed({ trashedId, traceId: TRACE }), TRACE);
    },
    async listScripts(dir) {
      return unwrapIpcResponse(await bridge.script.list({ dir, traceId: TRACE }), TRACE);
    },
    async listTrashedScripts(dir) {
      return unwrapIpcResponse(await bridge.script.listTrashed({ dir, traceId: TRACE }), TRACE);
    },
    async restoreTrashedScript({ dir, trashName }) {
      return unwrapIpcResponse(
        await bridge.script.restoreTrashed({ dir, trashName, traceId: TRACE }),
        TRACE,
      );
    },
    async createScript({ dir, fileName, title: _title }) {
      const resp = await bridge.script.create({ dir, fileName, text: '', traceId: TRACE });
      if (!resp.ok) return unwrapIpcResponse(resp, TRACE);
      return ok({ summary: fallbackSummary(fileName), screenplay: TEST_SCREENPLAY, text: '' });
    },
    async deleteScript({ dir, fileName }) {
      return unwrapIpcResponse(await bridge.script.remove({ dir, fileName, traceId: TRACE }), TRACE);
    },
    async renameScript({ dir, fileName, newFileName, newTitle: _newTitle, expectedStamp }) {
      const resp = await bridge.script.rename({
        dir,
        fileName,
        newFileName,
        text: '',
        expectedStamp,
        traceId: TRACE,
      });
      if (!resp.ok) return unwrapIpcResponse(resp, TRACE);
      return ok({
        summary: fallbackSummary(newFileName),
        screenplay: TEST_SCREENPLAY,
        text: '',
        stamp: { mtimeMs: 0, size: 1 },
      });
    },
    async loadScript() {
      return ok({
        status: 'loaded',
        screenplay: TEST_SCREENPLAY,
        text: '',
        stamp: { mtimeMs: 0, size: 1 },
        idAssigned: false,
        warnings: [],
      });
    },
    async saveScript() {
      return ok({ fileName: 'untitled.screenplay', stamp: { mtimeMs: 1, size: 2 }, backupFileName: null, savedAtMs: 0 });
    },
    async recoverBackup() {
      return ok({ screenplay: TEST_SCREENPLAY, text: '', backupFileName: 'backup.screenplay', warnings: [] });
    },
    async createScriptVersion({ dir, scriptId, fileName, label }) {
      const resp = await bridge.script.versionCreate({ dir, scriptId, fileName, label: label ?? null, traceId: TRACE });
      return unwrapIpcResponse(resp, TRACE);
    },
    async deleteScriptVersion({ dir, scriptId, versionFileName }) {
      const resp = await bridge.script.versionDelete({ dir, scriptId, versionFileName, traceId: TRACE });
      return unwrapIpcResponse(resp, TRACE);
    },
    async pickDraft() {
      return ok(null);
    },
    async importDraft() {
      return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId: TRACE }));
    },
    async exportPdf() {
      return ok({ filePath: null });
    },
    async exportDiagnostics() {
      return ok({ filePath: null });
    },
    async loadStoryboard() {
      return ok({ status: 'empty', storyboard: FAKE_STORYBOARD, stamp: null });
    },
    async saveStoryboard() {
      return ok({ fileName: 'sp_test.storyboard', stamp: { mtimeMs: 1, size: 2 }, backupFileName: null, savedAtMs: 0 });
    },
    async pickStoryboardImport() {
      return ok(null);
    },
    async confirmStoryboardImport() {
      return ok({ fileName: 'sp_test.storyboard', stamp: { mtimeMs: 1, size: 2 }, backupFileName: null, savedAtMs: 0 });
    },
    async pickStoryboardImage() {
      return ok(null);
    },
    async readStoryboardAsset() {
      return ok({ mimeType: 'image/png', base64: '' });
    },
    async exportStoryboard() {
      return ok({ filePath: null });
    },
    async listStoryboardVersions({ dir, scriptId }) {
      const resp = await bridge.storyboard.listVersions({ dir, scriptId, traceId: TRACE });
      return unwrapIpcResponse(resp, TRACE);
    },
    async readStoryboardVersion({ dir, scriptId, versionFileName }) {
      const resp = await bridge.storyboard.readVersion({
        dir,
        scriptId,
        versionFileName,
        traceId: TRACE,
      });
      return unwrapIpcResponse(resp, TRACE);
    },
    async createStoryboardVersion({ dir, scriptId, label }) {
      const resp = await bridge.storyboard.createVersion({
        dir,
        scriptId,
        label: label ?? null,
        traceId: TRACE,
      });
      return unwrapIpcResponse(resp, TRACE);
    },
    async deleteStoryboardVersion({ dir, scriptId, versionFileName }) {
      const resp = await bridge.storyboard.deleteVersion({
        dir,
        scriptId,
        versionFileName,
        traceId: TRACE,
      });
      return unwrapIpcResponse(resp, TRACE);
    },
    async restoreStoryboardVersion({ dir, scriptId, versionFileName }) {
      const resp = await bridge.storyboard.restoreVersion({
        dir,
        scriptId,
        versionFileName,
        traceId: TRACE,
      });
      return unwrapIpcResponse(resp, TRACE);
    },
  };
}

export interface FakeServicesOptions {
  readonly bridgeOverrides?: FakeBridgeOverrides;
  readonly useCases?: Partial<UseCases>;
  readonly logger?: Logger;
  readonly missingBridge?: boolean;
}

/** 构造测试用 fake services：未覆盖的用例返回空成功结果，端口方法为 noop。 */
export function createFakeServices(options: FakeServicesOptions = {}): {
  readonly services: Services;
  readonly bridge: ScreenplayBridge | null;
  readonly calls: ReturnType<typeof createFakeBridge>['calls'];
} {
  const { bridge, calls } = createFakeBridge(options.bridgeOverrides ?? {});
  const base = createServices({ bridge: options.missingBridge ? null : bridge });
  const useCases: UseCases = { ...defaultUseCases(bridge), ...(options.useCases ?? {}) };
  const services: Services = {
    ...base,
    logger: options.logger ?? { log: () => undefined },
    useCases,
  };
  return { services, bridge: options.missingBridge ? null : bridge, calls };
}

/** 构造一个失败 Result，供用例替身返回。 */
export function failResult<E extends AppError>(error: E): Result<never, E> {
  return err(error);
}

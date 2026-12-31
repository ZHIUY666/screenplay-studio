import type { Clock } from '@application/ports/clock';
import type { DiagnosticsExporter } from '@application/ports/diagnostics-exporter';
import type { DraftPicker } from '@application/ports/draft-picker';
import type { IdGenerator } from '@application/ports/id-generator';
import type { Logger } from '@application/ports/logger';
import type { PdfExporter } from '@application/ports/pdf-exporter';
import type { ProjectCatalog } from '@application/ports/project-catalog';
import type {
  CreateProjectRepoInput,
  CreateScriptRepoInput,
  CreateVersionRepoInput,
  DeleteScriptRepoInput,
  DeleteVersionRepoInput,
  ListBackupsRepoInput,
  ListScriptsRepoInput,
  ListTrashedScriptsRepoInput,
  RestoreTrashedScriptRepoInput,
  OpenProjectRepoInput,
  ProjectRepository,
  ReadBackupRepoInput,
  ReadScriptRepoInput,
  RenameScriptRepoInput,
  SaveScriptRepoInput,
} from '@application/ports/project-repository';
import type { StoryboardRepository } from '@application/ports/storyboard-repository';
import { createAppError } from '@application/errors/app-error';
import type { AppError, ErrorCode } from '@shared/errors';
import type {
  BackupInfo,
  DiagnosticsExportPayload,
  DraftFilePayload,
  FileStamp,
  LogEventInput,
  ManagedProjectSummary,
  OpenedProject,
  PdfExportPayload,
  Result,
  ScriptSummary,
  StoryboardAssetPayload,
  StoryboardExportFormat,
  StoryboardExportPayload,
  StoryboardFilePayload,
  StoryboardImagePayload,
  StoryboardImportPayload,
  StoryboardSaveAsset,
  StoryboardSavePayload,
  TrashProjectPayload,
  TrashedProjectSummary,
  TrashedScriptSummary,
} from '@shared/types';
import { err, ok } from '@shared/types';
import type { Screenplay } from '@core/model/screenplay';

/** 记录型 Logger：保存全部事件供断言事件名、级别、errorCode、traceId、durationMs。 */
export class RecordingLogger implements Logger {
  readonly records: LogEventInput[] = [];

  log(event: LogEventInput): void {
    this.records.push(event);
  }

  /** 序列化后的全部记录，用于断言不包含标题 / 正文 / 路径等隐私片段。 */
  get serialized(): string {
    return JSON.stringify(this.records);
  }
}

/** 可手动推进的固定时钟；不读取真实系统时间。 */
export class FixedClock implements Clock {
  private now: number;

  constructor(startMs = 1_000_000) {
    this.now = startMs;
  }

  advance(deltaMs: number): void {
    this.now += deltaMs;
  }

  nowMs(): number {
    return this.now;
  }

  nowIso(): string {
    return new Date(this.now).toISOString();
  }
}

/** 顺序 ID 生成器：返回可预测、不透明的测试 ID。 */
export class SequentialIdGenerator implements IdGenerator {
  private projectCount = 0;
  private scriptCount = 0;
  private elementCount = 0;
  private storyboardCount = 0;
  private shotCount = 0;
  private traceCount = 0;

  nextProjectId(): string {
    this.projectCount += 1;
    return `prj_${this.projectCount}`;
  }

  nextScriptId(): string {
    this.scriptCount += 1;
    return `sp_${this.scriptCount}`;
  }

  nextElementId(kind: string): string {
    this.elementCount += 1;
    return `${kind}_${this.elementCount}`;
  }

  nextStoryboardId(): string {
    this.storyboardCount += 1;
    return `sb_${this.storyboardCount}`;
  }

  nextShotId(): string {
    this.shotCount += 1;
    return `sh_${this.shotCount}`;
  }

  nextTraceId(): string {
    this.traceCount += 1;
    return `tr_${this.traceCount}`;
  }
}

export interface FakeRepoCall {
  readonly method: string;
  readonly input: unknown;
}

/** 内存版仓库：记录每次调用入参，单方法可注入定制结果。 */
export class FakeProjectRepository implements ProjectRepository {
  readonly calls: FakeRepoCall[] = [];
  scriptText = '';
  backupText = '';
  stamp: FileStamp = { mtimeMs: 100, size: 42 };

  readonly handlers: {
    createProject?: (input: CreateProjectRepoInput) => Promise<Result<OpenedProject>>;
    openProject?: (input: OpenProjectRepoInput) => Promise<Result<OpenedProject>>;
    listScripts?: (input: ListScriptsRepoInput) => Promise<Result<readonly ScriptSummary[]>>;
    listTrashedScripts?: (
      input: ListTrashedScriptsRepoInput,
    ) => Promise<Result<readonly TrashedScriptSummary[]>>;
    restoreTrashedScript?: (input: RestoreTrashedScriptRepoInput) => Promise<Result<ScriptSummary>>;
    createScript?: (input: CreateScriptRepoInput) => Promise<Result<ScriptSummary>>;
    deleteScript?: (input: DeleteScriptRepoInput) => Promise<Result<null>>;
    renameScript?: (input: RenameScriptRepoInput) => Promise<Result<RenameScriptRepoResult>>;
    readScript?: (input: ReadScriptRepoInput) => Promise<Result<ScriptFileLike>>;
    saveScript?: (input: SaveScriptRepoInput) => Promise<Result<SaveScriptPayloadLike>>;
    listBackups?: (input: ListBackupsRepoInput) => Promise<Result<readonly BackupInfo[]>>;
    readBackup?: (input: ReadBackupRepoInput) => Promise<Result<ScriptFileLike>>;
    createVersion?: (input: CreateVersionRepoInput) => Promise<Result<BackupInfo>>;
    deleteVersion?: (input: DeleteVersionRepoInput) => Promise<Result<null>>;
  } = {};

  private async dispatch<T>(method: string, input: unknown, fallback: () => T): Promise<T> {
    this.calls.push({ method, input });
    const handlers = this.handlers as Record<string, (handlerInput: unknown) => Promise<unknown>>;
    const handler = handlers[method];
    return handler === undefined ? fallback() : (handler(input) as Promise<T>);
  }

  createProject(input: CreateProjectRepoInput): Promise<Result<OpenedProject>> {
    return this.dispatch('createProject', input, () => ok(cannedOpenedProject(input.parentDir)));
  }

  openProject(input: OpenProjectRepoInput): Promise<Result<OpenedProject>> {
    return this.dispatch('openProject', input, () => ok(cannedOpenedProject(input.dir)));
  }

  listScripts(input: ListScriptsRepoInput): Promise<Result<readonly ScriptSummary[]>> {
    return this.dispatch('listScripts', input, () => ok([]));
  }

  listTrashedScripts(
    input: ListTrashedScriptsRepoInput,
  ): Promise<Result<readonly TrashedScriptSummary[]>> {
    return this.dispatch('listTrashedScripts', input, () => ok([]));
  }

  restoreTrashedScript(input: RestoreTrashedScriptRepoInput): Promise<Result<ScriptSummary>> {
    return this.dispatch('restoreTrashedScript', input, () => ok(cannedSummary(input.trashName)));
  }

  createScript(input: CreateScriptRepoInput): Promise<Result<ScriptSummary>> {
    return this.dispatch('createScript', input, () => ok(cannedSummary(input.fileName)));
  }

  deleteScript(input: DeleteScriptRepoInput): Promise<Result<null>> {
    return this.dispatch('deleteScript', input, () => ok(null));
  }

  renameScript(input: RenameScriptRepoInput): Promise<Result<RenameScriptRepoResult>> {
    return this.dispatch('renameScript', input, () =>
      ok({ summary: cannedSummary(input.newFileName), text: input.text, stamp: this.stamp }),
    );
  }

  readScript(input: ReadScriptRepoInput): Promise<Result<ScriptFileLike>> {
    return this.dispatch('readScript', input, () =>
      ok({ fileName: input.fileName, text: this.scriptText, stamp: this.stamp }),
    );
  }

  saveScript(input: SaveScriptRepoInput): Promise<Result<SaveScriptPayloadLike>> {
    return this.dispatch('saveScript', input, () =>
      ok({ fileName: input.fileName, stamp: this.stamp, backupFileName: null, savedAtMs: 0 }),
    );
  }

  listBackups(input: ListBackupsRepoInput): Promise<Result<readonly BackupInfoLike[]>> {
    return this.dispatch('listBackups', input, () => ok([]));
  }

  readBackup(input: ReadBackupRepoInput): Promise<Result<ScriptFileLike>> {
    return this.dispatch('readBackup', input, () =>
      ok({ fileName: input.backupFileName, text: this.backupText, stamp: this.stamp }),
    );
  }

  createVersion(input: CreateVersionRepoInput): Promise<Result<BackupInfo>> {
    return this.dispatch('createVersion', input, () =>
      ok<BackupInfo>({
        fileName: 'v-fake.screenplay',
        savedAtMs: 0,
        sizeBytes: 0,
        kind: 'manual',
        label: input.label,
      }),
    );
  }

  deleteVersion(input: DeleteVersionRepoInput): Promise<Result<null>> {
    return this.dispatch('deleteVersion', input, () => ok(null));
  }

  /** 取某方法最近一次调用入参（测试断言用）。 */
  lastInput<T = unknown>(method: string): T {
    const last = [...this.calls].reverse().find((c) => c.method === method);
    if (last === undefined) throw new Error(`仓库未被调用：${method}`);
    return last.input as T;
  }

  callCount(method: string): number {
    return this.calls.filter((c) => c.method === method).length;
  }
}

/** 内存版分镜仓库：记录每次调用入参，单方法可注入定制结果。 */
export class FakeStoryboardRepository implements StoryboardRepository {
  readonly calls: FakeRepoCall[] = [];
  stamp: FileStamp = { mtimeMs: 100, size: 42 };

  readonly handlers: {
    readStoryboard?: (input: {
      readonly dir: string;
      readonly scriptId: string;
      readonly traceId: string;
    }) => Promise<Result<StoryboardFilePayload | null>>;
    saveStoryboard?: (input: {
      readonly dir: string;
      readonly scriptId: string;
      readonly text: string;
      readonly expectedStamp: FileStamp | null;
      readonly allowOverwrite: boolean;
      readonly createBackup: boolean;
      readonly assets: readonly StoryboardSaveAsset[];
      readonly traceId: string;
    }) => Promise<Result<StoryboardSavePayload>>;
    readAsset?: (input: {
      readonly dir: string;
      readonly scriptId: string;
      readonly assetFileName: string;
      readonly traceId: string;
    }) => Promise<Result<StoryboardAssetPayload>>;
    pickImport?: (input: { readonly traceId: string }) => Promise<Result<StoryboardImportPayload | null>>;
    pickImage?: (input: {
      readonly dir: string;
      readonly scriptId: string;
      readonly shotId: string;
      readonly traceId: string;
    }) => Promise<Result<StoryboardImagePayload | null>>;
    exportStoryboard?: (input: {
      readonly fileName: string;
      readonly format: StoryboardExportFormat;
      readonly text: string;
      readonly traceId: string;
    }) => Promise<Result<StoryboardExportPayload>>;
    listVersions?: (input: {
      readonly dir: string;
      readonly scriptId: string;
      readonly traceId: string;
    }) => Promise<Result<readonly BackupInfo[]>>;
    readVersion?: (input: {
      readonly dir: string;
      readonly scriptId: string;
      readonly versionFileName: string;
      readonly traceId: string;
    }) => Promise<Result<StoryboardFilePayload>>;
    createVersion?: (input: {
      readonly dir: string;
      readonly scriptId: string;
      readonly label: string | null;
      readonly traceId: string;
    }) => Promise<Result<BackupInfo>>;
    deleteVersion?: (input: {
      readonly dir: string;
      readonly scriptId: string;
      readonly versionFileName: string;
      readonly traceId: string;
    }) => Promise<Result<null>>;
    restoreVersion?: (input: {
      readonly dir: string;
      readonly scriptId: string;
      readonly versionFileName: string;
      readonly traceId: string;
    }) => Promise<Result<StoryboardFilePayload>>;
  } = {};

  private async dispatch<T>(method: string, input: unknown, fallback: () => T): Promise<T> {
    this.calls.push({ method, input });
    const handlers = this.handlers as Record<string, (handlerInput: unknown) => Promise<unknown>>;
    const handler = handlers[method];
    return handler === undefined ? fallback() : (handler(input) as Promise<T>);
  }

  readStoryboard(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardFilePayload | null>> {
    return this.dispatch('readStoryboard', input, () => ok(null));
  }

  saveStoryboard(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly text: string;
    readonly expectedStamp: FileStamp | null;
    readonly allowOverwrite: boolean;
    readonly createBackup: boolean;
    readonly assets: readonly StoryboardSaveAsset[];
    readonly traceId: string;
  }): Promise<Result<StoryboardSavePayload>> {
    return this.dispatch('saveStoryboard', input, () =>
      ok({
        fileName: `${input.scriptId}.storyboard`,
        stamp: this.stamp,
        backupFileName: null,
        savedAtMs: 0,
      }),
    );
  }

  readAsset(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly assetFileName: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardAssetPayload>> {
    return this.dispatch('readAsset', input, () => ok({ mimeType: 'image/png', base64: '' }));
  }

  pickImport(input: { readonly traceId: string }): Promise<Result<StoryboardImportPayload | null>> {
    return this.dispatch('pickImport', input, () => ok(null));
  }

  pickImage(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly shotId: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardImagePayload | null>> {
    return this.dispatch('pickImage', input, () => ok(null));
  }

  exportStoryboard(input: {
    readonly fileName: string;
    readonly format: StoryboardExportFormat;
    readonly text: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardExportPayload>> {
    return this.dispatch('exportStoryboard', input, () => ok({ filePath: null }));
  }

  listVersions(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly traceId: string;
  }): Promise<Result<readonly BackupInfo[]>> {
    return this.dispatch('listVersions', input, () => ok<readonly BackupInfo[]>([]));
  }

  readVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardFilePayload>> {
    return this.dispatch('readVersion', input, () =>
      ok({ fileName: input.versionFileName, text: '{}', stamp: this.stamp }),
    );
  }

  createVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly label: string | null;
    readonly traceId: string;
  }): Promise<Result<BackupInfo>> {
    return this.dispatch('createVersion', input, () =>
      ok({
        fileName: 'sb-v-fake.storyboard',
        savedAtMs: 0,
        sizeBytes: 2,
        kind: 'manual',
        label: input.label,
      }),
    );
  }

  deleteVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }): Promise<Result<null>> {
    return this.dispatch('deleteVersion', input, () => ok(null));
  }

  restoreVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardFilePayload>> {
    return this.dispatch('restoreVersion', input, () =>
      ok({ fileName: `${input.scriptId}.storyboard`, text: '{}', stamp: this.stamp }),
    );
  }

  /** 取某方法最近一次调用入参（测试断言用）。 */
  lastInput<T = unknown>(method: string): T {
    const last = [...this.calls].reverse().find((c) => c.method === method);
    if (last === undefined) throw new Error(`仓库未被调用：${method}`);
    return last.input as T;
  }

  callCount(method: string): number {
    return this.calls.filter((c) => c.method === method).length;
  }
}

type ScriptFileLike = { readonly fileName: string; readonly text: string; readonly stamp: FileStamp };
type SaveScriptPayloadLike = {
  readonly fileName: string;
  readonly stamp: FileStamp;
  readonly backupFileName: string | null;
  readonly savedAtMs: number;
};
type RenameScriptRepoResult = {
  readonly summary: ScriptSummary;
  readonly text: string;
  readonly stamp: FileStamp;
};
type BackupInfoLike = BackupInfo;

function cannedOpenedProject(dir: string): OpenedProject {
  return {
    project: {
      schemaVersion: 1,
      id: 'prj_fake',
      name: 'fake',
      preset: 'us-feature',
      autosaveMs: 1200,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    dir,
    scripts: [],
  };
}

function cannedSummary(fileName: string): ScriptSummary {
  return {
    fileName,
    scriptId: 'sp_fake',
    title: 'fake',
    sizeBytes: 1,
    modifiedAtMs: 0,
    createdAtMs: 0,
    parseOk: true,
  };
}

/** 假 PDF 导出器：记录入参，可定制成功 / 取消 / 失败结果。 */
export class FakePdfExporter implements PdfExporter {
  readonly calls: Array<{ html: string; suggestedFileName: string; traceId: string }> = [];
  result: Result<PdfExportPayload> = ok({ filePath: null });

  async exportPdf(input: {
    readonly html: string;
    readonly suggestedFileName: string;
    readonly traceId: string;
  }): Promise<Result<PdfExportPayload>> {
    this.calls.push({ ...input });
    return this.result;
  }
}

/** 假诊断包导出器：记录入参，可定制成功 / 取消 / 失败结果。 */
export class FakeDiagnosticsExporter implements DiagnosticsExporter {
  readonly calls: Array<{ traceId: string }> = [];
  result: Result<DiagnosticsExportPayload> = ok({ filePath: null });

  async exportDiagnostics(input: {
    readonly traceId: string;
  }): Promise<Result<DiagnosticsExportPayload>> {
    this.calls.push({ ...input });
    return this.result;
  }
}

/** 构造一个合法的测试剧本（供保存 / 自动保存用例）。 */
export function makeValidScreenplay(title = '测试剧本', id = 'sp_test_01'): Screenplay {
  return {
    schemaVersion: 1,
    id,
    meta: { title },
    elements: [
      { kind: 'action', id: 'a01', text: '开场动作。' },
      { kind: 'character', id: 'c01', text: '店员' },
      { kind: 'dialogue', id: 'd01', text: '欢迎光临。' },
    ],
  };
}

/** 构造一个仓库侧 AppError。 */
export function makeRepoError(code: ErrorCode, message = '失败'): AppError {
  return createAppError({ code, traceId: 'tr_fake', message });
}

/** 便于测试返回失败 Result。 */
export function failedResult(error: AppError): Result<never, AppError> {
  return err(error);
}

export function makeStamp(mtimeMs = 100, size = 42): FileStamp {
  return { mtimeMs, size };
}

function cannedManagedSummary(name = 'fake', projectId = 'prj_fake'): ManagedProjectSummary {
  return {
    dir: '/tmp/projects/fake',
    projectId,
    name,
    status: 'ok',
    scriptCount: 0,
    modifiedAtMs: 0,
    createdAtMs: 0,
    lastOpenedAtMs: 0,
    scripts: [],
  };
}

/** 记录型项目目录注册表：可逐方法注入成功 / 失败结果。 */
export class FakeProjectCatalog implements ProjectCatalog {
  readonly calls: Array<{ readonly method: string; readonly input: unknown }> = [];
  listProjectsResult: Result<readonly ManagedProjectSummary[]> = ok([]);
  registerProjectResult: Result<ManagedProjectSummary> = ok(cannedManagedSummary());
  renameProjectResult: Result<ManagedProjectSummary> = ok(cannedManagedSummary('renamed'));
  trashProjectResult: Result<TrashProjectPayload> = ok({ trashed: true });
  revealProjectResult: Result<null> = ok(null);
  listTrashedProjectsResult: Result<readonly TrashedProjectSummary[]> = ok([]);
  restoreTrashedProjectResult: Result<ManagedProjectSummary> = ok(cannedManagedSummary());

  private track(method: string, input: unknown): void {
    this.calls.push({ method, input });
  }

  async listProjects(input: { readonly traceId: string }): Promise<Result<readonly ManagedProjectSummary[]>> {
    this.track('listProjects', input);
    return this.listProjectsResult;
  }

  async registerProject(input: {
    readonly dir: string;
    readonly traceId: string;
  }): Promise<Result<ManagedProjectSummary>> {
    this.track('registerProject', input);
    return this.registerProjectResult;
  }

  async renameProject(input: {
    readonly dir: string;
    readonly name: string;
    readonly traceId: string;
  }): Promise<Result<ManagedProjectSummary>> {
    this.track('renameProject', input);
    return this.renameProjectResult;
  }

  async trashProject(input: {
    readonly dir: string;
    readonly traceId: string;
  }): Promise<Result<TrashProjectPayload>> {
    this.track('trashProject', input);
    return this.trashProjectResult;
  }

  async revealProject(input: { readonly dir: string; readonly traceId: string }): Promise<Result<null>> {
    this.track('revealProject', input);
    return this.revealProjectResult;
  }

  async listTrashedProjects(input: {
    readonly traceId: string;
  }): Promise<Result<readonly TrashedProjectSummary[]>> {
    this.track('listTrashedProjects', input);
    return this.listTrashedProjectsResult;
  }

  async restoreTrashedProject(input: {
    readonly trashedId: string;
    readonly traceId: string;
  }): Promise<Result<ManagedProjectSummary>> {
    this.track('restoreTrashedProject', input);
    return this.restoreTrashedProjectResult;
  }
}

/** 假粗稿文件选择端口：记录调用，可定制成功 / 取消 / 失败结果。 */
export class FakeDraftPicker implements DraftPicker {
  readonly calls: Array<{ readonly traceId: string }> = [];
  result: Result<DraftFilePayload | null> = ok(null);

  async pickDraft(input: { readonly traceId: string }): Promise<Result<DraftFilePayload | null>> {
    this.calls.push({ traceId: input.traceId });
    return this.result;
  }
}

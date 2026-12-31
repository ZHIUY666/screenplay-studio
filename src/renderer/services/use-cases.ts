import { createProject as createProjectUseCase } from '@application/use-cases/project/create-project';
import { openProject as openProjectUseCase } from '@application/use-cases/project/open-project';
import { listProjects as listProjectsUseCase } from '@application/use-cases/project/list-projects';
import { renameProject as renameProjectUseCase } from '@application/use-cases/project/rename-project';
import { trashProject as trashProjectUseCase } from '@application/use-cases/project/trash-project';
import { revealProject as revealProjectUseCase } from '@application/use-cases/project/reveal-project';
import { listTrashedProjects as listTrashedProjectsUseCase } from '@application/use-cases/project/list-trashed-projects';
import { restoreTrashedProject as restoreTrashedProjectUseCase } from '@application/use-cases/project/restore-trashed-project';
import { listTrashedScripts as listTrashedScriptsUseCase } from '@application/use-cases/script/list-trashed-scripts';
import { restoreTrashedScript as restoreTrashedScriptUseCase } from '@application/use-cases/script/restore-trashed-script';
import { listScripts as listScriptsUseCase } from '@application/use-cases/project/list-scripts';
import { createScript as createScriptUseCase } from '@application/use-cases/project/create-script';
import { deleteScript as deleteScriptUseCase } from '@application/use-cases/project/delete-script';
import { renameScript as renameScriptUseCase } from '@application/use-cases/project/rename-script';
import { pickDraft as pickDraftUseCase } from '@application/use-cases/project/pick-draft';
import { importDraft as importDraftUseCase } from '@application/use-cases/project/import-draft';
import type {
  ImportDraftElement,
  ImportDraftOutcome,
} from '@application/use-cases/project/import-draft';
import { loadScript as loadScriptUseCase } from '@application/use-cases/script/load-script';
import { saveScript as saveScriptUseCase } from '@application/use-cases/script/save-script';
import { recoverBackup as recoverBackupUseCase } from '@application/use-cases/script/recover-backup';
import { createScriptVersion as createScriptVersionUseCase } from '@application/use-cases/script/create-version';
import { deleteScriptVersion as deleteScriptVersionUseCase } from '@application/use-cases/script/delete-version';
import { exportPdf as exportPdfUseCase } from '@application/use-cases/export/export-pdf';
import { exportDiagnostics as exportDiagnosticsUseCase } from '@application/use-cases/export/export-diagnostics';
import { loadStoryboard as loadStoryboardUseCase } from '@application/use-cases/storyboard/load-storyboard';
import { saveStoryboard as saveStoryboardUseCase } from '@application/use-cases/storyboard/save-storyboard';
import {
  pickStoryboardImport as pickStoryboardImportUseCase,
  confirmStoryboardImport as confirmStoryboardImportUseCase,
} from '@application/use-cases/storyboard/import-storyboard';
import {
  pickStoryboardImage as pickStoryboardImageUseCase,
  readStoryboardAsset as readStoryboardAssetUseCase,
} from '@application/use-cases/storyboard/storyboard-assets';
import { exportStoryboard as exportStoryboardUseCase } from '@application/use-cases/storyboard/export-storyboard';
import {
  listStoryboardVersions as listStoryboardVersionsUseCase,
  readStoryboardVersion as readStoryboardVersionUseCase,
  createStoryboardVersion as createStoryboardVersionUseCase,
  deleteStoryboardVersion as deleteStoryboardVersionUseCase,
  restoreStoryboardVersion as restoreStoryboardVersionUseCase,
} from '@application/use-cases/storyboard/storyboard-versions';
import type { CreateScriptOutcome } from '@application/use-cases/project/create-script';
import type { RenameScriptOutcome } from '@application/use-cases/project/rename-script';
import type { LoadScriptOutcome } from '@application/use-cases/script/load-script';
import type { RecoverBackupOutcome } from '@application/use-cases/script/recover-backup';
import type { LoadStoryboardOutcome } from '@application/use-cases/storyboard/load-storyboard';
import type {
  Clock,
  DiagnosticsExporter,
  DraftPicker,
  IdGenerator,
  Logger,
  PdfExporter,
  ProjectCatalog,
  ProjectRepository,
  StoryboardRepository,
} from '@application/ports';
import type { Screenplay } from '@core/model/screenplay';
import type { Storyboard } from '@core/storyboard/types';
import type {
  BackupInfo,
  DiagnosticsExportPayload,
  DraftFilePayload,
  FileStamp,
  ManagedProjectSummary,
  OpenedProject,
  PdfExportPayload,
  Result,
  SaveScriptPayload,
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

/**
 * 壳层可用例集合：每个调用自行生成 traceId（贯穿用例 / IPC / 日志 / 错误提示），
 * 依赖由组合根注入。用例桩未落地前，测试以假 services 替换本集合。
 */
export interface UseCases {
  createProject(input: { parentDir: string; name: string }): Promise<Result<OpenedProject>>;
  openProject(input: { dir: string }): Promise<Result<OpenedProject>>;
  listProjects(): Promise<Result<readonly ManagedProjectSummary[]>>;
  renameProject(input: { dir: string; name: string }): Promise<Result<ManagedProjectSummary>>;
  trashProject(input: { dir: string }): Promise<Result<TrashProjectPayload>>;
  revealProject(input: { dir: string }): Promise<Result<null>>;
  listTrashedProjects(): Promise<Result<readonly TrashedProjectSummary[]>>;
  restoreTrashedProject(input: { trashedId: string }): Promise<Result<ManagedProjectSummary>>;
  listScripts(dir: string): Promise<Result<readonly ScriptSummary[]>>;
  listTrashedScripts(dir: string): Promise<Result<readonly TrashedScriptSummary[]>>;
  restoreTrashedScript(input: { dir: string; trashName: string }): Promise<Result<ScriptSummary>>;
  createScript(input: {
    dir: string;
    title: string;
    fileName: string;
  }): Promise<Result<CreateScriptOutcome>>;
  deleteScript(input: { dir: string; fileName: string }): Promise<Result<null>>;
  renameScript(input: {
    dir: string;
    fileName: string;
    newFileName: string;
    newTitle: string;
    expectedStamp: FileStamp;
  }): Promise<Result<RenameScriptOutcome>>;
  loadScript(input: {
    dir: string;
    fileName: string;
    projectId?: string;
  }): Promise<Result<LoadScriptOutcome>>;
  saveScript(input: {
    dir: string;
    fileName: string;
    scriptId: string;
    screenplay: Screenplay;
    expectedStamp: FileStamp;
    allowOverwrite?: boolean;
    projectId?: string;
  }): Promise<Result<SaveScriptPayload>>;
  recoverBackup(input: {
    dir: string;
    scriptId: string;
    backupFileName: string;
  }): Promise<Result<RecoverBackupOutcome>>;
  createScriptVersion(input: {
    dir: string;
    scriptId: string;
    fileName: string;
    label?: string | null;
  }): Promise<Result<BackupInfo>>;
  deleteScriptVersion(input: {
    dir: string;
    scriptId: string;
    versionFileName: string;
  }): Promise<Result<null>>;
  pickDraft(): Promise<Result<DraftFilePayload | null>>;
  importDraft(input: {
    dir: string;
    title: string;
    elements: readonly ImportDraftElement[];
  }): Promise<Result<ImportDraftOutcome>>;
  exportPdf(input: { html: string; suggestedFileName: string }): Promise<Result<PdfExportPayload>>;
  exportDiagnostics(): Promise<Result<DiagnosticsExportPayload>>;
  loadStoryboard(input: {
    dir: string;
    scriptId: string;
    scriptTitle: string;
  }): Promise<Result<LoadStoryboardOutcome>>;
  saveStoryboard(input: {
    dir: string;
    scriptId: string;
    storyboard: Storyboard;
    expectedStamp: FileStamp | null;
    allowOverwrite?: boolean;
    createBackup?: boolean;
    assets?: readonly StoryboardSaveAsset[];
  }): Promise<Result<StoryboardSavePayload>>;
  pickStoryboardImport(): Promise<Result<StoryboardImportPayload | null>>;
  confirmStoryboardImport(input: {
    dir: string;
    scriptId: string;
    storyboard: Storyboard;
    expectedStamp: FileStamp | null;
    mode: 'append' | 'replace';
    assets?: readonly StoryboardSaveAsset[];
  }): Promise<Result<StoryboardSavePayload>>;
  pickStoryboardImage(input: {
    dir: string;
    scriptId: string;
    shotId: string;
  }): Promise<Result<StoryboardImagePayload | null>>;
  readStoryboardAsset(input: {
    dir: string;
    scriptId: string;
    assetFileName: string;
  }): Promise<Result<StoryboardAssetPayload>>;
  exportStoryboard(input: {
    fileName: string;
    format: StoryboardExportFormat;
    text: string;
  }): Promise<Result<StoryboardExportPayload>>;
  listStoryboardVersions(input: {
    dir: string;
    scriptId: string;
  }): Promise<Result<readonly BackupInfo[]>>;
  readStoryboardVersion(input: {
    dir: string;
    scriptId: string;
    versionFileName: string;
  }): Promise<Result<StoryboardFilePayload>>;
  createStoryboardVersion(input: {
    dir: string;
    scriptId: string;
    label?: string | null;
  }): Promise<Result<BackupInfo>>;
  deleteStoryboardVersion(input: {
    dir: string;
    scriptId: string;
    versionFileName: string;
  }): Promise<Result<null>>;
  restoreStoryboardVersion(input: {
    dir: string;
    scriptId: string;
    versionFileName: string;
  }): Promise<Result<StoryboardFilePayload>>;
}

export interface UseCaseDeps {
  readonly projects: ProjectRepository;
  readonly storyboards: StoryboardRepository;
  readonly draftPicker: DraftPicker;
  readonly logger: Logger;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  readonly pdfExporter: PdfExporter;
  readonly diagnosticsExporter: DiagnosticsExporter;
  readonly catalog?: ProjectCatalog;
}

/** 绑定应用层用例到渲染进程依赖；traceId 由这里统一生成。 */
export function bindUseCases(deps: UseCaseDeps): UseCases {
  const {
    projects,
    storyboards,
    draftPicker,
    logger,
    ids,
    clock,
    pdfExporter,
    diagnosticsExporter,
    catalog,
  } = deps;
  const projectDeps = { projects, logger, ...(catalog !== undefined ? { catalog } : {}) };
  return {
    async createProject({ parentDir, name }) {
      const traceId = ids.nextTraceId();
      return createProjectUseCase({ parentDir, name, traceId }, projectDeps);
    },
    async openProject({ dir }) {
      const traceId = ids.nextTraceId();
      return openProjectUseCase({ dir, traceId }, projectDeps);
    },
    async listProjects() {
      const traceId = ids.nextTraceId();
      return listProjectsUseCase({ traceId }, projectDeps);
    },
    async renameProject({ dir, name }) {
      const traceId = ids.nextTraceId();
      return renameProjectUseCase({ dir, name, traceId }, projectDeps);
    },
    async trashProject({ dir }) {
      const traceId = ids.nextTraceId();
      return trashProjectUseCase({ dir, traceId }, projectDeps);
    },
    async revealProject({ dir }) {
      const traceId = ids.nextTraceId();
      return revealProjectUseCase({ dir, traceId }, projectDeps);
    },
    async listTrashedProjects() {
      const traceId = ids.nextTraceId();
      return listTrashedProjectsUseCase({ traceId }, projectDeps);
    },
    async restoreTrashedProject({ trashedId }) {
      const traceId = ids.nextTraceId();
      return restoreTrashedProjectUseCase({ trashedId, traceId }, projectDeps);
    },
    async listScripts(dir) {
      const traceId = ids.nextTraceId();
      return listScriptsUseCase({ dir, traceId }, { projects, logger });
    },
    async listTrashedScripts(dir) {
      const traceId = ids.nextTraceId();
      return listTrashedScriptsUseCase({ dir, traceId }, { projects, logger });
    },
    async restoreTrashedScript({ dir, trashName }) {
      const traceId = ids.nextTraceId();
      return restoreTrashedScriptUseCase({ dir, trashName, traceId }, { projects, logger });
    },
    async createScript({ dir, title, fileName }) {
      const traceId = ids.nextTraceId();
      return createScriptUseCase(
        { dir, title, fileName, traceId },
        { projects, logger, ids, clock },
      );
    },
    async deleteScript({ dir, fileName }) {
      const traceId = ids.nextTraceId();
      return deleteScriptUseCase({ dir, fileName, traceId }, { projects, logger });
    },
    async renameScript({ dir, fileName, newFileName, newTitle, expectedStamp }) {
      const traceId = ids.nextTraceId();
      return renameScriptUseCase(
        { dir, fileName, newFileName, newTitle, expectedStamp, traceId },
        { projects, logger, ids, clock },
      );
    },
    async loadScript({ dir, fileName, projectId }) {
      const traceId = ids.nextTraceId();
      return loadScriptUseCase(
        { dir, fileName, ...(projectId !== undefined ? { projectId } : {}), traceId },
        { projects, logger, ids, clock },
      );
    },
    async saveScript({
      dir,
      fileName,
      scriptId,
      screenplay,
      expectedStamp,
      allowOverwrite,
      projectId,
    }) {
      const traceId = ids.nextTraceId();
      return saveScriptUseCase(
        {
          dir,
          fileName,
          scriptId,
          screenplay,
          expectedStamp,
          ...(allowOverwrite !== undefined ? { allowOverwrite } : {}),
          ...(projectId !== undefined ? { projectId } : {}),
          traceId,
        },
        { projects, logger, ids, clock },
      );
    },
    async recoverBackup({ dir, scriptId, backupFileName }) {
      const traceId = ids.nextTraceId();
      return recoverBackupUseCase(
        { dir, scriptId, backupFileName, traceId },
        { projects, logger, ids, clock },
      );
    },
    async createScriptVersion({ dir, scriptId, fileName, label }) {
      const traceId = ids.nextTraceId();
      return createScriptVersionUseCase(
        { dir, scriptId, fileName, label: label ?? null, traceId },
        { projects, logger, ids, clock },
      );
    },
    async deleteScriptVersion({ dir, scriptId, versionFileName }) {
      const traceId = ids.nextTraceId();
      return deleteScriptVersionUseCase(
        { dir, scriptId, versionFileName, traceId },
        { projects, logger, ids, clock },
      );
    },
    async pickDraft() {
      const traceId = ids.nextTraceId();
      return pickDraftUseCase({ traceId }, { draftPicker, logger });
    },
    async importDraft({ dir, title, elements }) {
      const traceId = ids.nextTraceId();
      return importDraftUseCase(
        { dir, title, elements, traceId },
        { projects, logger, ids, clock },
      );
    },
    async exportPdf({ html, suggestedFileName }) {
      const traceId = ids.nextTraceId();
      return exportPdfUseCase({ html, suggestedFileName, traceId }, { pdfExporter, logger });
    },
    async exportDiagnostics() {
      const traceId = ids.nextTraceId();
      return exportDiagnosticsUseCase({ traceId }, { diagnosticsExporter, logger });
    },
    async loadStoryboard({ dir, scriptId, scriptTitle }) {
      const traceId = ids.nextTraceId();
      return loadStoryboardUseCase(
        { dir, scriptId, scriptTitle, traceId },
        { storyboards, logger, ids, clock },
      );
    },
    async saveStoryboard({
      dir,
      scriptId,
      storyboard,
      expectedStamp,
      allowOverwrite,
      createBackup,
      assets,
    }) {
      const traceId = ids.nextTraceId();
      return saveStoryboardUseCase(
        {
          dir,
          scriptId,
          storyboard,
          expectedStamp,
          ...(allowOverwrite !== undefined ? { allowOverwrite } : {}),
          ...(createBackup !== undefined ? { createBackup } : {}),
          ...(assets !== undefined ? { assets } : {}),
          traceId,
        },
        { storyboards, logger, ids, clock },
      );
    },
    async pickStoryboardImport() {
      const traceId = ids.nextTraceId();
      return pickStoryboardImportUseCase({ traceId }, { storyboards, logger, ids, clock });
    },
    async confirmStoryboardImport({ dir, scriptId, storyboard, expectedStamp, mode, assets }) {
      const traceId = ids.nextTraceId();
      return confirmStoryboardImportUseCase(
        {
          dir,
          scriptId,
          storyboard,
          expectedStamp,
          mode,
          ...(assets !== undefined ? { assets } : {}),
          traceId,
        },
        { storyboards, logger, ids, clock },
      );
    },
    async pickStoryboardImage({ dir, scriptId, shotId }) {
      const traceId = ids.nextTraceId();
      return pickStoryboardImageUseCase(
        { dir, scriptId, shotId, traceId },
        { storyboards, logger, ids, clock },
      );
    },
    async readStoryboardAsset({ dir, scriptId, assetFileName }) {
      const traceId = ids.nextTraceId();
      return readStoryboardAssetUseCase(
        { dir, scriptId, assetFileName, traceId },
        { storyboards, logger, ids, clock },
      );
    },
    async exportStoryboard({ fileName, format, text }) {
      const traceId = ids.nextTraceId();
      return exportStoryboardUseCase(
        { fileName, format, text, traceId },
        { storyboards, logger, ids, clock },
      );
    },
    async listStoryboardVersions({ dir, scriptId }) {
      const traceId = ids.nextTraceId();
      return listStoryboardVersionsUseCase(
        { dir, scriptId, traceId },
        { storyboards, logger, ids, clock },
      );
    },
    async readStoryboardVersion({ dir, scriptId, versionFileName }) {
      const traceId = ids.nextTraceId();
      return readStoryboardVersionUseCase(
        { dir, scriptId, versionFileName, traceId },
        { storyboards, logger, ids, clock },
      );
    },
    async createStoryboardVersion({ dir, scriptId, label }) {
      const traceId = ids.nextTraceId();
      return createStoryboardVersionUseCase(
        { dir, scriptId, label: label ?? null, traceId },
        { storyboards, logger, ids, clock },
      );
    },
    async deleteStoryboardVersion({ dir, scriptId, versionFileName }) {
      const traceId = ids.nextTraceId();
      return deleteStoryboardVersionUseCase(
        { dir, scriptId, versionFileName, traceId },
        { storyboards, logger, ids, clock },
      );
    },
    async restoreStoryboardVersion({ dir, scriptId, versionFileName }) {
      const traceId = ids.nextTraceId();
      return restoreStoryboardVersionUseCase(
        { dir, scriptId, versionFileName, traceId },
        { storyboards, logger, ids, clock },
      );
    },
  };
}

export type {
  ImportDraftElement,
  ImportDraftOutcome,
} from '@application/use-cases/project/import-draft';

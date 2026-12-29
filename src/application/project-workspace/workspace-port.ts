/**
 * 无头项目能力端口：只依赖领域类型与业务错误，不含 fs / Electron / Node 细节。
 * 主进程 `FileSystemProjectWorkspace` 实现该端口；工具目录与两类适配器（MCP / 内置 Agent）共用。
 */
import type { Screenplay } from '@core/model/screenplay';
import type { Storyboard } from '@core/storyboard';
import type { FileStamp } from '@shared/types';

/** project.json 元信息（仅读取，不做完整领域校验）。 */
export interface ProjectMeta {
  readonly id: string;
  readonly name: string;
  readonly preset: string;
  readonly schemaVersion: number;
}

/** 剧本索引条目（list_scripts 输出形态）。 */
export interface ScriptSummary {
  readonly fileName: string;
  readonly scriptId: string | null;
  readonly title: string;
  readonly wordCount: number;
  readonly sizeBytes: number;
  readonly modifiedAtMs: number;
  readonly parseOk: boolean;
  readonly sceneCount: number;
  readonly storyboardExists: boolean;
}

/** 剧本解析结果（read_script / 写工具内部使用）。 */
export interface ResolvedScript {
  readonly fileName: string;
  readonly scriptId: string;
  readonly title: string;
  readonly text: string;
  readonly screenplay: Screenplay;
}

/** 分镜文件读取结果。 */
export interface StoryboardFile {
  readonly exists: boolean;
  readonly stamp: FileStamp | null;
  readonly text: string;
  readonly storyboard: Storyboard | null;
}

/**
 * 绑定单个项目目录的无头项目能力端口。所有路径收敛在项目根内；
 * 写入使用 stamp 乐观锁与原子写，`createBackup` 时写前备份旧分镜。
 */
export interface ProjectWorkspace {
  readonly rootDir: string;
  readonly readOnly: boolean;
  loadProject(): Promise<ProjectMeta>;
  getProjectMeta(): ProjectMeta;
  listScripts(): Promise<ScriptSummary[]>;
  resolveScriptRef(ref: {
    readonly fileName?: unknown;
    readonly scriptId?: unknown;
  }): Promise<ResolvedScript>;
  storyboardExistsPublic(scriptId: string | null): Promise<boolean>;
  readScriptFile(fileName: string): Promise<{ readonly stamp: FileStamp }>;
  readStoryboard(scriptId: string): Promise<StoryboardFile>;
  saveStoryboard(
    scriptId: string,
    storyboard: Storyboard,
    expectedStamp: FileStamp | null,
    createBackup: boolean,
  ): Promise<{ readonly stamp: FileStamp }>;
  exportFile(
    sanitizedName: string,
    data: Buffer,
    overwrite: boolean,
  ): Promise<{ readonly relativePath: string; readonly bytes: number }>;
  assetsDir(scriptId: string): string | null;
}
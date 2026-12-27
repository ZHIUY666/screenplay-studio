import type { AppError, ErrorCode } from '@shared/errors';
import type {
  BackupInfo,
  FileStamp,
  OpenedProject,
  RenameScriptPayload,
  Result,
  SaveScriptPayload,
  ScriptFilePayload,
  ScriptSummary,
} from '@shared/types';

/**
 * 项目仓库端口：按领域意图设计，不暴露 readFile 等底层原语。
 * 生产实现：渲染进程 `IpcProjectRepository` → IPC → 主进程 `FsProjectRepository`；
 * 测试实现：内存仓库 / 临时目录仓库。
 *
 * 所有方法返回 Result；预期失败通过 error 表达，不抛异常。
 * 所有路径参数 `dir` 均为项目根目录的绝对路径。
 */

export interface ProjectRepoInput {
  readonly traceId: string;
}

export interface CreateProjectRepoInput extends ProjectRepoInput {
  readonly parentDir: string;
  readonly name: string;
}

export interface OpenProjectRepoInput extends ProjectRepoInput {
  readonly dir: string;
}

export interface ListScriptsRepoInput extends ProjectRepoInput {
  readonly dir: string;
}

export interface CreateScriptRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly fileName: string;
  readonly text: string;
}

export interface DeleteScriptRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly fileName: string;
}

export interface RenameScriptRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly fileName: string;
  /** 新文件名（含 `.screenplay`）。 */
  readonly newFileName: string;
  /** 已更新标题并序列化后的完整文本。 */
  readonly text: string;
  readonly expectedStamp: FileStamp;
}

export interface ReadScriptRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly fileName: string;
}

export interface SaveScriptRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly fileName: string;
  readonly scriptId: string;
  readonly text: string;
  readonly expectedStamp: FileStamp | null;
  /** 冲突时用户明确选择“用当前版本覆盖”（覆盖前仍强制写备份）。 */
  readonly allowOverwrite: boolean;
}

export interface ListBackupsRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly scriptId: string;
}

export interface ReadBackupRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly scriptId: string;
  readonly backupFileName: string;
}

export interface CreateVersionRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly scriptId: string;
  /** 剧本文件名（`scripts/<fileName>`，调用前必须已落盘）。 */
  readonly fileName: string;
  /** 已归一化的用户标签：null 或 1..60 字符。 */
  readonly label: string | null;
}

export interface DeleteVersionRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly scriptId: string;
  /** 仅手动版本 `v-*.screenplay`。 */
  readonly versionFileName: string;
}

export interface ProjectRepository {
  /** 在 parentDir 下创建名为 name 的项目文件夹（含 project.json、scripts/、exports/、.backup/、.trash/）。 */
  createProject(input: CreateProjectRepoInput): Promise<Result<OpenedProject>>;
  /** 打开已有项目：校验 project.json，扫描 scripts/*.screenplay。 */
  openProject(input: OpenProjectRepoInput): Promise<Result<OpenedProject>>;
  listScripts(input: ListScriptsRepoInput): Promise<Result<readonly ScriptSummary[]>>;
  /** 新建剧本文件；目标已存在时返回 FS_ALREADY_EXISTS，不覆盖。 */
  createScript(input: CreateScriptRepoInput): Promise<Result<ScriptSummary>>;
  /** 删除剧本：移入 `.trash/`（可恢复），不物理删除。 */
  deleteScript(input: DeleteScriptRepoInput): Promise<Result<null>>;
  /** 重命名：校验 expectedStamp，目标不存在时原子写入新文件并移除旧文件。 */
  renameScript(input: RenameScriptRepoInput): Promise<Result<RenameScriptPayload>>;
  readScript(input: ReadScriptRepoInput): Promise<Result<ScriptFilePayload>>;
  /**
   * 保存剧本：
   * - expectedStamp 与磁盘当前 mtime+size 不一致且 allowOverwrite=false → SAVE_CONFLICT；
   * - 覆盖已有文件前，必须把旧版本复制到 `.backup/<scriptId>/<timestamp>.screenplay`；
   * - 备份失败 → SAVE_BACKUP_FAILED，不覆盖原文件；
   * - 原子写：同目录临时文件 → fsync → rename；
   * - 返回新 stamp 与本次备份文件名（新建文件为 null）。
   */
  saveScript(input: SaveScriptRepoInput): Promise<Result<SaveScriptPayload>>;
  /** 列出某剧本的历史版本（自动备份 + 手动里程碑版本，统一时间线，按时间倒序）。 */
  listBackups(input: ListBackupsRepoInput): Promise<Result<readonly BackupInfo[]>>;
  /** 读取一份历史版本快照（自动备份与手动版本均可读）。 */
  readBackup(input: ReadBackupRepoInput): Promise<Result<ScriptFilePayload>>;
  /** 把当前已落盘的剧本复制为手动里程碑版本，写入快照与 `.meta.json` sidecar。 */
  createVersion(input: CreateVersionRepoInput): Promise<Result<BackupInfo>>;
  /** 删除一份手动里程碑版本及其 sidecar；自动备份名拒绝删除。 */
  deleteVersion(input: DeleteVersionRepoInput): Promise<Result<null>>;
}

/** 端口错误辅助：实现方用 createAppError 统一构造 AppError。 */
export type RepoErrorFactory = (code: ErrorCode, message: string) => AppError;

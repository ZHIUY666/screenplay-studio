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
  TrashedScriptSummary,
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

export interface ListTrashedScriptsRepoInput extends ProjectRepoInput {
  readonly dir: string;
}

export interface RestoreTrashedScriptRepoInput extends ProjectRepoInput {
  readonly dir: string;
  readonly trashName: string;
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
  /** 冲突时用户明确选择“用当前版本覆盖”（仍先写唯一自动快照，再写主文件）。 */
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
  /** 手动版本 `v-*.screenplay` 或唯一自动快照 `autosave.screenplay`（含兼容读取的历史自动文件名）。 */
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
  /** 列出项目 `.trash/` 中可恢复的剧本条目（非法/越界/非 `.screenplay` 条目忽略）。 */
  listTrashedScripts(input: ListTrashedScriptsRepoInput): Promise<Result<readonly TrashedScriptSummary[]>>;
  /** 从回收站恢复剧本到 `scripts/`；同名冲突自动生成不冲突文件名，不覆盖。 */
  restoreTrashedScript(input: RestoreTrashedScriptRepoInput): Promise<Result<ScriptSummary>>;
  /** 重命名：校验 expectedStamp，目标不存在时原子写入新文件并移除旧文件。 */
  renameScript(input: RenameScriptRepoInput): Promise<Result<RenameScriptPayload>>;
  readScript(input: ReadScriptRepoInput): Promise<Result<ScriptFilePayload>>;
  /**
   * 保存剧本：
   * - expectedStamp 与磁盘当前 mtime+size 不一致且 allowOverwrite=false → SAVE_CONFLICT；
   * - 新旧字节完全相同 → 幂等 no-op：不写主文件、不更新自动快照、不改 stamp / mtime，返回 `backupFileName: null`；
   * - 先把当前修改后的新文本原子写入唯一自动快照 `.backup/<scriptId>/autosave.screenplay`；
   *   自动快照失败 → SAVE_BACKUP_FAILED，不覆盖原文件；
   * - 再原子写主文件，并清理历史多份自动快照（只保留唯一 `autosave.screenplay`，手动版本与 sidecar 不触碰）；
   * - 返回新 stamp 与 `backupFileName`（正常保存为 `autosave.screenplay`，幂等 no-op 为 null）。
   */
  saveScript(input: SaveScriptRepoInput): Promise<Result<SaveScriptPayload>>;
  /** 列出某剧本的历史版本（唯一自动快照 + 手动里程碑版本，统一时间线，按时间倒序）；读取前迁移清理多余自动快照。 */
  listBackups(input: ListBackupsRepoInput): Promise<Result<readonly BackupInfo[]>>;
  /** 读取一份历史版本快照（自动快照与手动版本均可读）。 */
  readBackup(input: ReadBackupRepoInput): Promise<Result<ScriptFilePayload>>;
  /** 把当前已落盘的剧本复制为手动里程碑版本，写入快照与 `.meta.json` sidecar。 */
  createVersion(input: CreateVersionRepoInput): Promise<Result<BackupInfo>>;
  /** 删除一份版本：手动版本一并删 sidecar，自动快照只删快照本身；非法名拒绝，目标不存在 → FS_NOT_FOUND。 */
  deleteVersion(input: DeleteVersionRepoInput): Promise<Result<null>>;
}

/** 端口错误辅助：实现方用 createAppError 统一构造 AppError。 */
export type RepoErrorFactory = (code: ErrorCode, message: string) => AppError;

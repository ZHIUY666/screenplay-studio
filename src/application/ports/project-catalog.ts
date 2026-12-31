import type { Result } from '@shared/types';
import type {
  ManagedProjectSummary,
  TrashProjectPayload,
  TrashedProjectSummary,
} from '@shared/types';

/**
 * 项目目录注册表端口：列出、注册、重命名、移入回收站、在文件管理器中显示项目。
 * 生产实现：主进程 `FsProjectCatalog`（注册表 + 目录扫描）；测试实现：内存替身。
 * 所有路径参数 `dir` 均为项目根目录的绝对路径；返回 `Result`，预期失败不抛异常。
 */
export interface ProjectCatalog {
  /** 列出注册表中的全部项目，逐项检查可用性并按打开时间 / 修改时间 / 名称排序。 */
  listProjects(input: { readonly traceId: string }): Promise<Result<readonly ManagedProjectSummary[]>>;
  /** 注册（或刷新已注册）项目；保留原 `createdAtMs`，刷新名称与最近打开时间。 */
  registerProject(input: { readonly dir: string; readonly traceId: string }): Promise<Result<ManagedProjectSummary>>;
  /** 重命名项目：更新 project.json 与注册表，不修改文件夹名。 */
  renameProject(input: {
    readonly dir: string;
    readonly name: string;
    readonly traceId: string;
  }): Promise<Result<ManagedProjectSummary>>;
  /** 非破坏性删除：移入父目录 `.trash/`，再移除注册记录。 */
  trashProject(input: { readonly dir: string; readonly traceId: string }): Promise<Result<TrashProjectPayload>>;
  /** 列出项目回收站条目（索引 + 已注册父目录 `.trash` 历史扫描派生）。 */
  listTrashedProjects(input: {
    readonly traceId: string;
  }): Promise<Result<readonly TrashedProjectSummary[]>>;
  /** 从回收站恢复项目：移回父目录（冲突自动改名）、重新注册并移除索引条目。 */
  restoreTrashedProject(input: {
    readonly trashedId: string;
    readonly traceId: string;
  }): Promise<Result<ManagedProjectSummary>>;
  /** 在系统文件管理器中打开项目所在目录。 */
  revealProject(input: { readonly dir: string; readonly traceId: string }): Promise<Result<null>>;
}

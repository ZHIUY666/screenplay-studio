import type {
  BackupInfo,
  FileStamp,
  Result,
  StoryboardAssetPayload,
  StoryboardExportFormat,
  StoryboardExportPayload,
  StoryboardFilePayload,
  StoryboardImagePayload,
  StoryboardImportPayload,
  StoryboardSaveAsset,
  StoryboardSavePayload,
} from '@shared/types';

/**
 * 分镜仓库端口：按领域意图设计，不暴露 readFile 等底层原语。
 * 生产实现：渲染进程 `IpcStoryboardRepository` → IPC → 主进程 `FsStoryboardRepository`；
 * 测试实现：内存仓库 / 临时目录仓库。
 *
 * 所有方法返回 Result；预期失败通过 error 表达，不抛异常。
 * 所有路径参数 `dir` 均为项目根目录的绝对路径；日志与回传值不携带绝对路径。
 */
export interface StoryboardRepository {
  /** 读取分镜文件；文件不存在 → `ok(null)`，读取失败 → 仓库错误。 */
  readStoryboard(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardFilePayload | null>>;

  /**
   * 保存分镜：先写镜头资产，再按冲突 / 备份规则原子写 `.storyboard`；
   * 新旧字节完全相同 → 幂等 no-op；`expectedStamp` 不符且 `allowOverwrite=false` → SAVE_CONFLICT；
   * `createBackup=true` 且现有文件内容不同 → 先自动备份，备份失败不覆盖原文件。
   */
  saveStoryboard(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly text: string;
    readonly expectedStamp: FileStamp | null;
    readonly allowOverwrite: boolean;
    readonly createBackup: boolean;
    readonly assets: readonly StoryboardSaveAsset[];
    readonly traceId: string;
  }): Promise<Result<StoryboardSavePayload>>;

  /** 读取某镜头图片资产（base64 + MIME）；资产缺失 → FS_NOT_FOUND。 */
  readAsset(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly assetFileName: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardAssetPayload>>;

  /**
   * 选择并读取外部导入文件（`.storyboard` / `.csv` / `.xlsx`）及同目录图片；用户取消 → `ok(null)`。
   * `.xlsx` 经核心解析器转换为 CSV 文本返回（`format:'xlsx'`），同目录图片收集规则与其它格式一致。
   */
  pickImport(input: { readonly traceId: string }): Promise<Result<StoryboardImportPayload | null>>;

  /** 为某镜头选择并复制图片资产；用户取消 → `ok(null)`。 */
  pickImage(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly shotId: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardImagePayload | null>>;

  /** 导出分镜（原生 `.storyboard` / `.csv` / `.xlsx`）；用户取消 → `ok({ filePath: null })`。xlsx 入参 `text` 为 base64 编码的二进制内容。 */
  exportStoryboard(input: {
    readonly fileName: string;
    readonly format: StoryboardExportFormat;
    readonly text: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardExportPayload>>;

  /**
   * 列出分镜历史版本：`.backup/<scriptId>/storyboards/` 下的唯一自动快照 `autosave.storyboard`、
   * 历史安全备份 `storyboard-v-*.storyboard`（均为 auto）与手动版本 `sb-v-*.storyboard`（manual，
   * 标签取 sidecar，缺失回退 null），按 savedAtMs 倒序；目录不存在 → 空列表。
   */
  listVersions(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly traceId: string;
  }): Promise<Result<readonly BackupInfo[]>>;

  /** 读取指定分镜版本文本与版本戳；版本文件缺失 → FS_NOT_FOUND，非法文件名 → SYSTEM_INVALID_INPUT。 */
  readVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardFilePayload>>;

  /** 把当前已落盘的分镜文件复制为手动版本（快照 + `.meta.json` sidecar）；当前文件不存在 → FS_NOT_FOUND。 */
  createVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly label: string | null;
    readonly traceId: string;
  }): Promise<Result<BackupInfo>>;

  /** 删除指定版本；手动版本连带清理 sidecar。 */
  deleteVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }): Promise<Result<null>>;

  /**
   * 切换到此版本：校验版本内容可解析后，覆盖 `.storyboard` 正文件并同步刷新自动快照，返回新文本与版本戳。
   * 版本缺失 / 内容损坏 → 对应错误且不改动当前文件。
   */
  restoreVersion(input: {
    readonly dir: string;
    readonly scriptId: string;
    readonly versionFileName: string;
    readonly traceId: string;
  }): Promise<Result<StoryboardFilePayload>>;
}

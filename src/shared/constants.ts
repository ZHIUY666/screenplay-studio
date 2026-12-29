/**
 * 跨进程共享的纯常量。这里不定义业务规则，只定义磁盘布局与默认值。
 */

export const APP_NAME = '纸游的工作站';
/** 内部应用 ID 与用户数据目录名（保持兼容，不随展示名称变化）。 */
export const APP_ID = 'screenplay-studio';

/** 剧本文件扩展名（唯一真相源）。 */
export const SCREENPLAY_FILE_EXTENSION = '.screenplay';
/** 项目元数据文件名。 */
export const PROJECT_FILE_NAME = 'project.json';
export const SCRIPTS_DIR_NAME = 'scripts';
export const EXPORTS_DIR_NAME = 'exports';
export const BACKUP_DIR_NAME = '.backup';
export const TRASH_DIR_NAME = '.trash';

/** 自动保存默认延迟（毫秒）；可在 project.json 中配置。 */
export const DEFAULT_AUTOSAVE_MS = 1200;
/**
 * 唯一自动版本的快照文件名：`.backup/<scriptId>/autosave.screenplay`。
 * 每次真实保存时原子写入当前修改后的最新文本，覆盖旧单份快照；系统只为每个剧本保留这一份自动版本。
 * 手动里程碑版本（`v-<timestamp>.screenplay`）及其 `.meta.json` sidecar 独立长期保留，永不被自动快照清理。
 */
export const AUTO_VERSION_FILE_NAME = 'autosave.screenplay';
/** 手动版本（里程碑）文件名前缀：`v-<timestamp>.screenplay`。 */
export const MANUAL_VERSION_PREFIX = 'v-';
/** 手动版本 sidecar 元数据文件名后缀：`<versionFileName>.meta.json`。 */
export const MANUAL_VERSION_META_SUFFIX = '.meta.json';
/** 手动版本用户标签最大长度（字符数）。 */
export const MAX_VERSION_LABEL_LENGTH = 60;
/** 诊断页展示的最近错误条数。 */
export const DIAGNOSTIC_RECENT_ERROR_COUNT = 20;
/** 面向用户展示的短 traceId 长度（取后 N 位）。 */
export const SHORT_TRACE_ID_LENGTH = 6;

/** 日志文件按天或按大小轮转：单文件上限 5 MB，保留 7 天。 */
export const LOG_MAX_BYTES = 5 * 1024 * 1024;
export const LOG_RETENTION_DAYS = 7;

/** 单次 IPC 批量上报日志的最大条数。 */
export const LOG_BATCH_MAX = 100;

/** 分镜原生文件目录名（项目目录内）。 */
export const STORYBOARDS_DIR_NAME = 'storyboards';
/** 分镜图片资产目录名（位于 `storyboards/` 下）。 */
export const STORYBOARD_ASSETS_DIR_NAME = 'assets';
/** 分镜备份在 `.backup/<scriptId>/` 下的子目录名。 */
export const STORYBOARD_BACKUP_SUBDIR = 'storyboards';
/** 分镜备份文件名前缀：`storyboard-v-<timestamp>.storyboard`（历史安全备份，只读保留）。 */
export const STORYBOARD_BACKUP_PREFIX = 'storyboard-v-';
/** 分镜唯一自动版本快照文件名：`.backup/<scriptId>/storyboards/autosave.storyboard`。 */
export const STORYBOARD_AUTO_VERSION_FILE_NAME = 'autosave.storyboard';
/** 分镜手动版本文件名前缀：`sb-v-<timestamp>.storyboard`（sidecar 为 `<fileName>.meta.json`）。 */
export const STORYBOARD_MANUAL_VERSION_PREFIX = 'sb-v-';

/**
 * 跨进程共享的纯常量。这里不定义业务规则，只定义磁盘布局与默认值。
 */

export const APP_NAME = '剧本管理';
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
/** 每个剧本最多保留的备份份数。 */
export const BACKUP_RETENTION_COUNT = 20;
/** 备份最长保留天数。 */
export const BACKUP_RETENTION_DAYS = 7;
/** 诊断页展示的最近错误条数。 */
export const DIAGNOSTIC_RECENT_ERROR_COUNT = 20;
/** 面向用户展示的短 traceId 长度（取后 N 位）。 */
export const SHORT_TRACE_ID_LENGTH = 6;

/** 日志文件按天或按大小轮转：单文件上限 5 MB，保留 7 天。 */
export const LOG_MAX_BYTES = 5 * 1024 * 1024;
export const LOG_RETENTION_DAYS = 7;

/** 单次 IPC 批量上报日志的最大条数。 */
export const LOG_BATCH_MAX = 100;
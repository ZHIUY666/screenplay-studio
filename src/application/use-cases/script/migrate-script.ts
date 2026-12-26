import { migrateScreenplayToCurrent } from '@core/screenplay-format/migrations';
import type { ParseOptions } from '@core/screenplay-format/parser';
import type { MigrateResult } from '@core/screenplay-format/migrations';

/**
 * 用例侧薄封装：把迁移链入口暴露给上层编排，不夹带 IO / 日志。
 * 将来新增格式版本时，迁移步骤仍登记在 core 的 migrations 链中。
 */
export function migrateScriptText(text: string, options?: ParseOptions): MigrateResult {
  return migrateScreenplayToCurrent(text, options);
}

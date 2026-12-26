import { FORMAT_VERSION } from '../grammar';
import { errorDiagnostic } from '../diagnostics';
import type { Diagnostic } from '../diagnostics';
import { parseScreenplay } from '../parser';
import type { ParseOptions } from '../parser';
import { normalizeScreenplayText } from '../text';
import type { Screenplay } from '../../model/screenplay';

export interface MigrationOutcome {
  readonly screenplay: Screenplay;
  readonly warnings: readonly Diagnostic[];
  /** 迁移前的格式主版本；未发生迁移时为 null。 */
  readonly migratedFrom: number | null;
}

export type MigrateResult =
  | ({ readonly ok: true } & MigrationOutcome)
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

type ProbeResult = number | 'unsupported' | null;

/** 只读头部版本声明；版本缺失或语法异常时返回 null，交给解析器报错。 */
function probeVersion(text: string): ProbeResult {
  const lines = normalizeScreenplayText(text).split('\n');
  for (const line of lines) {
    if (line.trim() === '') continue;
    if (!line.startsWith('%')) return null;
    const match = /^%screenplay\s+(\S+)\s*$/.exec(line);
    if (!match) return null;
    const raw = match[1] ?? '';
    if (!/^\d+$/.test(raw)) return null;
    const version = Number(raw);
    return version > FORMAT_VERSION ? 'unsupported' : version;
  }
  return null;
}

/**
 * 纯函数迁移链入口：读取 `%screenplay N` 版本并逐级升级到当前版本后解析。
 * 当前仅存在版本 1，因此等价于 `parseScreenplay` 且 `migratedFrom === null`；
 * 高版本返回 `FORMAT_UNSUPPORTED_VERSION` 诊断，绝不猜测或丢弃字段。
 * 以后新增版本时在此登记 `N -> N+1` 的纯函数迁移步骤（按版本逐级调用后再解析）。
 */
export function migrateScreenplayToCurrent(text: string, options?: ParseOptions): MigrateResult {
  const probe = probeVersion(text);
  if (probe === 'unsupported') {
    return {
      ok: false,
      diagnostics: [errorDiagnostic('FORMAT_UNSUPPORTED_VERSION', '格式版本高于当前应用支持版本', 1, 1)],
    };
  }

  const parsed = parseScreenplay(text, options);
  if (parsed.ok) {
    return {
      ok: true,
      screenplay: parsed.screenplay,
      warnings: parsed.warnings,
      migratedFrom: null,
    };
  }
  return { ok: false, diagnostics: parsed.diagnostics };
}

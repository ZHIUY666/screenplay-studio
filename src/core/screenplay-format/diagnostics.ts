/**
 * 解析诊断模型：解析器不向 UI 抛异常，所有错误与警告都作为 Diagnostic[] 返回。
 * `line` / `column` 从 1 开始计数；`column` 指向出错字符（制表符按 1 列计）。
 */
import type { Screenplay } from '../model/screenplay';

export type DiagnosticSeverity = 'error' | 'warning';

export interface Diagnostic {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
  readonly line: number;
  readonly column: number;
}

export type ParseResult =
  | {
      readonly ok: true;
      readonly screenplay: Screenplay;
      readonly warnings: readonly Diagnostic[];
    }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/** 错误诊断辅助构造器（行列为 1 起始）。 */
export function errorDiagnostic(code: string, message: string, line: number, column: number): Diagnostic {
  return { severity: 'error', code, message, line, column };
}

/** 警告诊断辅助构造器（行列为 1 起始）。 */
export function warningDiagnostic(code: string, message: string, line: number, column: number): Diagnostic {
  return { severity: 'warning', code, message, line, column };
}
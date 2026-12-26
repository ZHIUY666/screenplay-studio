import type { DiagnosticsExportPayload, Result } from '@shared/types';

/**
 * 诊断包导出端口（对设计端口清单的最小扩展，见 docs/architecture/overview.md）：
 * 主进程收集脱敏日志 + 环境信息打包为 zip；禁止包含剧本正文、标题、作者、绝对路径
 * （日志本身不含；打包时会再做一次路径脱敏）。
 */
export interface DiagnosticsExporter {
  exportDiagnostics(input: { readonly traceId: string }): Promise<Result<DiagnosticsExportPayload>>;
}
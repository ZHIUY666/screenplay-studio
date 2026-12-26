import type { DiagnosticsExporter, PdfExporter } from '@application/ports';
import type { ScreenplayBridge } from '@shared/bridge';
import { unwrapIpcResponse } from './ipc-result';

/** PDF 导出适配器：打印 HTML 与建议文件名交给主进程，取消（null 路径）不是错误。 */
export class IpcPdfExporter implements PdfExporter {
  constructor(private readonly bridge: ScreenplayBridge | null) {}

  exportPdf(input: {
    readonly html: string;
    readonly suggestedFileName: string;
    readonly traceId: string;
  }) {
    const resp = this.bridge ? this.bridge.export.pdf(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }
}

/** 诊断包导出适配器：脱敏日志与环境信息由主进程打包，路径不外泄到 UI 之外。 */
export class IpcDiagnosticsExporter implements DiagnosticsExporter {
  constructor(private readonly bridge: ScreenplayBridge | null) {}

  exportDiagnostics(input: { readonly traceId: string }) {
    const resp = this.bridge ? this.bridge.export.diagnostics(input) : Promise.resolve(null);
    return resp.then((r) => unwrapIpcResponse(r, input.traceId));
  }
}

import { Dialog } from '@renderer/ui/dialog';
import { Button } from '@renderer/ui/button';
import { usePlugins } from './plugin-context';
import { PluginReportView } from './report-view';

/** 插件报告结果对话框：白名单节点安全渲染，加载 / 错误状态在对话框内展示。 */
export function PluginReportDialog() {
  const { report, setReport, runningReport, error } = usePlugins();

  if (report === null && !runningReport && error === null) return null;

  return (
    <Dialog
      testId="plugin-report-dialog"
      title={report?.reportTitle ?? '插件报告'}
      onClose={() => setReport(null)}
      size="wide"
      footer={
        <Button testId="plugin-report-close-button" onClick={() => setReport(null)}>
          关闭
        </Button>
      }
    >
      {runningReport ? (
        <div className="plugin-report-loading" data-testid="plugin-report-loading">
          正在生成报告…
        </div>
      ) : error !== null && report === null ? (
        <div className="plugin-error-banner" data-testid="plugin-error-banner" role="alert">
          <span className="plugin-error-code">{error.code}</span>
          <span>{error.message}</span>
        </div>
      ) : report !== null ? (
        <>
          <div className="plugin-report-meta" data-testid="plugin-report-meta">
            <span data-testid="plugin-report-title">{report.reportTitle}</span>
            <span>
              {report.pluginName} · v{report.pluginVersion}
            </span>
            <span>生成于 {report.generatedAt}</span>
          </div>
          <PluginReportView report={report} />
        </>
      ) : null}
    </Dialog>
  );
}

import type { AppInfo, AppSettings } from '@shared/types';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';

export type DiagnosticsSettingKey = 'remoteErrorReportingEnabled' | 'debugLoggingEnabled';

export interface DiagnosticsDialogProps {
  readonly appInfo: AppInfo | null;
  readonly settings: AppSettings;
  readonly onToggleSetting: (key: DiagnosticsSettingKey, value: boolean) => void;
  readonly onExport: () => void;
  readonly onClose: () => void;
  readonly exporting?: boolean;
}

/** 诊断信息对话框：环境信息、最近错误码、上报/调试日志开关、导出诊断包。 */
export function DiagnosticsDialog({
  appInfo,
  settings,
  onToggleSetting,
  onExport,
  onClose,
  exporting,
}: DiagnosticsDialogProps) {
  const recentErrors = appInfo?.recentErrors ?? [];
  return (
    <Dialog
      testId="diagnostics-dialog"
      title="诊断信息"
      onClose={onClose}
      footer={
        <>
          <Button testId="export-diagnostics-button" disabled={exporting} onClick={onExport}>
            导出诊断包
          </Button>
        </>
      }
    >
      <dl className="diagnostics-meta">
        <div>
          <dt>应用版本</dt>
          <dd>{appInfo?.appVersion ?? '—'}</dd>
        </div>
        <div>
          <dt>平台</dt>
          <dd>
            {appInfo?.platform ?? '—'} {appInfo?.osVersion ?? ''}
          </dd>
        </div>
        <div>
          <dt>日志目录</dt>
          <dd>{appInfo?.logsDir ?? '—'}</dd>
        </div>
        <div>
          <dt>用户数据目录</dt>
          <dd>{appInfo?.userDataDir ?? '—'}</dd>
        </div>
      </dl>

      <fieldset className="diagnostics-settings">
        <label className="form-row">
          <input
            type="checkbox"
            data-testid="remote-reporting-toggle"
            checked={settings.remoteErrorReportingEnabled}
            onChange={(event) => onToggleSetting('remoteErrorReportingEnabled', event.target.checked)}
          />
          <span>远程错误上报（默认关闭）</span>
        </label>
        <p className="dialog-hint">
          开启后仅上报未捕获异常、崩溃与重试后仍失败的保存/导出的白名单字段（指纹、release、OS、traceId、脱敏上下文），
          绝不含正文、标题、路径。本版本仅写入本地诊断日志，不发送到网络。
        </p>
        <label className="form-row">
          <input
            type="checkbox"
            data-testid="debug-logging-toggle"
            checked={settings.debugLoggingEnabled}
            onChange={(event) => onToggleSetting('debugLoggingEnabled', event.target.checked)}
          />
          <span>调试日志</span>
        </label>
      </fieldset>

      <div className="diagnostics-errors">
        <h3>最近错误</h3>
        {recentErrors.length === 0 ? (
          <p className="dialog-hint" data-testid="diagnostics-recent-empty">
            暂无错误记录。
          </p>
        ) : (
          <ul>
            {recentErrors.map((entry, index) => (
              <li key={`${entry.ts}-${index}`} data-testid="diagnostics-recent-error">
                <span>{entry.ts}</span>
                <span>{entry.event}</span>
                <span>{entry.errorCode}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

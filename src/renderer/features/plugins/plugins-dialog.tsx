import { Dialog } from '@renderer/ui/dialog';
import { Button } from '@renderer/ui/button';
import type { PluginSummary } from '@shared/plugins';
import { usePlugins } from './plugin-context';
import {
  STATUS_LABELS,
  TIER_LABELS,
  groupBuiltin,
  permissionLabel,
  reportsForPage,
} from './plugin-utils';
import { PluginInstallPreviewDialog } from './install-preview-dialog';
import { PluginPermissionConfirmDialog } from './permission-confirm-dialog';
import { PluginUninstallDialog } from './uninstall-dialog';
import { PluginDetailDialog } from './plugin-detail-dialog';
import { PluginReportDialog } from './report-dialog';

function PluginItem({ plugin }: { readonly plugin: PluginSummary }) {
  const {
    pageKind,
    togglePlugin,
    setDetail,
    setUninstallTarget,
    rollback,
    runReport,
    list,
  } = usePlugins();

  const systemEnabled = list?.systemEnabled ?? true;
  const killSwitch = list?.killSwitch ?? false;
  const operationsDisabled = killSwitch || !systemEnabled;
  const reports = reportsForPage(plugin, pageKind);

  return (
    <li className="plugin-item" data-testid="plugin-item" data-plugin-id={plugin.id}>
      <div className="plugin-item-head">
        <div className="plugin-item-title">
          <span className="plugin-item-name">{plugin.name}</span>
          <span className="plugin-item-version">v{plugin.version}</span>
          <span className="plugin-item-tier">{TIER_LABELS[plugin.tier]}</span>
        </div>
        <span
          className="plugin-status-badge"
          data-testid="plugin-status-badge"
          data-status={plugin.status}
        >
          {STATUS_LABELS[plugin.status]}
        </span>
      </div>
      <div className="plugin-item-meta">
        <span>作者：{plugin.author || '未知'}</span>
        <span>权限：{plugin.permissions.map(permissionLabel).join('、') || '无'}</span>
        {plugin.errorCode !== null ? <span className="plugin-item-error">{plugin.errorCode}</span> : null}
      </div>
      {plugin.description !== '' ? <p className="plugin-item-desc">{plugin.description}</p> : null}

      {reports.length > 0 ? (
        <div className="plugin-item-reports">
          {reports.map((report) => (
            <button
              key={report.id}
              type="button"
              data-testid="plugin-report-run-button"
              data-plugin-id={plugin.id}
              data-report-id={report.id}
              disabled={operationsDisabled || !plugin.enabled}
              onClick={() => void runReport(plugin.id, report.id)}
            >
              运行报告：{report.title}
            </button>
          ))}
        </div>
      ) : null}

      <div className="plugin-item-actions">
        <button
          type="button"
          data-testid="plugin-toggle-button"
          data-plugin-id={plugin.id}
          aria-pressed={plugin.enabled}
          disabled={operationsDisabled || !plugin.canDisable}
          onClick={() => void togglePlugin(plugin)}
        >
          {plugin.enabled ? '停用' : '启用'}
        </button>
        <button
          type="button"
          data-testid="plugin-detail-button"
          data-plugin-id={plugin.id}
          onClick={() => setDetail(plugin)}
        >
          详情
        </button>
        {plugin.canRollback ? (
          <button
            type="button"
            data-testid="plugin-rollback-button"
            data-plugin-id={plugin.id}
            disabled={operationsDisabled}
            onClick={() => void rollback(plugin)}
          >
            回滚{plugin.previousVersion !== null ? `到 v${plugin.previousVersion}` : ''}
          </button>
        ) : null}
        {plugin.canUninstall ? (
          <button
            type="button"
            data-testid="plugin-uninstall-button"
            data-plugin-id={plugin.id}
            disabled={operationsDisabled}
            onClick={() => setUninstallTarget(plugin)}
          >
            卸载
          </button>
        ) : null}
      </div>
    </li>
  );
}

function PluginGroup({ title, plugins }: { readonly title: string; readonly plugins: PluginSummary[] }) {
  if (plugins.length === 0) return null;
  return (
    <section className="plugin-group">
      <h3 className="plugin-group-title">{title}</h3>
      <ul className="plugin-list">
        {plugins.map((plugin) => (
          <PluginItem key={plugin.id} plugin={plugin} />
        ))}
      </ul>
    </section>
  );
}

/** 插件管理对话框：总开关、内置 / 已安装分组、启用停用、安装、卸载、回滚与报告入口。 */
export function PluginsDialog() {
  const { dialogOpen, setDialogOpen, list, loading, error, installPackage, toggleMaster } = usePlugins();

  if (!dialogOpen) return null;

  const systemEnabled = list?.systemEnabled ?? true;
  const killSwitch = list?.killSwitch ?? false;
  const operationsDisabled = killSwitch || !systemEnabled;
  const { builtin, installed } = groupBuiltin(list?.plugins ?? []);

  return (
    <Dialog
      testId="plugins-dialog"
      title="插件管理"
      onClose={() => setDialogOpen(false)}
      size="wide"
      footer={
        <>
          <Button testId="plugins-close-button" onClick={() => setDialogOpen(false)}>
            关闭
          </Button>
          <Button
            testId="plugin-install-zip-button"
            disabled={operationsDisabled}
            onClick={() => void installPackage('zip')}
          >
            安装 ZIP 包
          </Button>
          <Button
            testId="plugin-install-folder-button"
            disabled={operationsDisabled}
            onClick={() => void installPackage('folder')}
          >
            安装本地文件夹
          </Button>
        </>
      }
    >
      <div className="plugins-master-row">
        <span className="plugins-master-label">插件总开关</span>
        <button
          type="button"
          data-testid="plugins-master-toggle"
          aria-pressed={systemEnabled}
          disabled={killSwitch}
          onClick={() => void toggleMaster()}
        >
          {systemEnabled ? '已开启' : '已关闭'}
        </button>
      </div>

      {operationsDisabled ? (
        <div className="plugins-disabled-banner" data-testid="plugins-disabled-banner" role="alert">
          {killSwitch
            ? '插件系统已被环境开关禁用，无法安装、启用或运行插件。'
            : '插件总开关处于关闭状态，重新开启后可安装、启用插件并运行报告。'}
        </div>
      ) : null}

      {error !== null ? (
        <div className="plugin-error-banner" data-testid="plugin-error-banner" role="alert">
          <span className="plugin-error-code">{error.code}</span>
          <span>{error.message}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="plugins-loading" data-testid="plugins-loading">
          正在加载插件…
        </div>
      ) : (
        <>
          <PluginGroup title="内置插件" plugins={builtin} />
          <PluginGroup title="已安装插件" plugins={installed} />
        </>
      )}

      <PluginInstallPreviewDialog />
      <PluginPermissionConfirmDialog />
      <PluginUninstallDialog />
      <PluginDetailDialog />
      <PluginReportDialog />
    </Dialog>
  );
}

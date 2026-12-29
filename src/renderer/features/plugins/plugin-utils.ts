import type {
  PluginPermissionName,
  PluginStatus,
  PluginSummary,
  PluginTier,
} from '@shared/plugins';
import { PLUGIN_PERMISSION_LABELS } from '@shared/plugins';
import type { PluginPageKind } from './plugin-context';

export type ReportContribution = PluginSummary['contributes']['reports'][number];

export const STATUS_LABELS: Readonly<Record<PluginStatus, string>> = {
  enabled: '已启用',
  disabled: '已停用',
  pending_confirmation: '待确认权限',
  incompatible: '不兼容',
  error: '错误',
};

export const TIER_LABELS: Readonly<Record<PluginTier, string>> = {
  builtin: '内置',
  declarative: '声明式',
  process: '进程',
};

export function permissionLabel(permission: string): string {
  return PLUGIN_PERMISSION_LABELS[permission as PluginPermissionName] ?? permission;
}

/** 当前页面可见的报告：分镜页显示 storyboard/project，剧本页显示 script/project。 */
export function reportsForPage(
  plugin: PluginSummary,
  pageKind: PluginPageKind,
): readonly ReportContribution[] {
  const allowed = pageKind === 'storyboard' ? ['storyboard', 'project'] : ['script', 'project'];
  return plugin.contributes.reports.filter((report) => allowed.includes(report.target));
}

/** 分组：内置插件在前，已安装本地插件在后。 */
export function groupBuiltin(plugins: readonly PluginSummary[]): {
  readonly builtin: PluginSummary[];
  readonly installed: PluginSummary[];
} {
  const builtin: PluginSummary[] = [];
  const installed: PluginSummary[] = [];
  for (const plugin of plugins) {
    if (plugin.builtin) builtin.push(plugin);
    else installed.push(plugin);
  }
  return { builtin, installed };
}

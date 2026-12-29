// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createServices } from '@renderer/services/services';
import { ServicesContext } from '@renderer/services/services-context';
import { PluginProvider, __resetPluginStore } from '@renderer/features/plugins/plugin-context';
import { PluginsEntry } from '@renderer/features/plugins/plugins-entry';
import type {
  PluginInstallPreview,
  PluginReportResult,
  PluginSummary,
} from '@shared/plugins';
import { createFakeBridge, type FakeBridgeOverrides } from '../../fixtures/fake-bridge';

const REPORT_OVERVIEW = { id: 'scene-overview', title: '分镜场次概览', target: 'storyboard' as const, description: '场次概览' };
const REPORT_SHOT = { id: 'shot-completeness', title: '镜头完整性', target: 'storyboard' as const, description: '完整性' };
const REPORT_SCRIPT = { id: 'script-scene-list', title: '剧本场次列表', target: 'script' as const, description: '场次列表' };

function summary(overrides: Partial<PluginSummary> = {}): PluginSummary {
  return {
    id: 'example.scene-report',
    name: '示例场景报告',
    version: '1.0.0',
    apiVersion: 1,
    description: '测试替身插件',
    author: '测试作者',
    license: 'MIT',
    source: 'local',
    tier: 'declarative',
    builtin: false,
    enabled: true,
    canDisable: true,
    canUninstall: true,
    canRollback: false,
    previousVersion: null,
    status: 'enabled',
    errorCode: null,
    permissions: ['project:read'],
    pendingPermissions: [],
    contributes: {
      reports: [REPORT_OVERVIEW, REPORT_SHOT],
      skills: [{ id: 'scene-skill', title: '场次梳理', description: '梳理场次' }],
      tools: [],
    },
    installedAtMs: 0,
    updatedAtMs: 0,
    ...overrides,
  };
}

const PREVIEW: PluginInstallPreview = {
  installToken: 'token-abc',
  action: 'install',
  manifest: {
    schemaVersion: 1,
    id: 'example.scene-report',
    name: '示例场景报告',
    version: '1.0.0',
    apiVersion: 1,
    engines: { paperStudio: '>=0.1.0' },
    description: '测试替身插件',
    author: '测试作者',
    license: 'MIT',
    permissions: ['project:read'],
    contributes: {
      reports: [REPORT_OVERVIEW],
      skills: [],
      tools: [],
    },
    entry: null,
    kind: 'declarative',
  },
  currentVersion: null,
  addedPermissions: ['project:read'],
  removedPermissions: [],
  requiresConfirmation: false,
  packageSizeBytes: 2048,
  fileCount: 12,
  manifestSha256: 'deadbeef',
};

const REPORT_RESULT: PluginReportResult = {
  pluginId: 'example.scene-report',
  pluginName: '示例场景报告',
  pluginVersion: '1.0.0',
  reportId: 'scene-overview',
  reportTitle: '分镜场次概览',
  target: 'storyboard',
  scriptId: 'sp_1',
  generatedAt: '2026-01-01T00:00:00.000Z',
  blocks: [
    { type: 'heading', text: '场次概览', level: 2 },
    { type: 'text', text: '<img src=x onerror=alert(1)> 共 3 个场次' },
    {
      type: 'kv',
      items: [
        { label: '镜头数', value: '5' },
        { label: '场次', value: '3' },
      ],
    },
    {
      type: 'table',
      columns: ['场次', '镜头数'],
      rows: [['1', '3']],
    },
    { type: 'badge', text: '完整', tone: 'success' },
    { type: 'alert', tone: 'info', text: '报告由插件生成' },
  ],
};

interface SetupOptions {
  readonly pageKind?: 'script' | 'storyboard';
  readonly plugins?: PluginSummary[];
  readonly systemEnabled?: boolean;
  readonly killSwitch?: boolean;
  readonly overrides?: FakeBridgeOverrides['plugins'];
}

function setup(options: SetupOptions = {}) {
  __resetPluginStore();
  const pageKind = options.pageKind ?? 'storyboard';
  const list = {
    systemEnabled: options.systemEnabled ?? true,
    killSwitch: options.killSwitch ?? false,
    plugins: options.plugins ?? [summary()],
  };
  const overrides: FakeBridgeOverrides['plugins'] = {
    list: async () => ({ ok: true, value: list, traceId: 'tr' }),
    ...options.overrides,
  };
  const { bridge, calls } = createFakeBridge({ plugins: overrides });
  const services = createServices({ bridge });

  render(
    <ServicesContext.Provider value={services}>
      <PluginProvider dir="/tmp/prj" activeScriptId="sp_1" pageKind={pageKind}>
        <PluginsEntry />
      </PluginProvider>
    </ServicesContext.Provider>,
  );

  return { calls };
}

async function openDialog() {
  fireEvent.click(screen.getByTestId('plugins-button'));
  await screen.findByTestId('plugins-dialog');
  await waitFor(() => expect(screen.queryByTestId('plugins-loading')).toBeNull());
}

function reportRunButton(reportId: string): HTMLElement | undefined {
  return screen
    .getAllByTestId('plugin-report-run-button')
    .find((candidate) => candidate.dataset.reportId === reportId);
}

describe('插件入口与总开关', () => {
  it('非 killSwitch 时顶栏显示插件入口', () => {
    setup();
    expect(screen.getByTestId('plugins-button')).toBeTruthy();
  });

  it('killSwitch 开启时隐藏插件入口', async () => {
    setup({ killSwitch: true });
    await waitFor(() => expect(screen.queryByTestId('plugins-button')).toBeNull());
  });

  it('打开对话框展示内置与已安装分组及插件项', async () => {
    setup({ plugins: [summary({ builtin: true, id: 'builtin.overview', name: '内置概览' }), summary()] });
    await openDialog();
    expect(screen.getByText('内置插件')).toBeTruthy();
    expect(screen.getByText('已安装插件')).toBeTruthy();
    expect(screen.getAllByTestId('plugin-item')).toHaveLength(2);
  });

  it('状态徽章展示已启用文案', async () => {
    setup();
    await openDialog();
    const badge = screen.getByTestId('plugin-status-badge');
    expect(badge.textContent).toBe('已启用');
    expect(badge.getAttribute('data-status')).toBe('enabled');
  });

  it('总开关调用 updateConfig 并刷新清单', async () => {
    const { calls } = setup();
    await openDialog();
    fireEvent.click(screen.getByTestId('plugins-master-toggle'));
    await waitFor(() => expect(calls['plugins.updateConfig']).toBeDefined());
    const arg = calls['plugins.updateConfig']![0]![0] as { patch: { enabled: boolean } };
    expect(arg.patch.enabled).toBe(false);
  });

  it('systemEnabled 关闭时显示禁用横幅并禁用安装操作', async () => {
    setup({ systemEnabled: false });
    await openDialog();
    expect(screen.getByTestId('plugins-disabled-banner')).toBeTruthy();
    expect(screen.getByTestId('plugin-install-zip-button').hasAttribute('disabled')).toBe(true);
    expect(screen.getByTestId('plugin-install-folder-button').hasAttribute('disabled')).toBe(true);
  });
});

describe('启用 / 停用 / 权限确认', () => {
  it('普通停用调用 setEnabled 且 confirmPermissions 为 false', async () => {
    const { calls } = setup();
    await openDialog();
    fireEvent.click(screen.getByTestId('plugin-toggle-button'));
    await waitFor(() => expect(calls['plugins.setEnabled']).toBeDefined());
    const arg = calls['plugins.setEnabled']![0]![0] as {
      pluginId: string;
      enabled: boolean;
      confirmPermissions: boolean;
    };
    expect(arg.pluginId).toBe('example.scene-report');
    expect(arg.enabled).toBe(false);
    expect(arg.confirmPermissions).toBe(false);
  });

  it('待确认权限的插件先弹权限确认对话框，确认后以 confirmPermissions=true 提交', async () => {
    const pending = summary({ status: 'pending_confirmation', pendingPermissions: ['project:read'], enabled: false });
    const { calls } = setup({ plugins: [pending] });
    await openDialog();
    fireEvent.click(screen.getByTestId('plugin-toggle-button'));
    await screen.findByTestId('plugin-permission-confirm-dialog');
    expect(screen.getByTestId('plugin-pending-permissions').textContent).toContain('读取当前项目内容');
    fireEvent.click(screen.getByTestId('plugin-permission-confirm-button'));
    await waitFor(() => expect(calls['plugins.setEnabled']).toBeDefined());
    const arg = calls['plugins.setEnabled']![0]![0] as {
      pluginId: string;
      enabled: boolean;
      confirmPermissions: boolean;
    };
    expect(arg.enabled).toBe(true);
    expect(arg.confirmPermissions).toBe(true);
  });

  it('权限确认对话框取消则不提交启用', async () => {
    const pending = summary({ status: 'pending_confirmation', pendingPermissions: ['project:read'], enabled: false });
    const { calls } = setup({ plugins: [pending] });
    await openDialog();
    fireEvent.click(screen.getByTestId('plugin-toggle-button'));
    await screen.findByTestId('plugin-permission-confirm-dialog');
    fireEvent.click(screen.getByTestId('plugin-permission-cancel-button'));
    expect(calls['plugins.setEnabled']).toBeUndefined();
  });
});

describe('安装流程', () => {
  it('选择 ZIP 后展示安装预览：名称/版本/作者/权限/新增权限', async () => {
    const { calls } = setup({
      overrides: {
        pickPackage: async () => ({ ok: true, value: PREVIEW, traceId: 'tr' }),
      },
    });
    await openDialog();
    fireEvent.click(screen.getByTestId('plugin-install-zip-button'));
    await waitFor(() => expect(calls['plugins.pickPackage']).toBeDefined());
    const previewDialog = await screen.findByTestId('plugin-install-preview-dialog');
    expect(previewDialog.textContent).toContain('示例场景报告');
    expect(previewDialog.textContent).toContain('v1.0.0');
    expect(previewDialog.textContent).toContain('作者：测试作者');
    expect(screen.getByTestId('plugin-added-permissions').textContent).toContain('读取当前项目内容');
  });

  it('预览确认后调用 install 并携带安装令牌', async () => {
    const { calls } = setup({
      overrides: {
        pickPackage: async () => ({ ok: true, value: PREVIEW, traceId: 'tr' }),
        install: async () => ({ ok: true, value: summary(), traceId: 'tr' }),
      },
    });
    await openDialog();
    fireEvent.click(screen.getByTestId('plugin-install-folder-button'));
    await screen.findByTestId('plugin-install-preview-dialog');
    fireEvent.click(screen.getByTestId('plugin-install-preview-confirm-button'));
    await waitFor(() => expect(calls['plugins.install']).toBeDefined());
    const arg = calls['plugins.install']![0]![0] as { installToken: string; confirmPermissions: boolean };
    expect(arg.installToken).toBe('token-abc');
    expect(arg.confirmPermissions).toBe(true);
  });

  it('预览取消关闭对话框且不安装', async () => {
    const { calls } = setup({
      overrides: {
        pickPackage: async () => ({ ok: true, value: PREVIEW, traceId: 'tr' }),
      },
    });
    await openDialog();
    fireEvent.click(screen.getByTestId('plugin-install-zip-button'));
    await screen.findByTestId('plugin-install-preview-dialog');
    fireEvent.click(screen.getByTestId('plugin-install-preview-cancel-button'));
    expect(screen.queryByTestId('plugin-install-preview-dialog')).toBeNull();
    expect(calls['plugins.install']).toBeUndefined();
  });
});

describe('卸载 / 回滚 / 详情', () => {
  it('卸载对话框默认保留数据，勾选后 uninstall 传 deleteData=true', async () => {
    const { calls } = setup();
    await openDialog();
    fireEvent.click(screen.getByTestId('plugin-uninstall-button'));
    await screen.findByTestId('plugin-uninstall-dialog');
    const checkbox = screen.getByTestId('plugin-uninstall-delete-data-checkbox') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByTestId('plugin-uninstall-confirm-button'));
    await waitFor(() => expect(calls['plugins.uninstall']).toBeDefined());
    const arg = calls['plugins.uninstall']![0]![0] as { pluginId: string; deleteData: boolean };
    expect(arg.deleteData).toBe(true);
  });

  it('可回滚插件展示回滚按钮并调用 rollback', async () => {
    const rollback = summary({ canRollback: true, previousVersion: '0.9.0' });
    const { calls } = setup({ plugins: [rollback] });
    await openDialog();
    fireEvent.click(screen.getByTestId('plugin-rollback-button'));
    await waitFor(() => expect(calls['plugins.rollback']).toBeDefined());
    expect((calls['plugins.rollback']![0]![0] as { pluginId: string }).pluginId).toBe('example.scene-report');
  });

  it('详情对话框展示权限与贡献点', async () => {
    setup();
    await openDialog();
    fireEvent.click(screen.getByTestId('plugin-detail-button'));
    await screen.findByTestId('plugin-detail-dialog');
    expect(screen.getByText('MIT')).toBeTruthy();
    expect(screen.getByText(/场次梳理/)).toBeTruthy();
  });
});

describe('报告过滤与安全渲染', () => {
  it('分镜页显示 storyboard/project 报告，剧本页不显示 storyboard 报告', async () => {
    const both = summary({
      contributes: { reports: [REPORT_OVERVIEW, REPORT_SCRIPT], skills: [], tools: [] },
    });
    setup({ pageKind: 'script', plugins: [both] });
    await openDialog();
    expect(reportRunButton('scene-overview')).toBeUndefined();
    expect(screen.getAllByTestId('plugin-report-run-button')).toHaveLength(1);
  });

  it('运行报告后安全渲染白名单节点，HTML 文本被转义且无 img/script 元素', async () => {
    setup({
      overrides: {
        runReport: async () => ({ ok: true, value: REPORT_RESULT, traceId: 'tr' }),
      },
    });
    await openDialog();
    fireEvent.click(reportRunButton('scene-overview')!);
    await screen.findByTestId('plugin-report-dialog');
    expect(screen.getByTestId('plugin-report-title').textContent).toBe('分镜场次概览');
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByTestId('plugin-report-text').textContent).toContain('onerror=alert(1)');
    expect(screen.getByTestId('plugin-report-kv')).toBeTruthy();
    expect(screen.getByTestId('plugin-report-table')).toBeTruthy();
    expect(screen.getByTestId('plugin-report-badge')).toBeTruthy();
    expect(screen.getByTestId('plugin-report-alert')).toBeTruthy();
  });

  it('报告运行失败在对话框内显示错误横幅', async () => {
    setup({
      overrides: {
        runReport: async () => ({
          ok: false,
          error: { code: 'PLUGIN_CRASHED', message: '进程插件崩溃', traceId: 'tr', retryable: false },
          traceId: 'tr',
        }),
      },
    });
    await openDialog();
    fireEvent.click(reportRunButton('scene-overview')!);
    await waitFor(() => expect(screen.getAllByTestId('plugin-error-banner').length).toBeGreaterThan(0));
    expect(screen.getAllByTestId('plugin-error-banner').some((b) => b.textContent?.includes('PLUGIN_CRASHED'))).toBe(true);
  });
});

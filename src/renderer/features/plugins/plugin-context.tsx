import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { PluginInstallPreview, PluginListResult, PluginReportResult, PluginSummary } from '@shared/plugins';
import { useServices } from '@renderer/services/services-context';
import type { Services } from '@renderer/services/services';
import './plugins.css';

/** 插件列表变更后广播的窗口事件名（Agent 面板监听以刷新技能 / 工具徽标）。 */
export const PLUGINS_CHANGED_EVENT = 'screenplay:plugins-changed';

export type PluginPageKind = 'script' | 'storyboard';

export interface PluginErrorState {
  readonly code: string;
  readonly message: string;
}

interface PluginSharedStore {
  readonly list: PluginListResult | null;
  readonly loading: boolean;
  readonly error: PluginErrorState | null;
  readonly revision: number;
}

const sharedStore: { current: PluginSharedStore } = {
  current: { list: null, loading: false, error: null, revision: 0 },
};

const sharedListeners = new Set<() => void>();

function sharedEmit(): void {
  for (const listener of sharedListeners) listener();
}

function sharedSet(patch: Partial<PluginSharedStore>): void {
  sharedStore.current = { ...sharedStore.current, ...patch };
  sharedEmit();
}

function sharedSubscribe(listener: () => void): () => void {
  sharedListeners.add(listener);
  return () => sharedListeners.delete(listener);
}

function sharedGetSnapshot(): PluginSharedStore {
  return sharedStore.current;
}

/** 测试隔离用：清空共享插件清单状态。 */
export function __resetPluginStore(): void {
  sharedStore.current = { list: null, loading: false, error: null, revision: 0 };
  sharedEmit();
}

/** 读取共享插件清单（Agent 面板徽标等非对话框场景使用）。 */
export function usePluginList(): { readonly list: PluginListResult | null; readonly revision: number } {
  const store = useSyncExternalStore(sharedSubscribe, sharedGetSnapshot);
  return { list: store.list, revision: store.revision };
}

export interface PluginProviderProps {
  readonly dir: string | null;
  readonly activeScriptId: string | null;
  readonly pageKind: PluginPageKind;
  readonly children: ReactNode;
}

export interface PluginsContextValue {
  readonly list: PluginListResult | null;
  readonly loading: boolean;
  readonly error: PluginErrorState | null;
  readonly pageKind: PluginPageKind;
  readonly dir: string | null;
  readonly activeScriptId: string | null;
  readonly dialogOpen: boolean;
  readonly setDialogOpen: (open: boolean) => void;
  readonly detail: PluginSummary | null;
  readonly setDetail: (plugin: PluginSummary | null) => void;
  readonly preview: PluginInstallPreview | null;
  readonly setPreview: (preview: PluginInstallPreview | null) => void;
  readonly confirmTarget: PluginSummary | null;
  readonly setConfirmTarget: (plugin: PluginSummary | null) => void;
  readonly uninstallTarget: PluginSummary | null;
  readonly setUninstallTarget: (plugin: PluginSummary | null) => void;
  readonly report: PluginReportResult | null;
  readonly setReport: (report: PluginReportResult | null) => void;
  readonly runningReport: boolean;
  readonly refresh: () => Promise<void>;
  readonly toggleMaster: () => Promise<void>;
  readonly togglePlugin: (plugin: PluginSummary) => Promise<void>;
  readonly installPackage: (kind: 'zip' | 'folder') => Promise<void>;
  readonly confirmInstall: () => Promise<void>;
  readonly confirmEnable: () => Promise<void>;
  readonly confirmUninstall: (deleteData: boolean) => Promise<void>;
  readonly rollback: (plugin: PluginSummary) => Promise<void>;
  readonly runReport: (pluginId: string, reportId: string) => Promise<void>;
}

const PluginsContext = createContext<PluginsContextValue | null>(null);

function dispatchChanged(): void {
  window.dispatchEvent(new Event(PLUGINS_CHANGED_EVENT));
}

/** 拉取共享插件清单并写入 store；Agent 面板等非对话框场景可在挂载 / 变更事件时调用。 */
export async function refreshSharedPlugins(
  services: Services,
  options: { dispatch?: boolean } = {},
): Promise<void> {
  const dispatch = options.dispatch ?? true;
  const bridge = services.bridge;
  if (bridge === null) return;
  sharedSet({ loading: true, error: null });
  const traceId = services.ids.nextTraceId();
  try {
    const resp = await bridge.plugins.list({ traceId });
    if (resp.ok) {
      sharedSet({ list: resp.value, loading: false, revision: sharedStore.current.revision + 1 });
      if (dispatch) dispatchChanged();
    } else {
      sharedSet({ loading: false, error: toErrorState(resp.error) });
    }
  } catch {
    sharedSet({ loading: false, error: { code: 'IPC_UNAVAILABLE', message: '插件服务不可用' } });
  }
}

/** 从 IPC 错误响应提取面向用户的错误（不含路径 / 堆栈）。 */
function toErrorState(error: { code?: string; message?: string } | undefined): PluginErrorState {
  return {
    code: error?.code ?? 'SYSTEM_UNEXPECTED',
    message: error?.message ?? '插件操作失败',
  };
}

export function PluginProvider({ dir, activeScriptId, pageKind, children }: PluginProviderProps) {
  const services = useServices();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [detail, setDetail] = useState<PluginSummary | null>(null);
  const [preview, setPreview] = useState<PluginInstallPreview | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<PluginSummary | null>(null);
  const [uninstallTarget, setUninstallTarget] = useState<PluginSummary | null>(null);
  const [report, setReport] = useState<PluginReportResult | null>(null);
  const [runningReport, setRunningReport] = useState(false);

  const bridge = services.bridge;
  const shared = useSyncExternalStore(sharedSubscribe, sharedGetSnapshot);

  const refresh = useCallback(async () => {
    await refreshSharedPlugins(services);
  }, [services]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleMaster = useCallback(async () => {
    if (bridge === null || sharedStore.current.list === null) return;
    const traceId = services.ids.nextTraceId();
    sharedSet({ error: null });
    const resp = await bridge.plugins.updateConfig({
      patch: { enabled: !sharedStore.current.list.systemEnabled },
      traceId,
    });
    if (resp.ok) {
      sharedSet({ list: resp.value, revision: sharedStore.current.revision + 1 });
      dispatchChanged();
    } else {
      sharedSet({ error: toErrorState(resp.error) });
    }
  }, [bridge, services.ids]);

  const togglePlugin = useCallback(
    async (plugin: PluginSummary) => {
      if (bridge === null) return;
      // 即将启用且有待确认权限：先弹权限确认对话框，确认后再以 confirmPermissions=true 调用。
      const needsConfirm =
        !plugin.enabled && (plugin.status === 'pending_confirmation' || plugin.pendingPermissions.length > 0);
      if (needsConfirm) {
        setConfirmTarget(plugin);
        return;
      }
      const traceId = services.ids.nextTraceId();
      const resp = await bridge.plugins.setEnabled({
        pluginId: plugin.id,
        enabled: !plugin.enabled,
        confirmPermissions: false,
        traceId,
      });
      if (resp.ok) {
        await refresh();
      } else {
        sharedSet({ error: toErrorState(resp.error) });
      }
    },
    [bridge, refresh, services.ids],
  );

  const installPackage = useCallback(
    async (kind: 'zip' | 'folder') => {
      if (bridge === null) return;
      const traceId = services.ids.nextTraceId();
      const resp = await bridge.plugins.pickPackage({ kind, traceId });
      if (resp.ok && resp.value !== null) {
        setPreview(resp.value);
      } else if (!resp.ok) {
        sharedSet({ error: toErrorState(resp.error) });
      }
    },
    [bridge, services.ids],
  );

  const confirmInstall = useCallback(async () => {
    if (bridge === null || preview === null) return;
    const traceId = services.ids.nextTraceId();
    const resp = await bridge.plugins.install({
      installToken: preview.installToken,
      confirmPermissions: true,
      traceId,
    });
    if (resp.ok) {
      setPreview(null);
      await refresh();
    } else {
      sharedSet({ error: toErrorState(resp.error) });
    }
  }, [bridge, preview, refresh, services.ids]);

  const confirmEnable = useCallback(async () => {
    if (bridge === null || confirmTarget === null) return;
    const traceId = services.ids.nextTraceId();
    const resp = await bridge.plugins.setEnabled({
      pluginId: confirmTarget.id,
      enabled: true,
      confirmPermissions: true,
      traceId,
    });
    if (resp.ok) {
      setConfirmTarget(null);
      await refresh();
    } else {
      sharedSet({ error: toErrorState(resp.error) });
    }
  }, [bridge, confirmTarget, refresh, services.ids]);

  const confirmUninstall = useCallback(
    async (deleteData: boolean) => {
      if (bridge === null || uninstallTarget === null) return;
      const traceId = services.ids.nextTraceId();
      const resp = await bridge.plugins.uninstall({
        pluginId: uninstallTarget.id,
        deleteData,
        traceId,
      });
      if (resp.ok) {
        setUninstallTarget(null);
        await refresh();
      } else {
        sharedSet({ error: toErrorState(resp.error) });
      }
    },
    [bridge, uninstallTarget, refresh, services.ids],
  );

  const rollback = useCallback(
    async (plugin: PluginSummary) => {
      if (bridge === null) return;
      const traceId = services.ids.nextTraceId();
      const resp = await bridge.plugins.rollback({ pluginId: plugin.id, traceId });
      if (resp.ok) {
        await refresh();
      } else {
        sharedSet({ error: toErrorState(resp.error) });
      }
    },
    [bridge, refresh, services.ids],
  );

  const runReport = useCallback(
    async (pluginId: string, reportId: string) => {
      if (bridge === null) return;
      setRunningReport(true);
      const traceId = services.ids.nextTraceId();
      try {
        const resp = await bridge.plugins.runReport({
          pluginId,
          reportId,
          dir: dir ?? '',
          scriptId: activeScriptId,
          traceId,
        });
        if (resp.ok) {
          setReport(resp.value);
        } else {
          sharedSet({ error: toErrorState(resp.error) });
        }
      } catch {
        sharedSet({ error: { code: 'IPC_UNAVAILABLE', message: '报告运行失败' } });
      } finally {
        setRunningReport(false);
      }
    },
    [bridge, dir, activeScriptId, services.ids],
  );

  const value = useMemo<PluginsContextValue>(
    () => ({
      list: shared.list,
      loading: shared.loading,
      error: shared.error,
      pageKind,
      dir,
      activeScriptId,
      dialogOpen,
      setDialogOpen,
      detail,
      setDetail,
      preview,
      setPreview,
      confirmTarget,
      setConfirmTarget,
      uninstallTarget,
      setUninstallTarget,
      report,
      setReport,
      runningReport,
      refresh,
      toggleMaster,
      togglePlugin,
      installPackage,
      confirmInstall,
      confirmEnable,
      confirmUninstall,
      rollback,
      runReport,
    }),
    [
      shared.list,
      shared.loading,
      shared.error,
      dialogOpen,
      detail,
      preview,
      confirmTarget,
      uninstallTarget,
      report,
      runningReport,
      pageKind,
      dir,
      activeScriptId,
      refresh,
      toggleMaster,
      togglePlugin,
      installPackage,
      confirmInstall,
      confirmEnable,
      confirmUninstall,
      rollback,
      runReport,
    ],
  );

  return <PluginsContext.Provider value={value}>{children}</PluginsContext.Provider>;
}

export function usePlugins(): PluginsContextValue {
  const context = useContext(PluginsContext);
  if (context === null) throw new Error('PluginsContext 未提供');
  return context;
}

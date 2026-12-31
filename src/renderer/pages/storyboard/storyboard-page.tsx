import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import type { Screenplay } from '@core/model/screenplay';
import { formatDurationHuman } from '@core/storyboard';
import { APP_NAME } from '@shared/constants';
import type { ScriptSummary } from '@shared/types';
import type { ActiveDocument } from '@renderer/stores/app-store';
import { Button } from '@renderer/ui/button';
import { IconButton } from '@renderer/ui/icon-button';
import { ArrowLeftIcon, PanelLeftIcon } from '@renderer/ui/icons';
import { useSidebarLayout } from '@renderer/features/sidebar/use-sidebar-layout';
import {
  StoryboardWorkbench,
  type StoryboardRailItem,
  type StoryboardWorkbenchHandle,
} from '@renderer/features/storyboard';
import {
  StoryboardExportMenu,
  type StoryboardExportAction,
} from '@renderer/features/storyboard/export-menu';
import type { StoryboardSaveStatus } from '@renderer/features/storyboard/storyboard-autosave';
import { useAgentOptional } from '@renderer/features/agent/use-agent';
import { PluginProvider } from '@renderer/features/plugins/plugin-context';
import { PluginsEntry } from '@renderer/features/plugins/plugins-entry';
import './storyboard-page.css';

/** 暴露给剧本编辑台壳层的命令式接口：离开分镜页前等待落盘。 */
export interface StoryboardPageHandle {
  readonly flush: () => Promise<boolean>;
}

export interface StoryboardPageProps {
  readonly active: ActiveDocument;
  readonly screenplay: Screenplay;
  readonly scripts: readonly ScriptSummary[];
  readonly dir: string;
  readonly projectName: string;
  readonly onBack: () => void;
  readonly onSwitchScript: (fileName: string) => void;
  readonly onToast: (message: string, kind: 'info' | 'error') => void;
  readonly onOpenScriptScene?: ((sceneId: string) => void) | undefined;
  /** 助手写盘期间锁定：阻止编辑交互并显示遮罩。 */
  readonly locked?: boolean;
}

const SAVE_STATUS_TEXT: Readonly<Record<StoryboardSaveStatus, string>> = {
  saved: '已保存',
  dirty: '未保存',
  saving: '保存中…',
  error: '保存失败',
  conflict: '文件被外部修改',
};

/**
 * 独立分镜创作台页面：自带顶栏 / 侧栏 / 主区 / 底栏，不嵌套剧本编辑台壳层。
 * 表格、镜头编辑面板、批量条、导入对话框均由 StoryboardWorkbench（embedded）提供。
 */
export const StoryboardPage = forwardRef<StoryboardPageHandle, StoryboardPageProps>(
  function StoryboardPage(
    {
      active,
      screenplay,
      scripts,
      dir,
      projectName,
      onBack,
      onSwitchScript,
      onToast,
      onOpenScriptScene,
      locked = false,
    },
    ref,
  ) {
    const agent = useAgentOptional();
    const workbenchRef = useRef<StoryboardWorkbenchHandle | null>(null);
    const mainRef = useRef<HTMLDivElement | null>(null);
    const {
      isNarrow: sidebarIsNarrow,
      closeDrawer: closeSidebarDrawer,
      ...sidebar
    } = useSidebarLayout();

    const [saveStatus, setSaveStatus] = useState<StoryboardSaveStatus>('saved');
    const [stats, setStats] = useState({ totalShots: 0, sceneGroupsWithShots: 0, totalSec: 0 });
    const [title, setTitle] = useState(active.title);
    const [railItems, setRailItems] = useState<readonly StoryboardRailItem[]>([]);
    const [railActiveKey, setRailActiveKey] = useState('');

    const handleSaveStatusChange = useCallback((status: StoryboardSaveStatus) => {
      setSaveStatus(status);
    }, []);

    const handleStatsChange = useCallback(
      (next: { totalShots: number; sceneGroupsWithShots: number; totalSec: number }) => {
        setStats(next);
      },
      [],
    );

    const handleTitleChange = useCallback((next: string) => {
      setTitle(next);
    }, []);

    const handleRailChange = useCallback(
      (items: readonly StoryboardRailItem[], activeTarget: string) => {
        setRailItems(items);
        setRailActiveKey(activeTarget);
      },
      [],
    );

    useImperativeHandle(ref, () => ({
      flush: async () => workbenchRef.current?.flush() ?? true,
    }));

    const scrollToTarget = useCallback((target: string) => {
      const main = mainRef.current;
      if (main === null) return;
      const row = main.querySelector<HTMLElement>(`[data-rail-target="${target}"]`);
      row?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, []);

    const handleRailClick = useCallback(
      (item: StoryboardRailItem) => {
        workbenchRef.current?.setActiveTarget(item.key);
        setRailActiveKey(item.key);
        scrollToTarget(item.target);
      },
      [scrollToTarget],
    );

    const commitTitle = useCallback((draft: string) => {
      workbenchRef.current?.commitTitle(draft);
    }, []);

    const handleSwitchScript = useCallback(
      (fileName: string) => {
        // 窄屏抽屉展开状态下切换剧本：收起抽屉，避免浮层遮住主区。
        if (sidebarIsNarrow) closeSidebarDrawer();
        onSwitchScript(fileName);
      },
      [sidebarIsNarrow, closeSidebarDrawer, onSwitchScript],
    );

    const handleExportAction = useCallback((action: StoryboardExportAction) => {
      const workbench = workbenchRef.current;
      if (workbench === null) return;
      switch (action) {
        case 'storyboard':
          void workbench.exportFile('storyboard');
          break;
        case 'xlsx':
          void workbench.exportXlsx();
          break;
        case 'csv':
          void workbench.exportFile('csv');
          break;
        case 'pdf':
          workbench.exportPdf();
          break;
        case 'template':
          void workbench.exportFile('template');
          break;
        default:
          break;
      }
    }, []);

    return (
      <PluginProvider dir={dir || null} activeScriptId={active.scriptId || null} pageKind="storyboard">
      <div
        ref={sidebar.rootRef}
        className="sbp-page"
        data-testid="storyboard-page"
        data-sidebar={sidebar.collapsed ? 'collapsed' : 'open'}
        data-resizing={sidebar.resizing ? 'true' : undefined}
        style={sidebar.rootStyle}
      >
        <header className="sbp-topbar" role="banner">
          <div className="sbp-topbar-left">
            <Button
              testId="storyboard-back-button"
              size="sm"
              onClick={onBack}
              className="sbp-back-button"
            >
              <ArrowLeftIcon />
              返回剧本
            </Button>
            <IconButton
              testId="sb-sidebar-toggle-button"
              label={sidebar.collapsed ? '展开侧栏' : '收起侧栏'}
              ariaExpanded={!sidebar.collapsed}
              onClick={sidebar.toggle}
            >
              <PanelLeftIcon />
            </IconButton>
            <nav className="sbp-breadcrumb" aria-label="面包屑">
              <span className="sbp-breadcrumb-root">{APP_NAME}</span>
              <span className="sbp-breadcrumb-sep" aria-hidden="true">
                /
              </span>
              <span className="sbp-breadcrumb-project" title={projectName}>
                {projectName}
              </span>
              <span className="sbp-breadcrumb-sep" aria-hidden="true">
                /
              </span>
              <span className="sbp-breadcrumb-current" title={active.title}>
                {active.title}
              </span>
              <span className="sbp-breadcrumb-sep" aria-hidden="true">
                /
              </span>
              <span className="sbp-breadcrumb-storyboard">分镜</span>
            </nav>
            </div>
          <div className="sbp-topbar-actions">
            <PluginsEntry />
            {agent !== null ? (
              <Button testId="agent-toggle-button" size="sm" onClick={agent.togglePanel}>
                助手
              </Button>
            ) : null}
            <Button
              testId="sb-add-shot-button"
              size="sm"
              onClick={() => workbenchRef.current?.addShot()}
            >
              新建镜头
            </Button>
            <Button
              testId="sb-renumber-button"
              size="sm"
              onClick={() => workbenchRef.current?.renumber()}
            >
              重排镜号
            </Button>
            <Button
              testId="sb-import-button"
              size="sm"
              onClick={() => workbenchRef.current?.startImport()}
            >
              导入分镜…
            </Button>
            <Button
              testId="sb-versions-button"
              size="sm"
              onClick={() => workbenchRef.current?.openVersions()}
            >
              版本管理
            </Button>
            <StoryboardExportMenu onExport={handleExportAction} />
          </div>
        </header>

        <div className="sbp-body">
          {sidebarIsNarrow && sidebar.drawerOpen && !sidebar.collapsed ? (
            <div
              className="sbp-sidebar-overlay"
              data-testid="sb-sidebar-overlay"
              onClick={closeSidebarDrawer}
            />
          ) : null}
          <aside className="sbp-sidebar" role="navigation" aria-label="剧本与场次导航" data-testid="sbp-sidebar">
            <div className="sbp-sidebar-section">
              <div className="sbp-sidebar-section-title">剧本</div>
              <div className="sbp-script-list">
                {scripts.length === 0 ? <p className="sbp-script-empty">暂无剧本</p> : null}
                {scripts.map((script) => {
                  const isActive = active.fileName === script.fileName;
                  return (
                    <button
                      key={script.fileName}
                      type="button"
                      className="sbp-script-item"
                      data-testid="script-list-item"
                      data-script-file={script.fileName}
                      data-active={isActive ? 'true' : 'false'}
                      aria-current={isActive ? 'true' : undefined}
                      title={script.title}
                      onClick={() => handleSwitchScript(script.fileName)}
                    >
                      <span className="sbp-script-title">{script.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="sbp-sidebar-section">
              <div className="sbp-sidebar-section-title">场次</div>
              <nav className="sbp-rail" data-testid="sb-scene-rail" aria-label="分镜场次">
                {railItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="sbp-rail-item"
                    data-testid="sb-scene-item"
                    data-scene-id={item.sceneId ?? undefined}
                    data-rail-target={item.target}
                    data-active={railActiveKey === item.key ? 'true' : 'false'}
                    onClick={() => handleRailClick(item)}
                  >
                    <span className="sbp-rail-label">{item.label}</span>
                    <span className="sbp-rail-count">{`${item.count} 镜`}</span>
                  </button>
                ))}
              </nav>
            </div>
          </aside>

          {!sidebar.collapsed && !sidebarIsNarrow ? (
            <div
              className="sbp-sidebar-resizer"
              data-testid="sb-sidebar-resizer"
              {...sidebar.resizerProps}
            />
          ) : null}

          <main className="sbp-main" ref={mainRef} role="main">
            <StoryboardWorkbench
              key={active.scriptId}
              ref={workbenchRef}
              embedded
              dir={dir}
              scriptId={active.scriptId}
              screenplay={screenplay}
              scriptTitle={active.title}
              onToast={onToast}
              onSaveStatusChange={handleSaveStatusChange}
              onStatsChange={handleStatsChange}
              onTitleChange={handleTitleChange}
              onRailChange={handleRailChange}
              onOpenScriptScene={onOpenScriptScene}
              locked={locked}
            />
          </main>
        </div>

        <footer className="sbp-footer" data-testid="sb-shot-count">
          <span className="sbp-footer-status">
            <span className="sb-save-status" data-testid="sb-save-status" data-status={saveStatus}>
              {SAVE_STATUS_TEXT[saveStatus]}
            </span>
            <input
              data-testid="sb-title-input"
              className="sbp-title-input"
              aria-label="分镜标题"
              value={title}
              maxLength={80}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={(event) => commitTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitTitle(event.currentTarget.value);
              }}
            />
          </span>
          <span className="sbp-footer-stats">{`${stats.totalShots} 镜 · ${stats.sceneGroupsWithShots} 场`}</span>
          <span className="sbp-duration-summary" data-testid="sb-duration-summary">
            {`总时长 ${formatDurationHuman(stats.totalSec)}`}
          </span>
        </footer>

        {locked ? (
          <div className="sbp-lock-overlay" data-testid="sbp-lock-overlay" role="status">
            助手正在写入分镜，当前已锁定
          </div>
        ) : null}
      </div>
      </PluginProvider>
    );
  },
);

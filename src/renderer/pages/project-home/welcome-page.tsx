import { useEffect, useMemo, useState } from 'react';
import { APP_NAME } from '@shared/constants';
import type { AppError } from '@shared/errors';
import type {
  ManagedProjectSummary,
  OpenedProject,
  TrashProjectPayload,
  TrashedProjectSummary,
} from '@shared/types';
import { validateProjectName } from '@core/model/project';
import type { Services } from '@renderer/services/services';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { ErrorBanner } from '@renderer/ui/error-banner';
import { ToastQueue, type ToastItem } from '@renderer/ui/toast';
import { Menu, type MenuEntry } from '@renderer/ui/menu';
import { PlusIcon } from '@renderer/ui/icons';
import { ProjectCard } from './project-card';
import { ProjectScriptList } from './project-script-list';
import './project-home.css';

/** 进入项目时附带的待执行意图：打开指定剧本或自动打开新建剧本对话框。 */
export interface WelcomePageIntent {
  readonly scriptFileName?: string;
  readonly openNewScript?: boolean;
}

export interface WelcomePageProps {
  readonly services: Services;
  readonly onOpened: (project: OpenedProject, intent?: WelcomePageIntent) => void;
}

type HomeDialog = 'none' | 'create' | 'rename' | 'delete';

function makeUnavailable(traceId: string): AppError {
  return { code: 'IPC_UNAVAILABLE', message: '无法连接桌面后台服务', traceId, retryable: true };
}

function makeInvalidInput(traceId: string, message: string): AppError {
  return { code: 'SYSTEM_INVALID_INPUT', message, traceId, retryable: false };
}

/** 项目首页：项目卡片网格、剧本文件区、新建 / 打开 / 重命名 / 删除 / 在文件夹中显示。 */
export function WelcomePage({ services, onOpened }: WelcomePageProps) {
  const bridgeMissing = services.bridge === null;

  const [projects, setProjects] = useState<readonly ManagedProjectSummary[]>([]);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [loadError, setLoadError] = useState<AppError | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [selectedDir, setSelectedDir] = useState<string | null>(null);
  const [pageError, setPageError] = useState<AppError | null>(null);
  const [toasts, setToasts] = useState<readonly ToastItem[]>([]);

  const [dialog, setDialog] = useState<HomeDialog>('none');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [parentDir, setParentDir] = useState('');

  const [renameTarget, setRenameTarget] = useState<ManagedProjectSummary | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renameError, setRenameError] = useState<AppError | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ManagedProjectSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [trashOpen, setTrashOpen] = useState(false);
  const [trashPhase, setTrashPhase] = useState<'loading' | 'error' | 'ready'>('loading');
  const [trashItems, setTrashItems] = useState<readonly TrashedProjectSummary[]>([]);
  const [trashError, setTrashError] = useState<AppError | null>(null);
  const [trashActionError, setTrashActionError] = useState<AppError | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const [menu, setMenu] = useState<{ dir: string; x: number; y: number } | null>(null);

  const nowMs = services.clock.nowMs();

  const reload = () => setReloadNonce((nonce) => nonce + 1);

  const pushToast = (message: string, kind: ToastItem['kind'] = 'info') => {
    const id = services.ids.nextTraceId();
    setToasts((prev) => [...prev.slice(-2), { id, kind, message }]);
    window.setTimeout(
      () => setToasts((prev) => prev.filter((toast) => toast.id !== id)),
      kind === 'error' ? 8000 : 4000,
    );
  };

  // 启动时拉取项目列表；超过 300ms 才显示骨架，避免快速返回时闪烁。
  useEffect(() => {
    if (bridgeMissing) return;
    let cancelled = false;
    const skeletonTimer = window.setTimeout(() => {
      if (!cancelled) setShowSkeleton(true);
    }, 300);
    void (async () => {
      setPhase('loading');
      setShowSkeleton(false);
      setLoadError(null);
      try {
        const result = await services.useCases.listProjects();
        window.clearTimeout(skeletonTimer);
        if (cancelled) return;
        if (result.ok) {
          setProjects(result.value);
          setPhase('ready');
        } else {
          setLoadError(result.error);
          setPhase('error');
        }
      } catch (unknown) {
        window.clearTimeout(skeletonTimer);
        if (cancelled) return;
        setLoadError(
          unknown instanceof Error
            ? { code: 'SYSTEM_UNEXPECTED', message: unknown.message, traceId: services.ids.nextTraceId(), retryable: true }
            : makeUnavailable(services.ids.nextTraceId()),
        );
        setPhase('error');
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(skeletonTimer);
    };
  }, [bridgeMissing, reloadNonce, services]);

  // 当前选中仍存在时保持；否则回退到第一个可用项目（派生，不在 effect 内回写）。
  const selected = useMemo(() => {
    if (selectedDir !== null) {
      const match = projects.find((project) => project.dir === selectedDir);
      if (match !== undefined) return match;
    }
    return projects.find((project) => project.status === 'ok') ?? null;
  }, [projects, selectedDir]);

  const openProject = async (dir: string, intent?: WelcomePageIntent) => {
    const result = await services.useCases.openProject({ dir });
    if (result.ok) {
      if (intent === undefined) onOpened(result.value);
      else onOpened(result.value, intent);
    } else {
      setPageError(result.error);
    }
  };

  const handleSelect = (project: ManagedProjectSummary) => setSelectedDir(project.dir);
  const handleOpen = (project: ManagedProjectSummary) => void openProject(project.dir);
  const handleOpenScript = (project: ManagedProjectSummary, fileName: string) =>
    void openProject(project.dir, { scriptFileName: fileName });
  const handleCreateScript = (project: ManagedProjectSummary) =>
    void openProject(project.dir, { openNewScript: true });

  const openCreateDialog = () => {
    setName('');
    setParentDir('');
    setPageError(null);
    setDialog('create');
  };

  const handleOpenExisting = async () => {
    if (bridgeMissing) {
      setPageError(makeUnavailable(services.ids.nextTraceId()));
      return;
    }
    const picked = await services.chooseDirectory('选择项目文件夹');
    if (!picked.ok) {
      setPageError(picked.error);
      return;
    }
    if (picked.value.path === null) return;
    const result = await services.useCases.openProject({ dir: picked.value.path });
    if (result.ok) onOpened(result.value);
    else setPageError(result.error);
  };

  const handleChooseParent = async () => {
    const picked = await services.chooseDirectory('选择项目父目录');
    if (picked.ok && picked.value.path !== null) setParentDir(picked.value.path);
  };

  const handleSubmitCreate = async () => {
    const trimmedName = name.trim();
    const trimmedDir = parentDir.trim();
    if (trimmedName.length === 0 || trimmedDir.length === 0) {
      setPageError(makeInvalidInput(services.ids.nextTraceId(), '请填写项目名称与父目录。'));
      return;
    }
    setBusy(true);
    const result = await services.useCases.createProject({ parentDir: trimmedDir, name: trimmedName });
    setBusy(false);
    if (result.ok) onOpened(result.value);
    else setPageError(result.error);
  };

  const menuProject = projects.find((project) => project.dir === menu?.dir) ?? null;
  const menuEntries: readonly MenuEntry[] =
    menuProject === null
      ? []
      : [
          { id: 'open', label: '打开', disabled: menuProject.status !== 'ok' },
          { id: 'rename', label: '重命名' },
          { id: 'reveal', label: '在文件夹中显示' },
          { id: 'delete', label: '删除', danger: true, separatorBefore: true },
        ];

  const revealProject = async (project: ManagedProjectSummary) => {
    const result = await services.useCases.revealProject({ dir: project.dir });
    if (!result.ok) pushToast(result.error.message, 'error');
  };

  const handleMenuSelect = (id: string) => {
    if (menuProject === null) return;
    setMenu(null);
    if (id === 'open') {
      void openProject(menuProject.dir);
    } else if (id === 'rename') {
      setRenameTarget(menuProject);
      setRenameName(menuProject.name);
      setRenameError(null);
      setDialog('rename');
    } else if (id === 'reveal') {
      void revealProject(menuProject);
    } else if (id === 'delete') {
      setDeleteTarget(menuProject);
      setDialog('delete');
    }
  };

  const renameCheck = validateProjectName(renameName.trim());
  const renameValid = renameCheck.ok;

  const handleSubmitRename = async () => {
    if (renameTarget === null) return;
    const check = validateProjectName(renameName.trim());
    if (!check.ok) {
      setRenameError(
        makeInvalidInput(services.ids.nextTraceId(), '项目名不合法：1–80 字，不能为 . 或 ..，也不能以点开头。'),
      );
      return;
    }
    setBusy(true);
    const result = await services.useCases.renameProject({ dir: renameTarget.dir, name: check.name });
    setBusy(false);
    if (result.ok) {
      setDialog('none');
      setRenameTarget(null);
      pushToast('已重命名项目', 'info');
      reload();
    } else {
      setRenameError(result.error);
    }
  };

  const handleConfirmDelete = async () => {
    if (deleteTarget === null) return;
    setDeleting(true);
    const result = await services.useCases.trashProject({ dir: deleteTarget.dir });
    setDeleting(false);
    if (result.ok) {
      const payload: TrashProjectPayload = result.value;
      setDialog('none');
      setDeleteTarget(null);
      pushToast(payload.trashed ? '已移动到 .trash' : '已从项目列表移除', 'info');
      reload();
    } else {
      pushToast(result.error.message, 'error');
    }
  };

  const loadTrash = async () => {
    setTrashPhase('loading');
    setTrashError(null);
    setTrashActionError(null);
    try {
      const result = await services.useCases.listTrashedProjects();
      if (result.ok) {
        setTrashItems(result.value);
        setTrashPhase('ready');
      } else {
        setTrashError(result.error);
        setTrashPhase('error');
      }
    } catch (unknown) {
      setTrashError(
        unknown instanceof Error
          ? { code: 'SYSTEM_UNEXPECTED', message: unknown.message, traceId: services.ids.nextTraceId(), retryable: true }
          : makeUnavailable(services.ids.nextTraceId()),
      );
      setTrashPhase('error');
    }
  };

  const openTrash = () => {
    setTrashOpen(true);
    void loadTrash();
  };

  const handleRestore = async (trashedId: string) => {
    if (restoringId !== null) return;
    setRestoringId(trashedId);
    setTrashActionError(null);
    const result = await services.useCases.restoreTrashedProject({ trashedId });
    setRestoringId(null);
    if (result.ok) {
      pushToast('已恢复项目', 'info');
      reload();
      void loadTrash();
    } else {
      setTrashActionError(result.error);
    }
  };

  const renderSkeleton = () => (
    <div className="home-skeleton" aria-hidden="true">
      <div className="home-grid">
        {[0, 1, 2].map((index) => (
          <div key={index} data-testid="home-skeleton-card" className="home-skeleton-card" />
        ))}
      </div>
      <div className="home-skeleton-list">
        {[0, 1].map((index) => (
          <div key={index} data-testid="home-skeleton-row" className="home-skeleton-row" />
        ))}
      </div>
    </div>
  );

  return (
    <div className="home-page" data-testid="welcome-page">
      <header className="home-topbar">
        <div className="home-brand">
          <span className="home-brand-mark" aria-hidden="true" />
          <span className="home-brand-name">{APP_NAME}</span>
        </div>
        <div className="home-topbar-actions">
          <Button testId="create-project-button" kind="primary" onClick={openCreateDialog}>
            <PlusIcon size={16} />
            新建项目
          </Button>
          <span className="home-avatar" aria-hidden="true">
            纸
          </span>
        </div>
      </header>

      <main className="home-main">
        <div className="home-content">
          {pageError !== null ? <ErrorBanner error={pageError} onRetry={() => setPageError(null)} /> : null}
          <div className="home-heading-row">
            <h1 className="home-heading">我的项目</h1>
            <div className="home-heading-actions">
              <Button testId="open-project-button" onClick={handleOpenExisting}>
                打开项目…
              </Button>
              <Button testId="trash-button" onClick={openTrash}>
                回收站
              </Button>
            </div>
          </div>

          {phase === 'error' && loadError !== null ? (
            <ErrorBanner error={loadError} onRetry={reload} testId="project-list-error-banner" />
          ) : phase === 'loading' && showSkeleton ? (
            renderSkeleton()
          ) : phase === 'ready' ? (
            projects.length === 0 ? (
              <div className="home-empty">
                <h2 className="home-empty-title">还没有项目</h2>
                <p className="home-empty-hint">创建一个项目，开始整理你的剧本。</p>
                <Button testId="create-project-empty-button" kind="primary" onClick={openCreateDialog}>
                  新建项目
                </Button>
              </div>
            ) : (
              <>
                <div className="home-grid">
                  {projects.map((project) => (
                    <ProjectCard
                      key={project.dir}
                      project={project}
                      selected={selected?.dir === project.dir}
                      nowMs={nowMs}
                      onSelect={handleSelect}
                      onOpen={handleOpen}
                      onMenu={(event, target) => {
                        const rect = event.currentTarget.getBoundingClientRect();
                        setMenu({ dir: target.dir, x: rect.right, y: rect.bottom });
                      }}
                    />
                  ))}
                </div>
                {selected !== null && selected.status === 'ok' ? (
                  <ProjectScriptList
                    project={selected}
                    nowMs={nowMs}
                    onOpenScript={handleOpenScript}
                    onCreateScript={handleCreateScript}
                  />
                ) : null}
              </>
            )
          ) : null}

          {bridgeMissing ? <p className="home-bridge-hint">请从桌面应用中打开本页面，或重启应用。</p> : null}
        </div>
      </main>

      {menu !== null && menuProject !== null ? (
        <Menu
          items={menuEntries}
          onSelect={handleMenuSelect}
          onClose={() => setMenu(null)}
          position={menu}
          testId="project-card-menu"
          ariaLabel="项目操作菜单"
        />
      ) : null}

      {dialog === 'create' ? (
        <Dialog
          testId="create-project-dialog"
          title="新建项目"
          onClose={() => setDialog('none')}
          footer={
            <>
              <Button testId="create-project-cancel" onClick={() => setDialog('none')}>
                取消
              </Button>
              <Button
                testId="create-project-confirm"
                kind="primary"
                disabled={busy || name.trim().length === 0 || parentDir.trim().length === 0}
                onClick={handleSubmitCreate}
              >
                创建
              </Button>
            </>
          }
        >
          <label className="form-field">
            <span className="form-label">项目名称</span>
            <input
              data-testid="project-name-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="例如：第一集剧本"
            />
          </label>
          <label className="form-field">
            <span className="form-label">父目录</span>
            <div className="form-row">
              <input
                data-testid="project-parent-input"
                value={parentDir}
                onChange={(event) => setParentDir(event.target.value)}
                placeholder="项目文件夹所在的上级目录"
              />
              <Button testId="choose-parent-button" onClick={handleChooseParent}>
                选择文件夹…
              </Button>
            </div>
          </label>
        </Dialog>
      ) : null}

      {dialog === 'rename' && renameTarget !== null ? (
        <Dialog
          testId="rename-project-dialog"
          title="重命名项目"
          onClose={() => setDialog('none')}
          footer={
            <>
              <Button onClick={() => setDialog('none')}>取消</Button>
              <Button
                testId="rename-project-confirm"
                kind="primary"
                disabled={busy || !renameValid}
                onClick={handleSubmitRename}
              >
                保存
              </Button>
            </>
          }
        >
          <label className="form-field">
            <span className="form-label">项目名称</span>
            <input
              data-testid="rename-project-input"
              value={renameName}
              onChange={(event) => setRenameName(event.target.value)}
            />
          </label>
          {renameError !== null ? <ErrorBanner error={renameError} /> : null}
        </Dialog>
      ) : null}

      {dialog === 'delete' && deleteTarget !== null ? (
        <Dialog
          testId="delete-project-dialog"
          title="删除项目"
          onClose={() => setDialog('none')}
          footer={
            <>
              <Button onClick={() => setDialog('none')}>取消</Button>
              <Button
                testId="delete-project-confirm"
                kind="danger"
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                删除
              </Button>
            </>
          }
        >
          <p className="home-delete-text">
            将把「{deleteTarget.name}」移动到父目录的 .trash 文件夹中，之后可在该项目文件夹中找到并恢复；磁盘文件不会被立即删除。
          </p>
        </Dialog>
      ) : null}

      {trashOpen ? (
        <Dialog
          testId="project-trash-dialog"
          title="回收站"
          size="form"
          onClose={() => setTrashOpen(false)}
          footer={
            <Button testId="project-trash-close-button" onClick={() => setTrashOpen(false)}>
              关闭
            </Button>
          }
        >
          {trashPhase === 'loading' ? (
            <p data-testid="project-trash-loading" className="dialog-hint">
              正在加载回收站…
            </p>
          ) : trashPhase === 'error' ? (
            <div data-testid="project-trash-error" role="alert" className="error-banner">
              <div className="error-banner-hint">{trashError?.message ?? '加载回收站失败'}</div>
              <Button testId="project-trash-retry-button" onClick={loadTrash}>
                重试
              </Button>
            </div>
          ) : trashItems.length === 0 ? (
            <p data-testid="project-trash-empty" className="dialog-hint">
              回收站中没有项目
            </p>
          ) : (
            <>
              {trashActionError !== null ? (
                <p data-testid="project-trash-action-error" role="alert" className="dialog-hint">
                  {trashActionError.message}
                </p>
              ) : null}
              <ul className="trash-list">
                {trashItems.map((item) => (
                  <li
                    key={item.id}
                    data-testid="project-trash-item"
                    data-trashed-id={item.id}
                    className="trash-item"
                  >
                    <div className="trash-item-info">
                      <span className="trash-item-name">{item.name}</span>
                      <span className="trash-item-meta">
                        {new Date(item.deletedAtMs).toLocaleString()}
                      </span>
                      <span className="trash-item-status" data-recoverable={item.recoverable}>
                        {item.recoverable ? '可恢复' : '不可恢复'}
                      </span>
                    </div>
                    <Button
                      testId="project-trash-restore-button"
                      disabled={restoringId !== null || !item.recoverable}
                      onClick={() => void handleRestore(item.id)}
                    >
                      恢复
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Dialog>
      ) : null}

      <ToastQueue
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((toast) => toast.id !== id))}
      />
    </div>
  );
}

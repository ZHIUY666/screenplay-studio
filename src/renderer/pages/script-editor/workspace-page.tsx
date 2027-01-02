import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createAppError } from '@application/errors';
import {
  createAutosaveController,
  type AutosaveController,
} from '@application/use-cases/script/autosave-script';
import { createEmptyScreenplay, type Screenplay } from '@core/model/screenplay';
import { parseRoughDraft, convertScreenplayToDraft, type DraftParseResult } from '@core/import';
import { serializeScreenplay } from '@core/screenplay-format';
import { deriveScenes } from '@core/model/derive-scenes';
import { countScreenplayWords } from '@core/model/word-count';
import { paginate, US_FEATURE_PRESET, type LayoutDocument } from '@core/layout';
import {
  localDateKey,
  normalizeDailyGoal,
  recordDailyWords,
  type DailyWritingRecord,
} from '@core/stats/daily-writing';
import {
  persistDailyWords,
  readDailyGoal,
  readDailyWriting,
  readFontScale,
  writeDailyGoal,
  writeFontScale,
} from '@renderer/features/script-editor/preferences';
import {
  NARROW_WIDTH_PX,
  persistCollapsed,
  readInitialCollapsed,
} from '@renderer/features/sidebar/sidebar-preferences';
import {
  nextEditorFontScale,
  type EditorFontScale,
} from '@renderer/features/script-editor/typography';
import { isCommandId, COMMAND_CATALOG, type CommandId } from '@shared/command-catalog';
import { APP_NAME } from '@shared/constants';
import { matchesShortcut } from '@shared/shortcut';
import { isSafeScriptFileName } from '@shared/file-name';
import {
  err,
  type BackupInfo,
  type DraftFilePayload,
  type FileStamp,
  type ManagedProjectSummary,
  type ScriptSummary,
} from '@shared/types';
import type { AppError } from '@shared/errors';
import { useAppStore, type ActiveDocument } from '@renderer/stores/app-store';
import { useServices } from '@renderer/services/services-context';
import type { ImportDraftElement } from '@renderer/services/use-cases';
import { Button } from '@renderer/ui/button';
import { IconButton } from '@renderer/ui/icon-button';
import { Menu, type MenuEntry } from '@renderer/ui/menu';
import { ChevronDownIcon, MoreHorizontalIcon, PanelLeftIcon, PlusIcon } from '@renderer/ui/icons';
import { EditorStatusBar } from '@renderer/pages/script-editor/editor-status-bar';
import { ToastQueue, type ToastItem } from '@renderer/ui/toast';
import { RepairView } from '@renderer/pages/script-editor/repair-view';
import { EditorErrorBoundary } from '@renderer/pages/script-editor/editor-error-boundary';
import { NewScriptDialog } from '@renderer/features/project/new-script-dialog';
import { ImportDraftDialog } from '@renderer/features/project/import-draft-dialog';
import { RenameScriptDialog } from '@renderer/features/project/rename-script-dialog';
import { DeleteConfirmDialog } from '@renderer/features/project/delete-confirm-dialog';
import { ScriptTrashDialog } from '@renderer/features/project/script-trash-dialog';
import { ConflictDialog } from '@renderer/features/project/conflict-dialog';
import {
  VersionsDialog,
  type VersionPreviewState,
} from '@renderer/features/project/versions-dialog';
import { ShortcutsDialog } from '@renderer/features/project/shortcuts-dialog';
import {
  DiagnosticsDialog,
  type DiagnosticsSettingKey,
} from '@renderer/features/project/diagnostics-dialog';
import { PaginatedPreview } from '@renderer/features/export/paginated-preview/PaginatedPreview';
import { renderPrintHtml } from '@renderer/features/export/print-view';
import { stripScriptExtension } from '@renderer/features/project/file-name-utils';
import {
  ScriptEditor,
  type ScriptEditorHandle,
  type EditorSelectionInfo,
} from '@renderer/features/script-editor';
import { SceneNavigator } from '@renderer/features/script-editor/components/SceneNavigator';
import {
  StoryboardPage,
  type StoryboardPageHandle,
} from '@renderer/pages/storyboard/storyboard-page';
import { WritingStatsPanel } from '@renderer/features/project/writing-stats-panel';
import { useAgentOptional } from '@renderer/features/agent/use-agent';
import { PluginProvider } from '@renderer/features/plugins/plugin-context';
import { PluginsEntry } from '@renderer/features/plugins/plugins-entry';
import './workspace.css';

export interface WorkspacePageProps {
  readonly onExit: () => void;
  readonly onOpenOtherProject: () => void;
}

type OpenMenu = 'more' | 'project' | 'script' | null;

interface MenuAnchor {
  readonly x: number;
  readonly y: number;
}

/** 工作区：剧本列表、编辑器、自动保存、冲突 / 备份 / 导出 / 诊断 / 快捷键等全部壳层流程。 */
export function WorkspacePage({ onExit, onOpenOtherProject }: WorkspacePageProps) {
  const services = useServices();
  const agent = useAgentOptional();
  const { state, dispatch } = useAppStore();
  const project = state.project;

  const dir = project?.dir ?? '';
  const projectId = project?.project.id ?? '';

  const [selection, setSelection] = useState<EditorSelectionInfo | null>(null);
  const [versions, setVersions] = useState<readonly BackupInfo[]>([]);
  const [versionsError, setVersionsError] = useState<AppError | null>(null);
  const [versionsSelectedFileName, setVersionsSelectedFileName] = useState<string | null>(null);
  const [versionPreview, setVersionPreview] = useState<VersionPreviewState>({
    status: 'idle',
    versionFileName: null,
  });
  const [versionLabelInput, setVersionLabelInput] = useState('');
  const [versionsActionError, setVersionsActionError] = useState<AppError | null>(null);
  const [versionCreating, setVersionCreating] = useState(false);
  const [versionRestoring, setVersionRestoring] = useState(false);
  const [versionDeleting, setVersionDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [screenplay, setScreenplay] = useState<Screenplay | null>(null);
  const [importPreview, setImportPreview] = useState<{
    draft: DraftParseResult;
    file: DraftFilePayload;
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<AppError | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);

  const [projectSummaries, setProjectSummaries] = useState<readonly ManagedProjectSummary[]>([]);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor>({ x: 0, y: 0 });
  const [collapsed, setCollapsed] = useState(readInitialCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sceneNavOpen, setSceneNavOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<'script' | 'storyboard'>('script');
  const storyboardPageRef = useRef<StoryboardPageHandle | null>(null);
  const workspaceModeRef = useRef(workspaceMode);
  const [fontScale, setFontScale] = useState<EditorFontScale>(() => readFontScale());
  const [dailyGoal, setDailyGoal] = useState<number>(() => readDailyGoal());
  const [dailyRecord, setDailyRecord] = useState<DailyWritingRecord>(() => readDailyWriting());

  const dailyRecordRef = useRef(dailyRecord);

  const autosaveRef = useRef<AutosaveController | null>(null);
  const latestScreenplayRef = useRef<Screenplay | null>(null);
  const stampRef = useRef<FileStamp | null>(null);
  const activeRef = useRef<ActiveDocument | null>(null);
  const nonceRef = useRef(0);
  const agentNonceRef = useRef(0);
  const editorRef = useRef<ScriptEditorHandle | null>(null);
  const versionPreviewSeqRef = useRef(0);

  const active = state.active;
  const dailyKey = `${projectId}:${active?.scriptId ?? ''}`;

  /** 以当前字数记录当日基线 / 净增量，写回 localStorage；返回更新后的记录。 */
  const applyDailyWords = useCallback(
    (currentWords: number, record: DailyWritingRecord, key?: string): DailyWritingRecord => {
      const today = localDateKey(Date.now());
      // `key` 供打开剧本时显式传入「新剧本」的 `projectId:scriptId`（此时 active 尚未更新）。
      const next = persistDailyWords(record, { today, key: key ?? dailyKey, currentWords });
      dailyRecordRef.current = next.record;
      setDailyRecord(next.record);
      return next.record;
    },
    [dailyKey],
  );

  const pushToast = useCallback(
    (message: string, kind: ToastItem['kind'] = 'info') => {
      const id = services.ids.nextTraceId();
      dispatch({ type: 'PUSH_TOAST', toast: { id, kind, message } });
      const delay = kind === 'error' ? 8000 : 4000;
      setTimeout(() => dispatch({ type: 'DISMISS_TOAST', id }), delay);
    },
    [dispatch, services.ids],
  );

  const refreshScripts = useCallback(async () => {
    const result = await services.useCases.listScripts(dir);
    if (result.ok) dispatch({ type: 'SET_SCRIPTS', scripts: result.value });
  }, [services, dir, dispatch]);

  const disposeAutosave = useCallback(() => {
    autosaveRef.current?.dispose();
    autosaveRef.current = null;
  }, []);

  /** 切换剧本 / 清空活动文档时重置版本管理状态，避免串剧本。 */
  const resetVersionsState = useCallback(() => {
    versionPreviewSeqRef.current += 1;
    setVersions([]);
    setVersionsError(null);
    setVersionsSelectedFileName(null);
    setVersionPreview({ status: 'idle', versionFileName: null });
    setVersionLabelInput('');
    setVersionsActionError(null);
    setVersionCreating(false);
    setVersionRestoring(false);
    setVersionDeleting(false);
  }, []);

  const runSave = useCallback(
    async (screenplay: Screenplay) => {
      const traceId = services.ids.nextTraceId();
      const current = activeRef.current;
      if (autosaveRef.current === null || current === null) {
        return err(createAppError({ code: 'SYSTEM_UNEXPECTED', traceId }));
      }
      if (stampRef.current === null) {
        return err(createAppError({ code: 'SYSTEM_UNEXPECTED', traceId }));
      }
      const expectedStamp = stampRef.current;
      const result = await services.useCases.saveScript({
        dir,
        fileName: current.fileName,
        scriptId: current.scriptId,
        screenplay,
        expectedStamp,
        allowOverwrite: false,
        projectId,
      });
      if (result.ok) {
        stampRef.current = result.value.stamp;
        void refreshScripts();
      }
      return result;
    },
    [services, dir, projectId, refreshScripts],
  );

  /** 离开分镜页前先落盘；仍有未保存 / 冲突内容则阻止切换。 */
  const flushStoryboardGate = useCallback(async (): Promise<boolean> => {
    if (workspaceModeRef.current !== 'storyboard' || storyboardPageRef.current === null)
      return true;
    const saved = await storyboardPageRef.current.flush();
    if (!saved) {
      pushToast('分镜尚未保存，已取消切换', 'error');
      return false;
    }
    return true;
  }, [pushToast]);

  const registerAgentFlushHandler = agent?.registerFlushHandler;
  const setAgentActiveContext = agent?.setActiveContext;

  // 同步当前活动上下文给助手（剧本 / 场次 / 选区）。
  useEffect(() => {
    if (setAgentActiveContext === undefined) return;
    setAgentActiveContext({
      view: workspaceMode === 'storyboard' ? 'storyboard' : 'script',
      scriptFileName: active?.fileName ?? null,
      scriptId: active?.scriptId || null,
      scriptTitle: active?.title ?? null,
      sceneId: selection?.elementId ?? null,
      sceneHeading: selection?.kind ?? null,
      storyboardTitle: active?.title ?? null,
      storyboardExists: active !== null,
      selectionText: null,
    });
  }, [setAgentActiveContext, active, selection, workspaceMode]);

  // 助手写入落盘后的重载逻辑见下方 flushAll / document-changed 效果（依赖 openScript / prepareToLeaveCurrent）。
  const agentNonce = agent?.documentChangedNonce ?? 0;

  /** 分镜页返回剧本编辑台：先落盘分镜，失败则留在分镜页。 */
  const handleBackToScript = useCallback(async () => {
    const ready = await flushStoryboardGate();
    if (!ready) return;
    setWorkspaceMode('script');
  }, [flushStoryboardGate]);

  /** 从分镜面板跳回剧本并定位到指定场次；先落盘分镜，编辑器挂载后重试滚动定位。 */
  const handleOpenScriptScene = useCallback(
    async (sceneId: string) => {
      const ready = await flushStoryboardGate();
      if (!ready) return;
      setWorkspaceMode('script');
      let attempts = 0;
      const scroll = () => {
        if (editorRef.current !== null) {
          editorRef.current.scrollToElement(sceneId, true);
          return;
        }
        attempts += 1;
        if (attempts < 10) window.requestAnimationFrame(scroll);
      };
      window.requestAnimationFrame(scroll);
    },
    [flushStoryboardGate],
  );

  const openScript = useCallback(
    async (fileName: string) => {
      const storyboardReady = await flushStoryboardGate();
      if (!storyboardReady) return;
      disposeAutosave();
      resetVersionsState();
      dispatch({ type: 'SET_LOADING', loading: true });
      const result = await services.useCases.loadScript({ dir, fileName, projectId });
      dispatch({ type: 'SET_LOADING', loading: false });
      if (!result.ok) {
        pushToast(result.error.message, 'error');
        return;
      }
      const outcome = result.value;

      if (outcome.status === 'parse-error') {
        const repairDoc: ActiveDocument = {
          fileName,
          scriptId: '',
          title: stripScriptExtension(fileName),
          stamp: outcome.stamp,
          documentKey: `${fileName}#${++nonceRef.current}`,
          initialScreenplay: createEmptyScreenplay({ id: '', title: '' }),
          repair: {
            rawText: outcome.rawText,
            diagnostics: outcome.diagnostics,
            unsupportedVersion: outcome.unsupportedVersion,
          },
        };
        latestScreenplayRef.current = null;
        setScreenplay(null);
        stampRef.current = outcome.stamp;
        dispatch({ type: 'SET_ACTIVE', active: repairDoc });
        dispatch({ type: 'SET_SAVE_STATUS', status: 'saved', error: null });
        return;
      }

      const doc: ActiveDocument = {
        fileName,
        scriptId: outcome.screenplay.id,
        title: outcome.screenplay.meta.title || stripScriptExtension(fileName),
        stamp: outcome.stamp,
        documentKey: `${fileName}#${++nonceRef.current}`,
        initialScreenplay: outcome.screenplay,
        repair: null,
      };
      latestScreenplayRef.current = outcome.screenplay;
      setScreenplay(outcome.screenplay);
      stampRef.current = outcome.stamp;
      dispatch({ type: 'SET_ACTIVE', active: doc });
      dispatch({ type: 'SET_SAVE_STATUS', status: 'saved', error: null });

      // 打开剧本：当日该 key 无基线时以当前字数建立基线（不把打开旧文件计入今日字数）。
      // 显式传入刚打开的剧本 key（`dailyKey` 来自旧 active，异步更新前仍是上一个剧本）。
      applyDailyWords(
        countScreenplayWords(outcome.screenplay),
        dailyRecordRef.current,
        `${projectId}:${doc.scriptId}`,
      );

      const controller = createAutosaveController({
        delayMs: project?.project.autosaveMs ?? 1200,
        save: (screenplay) => runSave(screenplay),
        onStatusChange: (status, error) => {
          dispatch({ type: 'SET_SAVE_STATUS', status, error: error ?? null });
          if (status === 'conflict') dispatch({ type: 'SET_DIALOG', dialog: 'conflict' });
        },
      });
      autosaveRef.current = controller;
      // 仅真实编辑才触发自动保存：打开旧文件即使内存补齐了缺失 id，也不标脏、不写盘（保持 saved，下次编辑随保存写回）。
    },
    [
      disposeAutosave,
      resetVersionsState,
      flushStoryboardGate,
      dispatch,
      services,
      dir,
      projectId,
      project,
      pushToast,
      runSave,
      applyDailyWords,
    ],
  );

  const handleEditorChange = useCallback(
    (next: Screenplay) => {
      latestScreenplayRef.current = next;
      setScreenplay(next);
      autosaveRef.current?.markDirty(next);
      applyDailyWords(countScreenplayWords(next), dailyRecordRef.current);
    },
    [applyDailyWords],
  );

  const flushNow = useCallback(() => {
    void autosaveRef.current?.flushNow();
  }, []);

  const zoomIn = useCallback(() => {
    setFontScale((prev) => {
      const next = nextEditorFontScale(prev, 1);
      writeFontScale(next);
      return next;
    });
  }, []);

  const zoomOut = useCallback(() => {
    setFontScale((prev) => {
      const next = nextEditorFontScale(prev, -1);
      writeFontScale(next);
      return next;
    });
  }, []);

  const zoomReset = useCallback(() => {
    writeFontScale(100);
    setFontScale(100);
  }, []);

  const cycleZoom = useCallback(() => {
    setFontScale((prev) => {
      const next = nextEditorFontScale(prev, 1);
      writeFontScale(next);
      return next;
    });
  }, []);

  const handleSaveGoal = useCallback((goal: number) => {
    const normalized = normalizeDailyGoal(goal);
    setDailyGoal(normalized);
    writeDailyGoal(normalized);
  }, []);

  const toggleFocusMode = useCallback(() => {
    setFocusMode((prev) => {
      if (!prev) setWorkspaceMode('script');
      return !prev;
    });
  }, []);
  const exitFocusMode = useCallback(() => setFocusMode(false), []);

  const retrySave = useCallback(() => {
    void autosaveRef.current?.retry();
  }, []);

  /**
   * 离开当前剧本（切换 / 重命名 / 退出项目）前先落盘：
   * conflict 打开冲突对话框并阻止；error 或仍有待保存内容则提示并阻止；否则放行。
   */
  const prepareToLeaveCurrent = useCallback(async (): Promise<'ok' | 'blocked'> => {
    if (activeRef.current === null) return 'ok';
    const autosave = autosaveRef.current;
    await autosave?.flushNow();
    if (autosave === null) return 'ok';
    const status = autosave.getStatus();
    if (status === 'conflict') {
      dispatch({ type: 'SET_DIALOG', dialog: 'conflict' });
      pushToast('存在未解决的文件冲突，请先处理', 'error');
      return 'blocked';
    }
    if (status === 'error' || autosave.hasPendingChanges()) {
      const last = autosave.getLastError();
      pushToast(last?.message ?? '当前剧本尚未保存，请稍后再切换', 'error');
      return 'blocked';
    }
    return 'ok';
  }, [dispatch, pushToast]);

  /** 助手启动 / 批准写操作前落盘：先 flush 剧本自动保存，再 flush 分镜；任一失败则不放行。 */
  const flushAll = useCallback(async (): Promise<boolean> => {
    const scriptReady = await prepareToLeaveCurrent();
    if (scriptReady === 'blocked') return false;
    return flushStoryboardGate();
  }, [prepareToLeaveCurrent, flushStoryboardGate]);

  // 向助手注册落盘回调：修改模式启动 / 批准写操作前先 flush 当前剧本与分镜。
  useEffect(() => {
    if (registerAgentFlushHandler === undefined) return;
    registerAgentFlushHandler(flushAll);
    return () => registerAgentFlushHandler(null);
  }, [registerAgentFlushHandler, flushAll]);

  // 助手（含豆包 CLI 修改模式）改完文件后：剧本模式重新拉取列表并重开当前剧本；
  // 分镜模式由 StoryboardPage 的 key=agentNonce 触发重挂载读回。
  useEffect(() => {
    if (agentNonceRef.current === agentNonce) return;
    agentNonceRef.current = agentNonce;
    const activeDoc = activeRef.current;
    if (workspaceModeRef.current === 'storyboard' || activeDoc === null) {
      pushToast('助手已更新项目文件，已重新加载', 'info');
      return;
    }
    void (async () => {
      const ready = await prepareToLeaveCurrent();
      if (ready === 'blocked') {
        pushToast('助手已更新项目文件，但当前剧本存在未保存 / 冲突内容，请处理后手动刷新', 'error');
        return;
      }
      await refreshScripts();
      await openScript(activeDoc.fileName);
      pushToast('助手已更新项目文件，已重新加载', 'info');
    })();
  }, [agentNonce, prepareToLeaveCurrent, refreshScripts, openScript, pushToast]);

  const handleSwitchScript = useCallback(
    async (target: string) => {
      if (activeRef.current?.fileName === target) return;
      const ready = await prepareToLeaveCurrent();
      if (ready === 'blocked') return;
      const storyboardReady = await flushStoryboardGate();
      if (!storyboardReady) return;
      if (window.innerWidth < NARROW_WIDTH_PX) setDrawerOpen(false);
      await openScript(target);
    },
    [prepareToLeaveCurrent, flushStoryboardGate, openScript],
  );

  const handleOpenOtherProject = useCallback(async () => {
    const ready = await prepareToLeaveCurrent();
    if (ready === 'blocked') return;
    const storyboardReady = await flushStoryboardGate();
    if (!storyboardReady) return;
    onOpenOtherProject();
  }, [prepareToLeaveCurrent, flushStoryboardGate, onOpenOtherProject]);

  const handleExitProject = useCallback(async () => {
    const ready = await prepareToLeaveCurrent();
    if (ready === 'blocked') return;
    const storyboardReady = await flushStoryboardGate();
    if (!storyboardReady) return;
    onExit();
  }, [prepareToLeaveCurrent, flushStoryboardGate, onExit]);

  // ---- 新建 / 重命名 / 删除 ----

  const handleCreateScript = useCallback(
    async (title: string, fileName: string) => {
      setBusy(true);
      const result = await services.useCases.createScript({ dir, title, fileName });
      setBusy(false);
      if (result.ok) {
        dispatch({ type: 'SET_DIALOG', dialog: 'none' });
        await refreshScripts();
        await openScript(fileName);
        pushToast('剧本已创建', 'info');
      } else {
        pushToast(result.error.message, 'error');
      }
    },
    [services, dir, dispatch, refreshScripts, openScript, pushToast],
  );

  // ---- 粗稿导入 ----

  const handleStartImportDraft = useCallback(async () => {
    if (importing) return;
    const picked = await services.useCases.pickDraft();
    if (!picked.ok) {
      pushToast(picked.error.message, 'error');
      return;
    }
    const file = picked.value;
    if (file === null) return;

    if (file.format === 'screenplay') {
      const converted = convertScreenplayToDraft(file.text);
      if (!converted.ok) {
        pushToast(converted.message, 'error');
        return;
      }
      if (converted.draft.elements.length === 0) {
        pushToast(converted.draft.issues[0]?.message ?? '原生剧本中没有可导入的元素', 'error');
        return;
      }
      setImportError(null);
      setImportPreview({ draft: converted.draft, file });
      return;
    }

    const parsed = parseRoughDraft(file.text, { format: file.format, fileName: file.fileName });
    if (parsed.elements.length === 0) {
      pushToast(parsed.issues[0]?.message ?? '粗稿中没有可导入的内容', 'error');
      return;
    }
    setImportError(null);
    setImportPreview({ draft: parsed, file });
  }, [services, importing, pushToast]);

  const handleImportConfirm = useCallback(
    async (payload: { title: string; elements: readonly ImportDraftElement[] }) => {
      if (importing) return;
      setImporting(true);
      setImportError(null);
      const ready = await prepareToLeaveCurrent();
      if (ready === 'blocked') {
        setImporting(false);
        setImportError(
          createAppError({
            code: 'SAVE_FAILED',
            traceId: services.ids.nextTraceId(),
            message: '当前剧本尚未保存，请先处理后再导入',
          }),
        );
        return;
      }
      const result = await services.useCases.importDraft({
        dir,
        title: payload.title,
        elements: payload.elements,
      });
      if (!result.ok) {
        setImporting(false);
        setImportError(result.error);
        return;
      }
      setImporting(false);
      setImportPreview(null);
      setImportError(null);
      await refreshScripts();
      await openScript(result.value.summary.fileName);
      pushToast('已导入剧本', 'info');
    },
    [importing, prepareToLeaveCurrent, services, dir, refreshScripts, openScript, pushToast],
  );

  const handleImportCancel = useCallback(() => {
    if (importing) return;
    setImportPreview(null);
    setImportError(null);
  }, [importing]);

  const handleRenameScript = useCallback(
    async (newTitle: string, newFileName: string) => {
      const current = activeRef.current;
      if (current === null) return;
      const ready = await prepareToLeaveCurrent();
      if (ready === 'blocked') return;
      setBusy(true);
      const expectedStamp = stampRef.current ?? current.stamp;
      const result = await services.useCases.renameScript({
        dir,
        fileName: current.fileName,
        newFileName,
        newTitle,
        expectedStamp,
      });
      setBusy(false);
      if (result.ok) {
        const renamedScreenplay = result.value.screenplay;
        const renamedFileName = result.value.summary.fileName;
        stampRef.current = result.value.stamp;
        dispatch({ type: 'SET_DIALOG', dialog: 'none' });
        // 同步运行时文档与编辑器 base（documentKey 不变，由编辑器同步 meta），避免后续自动保存写回旧标题。
        const renamed: ActiveDocument = {
          ...current,
          fileName: renamedFileName,
          title: renamedScreenplay.meta.title || stripScriptExtension(renamedFileName),
          stamp: result.value.stamp,
          initialScreenplay: renamedScreenplay,
        };
        latestScreenplayRef.current = renamedScreenplay;
        setScreenplay(renamedScreenplay);
        activeRef.current = renamed;
        dispatch({ type: 'SET_ACTIVE', active: renamed });
        await refreshScripts();
        pushToast('已重命名', 'info');
      } else {
        pushToast(result.error.message, 'error');
      }
    },
    [services, dir, dispatch, prepareToLeaveCurrent, refreshScripts, pushToast],
  );

  const handleDeleteScript = useCallback(async () => {
    const current = activeRef.current;
    if (current === null) return;
    setBusy(true);
    const result = await services.useCases.deleteScript({ dir, fileName: current.fileName });
    setBusy(false);
    if (result.ok) {
      dispatch({ type: 'SET_DIALOG', dialog: 'none' });
      disposeAutosave();
      resetVersionsState();
      dispatch({ type: 'CLEAR_ACTIVE' });
      latestScreenplayRef.current = null;
      setScreenplay(null);
      await refreshScripts();
      pushToast('已移入回收站', 'info');
    } else {
      pushToast(result.error.message, 'error');
    }
  }, [services, dir, dispatch, disposeAutosave, resetVersionsState, refreshScripts, pushToast]);

  // ---- 版本管理 ----

  /** 拉取版本列表；失败记录列表错误并返回 null。 */
  const fetchVersions = useCallback(async (): Promise<readonly BackupInfo[] | null> => {
    const current = activeRef.current;
    if (current === null || current.scriptId === '') return null;
    const result = await services.projects.listBackups({
      dir,
      scriptId: current.scriptId,
      traceId: services.ids.nextTraceId(),
    });
    if (!result.ok) {
      setVersionsError(result.error);
      return null;
    }
    setVersionsError(null);
    return result.value;
  }, [services, dir]);

  /** 选中版本并加载只读预览；用序号丢弃过期响应，避免切换/关闭后状态串写。 */
  const handleSelectVersion = useCallback(
    async (fileName: string) => {
      const current = activeRef.current;
      if (current === null || current.scriptId === '') return;
      const seq = ++versionPreviewSeqRef.current;
      setVersionsSelectedFileName(fileName);
      setVersionPreview({ status: 'loading', versionFileName: fileName });
      const result = await services.useCases.recoverBackup({
        dir,
        scriptId: current.scriptId,
        backupFileName: fileName,
      });
      if (seq !== versionPreviewSeqRef.current) return;
      if (result.ok) {
        setVersionPreview({
          status: 'ready',
          versionFileName: fileName,
          screenplay: result.value.screenplay,
        });
      } else {
        setVersionPreview({ status: 'error', versionFileName: fileName, error: result.error });
      }
    },
    [services, dir],
  );

  /** 刷新列表并选中指定版本（缺省回退第一项）；用于创建 / 删除后刷新。 */
  const refreshVersions = useCallback(
    async (preferredFileName?: string | null) => {
      const list = await fetchVersions();
      if (list === null) return;
      setVersions(list);
      const preferred = list.find((version) => version.fileName === preferredFileName);
      const next = preferred ?? list[0] ?? null;
      if (next === undefined || next === null) {
        versionPreviewSeqRef.current += 1;
        setVersionsSelectedFileName(null);
        setVersionPreview({ status: 'idle', versionFileName: null });
      } else {
        await handleSelectVersion(next.fileName);
      }
    },
    [fetchVersions, handleSelectVersion],
  );

  const openVersions = useCallback(async () => {
    const current = activeRef.current;
    if (current === null || current.scriptId === '') return;
    setVersionsError(null);
    setVersionsActionError(null);
    setVersionLabelInput('');
    const list = await fetchVersions();
    if (list === null) {
      versionPreviewSeqRef.current += 1;
      setVersionsSelectedFileName(null);
      setVersionPreview({ status: 'idle', versionFileName: null });
      dispatch({ type: 'SET_DIALOG', dialog: 'versions' });
      return;
    }
    setVersions(list);
    const first = list[0]?.fileName ?? null;
    dispatch({ type: 'SET_DIALOG', dialog: 'versions' });
    if (first !== null) {
      await handleSelectVersion(first);
    } else {
      versionPreviewSeqRef.current += 1;
      setVersionsSelectedFileName(null);
      setVersionPreview({ status: 'idle', versionFileName: null });
    }
  }, [fetchVersions, handleSelectVersion, dispatch]);

  const handleCreateVersion = useCallback(async () => {
    const current = activeRef.current;
    if (current === null || current.scriptId === '') return;
    setVersionsActionError(null);
    const prepared = await prepareToLeaveCurrent();
    if (prepared === 'blocked') return;
    setVersionCreating(true);
    const label = versionLabelInput.trim() === '' ? null : versionLabelInput.trim();
    const result = await services.useCases.createScriptVersion({
      dir,
      scriptId: current.scriptId,
      fileName: current.fileName,
      label,
    });
    setVersionCreating(false);
    if (result.ok) {
      setVersionLabelInput('');
      pushToast('已保存版本', 'info');
      await refreshVersions(result.value.fileName);
    } else {
      setVersionsActionError(result.error);
    }
  }, [prepareToLeaveCurrent, services, dir, versionLabelInput, pushToast, refreshVersions]);

  const handleRestoreVersion = useCallback(
    async (fileName: string) => {
      const current = activeRef.current;
      if (current === null) return;
      const prepared = await prepareToLeaveCurrent();
      if (prepared === 'blocked') return;
      setVersionRestoring(true);
      const result = await services.useCases.recoverBackup({
        dir,
        scriptId: current.scriptId,
        backupFileName: fileName,
      });
      setVersionRestoring(false);
      if (!result.ok) {
        setVersionsActionError(result.error);
        return;
      }
      // 恢复文本与当前文档文本相同 → 不标脏、不触发自动保存（无真实修改），仅提示已切换。
      const currentScreenplay = latestScreenplayRef.current ?? current.initialScreenplay;
      const unchanged = result.value.text === serializeScreenplay(currentScreenplay);
      const restored: ActiveDocument = {
        ...current,
        documentKey: `${current.fileName}#${++nonceRef.current}`,
        initialScreenplay: result.value.screenplay,
      };
      latestScreenplayRef.current = result.value.screenplay;
      setScreenplay(result.value.screenplay);
      dispatch({ type: 'SET_ACTIVE', active: restored });
      autosaveRef.current?.reset();
      dispatch({ type: 'SET_DIALOG', dialog: 'none' });
      if (unchanged) {
        pushToast('已切换到该版本', 'info');
      } else {
        autosaveRef.current?.markDirty(result.value.screenplay);
        pushToast('已切换到该版本，将自动保存', 'info');
      }
    },
    [prepareToLeaveCurrent, services, dir, dispatch, pushToast],
  );

  const handleDeleteVersion = useCallback(
    async (fileName: string) => {
      const current = activeRef.current;
      if (current === null || current.scriptId === '') return;
      setVersionsActionError(null);
      setVersionDeleting(true);
      const result = await services.useCases.deleteScriptVersion({
        dir,
        scriptId: current.scriptId,
        versionFileName: fileName,
      });
      setVersionDeleting(false);
      if (!result.ok) {
        setVersionsActionError(result.error);
        return;
      }
      pushToast('已删除版本', 'info');
      const removedIndex = versions.findIndex((version) => version.fileName === fileName);
      const list = await fetchVersions();
      if (list === null) return;
      setVersions(list);
      const next = list[Math.min(removedIndex, list.length - 1)] ?? null;
      if (next === null) {
        versionPreviewSeqRef.current += 1;
        setVersionsSelectedFileName(null);
        setVersionPreview({ status: 'idle', versionFileName: null });
      } else {
        await handleSelectVersion(next.fileName);
      }
    },
    [services, dir, pushToast, versions, fetchVersions, handleSelectVersion],
  );

  // ---- 冲突 ----

  const handleConflictReload = useCallback(() => {
    const current = activeRef.current;
    dispatch({ type: 'SET_DIALOG', dialog: 'none' });
    if (current !== null) void openScript(current.fileName);
  }, [dispatch, openScript]);

  const handleConflictOverwrite = useCallback(async () => {
    const current = activeRef.current;
    const screenplay = latestScreenplayRef.current ?? current?.initialScreenplay;
    if (current === null || screenplay === undefined) return;
    const expectedStamp = stampRef.current ?? current.stamp;
    const result = await services.useCases.saveScript({
      dir,
      fileName: current.fileName,
      scriptId: current.scriptId,
      screenplay,
      expectedStamp,
      allowOverwrite: true,
      projectId,
    });
    if (result.ok) {
      stampRef.current = result.value.stamp;
      autosaveRef.current?.reset();
      dispatch({ type: 'SET_SAVE_STATUS', status: 'saved', error: null });
      dispatch({ type: 'SET_DIALOG', dialog: 'none' });
      pushToast('已用当前版本覆盖', 'info');
    } else {
      pushToast(result.error.message, 'error');
    }
  }, [services, dir, projectId, dispatch, pushToast]);

  const handleConflictSaveCopy = useCallback(
    async (newFileName: string) => {
      const current = activeRef.current;
      const screenplay = latestScreenplayRef.current ?? current?.initialScreenplay;
      if (current === null || screenplay === undefined) return;
      if (!isSafeScriptFileName(newFileName)) {
        pushToast('副本文件名不合法', 'error');
        return;
      }
      const text = serializeScreenplay(screenplay);
      const result = await services.projects.createScript({
        dir,
        fileName: newFileName,
        text,
        traceId: services.ids.nextTraceId(),
      });
      if (result.ok) {
        dispatch({ type: 'SET_DIALOG', dialog: 'none' });
        await refreshScripts();
        await openScript(newFileName);
        pushToast('已另存副本', 'info');
      } else {
        pushToast(result.error.message, 'error');
      }
    },
    [services, dir, dispatch, refreshScripts, openScript, pushToast],
  );

  // ---- 导出 ----

  const handleExportPdf = useCallback(async () => {
    const screenplay = latestScreenplayRef.current ?? active?.initialScreenplay;
    if (!screenplay || active?.repair !== null) return;
    const layoutDoc: LayoutDocument = paginate(screenplay, US_FEATURE_PRESET, services.measurer);
    const html = renderPrintHtml(layoutDoc, US_FEATURE_PRESET);
    const suggestedFileName = `${stripScriptExtension(active.fileName)}.pdf`;
    setExporting(true);
    const result = await services.useCases.exportPdf({ html, suggestedFileName });
    setExporting(false);
    if (result.ok) {
      pushToast(
        result.value.filePath === null ? '已取消导出' : `已导出 PDF：${result.value.filePath}`,
        'info',
      );
    } else {
      pushToast(result.error.message, 'error');
    }
  }, [services, active, pushToast]);

  const handleExportDiagnostics = useCallback(async () => {
    setExporting(true);
    const result = await services.useCases.exportDiagnostics();
    setExporting(false);
    if (result.ok) {
      pushToast(
        result.value.filePath === null ? '已取消导出' : `诊断包：${result.value.filePath}`,
        'info',
      );
    } else {
      pushToast(result.error.message, 'error');
    }
  }, [services, pushToast]);

  const handleToggleSetting = useCallback(
    (key: DiagnosticsSettingKey, value: boolean) => {
      dispatch({ type: 'SET_SETTINGS', patch: { [key]: value } });
      void services.bridge?.app.updateSettings({ [key]: value });
    },
    [dispatch, services.bridge],
  );

  // ---- 项目切换 / 在文件夹中显示 ----

  const refreshProjectSummaries = useCallback(async () => {
    const result = await services.useCases.listProjects();
    if (result.ok) setProjectSummaries(result.value);
    else pushToast(result.error.message, 'error');
  }, [services, pushToast]);

  const handleSwitchProject = useCallback(
    async (summary: ManagedProjectSummary) => {
      const ready = await prepareToLeaveCurrent();
      if (ready === 'blocked') return;
      const storyboardReady = await flushStoryboardGate();
      if (!storyboardReady) return;
      const opened = await services.useCases.openProject({ dir: summary.dir });
      if (opened.ok) dispatch({ type: 'ENTER_PROJECT', project: opened.value });
      else pushToast(opened.error.message, 'error');
    },
    [prepareToLeaveCurrent, flushStoryboardGate, services, dispatch, pushToast],
  );

  const handleRevealProject = useCallback(async () => {
    if (project === null) return;
    const result = await services.useCases.revealProject({ dir: project.dir });
    if (!result.ok) pushToast(result.error.message, 'error');
  }, [services, project, pushToast]);

  // ---- 菜单开合 ----

  const openMenuAt = useCallback((menu: Exclude<OpenMenu, null>, anchor: MenuAnchor) => {
    setOpenMenu(menu);
    setMenuAnchor(anchor);
  }, []);

  const closeMenu = useCallback(() => setOpenMenu(null), []);

  const anchorFromEvent = (event: React.MouseEvent): MenuAnchor => ({
    x: event.clientX,
    y: event.clientY,
  });

  const handleToggleSidebar = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      persistCollapsed(next);
      setDrawerOpen(!next && window.innerWidth < NARROW_WIDTH_PX);
      return next;
    });
  }, []);

  const closeDrawer = useCallback(() => {
    setCollapsed(true);
    setDrawerOpen(false);
    persistCollapsed(true);
  }, []);

  // ---- 命令分发 ----

  const dispatchCommand = useCallback(
    (cmd: CommandId) => {
      const meta = COMMAND_CATALOG.find((m) => m.id === cmd);
      if (meta === undefined) return;
      if (meta.scope === 'editor') {
        editorRef.current?.executeCommand(cmd);
        return;
      }
      switch (cmd) {
        case 'script.save':
          flushNow();
          break;
        case 'script.new':
          dispatch({ type: 'SET_DIALOG', dialog: 'new-script' });
          break;
        case 'project.open':
          void handleOpenOtherProject();
          break;
        case 'file.exportPdf':
          void handleExportPdf();
          break;
        case 'view.toggleSceneNavigator':
          setSceneNavOpen((prev) => !prev);
          break;
        case 'view.toggleFocusMode':
          toggleFocusMode();
          break;
        case 'view.writingStats':
          setStatsOpen((prev) => !prev);
          break;
        case 'view.zoomIn':
          zoomIn();
          break;
        case 'view.zoomOut':
          zoomOut();
          break;
        case 'view.zoomReset':
          zoomReset();
          break;
        case 'help.shortcuts':
          dispatch({ type: 'SET_DIALOG', dialog: 'shortcuts' });
          break;
        default:
          break;
      }
    },
    [
      dispatch,
      flushNow,
      handleOpenOtherProject,
      handleExportPdf,
      toggleFocusMode,
      zoomIn,
      zoomOut,
      zoomReset,
    ],
  );

  useEffect(() => {
    const bridge = services.bridge;
    if (bridge === null) return;
    const unsub = bridge.events.onMenuCommand((cmd: string) => {
      if (isCommandId(cmd)) dispatchCommand(cmd);
    });
    return unsub;
  }, [services.bridge, dispatchCommand]);

  // 浏览器开发模式兜底：无 bridge 时自己匹配 app 作用域快捷键。
  useEffect(() => {
    if (services.bridge !== null) return;
    const onKey = (event: KeyboardEvent) => {
      for (const meta of COMMAND_CATALOG) {
        if (meta.scope !== 'app') continue;
        if (meta.shortcuts.some((binding) => matchesShortcut(event, binding, 'win32'))) {
          event.preventDefault();
          dispatchCommand(meta.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [services.bridge, dispatchCommand]);

  // 专注模式：Esc 退出（有模态对话框打开时不拦截）；焦点在编辑器外也由 window 监听兜底。
  useEffect(() => {
    if (!focusMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (state.dialog !== 'none') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        exitFocusMode();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusMode, state.dialog, exitFocusMode]);

  // 关闭保护：有待保存或 error / conflict 时阻止直接卸载。
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      const pending = autosaveRef.current?.hasPendingChanges() ?? false;
      if (
        activeRef.current !== null &&
        (pending || state.saveStatus === 'error' || state.saveStatus === 'conflict')
      ) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [state.saveStatus]);

  // 用 layout effect 同步最新值：DOM 提交后立即生效，
  // 避免刚打开剧本 / 切换模式就立刻点击版本管理等按钮时异步回调读到旧 ref。
  useLayoutEffect(() => {
    activeRef.current = active;
    workspaceModeRef.current = workspaceMode;
  }, [active, workspaceMode]);

  useEffect(() => () => disposeAutosave(), [disposeAutosave]);

  // 待处理导航：进入项目后自动打开指定剧本 / 新建剧本对话框，消费后清空。
  // 打开剧本会驱动编辑器挂载与 store 状态更新，属于进入项目后的一次性导航副作用，
  // 不参与常规渲染态派生。
  useEffect(() => {
    if (state.pendingScriptFileName !== null) {
      const match = state.scripts.find((script) => script.fileName === state.pendingScriptFileName);
      if (match !== undefined) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void openScript(match.fileName);
      }
      dispatch({ type: 'CLEAR_PENDING_NAVIGATION' });
      return;
    }
    if (state.pendingDialog === 'new-script') {
      dispatch({ type: 'SET_DIALOG', dialog: 'new-script' });
      dispatch({ type: 'CLEAR_PENDING_NAVIGATION' });
    }
  }, [state.pendingScriptFileName, state.pendingDialog, state.scripts, dispatch, openScript]);

  const todayWords = useMemo(() => {
    const latest = screenplay ?? active?.initialScreenplay ?? null;
    if (latest === null) return 0;
    return recordDailyWords(dailyRecord, {
      today: dailyRecord.date,
      key: dailyKey,
      currentWords: countScreenplayWords(latest),
    }).todayWords;
  }, [dailyRecord, screenplay, active, dailyKey]);

  const statsPages = useMemo(() => {
    if (!statsOpen) return null;
    const latest = screenplay ?? active?.initialScreenplay ?? null;
    if (latest === null) return null;
    try {
      return paginate(latest, US_FEATURE_PRESET, services.measurer).pages.length;
    } catch {
      return null;
    }
  }, [statsOpen, screenplay, active, services.measurer]);

  const layout: LayoutDocument | null = useMemo(() => {
    if (!state.previewVisible) return null;
    const latest = screenplay ?? active?.initialScreenplay ?? null;
    if (latest === null) return null;
    return paginate(latest, US_FEATURE_PRESET, services.measurer);
  }, [state.previewVisible, active, screenplay, services.measurer]);

  const latestElements = screenplay?.elements ?? active?.initialScreenplay.elements ?? [];
  const elementCount = latestElements.length;
  const sceneCount = deriveScenes(latestElements).length;
  const existingNames = state.scripts.map((s: ScriptSummary) => s.fileName);

  if (project === null) return null;

  const repairView = active !== null && active.repair !== null;
  const modeDisabled = active === null || active.repair !== null || active.scriptId === '';
  const effectiveMode = modeDisabled ? 'script' : workspaceMode;

  if (effectiveMode === 'storyboard' && active !== null && !repairView) {
    return (
      <>
        <StoryboardPage
          key={`${active.scriptId}:${agentNonce}`}
          ref={storyboardPageRef}
          active={active}
          screenplay={screenplay ?? active.initialScreenplay}
          scripts={state.scripts}
          dir={dir}
          projectName={project.project.name}
          locked={agent?.locked ?? false}
          onBack={() => void handleBackToScript()}
          onSwitchScript={(fileName) => void handleSwitchScript(fileName)}
          onToast={pushToast}
          onOpenScriptScene={handleOpenScriptScene}
        />
        <ToastQueue
          toasts={state.toasts}
          onDismiss={(id) => dispatch({ type: 'DISMISS_TOAST', id })}
        />
      </>
    );
  }

  const moreEntries: MenuEntry[] = [
    { id: 'save-now-button', label: '立即保存', testId: 'save-now-button' },
    {
      id: 'rename-script-button',
      label: '重命名剧本',
      testId: 'rename-script-button',
      disabled: active === null || active.repair !== null,
    },
    { id: 'import-draft-menu-item', label: '导入剧本…', testId: 'import-draft-menu-item' },
    { id: 'reveal-project-button', label: '在文件夹中显示', testId: 'reveal-project-button' },
    {
      id: 'toggle-preview-button',
      label: state.previewVisible ? '关闭预览' : '分页预览',
      testId: 'toggle-preview-button',
    },
    {
      id: 'scene-nav-menu-item',
      label: '场景导航',
      testId: 'scene-nav-menu-item',
      disabled: active === null || active.repair !== null,
    },
    {
      id: 'writing-stats-menu-item',
      label: '写作统计',
      testId: 'writing-stats-menu-item',
    },
    {
      id: 'focus-mode-button',
      label: focusMode ? '退出专注模式' : '进入专注模式',
      testId: 'focus-mode-button',
    },
    {
      id: 'renumber-scenes-button',
      label: '重排场号',
      testId: 'renumber-scenes-button',
      disabled: active === null || active.repair !== null,
    },
    {
      id: 'versions-button',
      label: '版本管理…',
      testId: 'versions-menu-button',
      disabled: active === null || active.scriptId === '',
    },
    { id: 'diagnostics-button', label: '诊断信息', testId: 'diagnostics-button' },
    { id: 'more-shortcuts-button', label: '快捷键', testId: 'more-shortcuts-button' },
    {
      id: 'delete-script-button',
      label: '删除剧本',
      testId: 'delete-script-button',
      danger: true,
      disabled: active === null,
      separatorBefore: true,
    },
  ];

  const projectEntries: MenuEntry[] = [
    ...projectSummaries.map((summary) => ({
      id: `project-switch-${summary.dir}`,
      label: summary.name,
      testId: 'project-switch-item',
      dataDir: summary.dir,
      disabled: summary.status !== 'ok',
      ...(summary.dir === project.dir ? { hint: '当前' } : {}),
    })),
    { id: 'project-switch-create', label: '新建项目…', testId: 'project-switch-create' },
  ];

  const scriptEntries: MenuEntry[] = [
    {
      id: 'rename-script-button',
      label: '重命名剧本',
      testId: 'rename-script-button',
      disabled: active === null || active.repair !== null,
    },
    {
      id: 'versions-button',
      label: '版本管理…',
      testId: 'versions-menu-button',
      disabled: active === null || active.scriptId === '',
    },
    {
      id: 'delete-script-button',
      label: '删除剧本',
      testId: 'delete-script-button',
      danger: true,
      disabled: active === null,
    },
  ];

  const handleMoreSelect = (id: string) => {
    closeMenu();
    switch (id) {
      case 'save-now-button':
        flushNow();
        break;
      case 'rename-script-button':
        dispatch({ type: 'SET_DIALOG', dialog: 'rename-script' });
        break;
      case 'import-draft-menu-item':
        void handleStartImportDraft();
        break;
      case 'reveal-project-button':
        void handleRevealProject();
        break;
      case 'toggle-preview-button':
        dispatch({ type: 'TOGGLE_PREVIEW' });
        break;
      case 'scene-nav-menu-item':
        dispatchCommand('view.toggleSceneNavigator');
        break;
      case 'writing-stats-menu-item':
        setStatsOpen((prev) => !prev);
        break;
      case 'focus-mode-button':
        toggleFocusMode();
        break;
      case 'renumber-scenes-button':
        dispatchCommand('element.renumberScenes');
        break;
      case 'versions-button':
        void openVersions();
        break;
      case 'diagnostics-button':
        dispatch({ type: 'SET_DIALOG', dialog: 'diagnostics' });
        break;
      case 'more-shortcuts-button':
        dispatch({ type: 'SET_DIALOG', dialog: 'shortcuts' });
        break;
      case 'delete-script-button':
        dispatch({ type: 'SET_DIALOG', dialog: 'delete-confirm' });
        break;
      default:
        break;
    }
  };

  const handleProjectSelect = (id: string) => {
    closeMenu();
    if (id === 'project-switch-create') {
      void handleExitProject();
      return;
    }
    const summary = projectSummaries.find((item) => `project-switch-${item.dir}` === id);
    if (summary !== undefined) void handleSwitchProject(summary);
  };

  const handleScriptMenuSelect = (id: string) => {
    closeMenu();
    switch (id) {
      case 'rename-script-button':
        dispatch({ type: 'SET_DIALOG', dialog: 'rename-script' });
        break;
      case 'versions-button':
        void openVersions();
        break;
      case 'delete-script-button':
        dispatch({ type: 'SET_DIALOG', dialog: 'delete-confirm' });
        break;
      default:
        break;
    }
  };

  const isNarrow = typeof window !== 'undefined' && window.innerWidth < NARROW_WIDTH_PX;
  const showDrawerOverlay = !collapsed && isNarrow && drawerOpen;

  return (
    <PluginProvider dir={dir || null} activeScriptId={active?.scriptId ?? null} pageKind="script">
    <div
      className="workspace"
      data-testid="project-workspace"
      data-sidebar={collapsed ? 'collapsed' : 'open'}
      data-focus-mode={focusMode ? 'true' : undefined}
    >
      <header className="ws-topbar" role="banner">
        <div className="ws-topbar-left">
          <IconButton
            testId="sidebar-toggle-button"
            label={collapsed ? '展开侧栏' : '收起侧栏'}
            onClick={handleToggleSidebar}
            ariaHasPopup="menu"
            ariaExpanded={!collapsed}
          >
            <PanelLeftIcon />
          </IconButton>
          {focusMode ? (
            <button
              type="button"
              data-testid="focus-mode-exit-button"
              className="btn btn-default btn-sm ws-focus-exit"
              onClick={exitFocusMode}
            >
              退出专注模式
            </button>
          ) : null}
          {focusMode ? (
            <span className="ws-focus-title" data-testid="focus-mode-title">
              {active?.title ?? '未选择剧本'}
            </span>
          ) : null}
          <nav className="ws-breadcrumb" aria-label="面包屑">
            <span className="ws-breadcrumb-root">{APP_NAME}</span>
            <span className="ws-breadcrumb-sep" aria-hidden="true">
              /
            </span>
            <span className="ws-breadcrumb-project" title={project.project.name}>
              {project.project.name}
            </span>
            <span className="ws-breadcrumb-sep" aria-hidden="true">
              /
            </span>
            <span className="ws-breadcrumb-current">{active?.title ?? '未选择剧本'}</span>
          </nav>
        </div>
        <div className="ws-topbar-actions">
          <PluginsEntry />
          {agent !== null ? (
            <Button testId="agent-toggle-button" size="sm" onClick={agent.togglePanel}>
              助手
            </Button>
          ) : null}
          <Button
            testId="storyboard-entry-button"
            size="sm"
            disabled={modeDisabled}
            onClick={() => setWorkspaceMode('storyboard')}
          >
            分镜
          </Button>
          <button
            type="button"
            data-testid="scene-nav-toggle-button"
            className="btn btn-default btn-sm"
            aria-pressed={sceneNavOpen}
            disabled={active === null || active.repair !== null}
            onClick={() => setSceneNavOpen((prev) => !prev)}
          >
            场景导航
          </button>
          <Button
            testId="versions-button"
            size="sm"
            className="ws-versions-button"
            disabled={active === null || active.scriptId === ''}
            onClick={() => void openVersions()}
          >
            版本管理
          </Button>
          <Button
            testId="export-pdf-button"
            size="sm"
            className="ws-export-button"
            disabled={active === null || active.repair !== null || exporting}
            onClick={handleExportPdf}
          >
            导出 PDF
          </Button>
          <IconButton
            testId="more-menu-button"
            label="更多操作"
            ariaHasPopup="menu"
            ariaExpanded={openMenu === 'more'}
            onClick={(event) => openMenuAt('more', anchorFromEvent(event))}
          >
            <MoreHorizontalIcon />
          </IconButton>
        </div>
      </header>

      <div className="ws-body">
        {showDrawerOverlay ? <div className="ws-sidebar-overlay" onClick={closeDrawer} /> : null}
        <aside className="ws-sidebar" role="navigation" aria-label="剧本列表">
          <button
            type="button"
            className="ws-project-switch"
            data-testid="project-switch-button"
            aria-haspopup="menu"
            onClick={(event) => {
              void refreshProjectSummaries();
              openMenuAt('project', anchorFromEvent(event));
            }}
          >
            <span className="ws-project-switch-name" title={project.project.name}>
              {project.project.name}
            </span>
            <ChevronDownIcon />
          </button>

          <div className="ws-script-group-title">剧本</div>
          <div className="ws-script-list">
            {state.scripts.length === 0 ? <p className="ws-script-empty">暂无剧本</p> : null}
            {state.scripts.map((script) => {
              const isActive = active?.fileName === script.fileName;
              return (
                <div
                  key={script.fileName}
                  className="ws-script-row"
                  data-active={isActive ? 'true' : 'false'}
                >
                  <button
                    type="button"
                    className="ws-script-item"
                    data-testid="script-list-item"
                    data-script-file={script.fileName}
                    data-active={isActive ? 'true' : 'false'}
                    aria-current={isActive ? 'true' : undefined}
                    title={script.title}
                    onClick={() => void handleSwitchScript(script.fileName)}
                  >
                    <span className="ws-script-title">{script.title}</span>
                  </button>
                  <IconButton
                    className="ws-script-menu-button"
                    testId="script-item-menu-button"
                    label="更多剧本操作"
                    ariaHasPopup="menu"
                    onClick={(event) => {
                      event.stopPropagation();
                      openMenuAt('script', anchorFromEvent(event));
                    }}
                  >
                    <MoreHorizontalIcon />
                  </IconButton>
                </div>
              );
            })}
          </div>

          <div className="ws-sidebar-footer">
            <Button
              testId="new-script-button"
              size="sm"
              onClick={() => dispatch({ type: 'SET_DIALOG', dialog: 'new-script' })}
            >
              <PlusIcon />
              新建剧本
            </Button>
            <Button
              testId="import-draft-button"
              size="sm"
              className="ws-import-button"
              disabled={importing || busy}
              onClick={() => void handleStartImportDraft()}
            >
              导入剧本…
            </Button>
            <Button
              testId="script-trash-button"
              size="sm"
              onClick={() => setTrashOpen(true)}
            >
              回收站
            </Button>
          </div>
        </aside>

        <main className="ws-main" role="main">
          {active === null ? (
            <div className="ws-empty-state">
              <h2 className="ws-empty-title">开始你的第一个剧本</h2>
              <p className="ws-empty-hint">从左侧剧本列表选择已有剧本，或新建一个剧本开始写作。</p>
              <Button
                testId="empty-new-script-button"
                kind="primary"
                onClick={() => dispatch({ type: 'SET_DIALOG', dialog: 'new-script' })}
              >
                新建剧本
              </Button>
            </div>
          ) : repairView ? (
            <RepairView
              fileName={active.fileName}
              rawText={active.repair.rawText}
              diagnostics={active.repair.diagnostics}
              unsupportedVersion={active.repair.unsupportedVersion}
              onReload={() => void openScript(active.fileName)}
              onBack={() => dispatch({ type: 'CLEAR_ACTIVE' })}
            />
          ) : (
            <EditorErrorBoundary
              getScreenplay={() => latestScreenplayRef.current ?? active?.initialScreenplay ?? null}
              onReload={() => {
                if (activeRef.current !== null) void openScript(activeRef.current.fileName);
              }}
            >
              <div className="ws-editor-area">
                <ScriptEditor
                  ref={editorRef}
                  screenplay={active.initialScreenplay}
                  documentKey={active.documentKey}
                  onChange={handleEditorChange}
                  onSelectionChange={setSelection}
                  fontScale={fontScale}
                  onNotify={(message) => pushToast(message, 'info')}
                />
              </div>
            </EditorErrorBoundary>
          )}

          {effectiveMode === 'script' && state.previewVisible && layout !== null ? (
            <div className="preview-area">
              <PaginatedPreview layout={layout} preset={US_FEATURE_PRESET} />
            </div>
          ) : null}
        </main>

        {sceneNavOpen && active !== null && !repairView ? (
          <SceneNavigator
            screenplay={screenplay ?? active.initialScreenplay}
            activeElementId={selection?.elementId ?? null}
            onJump={(elementId) => editorRef.current?.scrollToElement(elementId, true)}
            onMoveUp={(startIndex) => editorRef.current?.moveScene(startIndex, 'up')}
            onMoveDown={(startIndex) => editorRef.current?.moveScene(startIndex, 'down')}
            onDuplicate={(startIndex) => editorRef.current?.duplicateScene(startIndex)}
            onDelete={(startIndex) => editorRef.current?.deleteScene(startIndex)}
            onReorder={(fromStartIndex, targetStartIndex, position) =>
              editorRef.current?.moveSceneTo(fromStartIndex, targetStartIndex, position)
            }
            onClose={() => setSceneNavOpen(false)}
          />
        ) : null}
      </div>

      <EditorStatusBar
        active={active}
        selection={selection}
        screenplay={screenplay}
        onOpenShortcuts={() => dispatch({ type: 'SET_DIALOG', dialog: 'shortcuts' })}
        onOpenStats={() => setStatsOpen(true)}
        fontScale={fontScale}
        onCycleZoom={cycleZoom}
        saveStatus={state.saveStatus}
        saveError={state.saveError}
        fileName={active?.fileName}
        title={active?.title}
        elementCount={elementCount}
        sceneCount={sceneCount}
        onRetrySave={retrySave}
        onOpenConflict={() => dispatch({ type: 'SET_DIALOG', dialog: 'conflict' })}
      />

      {statsOpen && (
        <WritingStatsPanel
          screenplay={screenplay ?? active?.initialScreenplay ?? null}
          pages={statsPages}
          todayWords={todayWords}
          goal={dailyGoal}
          onSaveGoal={handleSaveGoal}
          onClose={() => setStatsOpen(false)}
        />
      )}

      <ToastQueue
        toasts={state.toasts}
        onDismiss={(id) => dispatch({ type: 'DISMISS_TOAST', id })}
      />

      {openMenu === 'more' ? (
        <Menu
          testId="more-menu"
          ariaLabel="更多操作"
          items={moreEntries}
          position={menuAnchor}
          onSelect={handleMoreSelect}
          onClose={closeMenu}
        />
      ) : null}
      {openMenu === 'project' ? (
        <Menu
          testId="project-switch-menu"
          ariaLabel="项目切换"
          items={projectEntries}
          position={menuAnchor}
          onSelect={handleProjectSelect}
          onClose={closeMenu}
        />
      ) : null}
      {openMenu === 'script' ? (
        <Menu
          testId="script-item-menu"
          ariaLabel="剧本操作"
          items={scriptEntries}
          position={menuAnchor}
          onSelect={handleScriptMenuSelect}
          onClose={closeMenu}
        />
      ) : null}

      {state.dialog === 'new-script' ? (
        <NewScriptDialog
          existingNames={existingNames}
          busy={busy}
          onCreate={handleCreateScript}
          onCancel={() => dispatch({ type: 'SET_DIALOG', dialog: 'none' })}
        />
      ) : null}
      {importPreview !== null ? (
        <ImportDraftDialog
          draft={importPreview.draft}
          fileName={importPreview.file.fileName}
          format={importPreview.file.format}
          sizeBytes={importPreview.file.sizeBytes}
          existingNames={existingNames}
          busy={importing}
          error={importError}
          onConfirm={(payload) => void handleImportConfirm(payload)}
          onCancel={handleImportCancel}
        />
      ) : null}
      {trashOpen ? (
        <ScriptTrashDialog
          dir={dir}
          onClose={() => setTrashOpen(false)}
          onRestored={() => void refreshScripts()}
          onToast={pushToast}
        />
      ) : null}
      {state.dialog === 'rename-script' && active !== null ? (
        <RenameScriptDialog
          currentTitle={active.title}
          currentFileName={active.fileName}
          existingNames={existingNames}
          busy={busy}
          onConfirm={handleRenameScript}
          onCancel={() => dispatch({ type: 'SET_DIALOG', dialog: 'none' })}
        />
      ) : null}
      {state.dialog === 'delete-confirm' && active !== null ? (
        <DeleteConfirmDialog
          fileName={active.fileName}
          busy={busy}
          onConfirm={handleDeleteScript}
          onCancel={() => dispatch({ type: 'SET_DIALOG', dialog: 'none' })}
        />
      ) : null}
      {state.dialog === 'versions' ? (
        <VersionsDialog
          versions={versions}
          error={versionsError}
          selectedFileName={versionsSelectedFileName}
          onSelect={(fileName) => void handleSelectVersion(fileName)}
          preview={versionPreview}
          labelInput={versionLabelInput}
          onLabelInputChange={setVersionLabelInput}
          creating={versionCreating}
          actionError={versionsActionError}
          restoring={versionRestoring}
          deleting={versionDeleting}
          onRestore={(fileName) => void handleRestoreVersion(fileName)}
          onDelete={(fileName) => void handleDeleteVersion(fileName)}
          onCreate={() => void handleCreateVersion()}
          canCreate={active !== null && active.scriptId !== ''}
          onClose={() => dispatch({ type: 'SET_DIALOG', dialog: 'none' })}
        />
      ) : null}
      {state.dialog === 'conflict' ? (
        <ConflictDialog
          error={state.saveError}
          suggestedCopyName={
            active ? `${stripScriptExtension(active.fileName)}-副本.screenplay` : '副本.screenplay'
          }
          onReload={handleConflictReload}
          onOverwrite={handleConflictOverwrite}
          onSaveCopy={handleConflictSaveCopy}
          onClose={() => dispatch({ type: 'SET_DIALOG', dialog: 'none' })}
        />
      ) : null}
      {state.dialog === 'diagnostics' ? (
        <DiagnosticsDialog
          appInfo={state.appInfo}
          settings={state.settings}
          onToggleSetting={handleToggleSetting}
          onExport={handleExportDiagnostics}
          onClose={() => dispatch({ type: 'SET_DIALOG', dialog: 'none' })}
          exporting={exporting}
        />
      ) : null}
      {state.dialog === 'shortcuts' ? (
        <ShortcutsDialog onClose={() => dispatch({ type: 'SET_DIALOG', dialog: 'none' })} />
      ) : null}
    </div>
    </PluginProvider>
  );
}

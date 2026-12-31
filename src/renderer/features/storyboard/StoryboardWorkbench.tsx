import {
  forwardRef,
  Fragment,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { DragEvent, MouseEvent as ReactMouseEvent } from 'react';
import {
  applyStoryboardImport,
  breakdownScene,
  buildCsvTemplate,
  buildStoryboardPrintHtml,
  buildStoryboardView,
  CAMERA_MOVES,
  CAMERA_MOVE_LABELS,
  createEmptyStoryboard,
  createShot,
  deleteShots,
  duplicateShot,
  EMPTY_STORYBOARD_FILTER,
  filterStoryboardView,
  formatDurationHuman,
  isStoryboardFilterActive,
  matchImportScenes,
  moveShotsRelative,
  moveShotsToScene,
  moveShotWithinGroup,
  nextShotNo,
  parseClipboardShots,
  parseStoryboard,
  parseStoryboardImport,
  reorderShot,
  renumberShots,
  sceneSnapshotFor,
  serializeStoryboard,
  serializeStoryboardCsv,
  serializeStoryboardXlsx,
  setStoryboardTitle,
  SHOT_SIZES,
  SHOT_SIZE_LABELS,
  storyboardDurationStats,
  syncStoryboardWithScreenplay,
  UNLINKED_DURATION_KEY,
  updateShot,
  type ImportSceneMatch,
  type ParsedStoryboardImport,
  type ShotCandidate,
  type Storyboard,
  type StoryboardDiagnostic,
  type StoryboardFilter,
  type StoryboardGroup,
  type StoryboardImportDiagnostic,
  type StoryboardShot,
  type StoryboardView,
} from '@core/storyboard';
import type { Screenplay } from '@core/model/screenplay';
import type { AppError } from '@shared/errors';
import { createAppError } from '@application/errors';
import type {
  BackupInfo,
  FileStamp,
  PdfExportPayload,
  Result,
  StoryboardAssetPayload,
  StoryboardExportPayload,
  StoryboardImagePayload,
  StoryboardImportPayload,
  StoryboardSaveAsset,
  StoryboardSavePayload,
} from '@shared/types';
import { Button } from '@renderer/ui/button';
import { Menu, type MenuEntry } from '@renderer/ui/menu';
import { useServices } from '@renderer/services/services-context';
import {
  createStoryboardAutosaveController,
  type StoryboardAutosaveController,
  type StoryboardSaveStatus,
} from './storyboard-autosave';
import { ShotCard, type CardDragState } from './shot-card';
import { ShotInspector, type InspectorScene } from './shot-inspector';
import { StoryboardImportDialog, type ImportMode } from './storyboard-import-dialog';
import { StoryboardBreakdownDialog } from './storyboard-breakdown-dialog';
import { StoryboardExportMenu, type StoryboardExportAction } from './export-menu';
import {
  StoryboardVersionsDialog,
  type StoryboardVersionPreviewState,
} from './storyboard-versions-dialog';
import { useStoryboardHistory } from './use-storyboard-history';
import { isInlineTextField, normalizeDuration, type InlineEditField } from './inline-edit';
import './storyboard.css';

/** 暴露给壳层的命令式接口：切换剧本 / 退出前等待落盘。 */
export interface StoryboardWorkbenchHandle {
  readonly flush: () => Promise<boolean>;
  readonly addShot: () => void;
  readonly renumber: () => void;
  readonly startImport: () => void;
  readonly exportFile: (kind: 'storyboard' | 'csv' | 'template') => Promise<void>;
  readonly exportPdf: () => void;
  readonly exportXlsx: () => Promise<void>;
  readonly commitTitle: (draft: string) => void;
  readonly setActiveTarget: (target: string) => void;
  readonly openVersions: () => void;
}

/** 场次导航条目：由创作台上抛给独立分镜页面壳层渲染。 */
export interface StoryboardRailItem {
  readonly key: string;
  readonly target: string;
  readonly sceneId: string | null;
  readonly label: string;
  readonly count: number;
}

export interface StoryboardWorkbenchProps {
  readonly dir: string;
  readonly scriptId: string;
  readonly screenplay: Screenplay;
  readonly scriptTitle: string;
  readonly onToast: (message: string, kind: 'info' | 'error') => void;
  /** 由独立分镜页面壳层提供顶栏 / 侧栏 / 底栏时，创作台不再渲染内部工具栏与场次栏。 */
  readonly embedded?: boolean;
  /** 保存状态 / 统计 / 标题 / 场次导航上抛（embedded 模式由壳层渲染对应 chrome）。 */
  readonly onSaveStatusChange?: (status: StoryboardSaveStatus, error: AppError | null) => void;
  readonly onStatsChange?: (stats: {
    readonly totalShots: number;
    readonly sceneGroupsWithShots: number;
    readonly totalSec: number;
  }) => void;
  readonly onTitleChange?: (title: string) => void;
  readonly onRailChange?: (items: readonly StoryboardRailItem[], activeTarget: string) => void;
  /** 从分镜面板跳回剧本并定位到指定场次（可选；未提供时跳转按钮保持禁用逻辑）。 */
  readonly onOpenScriptScene?: ((sceneId: string) => void | Promise<void>) | undefined;
  /** 助手写盘期间锁定：阻止 Delete 等编辑快捷键（默认 false；独立分镜页由壳层传入）。 */
  readonly locked?: boolean;
}

const AUTOSAVE_DELAY_MS = 800;
const DND_MIME = 'application/x-storyboard-shot-id';
const UNLINKED_KEY = '__unlinked__';

type LoadState = 'loading' | 'ready' | 'parse-error' | 'load-error';

interface ImportDialogState {
  readonly payload: StoryboardImportPayload;
  readonly parsed: ParsedStoryboardImport | null;
  readonly parseDiagnostics: readonly StoryboardImportDiagnostic[] | null;
  readonly matches: readonly ImportSceneMatch[];
}

interface BreakdownDialogState {
  readonly sceneId: string | null;
  readonly candidates: readonly ShotCandidate[];
}

interface DropTarget {
  readonly shotId: string;
  readonly position: 'before' | 'after';
}

interface ShotContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly anchorShotId: string;
  readonly variant: 'gap' | 'row';
}

/** 文件名净化：去掉路径分隔符与 Windows 非法文件名字符，空回退「分镜」。 */
function safeBase(input: string): string {
  const cleaned = input.replace(/[\\/:*?"<>|]/gu, '').trim();
  return cleaned === '' ? '分镜' : cleaned;
}

/** 二进制字节流分块转 base64：单块不超过 32K，避免 `String.fromCharCode` 栈溢出。 */
function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function groupKeyOf(group: StoryboardGroup): string {
  return group.kind === 'scene' ? group.sceneId : UNLINKED_KEY;
}

/** 判断事件目标是否位于可编辑控件（输入框 / 文本域 / 下拉 / 富文本），这类控件内保留原生按键行为。 */
function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (el === null) return false;
  return (
    el.isContentEditable ||
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT'
  );
}

/** Delete 删除快捷键不响应任何修饰键组合（Ctrl/Cmd/Alt/Shift + Delete 均交还原生行为）。 */
function hasDeleteShortcutModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
}

/** 分镜创作台：加载 / 自动保存 / 分组镜头表 / 编辑面板 / 导入导出编排；业务规则全部走 core 纯函数。 */
export const StoryboardWorkbench = forwardRef<StoryboardWorkbenchHandle, StoryboardWorkbenchProps>(
  function StoryboardWorkbench(
    {
      dir,
      scriptId,
      screenplay,
      scriptTitle,
      onToast,
      embedded = false,
      onSaveStatusChange,
      onStatsChange,
      onTitleChange,
      onRailChange,
      onOpenScriptScene,
      locked = false,
    },
    ref,
  ) {
    const services = useServices();

    const [loadState, setLoadState] = useState<LoadState>('loading');
    const [storyboard, setStoryboard] = useState<Storyboard | null>(null);
    const [parseDiagnostics, setParseDiagnostics] = useState<
      readonly StoryboardDiagnostic[] | null
    >(null);
    const [loadError, setLoadError] = useState<AppError | null>(null);
    const [saveStatus, setSaveStatus] = useState<StoryboardSaveStatus>('saved');
    const [saveError, setSaveError] = useState<AppError | null>(null);

    const [assets, setAssets] = useState<Readonly<Record<string, string>>>({});
    const [missingAssets, setMissingAssets] = useState<ReadonlySet<string>>(new Set());
    const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
    const [multiSelected, setMultiSelected] = useState<ReadonlySet<string>>(new Set());
    const [activeTarget, setActiveTarget] = useState<string>(() => {
      const first = screenplay.elements.find((element) => element.kind === 'sceneHeading');
      return first?.id ?? 'unlinked';
    });
    const [batchMoveTarget, setBatchMoveTarget] = useState('');
    const [titleDraft, setTitleDraft] = useState('');

    const [importDialog, setImportDialog] = useState<ImportDialogState | null>(null);
    const [importBusy, setImportBusy] = useState(false);
    const [importError, setImportError] = useState<AppError | null>(null);

    const [dragIds, setDragIds] = useState<readonly string[]>([]);
    const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
    const [shotContextMenu, setShotContextMenu] = useState<ShotContextMenuState | null>(null);
    const [breakdownDialog, setBreakdownDialog] = useState<BreakdownDialogState | null>(null);

    const [versionsOpen, setVersionsOpen] = useState(false);
    const [versions, setVersions] = useState<readonly BackupInfo[]>([]);
    const [versionsListError, setVersionsListError] = useState<AppError | null>(null);
    const [versionsSelectedFileName, setVersionsSelectedFileName] = useState<string | null>(null);
    const [versionPreview, setVersionPreview] = useState<StoryboardVersionPreviewState>({
      status: 'idle',
      versionFileName: null,
    });
    const [versionLabelInput, setVersionLabelInput] = useState('');
    const [versionsActionError, setVersionsActionError] = useState<AppError | null>(null);
    const [versionCreating, setVersionCreating] = useState(false);
    const [versionRestoring, setVersionRestoring] = useState(false);
    const [versionDeleting, setVersionDeleting] = useState(false);
    const versionPreviewSeqRef = useRef(0);

    const [filter, setFilter] = useState<StoryboardFilter>(EMPTY_STORYBOARD_FILTER);
    const [editing, setEditing] = useState<{ shotId: string; field: InlineEditField } | null>(null);
    const history = useStoryboardHistory();
    const historyRef = useRef(history);
    historyRef.current = history;

    const stampRef = useRef<FileStamp | null>(null);
    const lastSavedTextRef = useRef('');
    const storyboardRef = useRef<Storyboard | null>(null);
    const screenplayRef = useRef(screenplay);
    screenplayRef.current = screenplay;
    storyboardRef.current = storyboard;

    const scenes = useMemo<readonly InspectorScene[]>(() => {
      let ordinal = 0;
      return screenplay.elements
        .filter((element) => element.kind === 'sceneHeading')
        .map((element) => {
          ordinal += 1;
          return {
            id: element.id,
            ordinal,
            displayNumber: element.number?.trim() || String(ordinal),
            heading: element.text,
          };
        });
    }, [screenplay]);

    const shotContextMenuItems = useMemo<readonly MenuEntry[]>(() => {
      if (shotContextMenu === null) return [];
      return shotContextMenu.variant === 'gap'
        ? [{ id: 'insert', label: '新增分镜', testId: 'sb-gap-menu-add-shot' }]
        : [
            { id: 'insert-before', label: '在此镜前新增分镜', testId: 'sb-gap-menu-add-before' },
            { id: 'insert-after', label: '在此镜后新增分镜', testId: 'sb-gap-menu-add-after' },
          ];
    }, [shotContextMenu]);

    const shotContextMenuPosition = useMemo(
      () =>
        shotContextMenu === null ? { x: 0, y: 0 } : { x: shotContextMenu.x, y: shotContextMenu.y },
      [shotContextMenu],
    );

    const loadAssets = useCallback(
      async (sb: Storyboard) => {
        const names = [
          ...new Set(sb.shots.map((shot) => shot.image).filter((x): x is string => x !== null)),
        ];
        const nextAssets: Record<string, string> = {};
        const nextMissing = new Set<string>();
        await Promise.all(
          names.map(async (name) => {
            const res: Result<StoryboardAssetPayload, AppError> =
              await services.useCases.readStoryboardAsset({ dir, scriptId, assetFileName: name });
            if (res.ok) {
              nextAssets[name] = `data:${res.value.mimeType};base64,${res.value.base64}`;
            } else {
              nextMissing.add(name);
            }
          }),
        );
        setAssets(nextAssets);
        setMissingAssets(nextMissing);
      },
      [services, dir, scriptId],
    );

    /** 直接落盘快照（撤销 / 重做恢复时调用，不再记入历史）。 */
    const applySnapshot = useCallback((next: Storyboard) => {
      setStoryboard(next);
      autosaveRef.current?.markDirty(next);
    }, []);

    /** 统一编辑入口：记录历史后走自动保存；`mergeKey` 用于同镜头同字段连续输入合并。 */
    const persist = useCallback(
      (next: Storyboard, meta?: { mergeKey?: string | null }) => {
        const prev = storyboardRef.current;
        if (prev !== null) history.record(prev, next, meta?.mergeKey ?? null);
        applySnapshot(next);
      },
      [history, applySnapshot],
    );

    const handleUndo = useCallback(() => {
      const prev = history.undo();
      if (prev !== null) applySnapshot(prev);
    }, [history, applySnapshot]);

    const handleRedo = useCallback(() => {
      const next = history.redo();
      if (next !== null) applySnapshot(next);
    }, [history, applySnapshot]);

    useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => {
        const target = event.target as HTMLElement | null;
        if (target !== null) {
          const tag = target.tagName;
          if (
            target.isContentEditable ||
            tag === 'INPUT' ||
            tag === 'TEXTAREA' ||
            tag === 'SELECT'
          ) {
            return;
          }
        }
        const mod = event.ctrlKey || event.metaKey;
        if (!mod) return;
        if (event.key === 'z' && !event.shiftKey) {
          event.preventDefault();
          handleUndo();
        } else if ((event.key === 'z' && event.shiftKey) || event.key === 'y') {
          event.preventDefault();
          handleRedo();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [handleUndo, handleRedo]);

    const saveStoryboard = useCallback(
      async (sb: Storyboard): Promise<Result<StoryboardSavePayload, AppError>> => {
        const synced = syncStoryboardWithScreenplay(sb, screenplayRef.current);
        const text = serializeStoryboard(synced);
        if (text === lastSavedTextRef.current) {
          return {
            ok: true,
            value: {
              fileName: `${scriptId}.storyboard`,
              stamp: stampRef.current ?? { mtimeMs: 0, size: 0 },
              backupFileName: null,
              savedAtMs: 0,
            },
          };
        }
        const result = await services.useCases.saveStoryboard({
          dir,
          scriptId,
          storyboard: synced,
          expectedStamp: stampRef.current,
          allowOverwrite: false,
          createBackup: false,
        });
        if (result.ok) {
          stampRef.current = result.value.stamp;
          lastSavedTextRef.current = text;
        }
        return result;
      },
      [services, dir, scriptId],
    );

    const autosaveRef = useRef<StoryboardAutosaveController | null>(null);
    if (autosaveRef.current === null) {
      autosaveRef.current = createStoryboardAutosaveController({
        delayMs: AUTOSAVE_DELAY_MS,
        save: saveStoryboard,
        onStatusChange: (status, error) => {
          setSaveStatus(status);
          setSaveError(error ?? null);
          onSaveStatusChange?.(status, error ?? null);
        },
      });
    }

    const reload = useCallback(async () => {
      setLoadState('loading');
      setLoadError(null);
      setParseDiagnostics(null);
      const result = await services.useCases.loadStoryboard({ dir, scriptId, scriptTitle });
      if (!result.ok) {
        setLoadError(result.error);
        setLoadState('load-error');
        return;
      }
      const outcome = result.value;
      if (outcome.status === 'parse-error') {
        setParseDiagnostics(outcome.diagnostics);
        stampRef.current = outcome.stamp;
        setLoadState('parse-error');
        return;
      }
      const synced = syncStoryboardWithScreenplay(outcome.storyboard, screenplayRef.current);
      stampRef.current = outcome.stamp;
      lastSavedTextRef.current = serializeStoryboard(synced);
      setStoryboard(outcome.storyboard);
      setTitleDraft(outcome.storyboard.title);
      setEditing(null);
      historyRef.current.reset();
      setLoadState('ready');
      void loadAssets(outcome.storyboard);
    }, [services, dir, scriptId, scriptTitle, loadAssets]);

    useEffect(() => {
      let cancelled = false;
      void (async () => {
        const result = await services.useCases.loadStoryboard({ dir, scriptId, scriptTitle });
        if (cancelled) return;
        if (!result.ok) {
          setLoadError(result.error);
          setLoadState('load-error');
          return;
        }
        const outcome = result.value;
        if (outcome.status === 'parse-error') {
          setParseDiagnostics(outcome.diagnostics);
          stampRef.current = outcome.stamp;
          setLoadState('parse-error');
          return;
        }
        const synced = syncStoryboardWithScreenplay(outcome.storyboard, screenplayRef.current);
        stampRef.current = outcome.stamp;
        lastSavedTextRef.current = serializeStoryboard(synced);
        setStoryboard(outcome.storyboard);
        setTitleDraft(outcome.storyboard.title);
        setEditing(null);
        historyRef.current.reset();
        setLoadState('ready');
        void loadAssets(outcome.storyboard);
      })();
      return () => {
        cancelled = true;
      };
    }, [services, dir, scriptId, scriptTitle, loadAssets]);

    useEffect(() => () => autosaveRef.current?.dispose(), []);

    const flush = useCallback(async (): Promise<boolean> => {
      await autosaveRef.current?.flushNow();
      const status = autosaveRef.current?.getStatus() ?? 'saved';
      const pending = autosaveRef.current?.hasPendingChanges() ?? false;
      return status !== 'error' && status !== 'conflict' && !pending;
    }, []);

    // ---- 分镜版本管理 ----

    const fetchVersions = useCallback(async (): Promise<readonly BackupInfo[] | null> => {
      const result = await services.useCases.listStoryboardVersions({ dir, scriptId });
      if (!result.ok) {
        setVersionsListError(result.error);
        return null;
      }
      setVersionsListError(null);
      return result.value;
    }, [services, dir, scriptId]);

    /** 选中版本并加载只读预览；用序号丢弃过期响应，避免切换 / 关闭后状态串写。 */
    const handleSelectVersion = useCallback(
      async (fileName: string) => {
        const seq = ++versionPreviewSeqRef.current;
        setVersionsSelectedFileName(fileName);
        setVersionPreview({ status: 'loading', versionFileName: fileName });
        const result = await services.useCases.readStoryboardVersion({
          dir,
          scriptId,
          versionFileName: fileName,
        });
        if (seq !== versionPreviewSeqRef.current) return;
        if (!result.ok) {
          setVersionPreview({ status: 'error', versionFileName: fileName, error: result.error });
          return;
        }
        const parsed = parseStoryboard(result.value.text);
        if (!parsed.ok) {
          setVersionPreview({
            status: 'error',
            versionFileName: fileName,
            error: createAppError({
              code: 'SYSTEM_INVALID_INPUT',
              traceId: 'storyboard-version-preview',
              message: '版本内容已损坏，无法预览',
            }),
          });
          return;
        }
        setVersionPreview({
          status: 'ready',
          versionFileName: fileName,
          storyboard: parsed.storyboard,
        });
      },
      [services, dir, scriptId],
    );

    const openVersions = useCallback(async () => {
      setVersionsListError(null);
      setVersionsActionError(null);
      setVersionLabelInput('');
      const list = await fetchVersions();
      if (list === null) {
        versionPreviewSeqRef.current += 1;
        setVersionsSelectedFileName(null);
        setVersionPreview({ status: 'idle', versionFileName: null });
        setVersionsOpen(true);
        return;
      }
      setVersions(list);
      setVersionsOpen(true);
      const first = list[0]?.fileName ?? null;
      if (first !== null) {
        await handleSelectVersion(first);
      } else {
        versionPreviewSeqRef.current += 1;
        setVersionsSelectedFileName(null);
        setVersionPreview({ status: 'idle', versionFileName: null });
      }
    }, [fetchVersions, handleSelectVersion]);

    const closeVersions = useCallback(() => {
      versionPreviewSeqRef.current += 1;
      setVersionsOpen(false);
      setVersionsActionError(null);
    }, []);

    const handleCreateVersion = useCallback(async () => {
      setVersionsActionError(null);
      const ready = await flush();
      if (!ready) {
        setVersionsActionError(
          createAppError({
            code: 'SYSTEM_UNEXPECTED',
            traceId: 'storyboard-version',
            message: '当前分镜尚未保存成功，无法保存版本',
          }),
        );
        return;
      }
      setVersionCreating(true);
      const label = versionLabelInput.trim() === '' ? null : versionLabelInput.trim();
      const result = await services.useCases.createStoryboardVersion({ dir, scriptId, label });
      setVersionCreating(false);
      if (!result.ok) {
        setVersionsActionError(result.error);
        return;
      }
      setVersionLabelInput('');
      onToast('已保存版本', 'info');
      const list = await fetchVersions();
      if (list === null) return;
      setVersions(list);
      await handleSelectVersion(result.value.fileName);
    }, [flush, services, dir, scriptId, versionLabelInput, onToast, fetchVersions, handleSelectVersion]);

    const handleRestoreVersion = useCallback(
      async (fileName: string) => {
        setVersionsActionError(null);
        const ready = await flush();
        if (!ready) {
          setVersionsActionError(
            createAppError({
              code: 'SYSTEM_UNEXPECTED',
              traceId: 'storyboard-version',
              message: '当前分镜尚未保存成功，已取消切换',
            }),
          );
          return;
        }
        setVersionRestoring(true);
        const result = await services.useCases.restoreStoryboardVersion({
          dir,
          scriptId,
          versionFileName: fileName,
        });
        if (!result.ok) {
          setVersionRestoring(false);
          setVersionsActionError(result.error);
          return;
        }
        const parsed = parseStoryboard(result.value.text);
        if (!parsed.ok) {
          setVersionRestoring(false);
          setVersionsActionError(
            createAppError({
              code: 'SYSTEM_INVALID_INPUT',
              traceId: 'storyboard-version',
              message: '版本内容已损坏，无法切换',
            }),
          );
          return;
        }
        const restored = parsed.storyboard;
        autosaveRef.current?.reset();
        stampRef.current = result.value.stamp;
        storyboardRef.current = restored;
        lastSavedTextRef.current = result.value.text;
        setStoryboard(restored);
        setTitleDraft(restored.title);
        setLoadState('ready');
        setLoadError(null);
        setParseDiagnostics(null);
        setEditing(null);
        historyRef.current.reset();
        setSelectedShotId(null);
        setMultiSelected(new Set());
        setFilter(EMPTY_STORYBOARD_FILTER);
        setDragIds([]);
        setDropTarget(null);
        setShotContextMenu(null);
        setBatchMoveTarget('');
        void loadAssets(restored);
        versionPreviewSeqRef.current += 1;
        setVersionRestoring(false);
        setVersionsOpen(false);
        onToast('已切换到该版本', 'info');
      },
      [flush, services, dir, scriptId, loadAssets, onToast],
    );

    const handleDeleteVersion = useCallback(
      async (fileName: string) => {
        setVersionsActionError(null);
        setVersionDeleting(true);
        const result = await services.useCases.deleteStoryboardVersion({
          dir,
          scriptId,
          versionFileName: fileName,
        });
        setVersionDeleting(false);
        if (!result.ok) {
          setVersionsActionError(result.error);
          return;
        }
        onToast('已删除版本', 'info');
        const removedIndex = versions.findIndex((version) => version.fileName === fileName);
        const list = await fetchVersions();
        if (list === null) return;
        setVersions(list);
        const next = list[Math.min(removedIndex < 0 ? 0 : removedIndex, list.length - 1)] ?? null;
        if (next === null) {
          versionPreviewSeqRef.current += 1;
          setVersionsSelectedFileName(null);
          setVersionPreview({ status: 'idle', versionFileName: null });
        } else {
          await handleSelectVersion(next.fileName);
        }
      },
      [services, dir, scriptId, onToast, versions, fetchVersions, handleSelectVersion],
    );

    const view: StoryboardView | null =
      storyboard !== null ? buildStoryboardView(screenplay, storyboard) : null;

    const filtered = useMemo(
      () => (view === null ? null : filterStoryboardView(view, filter)),
      [view, filter],
    );
    const filterActive = isStoryboardFilterActive(filter);
    const stats = useMemo(() => (view === null ? null : storyboardDurationStats(view)), [view]);

    const groupDurationSec = (group: StoryboardGroup): number => {
      const key = group.kind === 'scene' ? group.sceneId : UNLINKED_DURATION_KEY;
      return stats?.sceneDurations.get(key) ?? 0;
    };

    const selectedShot: StoryboardShot | null =
      storyboard?.shots.find((shot) => shot.id === selectedShotId) ?? null;

    const snapshotForActiveTarget = useCallback((): {
      sceneRef: string | null;
      sceneTitle: string;
      sceneOrdinal: number;
    } | null => {
      if (activeTarget === 'unlinked') return null;
      return sceneSnapshotFor(screenplayRef.current, activeTarget);
    }, [activeTarget]);

    // ---- 镜头操作 ----

    const addShot = useCallback(
      (target?: { sceneRef: string | null; sceneTitle: string; sceneOrdinal: number } | null) => {
        const current = storyboardRef.current;
        if (current === null) return;
        const snapshot = target ?? snapshotForActiveTarget();
        const { storyboard: next, shotId } = createShot(current, {
          sceneRef: snapshot?.sceneRef ?? null,
          sceneTitle: snapshot?.sceneTitle ?? '',
          sceneOrdinal: snapshot?.sceneOrdinal ?? 0,
          newId: () => services.ids.nextShotId(),
          nowMs: Date.now(),
        });
        persist(next);
        setSelectedShotId(shotId);
      },
      [services, persist, snapshotForActiveTarget],
    );

    const applyPatch = useCallback(
      (shotId: string, patch: Partial<Omit<StoryboardShot, 'id'>>) => {
        const current = storyboardRef.current;
        if (current === null) return;
        const patchKeys = Object.keys(patch);
        const mergeKey =
          patchKeys.length === 1 && isInlineTextField(patchKeys[0] as InlineEditField)
            ? `${shotId}:${patchKeys[0]}`
            : null;
        persist(updateShot(current, shotId, patch, Date.now()), { mergeKey });
      },
      [persist],
    );

    /** 内联编辑提交：规范化后进入统一 persist；时长非数字不提交。 */
    const commitInlineEdit = useCallback(
      (shotId: string, field: InlineEditField, raw: string) => {
        const current = storyboardRef.current;
        if (current === null) return;
        const shot = current.shots.find((item) => item.id === shotId);
        if (shot === undefined) return;
        const patch: {
          -readonly [K in keyof Omit<StoryboardShot, 'id'>]?: Omit<StoryboardShot, 'id'>[K];
        } = {};
        if (field === 'durationSec') {
          const duration = normalizeDuration(raw);
          if (duration === null) return;
          patch.durationSec = duration;
        } else if (field === 'shotSize') {
          patch.shotSize = raw as StoryboardShot['shotSize'];
        } else if (field === 'cameraMove') {
          patch.cameraMove = raw as StoryboardShot['cameraMove'];
        } else if (field === 'shotNo') {
          patch.shotNo = raw;
        } else if (field === 'title') {
          patch.title = raw;
        } else if (field === 'description') {
          patch.description = raw;
        } else if (field === 'dialogue') {
          patch.dialogue = raw;
        } else if (field === 'note') {
          patch.note = raw;
        }
        persist(updateShot(current, shotId, patch, Date.now()), {
          mergeKey: isInlineTextField(field) ? `${shotId}:${field}` : null,
        });
        setEditing(null);
      },
      [persist],
    );

    const removeShots = useCallback(
      (ids: readonly string[]) => {
        const current = storyboardRef.current;
        if (current === null || ids.length === 0) return;
        persist(deleteShots(current, ids, Date.now()));
        setSelectedShotId((prev) => (prev !== null && ids.includes(prev) ? null : prev));
        setMultiSelected((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
        setEditing((prev) => (prev !== null && ids.includes(prev.shotId) ? null : prev));
      },
      [persist],
    );

    const duplicateSelected = useCallback(() => {
      const current = storyboardRef.current;
      if (current === null || selectedShotId === null) return;
      const dup = duplicateShot(
        current,
        selectedShotId,
        () => services.ids.nextShotId(),
        Date.now(),
      );
      if (dup === null) return;
      persist(dup.storyboard);
      setSelectedShotId(dup.shotId);
    }, [services, persist, selectedShotId]);

    const moveSelected = useCallback(
      (direction: 'up' | 'down') => {
        const current = storyboardRef.current;
        if (current === null || selectedShotId === null) return;
        const next = moveShotWithinGroup(current, selectedShotId, direction, Date.now());
        if (next !== null) persist(next);
      },
      [persist, selectedShotId],
    );

    const changeScene = useCallback(
      (target: { sceneRef: string | null; sceneTitle: string; sceneOrdinal: number }) => {
        const current = storyboardRef.current;
        if (current === null || selectedShotId === null) return;
        persist(moveShotsToScene(current, [selectedShotId], target, Date.now()));
      },
      [persist, selectedShotId],
    );

    const batchMove = useCallback(
      (target: { sceneRef: string | null; sceneTitle: string; sceneOrdinal: number }) => {
        const current = storyboardRef.current;
        const ids = [...multiSelected];
        if (current === null || ids.length === 0) return;
        persist(moveShotsToScene(current, ids, target, Date.now()));
      },
      [persist, multiSelected],
    );

    const batchDelete = useCallback(() => {
      removeShots([...multiSelected]);
    }, [multiSelected, removeShots]);

    const handleRenumber = useCallback(() => {
      const current = storyboardRef.current;
      if (current === null) return;
      persist(renumberShots(current, screenplayRef.current, Date.now()));
    }, [persist]);

    const applyTitle = useCallback(
      (draft: string) => {
        const current = storyboardRef.current;
        if (current === null) return;
        persist(setStoryboardTitle(current, draft, Date.now()));
      },
      [persist],
    );

    const commitTitle = useCallback(() => {
      applyTitle(titleDraft);
    }, [applyTitle, titleDraft]);

    // ---- 图片 ----

    const pickImage = useCallback(async () => {
      const current = storyboardRef.current;
      if (current === null || selectedShotId === null) return;
      const res = await services.useCases.pickStoryboardImage({
        dir,
        scriptId,
        shotId: selectedShotId,
      });
      if (!res.ok) {
        onToast(res.error.message, 'error');
        return;
      }
      const image: StoryboardImagePayload | null = res.value;
      if (image === null) return;
      applyPatch(selectedShotId, { image: image.assetFileName });
      setAssets((prev) => ({
        ...prev,
        [image.assetFileName]: `data:${image.mimeType};base64,${image.base64}`,
      }));
    }, [services, dir, scriptId, selectedShotId, applyPatch, onToast]);

    const removeImage = useCallback(() => {
      if (selectedShotId === null) return;
      applyPatch(selectedShotId, { image: null });
    }, [selectedShotId, applyPatch]);

    // ---- 拖拽排序 ----

    const dropPositionAt = (event: DragEvent<HTMLElement>): 'before' | 'after' => {
      const rect = event.currentTarget.getBoundingClientRect();
      return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    };

    const handleDragStart = (event: DragEvent<HTMLElement>, shotId: string) => {
      let ids: string[];
      if (multiSelected.has(shotId) && multiSelected.size >= 1) {
        const ordered: string[] = [];
        view?.groups.forEach((group) =>
          group.shots.forEach((shot) => {
            if (multiSelected.has(shot.id)) ordered.push(shot.id);
          }),
        );
        ids = ordered.length > 0 ? ordered : [shotId];
      } else {
        ids = [shotId];
      }
      event.dataTransfer.setData(DND_MIME, JSON.stringify(ids));
      event.dataTransfer.effectAllowed = 'move';
      setDragIds(ids);
      setDropTarget(null);
    };

    const handleDragOver = (event: DragEvent<HTMLElement>, shotId: string) => {
      const types = Array.from(event.dataTransfer.types);
      if (dragIds.length === 0 && !types.includes(DND_MIME)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const position = dropPositionAt(event);
      setDropTarget((prev) =>
        prev?.shotId === shotId && prev.position === position ? prev : { shotId, position },
      );
    };

    const handleDrop = (event: DragEvent<HTMLElement>, targetId: string) => {
      event.preventDefault();
      const current = storyboardRef.current;
      const raw =
        dragIds.length > 0 ? JSON.stringify(dragIds) : event.dataTransfer.getData(DND_MIME);
      let ids: string[];
      try {
        const parsed: unknown = JSON.parse(raw);
        ids = Array.isArray(parsed)
          ? parsed.filter((x): x is string => typeof x === 'string')
          : [raw];
      } catch {
        ids = raw === '' ? [] : [raw];
      }
      if (current === null || ids.length === 0 || ids.includes(targetId)) {
        setDragIds([]);
        setDropTarget(null);
        return;
      }
      const position = dropPositionAt(event);
      const next = moveShotsRelative(current, ids, targetId, position, Date.now());
      if (next !== null) persist(next);
      setDragIds([]);
      setDropTarget(null);
    };

    const handleDragEnd = () => {
      setDragIds([]);
      setDropTarget(null);
    };

    // ---- 导入 ----

    const startImport = useCallback(async () => {
      const picked = await services.useCases.pickStoryboardImport();
      if (!picked.ok) {
        onToast(picked.error.message, 'error');
        return;
      }
      const payload = picked.value;
      if (payload === null) return;
      const parsedResult = parseStoryboardImport({ format: payload.format, text: payload.text });
      if (!parsedResult.ok) {
        setImportDialog({
          payload,
          parsed: null,
          parseDiagnostics: parsedResult.diagnostics,
          matches: [],
        });
        return;
      }
      const matches = matchImportScenes(parsedResult.value.drafts, screenplayRef.current);
      setImportDialog({ payload, parsed: parsedResult.value, parseDiagnostics: null, matches });
      setImportError(null);
    }, [services, onToast]);

    const confirmImport = useCallback(
      async (input: {
        mode: ImportMode;
        sceneChoices: Readonly<Record<string, string | null>>;
      }) => {
        const current = storyboardRef.current;
        const dialog = importDialog;
        if (current === null || dialog === null || dialog.parsed === null) return;
        setImportBusy(true);
        setImportError(null);
        const ready = await flush();
        if (!ready) {
          setImportBusy(false);
          setImportError({
            code: 'SAVE_FAILED',
            message: '分镜尚未保存，请稍后再导入',
            traceId: services.ids.nextTraceId(),
            retryable: true,
          });
          return;
        }
        const applied = applyStoryboardImport({
          current,
          screenplay: screenplayRef.current,
          parsed: dialog.parsed,
          sceneChoices: input.sceneChoices,
          mode: input.mode,
          availableImageRefs: dialog.payload.images.map((image) => image.ref),
          newId: () => services.ids.nextShotId(),
          nowMs: Date.now(),
        });
        const saveAssets: StoryboardSaveAsset[] = applied.imageRequests
          .map((request) => {
            const image = dialog.payload.images.find((item) => item.ref === request.sourceRef);
            return image === undefined
              ? null
              : { fileName: request.assetFileName, base64: image.base64 };
          })
          .filter((x): x is StoryboardSaveAsset => x !== null);

        const res = await services.useCases.confirmStoryboardImport({
          dir,
          scriptId,
          storyboard: applied.storyboard,
          expectedStamp: stampRef.current,
          mode: input.mode,
          assets: saveAssets,
        });
        if (!res.ok) {
          setImportError(res.error);
          setImportBusy(false);
          return;
        }
        stampRef.current = res.value.stamp;
        const synced = syncStoryboardWithScreenplay(applied.storyboard, screenplayRef.current);
        lastSavedTextRef.current = serializeStoryboard(synced);
        setStoryboard(applied.storyboard);
        setEditing(null);
        historyRef.current.reset();
        const nextAssets: Record<string, string> = { ...assets };
        for (const request of applied.imageRequests) {
          const image = dialog.payload.images.find((item) => item.ref === request.sourceRef);
          if (image !== undefined) {
            nextAssets[request.assetFileName] = `data:${image.mimeType};base64,${image.base64}`;
          }
        }
        setAssets(nextAssets);
        autosaveRef.current?.reset();
        setSelectedShotId(null);
        setMultiSelected(new Set());
        setImportDialog(null);
        setImportBusy(false);
        onToast(
          `已导入 ${applied.importedCount} 个镜头（${input.mode === 'append' ? '追加' : '替换'}）`,
          'info',
        );
      },
      [services, importDialog, assets, dir, scriptId, flush, onToast],
    );

    // ---- 导出 ----

    const exportStoryboardFile = useCallback(
      async (kind: 'storyboard' | 'csv' | 'template') => {
        await flush();
        const current = storyboardRef.current;
        if (current === null) return;
        const synced = syncStoryboardWithScreenplay(current, screenplayRef.current);
        const text =
          kind === 'template'
            ? buildCsvTemplate()
            : kind === 'csv'
              ? serializeStoryboardCsv(screenplayRef.current, synced)
              : serializeStoryboard(synced);
        const format: 'storyboard' | 'csv' = kind === 'storyboard' ? 'storyboard' : 'csv';
        const fileName =
          kind === 'template'
            ? '分镜导入模板.csv'
            : `${safeBase(scriptTitle)}-分镜.${format === 'csv' ? 'csv' : 'storyboard'}`;
        const res: Result<StoryboardExportPayload, AppError> =
          await services.useCases.exportStoryboard({ fileName, format, text });
        if (!res.ok) {
          onToast(res.error.message, 'error');
          return;
        }
        if (res.value.filePath === null) return;
        onToast(
          kind === 'template'
            ? '已导出 CSV 模板'
            : kind === 'csv'
              ? '已导出 CSV'
              : '已导出分镜文件',
          'info',
        );
      },
      [services, scriptTitle, flush, onToast],
    );

    const exportPdfStoryboard = useCallback(async () => {
      await flush();
      const current = storyboardRef.current;
      if (current === null) return;
      const synced = syncStoryboardWithScreenplay(current, screenplayRef.current);
      const html = buildStoryboardPrintHtml({
        screenplay: screenplayRef.current,
        storyboard: synced,
        assets: new Map(Object.entries(assets)),
      });
      const res: Result<PdfExportPayload, AppError> = await services.useCases.exportPdf({
        html,
        suggestedFileName: `${safeBase(synced.title)}.pdf`,
      });
      if (!res.ok) {
        onToast(res.error.message, 'error');
        return;
      }
      if (res.value.filePath === null) return;
      onToast('已导出 PDF', 'info');
    }, [flush, services, assets, onToast]);

    // ---- 候选镜头批量插入（拆镜 / 剪贴板粘贴复用） ----

    const insertCandidates = useCallback(
      (
        current: Storyboard,
        candidates: readonly ShotCandidate[],
        snapshot: { sceneRef: string | null; sceneTitle: string; sceneOrdinal: number },
        anchorId: string | null,
      ): { storyboard: Storyboard; ids: string[] } => {
        const now = Date.now();
        const groupKey = snapshot.sceneRef;
        const existingGroup = current.shots.filter((shot) => shot.sceneRef === groupKey);
        const occupied = new Set(existingGroup.map((shot) => shot.shotNo));
        const newShots: StoryboardShot[] = [];
        const ids: string[] = [];
        for (const candidate of candidates) {
          const group = [...existingGroup, ...newShots];
          let shotNo = candidate.shotNo.trim();
          if (shotNo === '' || occupied.has(shotNo)) shotNo = nextShotNo(group);
          occupied.add(shotNo);
          const id = services.ids.nextShotId();
          ids.push(id);
          newShots.push({
            id,
            sceneRef: snapshot.sceneRef,
            sceneTitle: snapshot.sceneTitle,
            sceneOrdinal: snapshot.sceneOrdinal,
            shotNo,
            title: candidate.title,
            shotSize: candidate.shotSize,
            cameraMove: candidate.cameraMove,
            durationSec: candidate.durationSec,
            description: candidate.description,
            dialogue: candidate.dialogue,
            note: candidate.note,
            image: null,
          });
        }
        let shots: StoryboardShot[];
        if (anchorId !== null) {
          const anchorIndex = current.shots.findIndex((shot) => shot.id === anchorId);
          shots =
            anchorIndex === -1
              ? [...current.shots, ...newShots]
              : [
                  ...current.shots.slice(0, anchorIndex + 1),
                  ...newShots,
                  ...current.shots.slice(anchorIndex + 1),
                ];
        } else {
          let lastIndex = -1;
          current.shots.forEach((shot, index) => {
            if (shot.sceneRef === groupKey) lastIndex = index;
          });
          shots =
            lastIndex === -1
              ? [...current.shots, ...newShots]
              : [
                  ...current.shots.slice(0, lastIndex + 1),
                  ...newShots,
                  ...current.shots.slice(lastIndex + 1),
                ];
        }
        return { storyboard: { ...current, shots, updatedAtMs: now }, ids };
      },
      [services],
    );

    // ---- 剧本拆镜 ----

    const openBreakdownDialog = useCallback(() => {
      if (scenes.length === 0) return;
      const activeSceneId =
        activeTarget === 'unlinked' ? null : activeTarget.replace(/^scene:/, '');
      const fallbackScene = scenes.some((scene) => scene.id === activeSceneId)
        ? activeSceneId!
        : scenes[0]!.id;
      const candidates = breakdownScene(screenplayRef.current, fallbackScene);
      setBreakdownDialog({ sceneId: fallbackScene, candidates });
    }, [scenes, activeTarget]);

    const confirmBreakdown = useCallback(
      (candidates: readonly ShotCandidate[]) => {
        const current = storyboardRef.current;
        if (current === null || candidates.length === 0) return;
        const snapshot =
          breakdownDialog?.sceneId !== null && breakdownDialog?.sceneId !== undefined
            ? sceneSnapshotFor(screenplayRef.current, breakdownDialog.sceneId)
            : null;
        const resolved = snapshot ?? { sceneRef: null, sceneTitle: '', sceneOrdinal: 0 };
        const result = insertCandidates(current, candidates, resolved, null);
        persist(result.storyboard);
        setSelectedShotId(result.ids[0]!);
        setBreakdownDialog(null);
        onToast(`已添加 ${result.ids.length} 个镜头`, 'info');
      },
      [persist, breakdownDialog, onToast, insertCandidates],
    );

    const handleBreakdownSceneChange = useCallback((sceneId: string | null) => {
      const candidates = breakdownScene(screenplayRef.current, sceneId);
      setBreakdownDialog({ sceneId, candidates });
    }, []);

    // ---- 剪贴板批量粘贴 ----

    const pasteShots = useCallback(async () => {
      const current = storyboardRef.current;
      if (current === null) return;
      const res = await services.readClipboardText();
      if (!res.ok) {
        onToast(res.error.message, 'error');
        return;
      }
      const { candidates, diagnostics } = parseClipboardShots(res.value.text);
      if (candidates.length === 0) {
        onToast(diagnostics[0] ?? '剪贴板没有可粘贴的镜头', 'error');
        return;
      }
      let anchorId: string | null = null;
      let snapshot: { sceneRef: string | null; sceneTitle: string; sceneOrdinal: number };
      if (selectedShotId !== null) {
        const anchor = current.shots.find((shot) => shot.id === selectedShotId);
        if (anchor !== undefined) {
          anchorId = anchor.id;
          snapshot = {
            sceneRef: anchor.sceneRef,
            sceneTitle: anchor.sceneTitle,
            sceneOrdinal: anchor.sceneOrdinal,
          };
        } else {
          snapshot = snapshotForActiveTarget() ?? {
            sceneRef: null,
            sceneTitle: '',
            sceneOrdinal: 0,
          };
        }
      } else {
        snapshot = snapshotForActiveTarget() ?? { sceneRef: null, sceneTitle: '', sceneOrdinal: 0 };
      }
      const result = insertCandidates(current, candidates, snapshot, anchorId);
      persist(result.storyboard);
      setSelectedShotId(result.ids[0]!);
      onToast(`已粘贴 ${result.ids.length} 个镜头`, 'info');
    }, [services, persist, selectedShotId, snapshotForActiveTarget, onToast, insertCandidates]);

    // ---- Excel 导出 ----

    const exportXlsxStoryboard = useCallback(async () => {
      await flush();
      const current = storyboardRef.current;
      if (current === null) return;
      const synced = syncStoryboardWithScreenplay(current, screenplayRef.current);
      const bytes = serializeStoryboardXlsx(screenplayRef.current, synced);
      const res: Result<StoryboardExportPayload, AppError> =
        await services.useCases.exportStoryboard({
          fileName: `${safeBase(scriptTitle)}-分镜.xlsx`,
          format: 'xlsx',
          text: bytesToBase64(bytes),
        });
      if (!res.ok) {
        onToast(res.error.message, 'error');
        return;
      }
      if (res.value.filePath === null) return;
      onToast('已导出 Excel', 'info');
    }, [flush, services, scriptTitle, onToast]);

    // 非输入控件聚焦时，Ctrl/Cmd+V 触发剪贴板批量粘贴；输入框内保留原生粘贴。
    useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => {
        const target = event.target as HTMLElement | null;
        if (target !== null) {
          const tag = target.tagName;
          if (
            target.isContentEditable ||
            tag === 'INPUT' ||
            tag === 'TEXTAREA' ||
            tag === 'SELECT'
          ) {
            return;
          }
        }
        const mod = event.ctrlKey || event.metaKey;
        if (!mod || event.key !== 'v') return;
        event.preventDefault();
        void pasteShots();
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [pasteShots]);

    // 内部对话框（导入 / 版本 / 拆镜）或分镜锁定期间，Delete 快捷键整体禁用。
    const deleteBlocked =
      importDialog !== null || versionsOpen || breakdownDialog !== null || locked;

    // 非输入控件、无修饰键、无打开的模态对话框时，Delete 删除多选（优先）或单选镜头；
    // 复用 removeShots：走统一 persist（撤销历史 / 重做 / 自动保存），并清理选中 / 编辑态。
    useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => {
        if (isEditableTarget(event.target)) return;
        if (hasDeleteShortcutModifier(event)) return;
        if (event.key !== 'Delete') return;
        if (deleteBlocked) return;
        // 插件对话框等由壳层渲染的模态框：按 ARIA 角色 / aria-modal 兜底拦截。
        if (document.querySelector('[role="dialog"], [aria-modal="true"]') !== null) return;
        const ids =
          multiSelected.size > 0
            ? [...multiSelected]
            : selectedShotId !== null
              ? [selectedShotId]
              : [];
        if (ids.length === 0) return;
        event.preventDefault();
        removeShots(ids);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [removeShots, selectedShotId, multiSelected, deleteBlocked]);

    // ---- 冲突 / 损坏态操作 ----

    const overwriteConflict = useCallback(async () => {
      const current = storyboardRef.current;
      if (current === null) return;
      const synced = syncStoryboardWithScreenplay(current, screenplayRef.current);
      const res = await services.useCases.saveStoryboard({
        dir,
        scriptId,
        storyboard: synced,
        expectedStamp: stampRef.current,
        allowOverwrite: true,
        createBackup: true,
      });
      if (res.ok) {
        stampRef.current = res.value.stamp;
        autosaveRef.current?.reset();
        onToast('已用当前版本覆盖', 'info');
      } else {
        onToast(res.error.message, 'error');
      }
    }, [services, dir, scriptId, onToast]);

    const resetCorrupt = useCallback(async () => {
      const empty = createEmptyStoryboard({
        id: services.ids.nextStoryboardId(),
        scriptId,
        scriptTitle,
        nowMs: Date.now(),
      });
      const res = await services.useCases.saveStoryboard({
        dir,
        scriptId,
        storyboard: empty,
        expectedStamp: stampRef.current,
        allowOverwrite: true,
        createBackup: true,
      });
      if (!res.ok) {
        setLoadError(res.error);
        setLoadState('load-error');
        return;
      }
      await reload();
    }, [services, dir, scriptId, scriptTitle, reload]);

    const retrySave = useCallback(() => {
      autosaveRef.current?.retry();
    }, []);

    // ---- 派生展示 ----

    const sceneGroupsWithShots =
      view?.groups.filter((group) => group.kind === 'scene' && group.shots.length > 0).length ?? 0;

    const saveStatusText: Record<StoryboardSaveStatus, string> = {
      saved: '已保存',
      dirty: '未保存',
      saving: '保存中…',
      error: '保存失败',
      conflict: '文件被外部修改',
    };

    const railItems = useMemo<readonly StoryboardRailItem[]>(() => {
      if (view === null) return [];
      return view.groups.map((group) => ({
        key: groupKeyOf(group),
        target: group.kind === 'scene' ? `scene:${group.sceneId}` : 'unlinked',
        sceneId: group.kind === 'scene' ? group.sceneId : null,
        label:
          group.kind === 'scene'
            ? `${group.displayNumber} · ${group.heading === '' ? '（空场景）' : group.heading}`
            : '未关联',
        count: group.shots.length,
      }));
    }, [view]);

    // 上抛统计 / 标题 / 场次导航（embedded 模式由页面壳层渲染对应 chrome）。
    useEffect(() => {
      onStatsChange?.({
        totalShots: view?.totalShots ?? 0,
        sceneGroupsWithShots,
        totalSec: stats?.totalSec ?? 0,
      });
    }, [onStatsChange, view, sceneGroupsWithShots, stats]);

    useEffect(() => {
      if (storyboard !== null) onTitleChange?.(storyboard.title);
    }, [onTitleChange, storyboard]);

    useEffect(() => {
      onRailChange?.(railItems, activeTarget);
    }, [onRailChange, railItems, activeTarget]);

    const handleExportAction = useCallback(
      (action: StoryboardExportAction) => {
        switch (action) {
          case 'storyboard':
            void exportStoryboardFile('storyboard');
            break;
          case 'xlsx':
            void exportXlsxStoryboard();
            break;
          case 'csv':
            void exportStoryboardFile('csv');
            break;
          case 'pdf':
            void exportPdfStoryboard();
            break;
          case 'template':
            void exportStoryboardFile('template');
            break;
          default:
            break;
        }
      },
      [exportStoryboardFile, exportPdfStoryboard, exportXlsxStoryboard],
    );

    useImperativeHandle(
      ref,
      () => ({
        flush,
        addShot: () => addShot(),
        renumber: handleRenumber,
        startImport: () => void startImport(),
        exportFile: (kind) => exportStoryboardFile(kind),
        exportPdf: () => void exportPdfStoryboard(),
        exportXlsx: () => exportXlsxStoryboard(),
        commitTitle: (draft) => applyTitle(draft),
        setActiveTarget: (target) => setActiveTarget(target),
        openVersions: () => void openVersions(),
      }),
      [
        flush,
        addShot,
        handleRenumber,
        startImport,
        exportStoryboardFile,
        exportPdfStoryboard,
        exportXlsxStoryboard,
        applyTitle,
        openVersions,
      ],
    );

    const toggleMulti = (shotId: string) => {
      setMultiSelected((prev) => {
        const next = new Set(prev);
        if (next.has(shotId)) next.delete(shotId);
        else next.add(shotId);
        return next;
      });
    };

    const selectShot = (shotId: string) => {
      setSelectedShotId(shotId);
    };

    const findGroup = (shotId: string): StoryboardGroup | undefined =>
      view?.groups.find((group) => group.shots.some((shot) => shot.id === shotId));

    const insertShotNextTo = (anchorShotId: string, position: 'before' | 'after') => {
      const current = storyboardRef.current;
      if (current === null) return;
      const anchor = current.shots.find((shot) => shot.id === anchorShotId);
      if (anchor === undefined) return;
      const ownerGroup = findGroup(anchorShotId);
      const snapshot =
        ownerGroup?.kind === 'scene'
          ? sceneSnapshotFor(screenplayRef.current, ownerGroup.sceneId)
          : {
              sceneRef: anchor.sceneRef,
              sceneTitle: anchor.sceneTitle,
              sceneOrdinal: anchor.sceneOrdinal,
            };
      if (snapshot === null) return;
      const now = Date.now();
      const created = createShot(current, {
        ...snapshot,
        newId: () => services.ids.nextShotId(),
        nowMs: now,
      });
      const next =
        reorderShot(created.storyboard, created.shotId, anchorShotId, position, now) ??
        created.storyboard;
      persist(next);
      setSelectedShotId(created.shotId);
      setShotContextMenu(null);
      if (ownerGroup !== undefined) {
        setActiveTarget(ownerGroup.kind === 'scene' ? `scene:${ownerGroup.sceneId}` : 'unlinked');
      }
    };

    const openGapContextMenu = (event: ReactMouseEvent<HTMLElement>, anchorShotId: string) => {
      event.preventDefault();
      event.stopPropagation();
      setShotContextMenu({
        x: event.clientX,
        y: event.clientY,
        anchorShotId,
        variant: 'gap',
      });
    };

    const openRowContextMenu = (
      event: ReactMouseEvent<HTMLTableRowElement>,
      anchorShotId: string,
    ) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, button, a') !== null) return;
      event.preventDefault();
      setShotContextMenu({
        x: event.clientX,
        y: event.clientY,
        anchorShotId,
        variant: 'row',
      });
    };

    const handleContextMenuSelect = (id: string) => {
      if (shotContextMenu === null) return;
      if (id === 'insert-before') {
        insertShotNextTo(shotContextMenu.anchorShotId, 'before');
      } else {
        insertShotNextTo(shotContextMenu.anchorShotId, 'after');
      }
    };

    const renderGap = (before: StoryboardShot, after: StoryboardShot) => (
      <tr
        key={`gap-${before.id}-${after.id}`}
        className="sb-shot-gap-row"
        data-testid="sb-shot-gap"
        data-gap-before={before.id}
        data-gap-after={after.id}
      >
        <td colSpan={11}>
          <div
            className="sb-shot-gap"
            data-testid="sb-shot-gap-line"
            onContextMenu={(event) => openGapContextMenu(event, before.id)}
          >
            <span className="sb-shot-gap-rule" aria-hidden="true" />
            <button
              type="button"
              className="sb-shot-gap-plus"
              data-testid="sb-shot-gap-add-button"
              aria-label="在此处新增分镜"
              title="新增分镜（也可右键）"
              onClick={(event) => {
                event.stopPropagation();
                insertShotNextTo(before.id, 'after');
              }}
            >
              +
            </button>
          </div>
        </td>
      </tr>
    );

    const selectedGroup = selectedShot !== null ? findGroup(selectedShot.id) : undefined;
    const selectedGroupShots = selectedGroup?.shots ?? [];
    const selectedIndex = selectedGroupShots.findIndex((shot) => shot.id === selectedShotId);
    const canMoveUp = selectedIndex > 0;
    const canMoveDown = selectedIndex >= 0 && selectedIndex < selectedGroupShots.length - 1;

    const selectedImage = selectedShot?.image ?? null;

    const applyBatchMove = () => {
      if (batchMoveTarget === '') return;
      if (batchMoveTarget === 'unlinked') {
        batchMove({ sceneRef: null, sceneTitle: '', sceneOrdinal: 0 });
      } else {
        const scene = scenes.find((item) => item.id === batchMoveTarget);
        if (scene !== undefined) {
          batchMove({ sceneRef: scene.id, sceneTitle: scene.heading, sceneOrdinal: scene.ordinal });
        }
      }
      setBatchMoveTarget('');
    };

    const renderCard = (shot: StoryboardShot, gapAfter: boolean) => {
      const dataUrl = shot.image !== null ? (assets[shot.image] ?? null) : null;
      const missing = shot.image !== null && missingAssets.has(shot.image);
      let dragState: CardDragState = 'idle';
      if (dragIds.includes(shot.id)) dragState = 'dragging';
      else if (dropTarget?.shotId === shot.id) dragState = 'drop-target';
      return (
        <ShotCard
          key={shot.id}
          shot={shot}
          selected={selectedShotId === shot.id}
          multiSelected={multiSelected.has(shot.id)}
          dataUrl={dataUrl}
          missingAsset={missing}
          dragState={dragState}
          dropPosition={dropTarget?.shotId === shot.id ? dropTarget.position : null}
          gapAfter={gapAfter}
          editingField={editing?.shotId === shot.id ? editing.field : null}
          onStartEdit={(field) => setEditing({ shotId: shot.id, field })}
          onCommitEdit={(field, value) => commitInlineEdit(shot.id, field, value)}
          onCancelEdit={() => setEditing(null)}
          onSelect={() => selectShot(shot.id)}
          onToggleMulti={() => toggleMulti(shot.id)}
          onContextMenu={(event) => openRowContextMenu(event, shot.id)}
          onDragStart={(event) => handleDragStart(event, shot.id)}
          onDragOver={(event) => handleDragOver(event, shot.id)}
          onDrop={(event) => handleDrop(event, shot.id)}
          onDragEnd={handleDragEnd}
        />
      );
    };

    const canCreateVersion =
      loadState === 'ready' && storyboard !== null && storyboard.shots.length > 0;
    const versionsDialog = versionsOpen ? (
      <StoryboardVersionsDialog
        versions={versions}
        error={versionsListError}
        selectedFileName={versionsSelectedFileName}
        onSelect={(fileName) => void handleSelectVersion(fileName)}
        preview={versionPreview}
        screenplay={screenplay}
        labelInput={versionLabelInput}
        onLabelInputChange={setVersionLabelInput}
        creating={versionCreating}
        actionError={versionsActionError}
        restoring={versionRestoring}
        deleting={versionDeleting}
        onRestore={(fileName) => void handleRestoreVersion(fileName)}
        onDelete={(fileName) => void handleDeleteVersion(fileName)}
        onCreate={() => void handleCreateVersion()}
        canCreate={canCreateVersion}
        onClose={closeVersions}
      />
    ) : null;

    if (loadState === 'loading') {
      return (
        <section className="sb-workbench" data-testid="storyboard-workbench">
          <p className="sb-loading">正在加载分镜…</p>
          {versionsDialog}
        </section>
      );
    }

    if (loadState === 'parse-error') {
      return (
        <section className="sb-workbench" data-testid="storyboard-workbench">
          <div className="sb-corrupt-state" data-testid="sb-corrupt-state">
            <h2 className="sb-corrupt-title" data-testid="sb-corrupt-title">
              分镜文件无法解析
            </h2>
            <ul className="sb-corrupt-diagnostics" data-testid="sb-corrupt-diagnostics">
              {(parseDiagnostics ?? []).map((diagnostic, index) => (
                <li key={`${diagnostic.code}-${diagnostic.path}-${index}`}>
                  {diagnostic.code} · {diagnostic.path}
                </li>
              ))}
            </ul>
            <div className="sb-corrupt-actions">
              <Button testId="sb-corrupt-reload-button" size="sm" onClick={() => void reload()}>
                重新加载
              </Button>
              <Button
                testId="sb-corrupt-reset-button"
                size="sm"
                kind="danger"
                onClick={() => void resetCorrupt()}
              >
                用空白分镜重建
              </Button>
            </div>
          </div>
          {versionsDialog}
        </section>
      );
    }

    if (loadState === 'load-error') {
      return (
        <section className="sb-workbench" data-testid="storyboard-workbench">
          <div className="sb-load-error" data-testid="sb-load-error" role="alert">
            <p>{loadError?.message ?? '分镜加载失败'}</p>
            <Button testId="sb-load-retry-button" size="sm" onClick={() => void reload()}>
              重试
            </Button>
          </div>
          {versionsDialog}
        </section>
      );
    }

    if (storyboard === null || view === null) return null;

    const filterSelects = (
      <>
        <select
          data-testid="sb-filter-size"
          className="sb-filter-select"
          aria-label="按景别筛选"
          value={filter.shotSize}
          onChange={(event) =>
            setFilter((prev) => ({
              ...prev,
              shotSize: event.target.value as StoryboardFilter['shotSize'],
            }))
          }
        >
          <option value="all">全部景别</option>
          {SHOT_SIZES.map((size) => (
            <option key={size} value={size}>
              {SHOT_SIZE_LABELS[size]}
            </option>
          ))}
        </select>
        <select
          data-testid="sb-filter-move"
          className="sb-filter-select"
          aria-label="按运镜筛选"
          value={filter.cameraMove}
          onChange={(event) =>
            setFilter((prev) => ({
              ...prev,
              cameraMove: event.target.value as StoryboardFilter['cameraMove'],
            }))
          }
        >
          <option value="all">全部运镜</option>
          {CAMERA_MOVES.map((move) => (
            <option key={move} value={move}>
              {CAMERA_MOVE_LABELS[move]}
            </option>
          ))}
        </select>
        <select
          data-testid="sb-filter-image"
          className="sb-filter-select"
          aria-label="按图片筛选"
          value={filter.image}
          onChange={(event) =>
            setFilter((prev) => ({
              ...prev,
              image: event.target.value as StoryboardFilter['image'],
            }))
          }
        >
          <option value="all">全部图片</option>
          <option value="withImage">有图</option>
          <option value="withoutImage">无图</option>
        </select>
      </>
    );

    const actionBar = (
      <div className="sb-action-bar">
        <Button
          testId="sb-undo-button"
          size="sm"
          disabled={!history.canUndo}
          title="撤销 (Ctrl+Z)"
          onClick={handleUndo}
        >
          撤销
        </Button>
        <Button
          testId="sb-redo-button"
          size="sm"
          disabled={!history.canRedo}
          title="重做 (Ctrl+Shift+Z / Ctrl+Y)"
          onClick={handleRedo}
        >
          重做
        </Button>
        <Button
          testId="sb-breakdown-button"
          size="sm"
          disabled={scenes.length === 0}
          title={scenes.length === 0 ? '剧本中尚无场次，无法拆镜' : '按剧本场次规则化生成候选镜头'}
          onClick={openBreakdownDialog}
        >
          剧本拆镜
        </Button>
        <Button testId="sb-paste-shots-button" size="sm" onClick={() => void pasteShots()}>
          粘贴镜头
        </Button>
        <input
          data-testid="sb-search-input"
          className="sb-search-input"
          type="text"
          aria-label="搜索镜头"
          placeholder="搜索镜名 / 画面 / 台词 / 备注 / 镜号"
          value={filter.query}
          onChange={(event) => setFilter((prev) => ({ ...prev, query: event.target.value }))}
        />
        {filterSelects}
        {filterActive && filtered !== null ? (
          <span className="sb-filter-summary" data-testid="sb-filter-summary">
            {`显示 ${filtered.visibleShots} / ${filtered.totalShots} 镜`}
          </span>
        ) : null}
        {filterActive ? (
          <Button
            testId="sb-filter-clear-button"
            size="sm"
            onClick={() => setFilter(EMPTY_STORYBOARD_FILTER)}
          >
            清空筛选
          </Button>
        ) : null}
      </div>
    );

    const toolbar = embedded ? null : (
      <div className="sb-toolbar">
        <input
          data-testid="sb-title-input"
          className="sb-title-input"
          aria-label="分镜标题"
          value={titleDraft}
          maxLength={80}
          onChange={(event) => setTitleDraft(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitTitle();
          }}
        />
        <span className="sb-shot-count" data-testid="sb-shot-count">
          {`${view.totalShots} 镜 · ${sceneGroupsWithShots} 场`}
        </span>
        <span className="sb-duration-summary" data-testid="sb-duration-summary">
          {`总时长 ${formatDurationHuman(stats?.totalSec ?? 0)}`}
        </span>
        <span className="sb-save-status" data-testid="sb-save-status" data-status={saveStatus}>
          {saveStatusText[saveStatus]}
        </span>
        <div className="sb-toolbar-buttons">
          <Button testId="sb-add-shot-button" size="sm" onClick={() => addShot()}>
            新建镜头
          </Button>
          <Button testId="sb-renumber-button" size="sm" onClick={handleRenumber}>
            重排镜号
          </Button>
          <Button testId="sb-import-button" size="sm" onClick={() => void startImport()}>
            导入分镜…
          </Button>
          <Button testId="sb-versions-button" size="sm" onClick={() => void openVersions()}>
            版本管理
          </Button>
          <StoryboardExportMenu onExport={handleExportAction} />
        </div>
      </div>
    );

    const rail = embedded ? null : (
      <nav className="sb-scene-rail" data-testid="sb-scene-rail" aria-label="分镜场次">
        {railItems.map((item) => (
          <button
            key={item.key}
            type="button"
            data-testid="sb-scene-item"
            data-scene-id={item.sceneId ?? undefined}
            data-rail-target={item.target}
            data-active={activeTarget === item.key ? 'true' : 'false'}
            onClick={() => setActiveTarget(item.key)}
          >
            <span className="sb-rail-label">{item.label}</span>
            <span className="sb-rail-count">{`${item.count} 镜`}</span>
          </button>
        ))}
      </nav>
    );

    return (
      <section className="sb-workbench" data-testid="storyboard-workbench">
        {toolbar}
        {actionBar}

        {saveStatus === 'conflict' ? (
          <div
            className="sb-save-conflict-banner"
            data-testid="sb-save-conflict-banner"
            role="alert"
          >
            <span>文件已被外部修改。</span>
            <Button
              testId="sb-overwrite-button"
              size="sm"
              kind="danger"
              onClick={() => void overwriteConflict()}
            >
              覆盖保存
            </Button>
            <Button testId="sb-reload-button" size="sm" onClick={() => void reload()}>
              重新加载
            </Button>
          </div>
        ) : null}

        {saveStatus === 'error' ? (
          <div className="sb-save-error-banner" data-testid="sb-save-error-banner" role="alert">
            <span>{saveError?.message ?? '保存失败'}</span>
            <Button testId="sb-save-retry-button" size="sm" onClick={retrySave}>
              重试
            </Button>
          </div>
        ) : null}

        <div className="sb-body">
          {rail}

          <div className="sb-board" data-testid="sb-board">
            <table className="sb-table">
              <thead>
                <tr>
                  <th className="sb-col-check" scope="col">
                    <span className="sr-only">选择</span>
                  </th>
                  <th className="sb-col-handle" scope="col" />
                  <th className="sb-col-no" scope="col">
                    镜号
                  </th>
                  <th className="sb-col-thumb" scope="col">
                    图片
                  </th>
                  <th className="sb-col-title" scope="col">
                    镜名
                  </th>
                  <th className="sb-col-size" scope="col">
                    景别
                  </th>
                  <th className="sb-col-move" scope="col">
                    运镜
                  </th>
                  <th className="sb-col-duration" scope="col">
                    时长
                  </th>
                  <th className="sb-col-desc" scope="col">
                    画面内容
                  </th>
                  <th className="sb-col-dialogue" scope="col">
                    台词 / 声音
                  </th>
                  <th className="sb-col-note" scope="col">
                    备注
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered === null
                  ? null
                  : filtered.groups.map((group) => {
                      const key = groupKeyOf(group);
                      const heading =
                        group.kind === 'scene'
                          ? `${group.displayNumber} · ${group.heading === '' ? '（空场景）' : group.heading}`
                          : '未关联';
                      return (
                        <Fragment key={key}>
                          <tr
                            className="sb-scene-group-row"
                            data-testid="sb-scene-group"
                            data-group-key={key}
                            data-rail-target={
                              group.kind === 'scene' ? `scene:${group.sceneId}` : 'unlinked'
                            }
                          >
                            <td colSpan={11}>
                              <span className="sb-scene-group-title">{heading}</span>
                              <span className="sb-scene-group-count">{`${group.shots.length} 镜`}</span>
                              <span
                                className="sb-scene-group-duration"
                                data-testid="sb-scene-group-duration"
                              >
                                {`· ${formatDurationHuman(groupDurationSec(group))}`}
                              </span>
                              <Button
                                testId="sb-group-add-shot-button"
                                size="sm"
                                onClick={() =>
                                  group.kind === 'scene'
                                    ? addShot(sceneSnapshotFor(screenplay, group.sceneId))
                                    : addShot(null)
                                }
                              >
                                新建镜头
                              </Button>
                            </td>
                          </tr>
                          {group.shots.length === 0 ? (
                            <tr className="sb-group-empty-row">
                              <td colSpan={11}>
                                <span className="sb-group-empty" data-testid="sb-group-empty">
                                  本场还没有镜头
                                </span>
                                <Button
                                  testId="sb-group-add-shot-button"
                                  size="sm"
                                  onClick={() =>
                                    group.kind === 'scene'
                                      ? addShot(sceneSnapshotFor(screenplay, group.sceneId))
                                      : addShot(null)
                                  }
                                >
                                  新建镜头
                                </Button>
                              </td>
                            </tr>
                          ) : (
                            group.shots.map((shot, index) => (
                              <Fragment key={shot.id}>
                                {index > 0 ? renderGap(group.shots[index - 1]!, shot) : null}
                                {renderCard(shot, index < group.shots.length - 1)}
                              </Fragment>
                            ))
                          )}
                        </Fragment>
                      );
                    })}
                {filterActive && filtered !== null && filtered.visibleShots === 0 ? (
                  <tr className="sb-filter-empty-row">
                    <td colSpan={11}>
                      <span className="sb-filter-empty" data-testid="sb-filter-empty">
                        没有符合条件的镜头
                      </span>
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <ShotInspector
            key={selectedShot?.id ?? 'empty'}
            shot={selectedShot}
            scenes={scenes}
            screenplay={screenplay}
            onJumpToScript={onOpenScriptScene}
            dataUrl={selectedImage !== null ? (assets[selectedImage] ?? null) : null}
            missingAsset={selectedImage !== null && missingAssets.has(selectedImage)}
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
            onPatch={applyPatch}
            onChangeScene={changeScene}
            onMoveUp={() => moveSelected('up')}
            onMoveDown={() => moveSelected('down')}
            onDuplicate={duplicateSelected}
            onDelete={() => selectedShotId !== null && removeShots([selectedShotId])}
            onClose={() => setSelectedShotId(null)}
            onPickImage={() => void pickImage()}
            onRemoveImage={removeImage}
          />
        </div>

        {multiSelected.size >= 1 ? (
          <div
            className="sb-batch-bar"
            data-testid="sb-batch-bar"
            role="toolbar"
            aria-label="批量操作"
          >
            <span className="sb-batch-count" data-testid="sb-batch-count">
              {`已选 ${multiSelected.size} 镜`}
            </span>
            <span className="sb-batch-hint" aria-hidden="true">
              Delete 删除所选
            </span>
            <select
              className="sb-batch-move-select"
              data-testid="sb-batch-move-select"
              value={batchMoveTarget}
              onChange={(event) => setBatchMoveTarget(event.target.value)}
            >
              <option value="">移动到…</option>
              <option value="unlinked">未关联</option>
              {scenes.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  {`${scene.displayNumber} · ${scene.heading === '' ? '（空场景）' : scene.heading}`}
                </option>
              ))}
            </select>
            <Button
              testId="sb-batch-move-apply-button"
              size="sm"
              disabled={batchMoveTarget === ''}
              onClick={applyBatchMove}
            >
              移动到该场
            </Button>
            <Button
              testId="sb-batch-delete-button"
              size="sm"
              kind="danger"
              title="删除所选（Delete）"
              onClick={batchDelete}
            >
              删除所选
            </Button>
            <Button
              testId="sb-batch-clear-button"
              size="sm"
              onClick={() => setMultiSelected(new Set())}
            >
              取消选择
            </Button>
          </div>
        ) : null}

        {shotContextMenu !== null ? (
          <Menu
            items={shotContextMenuItems}
            position={shotContextMenuPosition}
            testId="sb-shot-context-menu"
            ariaLabel="镜头操作"
            onSelect={handleContextMenuSelect}
            onClose={() => setShotContextMenu(null)}
          />
        ) : null}

        {importDialog !== null ? (
          <StoryboardImportDialog
            fileName={importDialog.payload.fileName}
            format={importDialog.payload.format}
            parsed={importDialog.parsed}
            parseDiagnostics={importDialog.parseDiagnostics}
            matches={importDialog.matches}
            scenes={scenes}
            busy={importBusy}
            error={importError}
            onClose={() => setImportDialog(null)}
            onConfirm={(input) => void confirmImport(input)}
          />
        ) : null}
        {breakdownDialog !== null ? (
          <StoryboardBreakdownDialog
            key={breakdownDialog.sceneId ?? 'unlinked'}
            scenes={scenes}
            sceneId={breakdownDialog.sceneId}
            candidates={breakdownDialog.candidates}
            onSceneChange={handleBreakdownSceneChange}
            onClose={() => setBreakdownDialog(null)}
            onConfirm={(picked) => confirmBreakdown(picked)}
          />
        ) : null}
        {versionsDialog}
      </section>
    );
  },
);

import { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react';
import type { AppError } from '@shared/errors';
import type { AppInfo, AppSettings, FileStamp, OpenedProject, ScriptSummary } from '@shared/types';
import type { Screenplay } from '@core/model/screenplay';
import type { Diagnostic } from '@core/screenplay-format/diagnostics';
import type { SaveStatus } from '@application/use-cases/script/autosave-script';
import type { ToastItem } from '@renderer/ui/toast';

/** 模态对话框种类；none 表示当前无对话框。 */
export type DialogKind =
  | 'none'
  | 'new-script'
  | 'rename-script'
  | 'delete-confirm'
  | 'versions'
  | 'conflict'
  | 'diagnostics'
  | 'shortcuts';

/** 当前打开的剧本文档；repair 非空时处于只读修复视图。 */
export interface ActiveDocument {
  readonly fileName: string;
  readonly scriptId: string;
  readonly title: string;
  readonly stamp: FileStamp;
  readonly documentKey: string;
  readonly initialScreenplay: Screenplay;
  readonly repair: {
    readonly rawText: string;
    readonly diagnostics: readonly Diagnostic[];
    readonly unsupportedVersion: boolean;
  } | null;
}

export interface AppState {
  readonly boot: 'loading' | 'ready' | 'fatal';
  readonly fatalError: AppError | null;
  readonly project: OpenedProject | null;
  readonly scripts: readonly ScriptSummary[];
  readonly active: ActiveDocument | null;
  readonly saveStatus: SaveStatus;
  readonly saveError: AppError | null;
  readonly dialog: DialogKind;
  readonly toasts: readonly ToastItem[];
  readonly previewVisible: boolean;
  readonly loading: boolean;
  readonly settings: AppSettings;
  readonly appInfo: AppInfo | null;
  /** 进入项目后待打开的剧本文件名；无待打开剧本时为 null。 */
  readonly pendingScriptFileName: string | null;
  /** 进入项目后待自动打开的对话框；无待打开对话框时为 null。 */
  readonly pendingDialog: 'new-script' | null;
}

type AppAction =
  | { readonly type: 'BOOT_READY'; readonly appInfo: AppInfo }
  | { readonly type: 'BOOT_FATAL'; readonly error: AppError }
  | {
      readonly type: 'ENTER_PROJECT';
      readonly project: OpenedProject;
      readonly initialScriptFileName?: string | null;
      readonly initialDialog?: 'new-script' | null;
    }
  | { readonly type: 'EXIT_PROJECT' }
  | { readonly type: 'CLEAR_PENDING_NAVIGATION' }
  | { readonly type: 'SET_SCRIPTS'; readonly scripts: readonly ScriptSummary[] }
  | { readonly type: 'SET_ACTIVE'; readonly active: ActiveDocument }
  | { readonly type: 'CLEAR_ACTIVE' }
  | {
      readonly type: 'SET_SAVE_STATUS';
      readonly status: SaveStatus;
      readonly error?: AppError | null;
    }
  | { readonly type: 'SET_DIALOG'; readonly dialog: DialogKind }
  | { readonly type: 'PUSH_TOAST'; readonly toast: ToastItem }
  | { readonly type: 'DISMISS_TOAST'; readonly id: string }
  | { readonly type: 'TOGGLE_PREVIEW' }
  | { readonly type: 'SET_SETTINGS'; readonly patch: Partial<AppSettings> }
  | { readonly type: 'SET_LOADING'; readonly loading: boolean };

const initialSettings: AppSettings = {
  remoteErrorReportingEnabled: false,
  debugLoggingEnabled: false,
};

const initialState: AppState = {
  boot: 'loading',
  fatalError: null,
  project: null,
  scripts: [],
  active: null,
  saveStatus: 'saved',
  saveError: null,
  dialog: 'none',
  toasts: [],
  previewVisible: false,
  loading: false,
  settings: initialSettings,
  appInfo: null,
  pendingScriptFileName: null,
  pendingDialog: null,
};

function reducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'BOOT_READY':
      return {
        ...state,
        boot: 'ready',
        appInfo: action.appInfo,
        settings: action.appInfo.settings,
      };
    case 'BOOT_FATAL':
      return { ...state, boot: 'fatal', fatalError: action.error };
    case 'ENTER_PROJECT':
      return {
        ...state,
        project: action.project,
        scripts: action.project.scripts,
        active: null,
        saveStatus: 'saved',
        saveError: null,
        dialog: 'none',
        pendingScriptFileName: action.initialScriptFileName ?? null,
        pendingDialog: action.initialDialog ?? null,
      };
    case 'EXIT_PROJECT':
      return {
        ...state,
        project: null,
        scripts: [],
        active: null,
        saveStatus: 'saved',
        saveError: null,
        dialog: 'none',
        pendingScriptFileName: null,
        pendingDialog: null,
      };
    case 'CLEAR_PENDING_NAVIGATION':
      return { ...state, pendingScriptFileName: null, pendingDialog: null };
    case 'SET_SCRIPTS':
      return { ...state, scripts: action.scripts };
    case 'SET_ACTIVE':
      return { ...state, active: action.active };
    case 'CLEAR_ACTIVE':
      return { ...state, active: null, saveStatus: 'saved', saveError: null };
    case 'SET_SAVE_STATUS':
      return {
        ...state,
        saveStatus: action.status,
        saveError: action.error === undefined ? state.saveError : action.error,
      };
    case 'SET_DIALOG':
      return { ...state, dialog: action.dialog };
    case 'PUSH_TOAST':
      return { ...state, toasts: [...state.toasts.slice(-2), action.toast] };
    case 'DISMISS_TOAST':
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.id) };
    case 'TOGGLE_PREVIEW':
      return { ...state, previewVisible: !state.previewVisible };
    case 'SET_SETTINGS':
      return { ...state, settings: { ...state.settings, ...action.patch } };
    case 'SET_LOADING':
      return { ...state, loading: action.loading };
    default:
      return state;
  }
}

export interface AppStore {
  readonly state: AppState;
  readonly dispatch: React.Dispatch<AppAction>;
}

const AppStoreContext = createContext<AppStore | null>(null);

export function AppStoreProvider({ children }: { readonly children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const value = useMemo<AppStore>(() => ({ state, dispatch }), [state]);
  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useAppStore(): AppStore {
  const store = useContext(AppStoreContext);
  if (store === null) throw new Error('AppStoreContext 未提供');
  return store;
}

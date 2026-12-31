import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import {
  NARROW_WIDTH_PX,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  clampSidebarWidth,
  persistCollapsed,
  persistSidebarWidth,
  readInitialCollapsed,
  readSidebarWidth,
} from './sidebar-preferences';

/** 键盘每次调整的步长（px）。 */
const DRAG_STEP_PX = 8;

export interface SidebarResizerProps {
  readonly role: 'separator';
  readonly 'aria-orientation': 'vertical';
  readonly 'aria-label': string;
  readonly 'aria-valuemin': number;
  readonly 'aria-valuemax': number;
  readonly 'aria-valuenow': number;
  readonly tabIndex: number;
  readonly onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

export interface SidebarLayout {
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly collapsed: boolean;
  readonly drawerOpen: boolean;
  readonly isNarrow: boolean;
  readonly widthPx: number;
  readonly resizing: boolean;
  readonly toggle: () => void;
  readonly closeDrawer: () => void;
  readonly resizerProps: SidebarResizerProps;
  readonly rootStyle: CSSProperties;
}

/**
 * 侧栏折叠 / 展开 + 拖拽调宽布局 hook。
 *
 * - 折叠态持久化到 localStorage（`screenplay.sidebarCollapsed`），宽度持久化到
 *   `screenplay.storyboardSidebarWidth`；读写均容错。
 * - 拖拽期间直接更新根节点 CSS 变量（`--sbp-sidebar-width`）与分隔条 aria-valuenow，
 *   不在每次 mousemove 触发 React 重渲染；松开鼠标时再提交状态并写盘。
 * - 窄屏（< 1180px）默认收起，展开为 fixed 浮层抽屉，配遮罩；窄屏不响应拖拽。
 */
export function useSidebarLayout(): SidebarLayout {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState(readInitialCollapsed);
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < NARROW_WIDTH_PX,
  );
  const [widthPx, setWidthPx] = useState(readSidebarWidth);
  const [resizing, setResizing] = useState(false);
  const drawerOpen = !collapsed && isNarrow;

  const draftWidthRef = useRef(widthPx);
  const dragStateRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < NARROW_WIDTH_PX);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      persistCollapsed(next);
      return next;
    });
  }, []);

  const closeDrawer = useCallback(() => {
    setCollapsed(true);
    persistCollapsed(true);
  }, []);

  const applyDraftWidth = useCallback((next: number) => {
    const clamped = clampSidebarWidth(next);
    draftWidthRef.current = clamped;
    const root = rootRef.current;
    if (root !== null) {
      root.style.setProperty('--sbp-sidebar-width', `${clamped}px`);
      const resizer = root.querySelector<HTMLElement>('[data-testid="sb-sidebar-resizer"]');
      resizer?.setAttribute('aria-valuenow', String(clamped));
    }
  }, []);

  const stopDrag = useCallback(() => {
    dragStateRef.current = null;
    dragCleanupRef.current?.();
    dragCleanupRef.current = null;
    setResizing(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    const next = clampSidebarWidth(draftWidthRef.current);
    persistSidebarWidth(next);
    setWidthPx(next);
  }, []);

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      if (window.innerWidth < NARROW_WIDTH_PX) return;
      event.preventDefault();
      dragStateRef.current = { startX: event.clientX, startWidth: draftWidthRef.current };
      setResizing(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (moveEvent: globalThis.PointerEvent) => {
        const drag = dragStateRef.current;
        if (drag === null) return;
        applyDraftWidth(drag.startWidth + (moveEvent.clientX - drag.startX));
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        dragCleanupRef.current = null;
        stopDrag();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      dragCleanupRef.current = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
    },
    [applyDraftWidth, stopDrag],
  );

  const commitWidth = useCallback(
    (next: number) => {
      const clamped = clampSidebarWidth(next);
      draftWidthRef.current = clamped;
      applyDraftWidth(clamped);
      setWidthPx(clamped);
      persistSidebarWidth(clamped);
    },
    [applyDraftWidth],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (window.innerWidth < NARROW_WIDTH_PX) return;
      switch (event.key) {
        case 'ArrowLeft':
          event.preventDefault();
          commitWidth(draftWidthRef.current - DRAG_STEP_PX);
          break;
        case 'ArrowRight':
          event.preventDefault();
          commitWidth(draftWidthRef.current + DRAG_STEP_PX);
          break;
        case 'Home':
          event.preventDefault();
          commitWidth(SIDEBAR_WIDTH_MIN);
          break;
        case 'End':
          event.preventDefault();
          commitWidth(SIDEBAR_WIDTH_MAX);
          break;
        default:
          break;
      }
    },
    [commitWidth],
  );

  // 卸载时清理可能残留的全局拖拽监听与光标 / 选中态。
  useEffect(
    () => () => {
      dragCleanupRef.current?.();
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    },
    [],
  );

  const rootStyle = {
    '--sbp-sidebar-width': `${widthPx}px`,
  } as CSSProperties;

  return {
    rootRef,
    collapsed,
    drawerOpen,
    isNarrow,
    widthPx,
    resizing,
    toggle,
    closeDrawer,
    resizerProps: {
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': '调整侧栏宽度',
      'aria-valuemin': SIDEBAR_WIDTH_MIN,
      'aria-valuemax': SIDEBAR_WIDTH_MAX,
      'aria-valuenow': widthPx,
      tabIndex: 0,
      onPointerDown,
      onKeyDown,
    },
    rootStyle,
  };
}

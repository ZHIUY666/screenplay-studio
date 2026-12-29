import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { Menu, type MenuEntry } from '@renderer/ui/menu';

/** 导出动作：原生分镜文件 / Excel / CSV / PDF / CSV 导入模板。 */
export type StoryboardExportAction = 'storyboard' | 'xlsx' | 'csv' | 'pdf' | 'template';

/** 下拉菜单项：保留既有 5 个导出按钮的 testId，便于 E2E 与组件测试先开菜单再点项。 */
export const STORYBOARD_EXPORT_MENU_ITEMS: readonly MenuEntry[] = [
  { id: 'storyboard', label: '分镜文件（.storyboard）', testId: 'sb-export-button' },
  { id: 'xlsx', label: 'Excel（.xlsx）', testId: 'sb-export-xlsx-button' },
  { id: 'csv', label: 'CSV', testId: 'sb-export-csv-button' },
  { id: 'pdf', label: 'PDF', testId: 'sb-export-pdf-button' },
  { id: 'template', label: 'CSV 导入模板', testId: 'sb-template-button' },
];

export interface StoryboardExportMenuProps {
  readonly onExport: (action: StoryboardExportAction) => void;
  readonly disabled?: boolean;
}

/**
 * 分镜顶栏「导出」下拉菜单按钮：单一入口收拢 5 种导出。
 * 复用 `Menu` 原语（固定定位、视口翻转、方向键 / Home / End / Enter / Space 导航、Esc 与点击外部关闭）；
 * 触发按钮 `aria-haspopup="menu"` / `aria-expanded`，Esc 与选择后焦点回到触发按钮。
 */
export function StoryboardExportMenu({ onExport, disabled }: StoryboardExportMenuProps) {
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ readonly x: number; readonly y: number }>({
    x: 0,
    y: 0,
  });

  const focusTrigger = useCallback(() => {
    triggerRef.current?.focus();
  }, []);

  const openMenu = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    setPosition({
      x: rect?.left ?? 0,
      y: rect !== undefined && rect !== null ? rect.bottom + 4 : 0,
    });
    setOpen(true);
  }, []);

  const handleSelect = useCallback(
    (id: string) => {
      onExport(id as StoryboardExportAction);
      focusTrigger();
    },
    [onExport, focusTrigger],
  );

  const handleClose = useCallback(() => {
    setOpen(false);
  }, []);

  const handleAnchorKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (open && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <span
      ref={anchorRef}
      className="sb-export-menu-anchor"
      onKeyDown={handleAnchorKeyDown}
      onMouseDown={(event) => {
        // 菜单打开时点击触发按钮：阻止 Menu 的「点击外部」先关闭再被 click 重新打开。
        if (open && event.target === triggerRef.current) event.stopPropagation();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-default btn-sm sb-export-menu-button"
        data-testid="sb-export-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled === true}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
      >
        导出
      </button>
      {open ? (
        <Menu
          items={STORYBOARD_EXPORT_MENU_ITEMS}
          position={position}
          testId="sb-export-menu"
          ariaLabel="导出格式"
          onSelect={handleSelect}
          onClose={handleClose}
        />
      ) : null}
    </span>
  );
}

/** 供页面壳层使用：按动作分发到 Workbench 句柄方法（导出取消由调用方处理，不抛出）。 */
export function createStoryboardExportHandler(actions: {
  readonly exportFile: (kind: 'storyboard' | 'csv' | 'template') => Promise<void>;
  readonly exportPdf: () => void;
  readonly exportXlsx: () => Promise<void>;
}): (action: StoryboardExportAction) => void {
  return (action) => {
    switch (action) {
      case 'storyboard':
        void actions.exportFile('storyboard');
        break;
      case 'xlsx':
        void actions.exportXlsx();
        break;
      case 'csv':
        void actions.exportFile('csv');
        break;
      case 'pdf':
        actions.exportPdf();
        break;
      case 'template':
        void actions.exportFile('template');
        break;
      default:
        break;
    }
  };
}
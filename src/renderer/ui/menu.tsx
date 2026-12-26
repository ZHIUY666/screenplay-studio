import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';

export interface MenuEntry {
  readonly id: string;
  readonly label: string;
  readonly testId?: string;
  /** 危险操作（删除/覆盖）：文字使用 danger token。 */
  readonly danger?: boolean;
  readonly disabled?: boolean;
  /** 在该项之前渲染一条分隔线。 */
  readonly separatorBefore?: boolean;
  /** 右侧辅助提示（快捷键编号等），mono 字体。 */
  readonly hint?: string;
  /** 可选目录标识，渲染为 `data-project-dir`（项目切换菜单使用）。 */
  readonly dataDir?: string;
}

export interface MenuProps {
  readonly items: readonly MenuEntry[];
  readonly onSelect: (id: string) => void;
  readonly onClose: () => void;
  /** 锚点坐标（视口坐标，px）；超出右/下边界时自动翻转并夹取 8px 边距。 */
  readonly position: { readonly x: number; readonly y: number };
  readonly testId?: string;
  readonly ariaLabel?: string;
}

const EDGE_GAP = 8;
const ESTIMATED_ITEM_HEIGHT = 32;
const ESTIMATED_MENU_PADDING = 8;
const ESTIMATED_MENU_WIDTH = 208;

/**
 * 下拉 / 上下文菜单原语：固定定位、视口边缘自动翻转与夹取；支持方向键 / Home / End /
 * Enter / Space 导航，点击外部或 Esc 关闭。不引入第三方库。
 */
export function Menu({ items, onSelect, onClose, position, testId, ariaLabel }: MenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabledInitial = items
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.disabled !== true)
    .map(({ index }) => index);
  const [activeIndex, setActiveIndex] = useState<number>(enabledInitial[0] ?? -1);
  const [placement, setPlacement] = useState<{ left: number; top: number }>({
    left: position.x,
    top: position.y,
  });

  const enabledIndices = enabledInitial;

  /* 视口边缘翻转 / 夹取：优先出现在锚点右下；右/下空间不足时翻到左侧/上方，再夹取 8px。 */
  useLayoutEffect(() => {
    const el = rootRef.current;
    const menuWidth = el?.offsetWidth || ESTIMATED_MENU_WIDTH;
    const menuHeight = el?.offsetHeight || items.length * ESTIMATED_ITEM_HEIGHT + ESTIMATED_MENU_PADDING;

    let left = position.x;
    if (left + menuWidth > window.innerWidth - EDGE_GAP) left = position.x - menuWidth - EDGE_GAP;
    left = Math.min(Math.max(left, EDGE_GAP), window.innerWidth - menuWidth - EDGE_GAP);

    let top = position.y;
    if (top + menuHeight > window.innerHeight - EDGE_GAP) top = position.y - menuHeight - EDGE_GAP;
    top = Math.min(Math.max(top, EDGE_GAP), window.innerHeight - menuHeight - EDGE_GAP);

    setPlacement({ left, top });
  }, [position, items]);

  /* 点击外部关闭；Esc 关闭。 */
  useEffect(() => {
    const onPointerDown = (event: globalThis.MouseEvent) => {
      if (rootRef.current === null) return;
      if (!rootRef.current.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  /* 打开时聚焦首个可用项；菜单内 mousedown 不阻止默认行为之外的焦点迁移。 */
  useEffect(() => {
    const first = enabledIndices[0];
    if (first !== undefined) {
      itemRefs.current[first]?.focus();
    }
    // 仅在挂载时聚焦一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const focusIndex = (index: number) => {
    setActiveIndex(index);
    itemRefs.current[index]?.focus();
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (enabledIndices.length === 0) return;
    const current = enabledIndices.indexOf(activeIndex);
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight': {
        event.preventDefault();
        const next = enabledIndices[(current + 1) % enabledIndices.length]!;
        focusIndex(next);
        break;
      }
      case 'ArrowUp':
      case 'ArrowLeft': {
        event.preventDefault();
        const prev = enabledIndices[(current - 1 + enabledIndices.length) % enabledIndices.length]!;
        focusIndex(prev);
        break;
      }
      case 'Home': {
        event.preventDefault();
        focusIndex(enabledIndices[0]!);
        break;
      }
      case 'End': {
        event.preventDefault();
        focusIndex(enabledIndices[enabledIndices.length - 1]!);
        break;
      }
      case 'Enter':
      case ' ': {
        const entry = activeIndex >= 0 ? items[activeIndex] : undefined;
        if (entry !== undefined && entry.disabled !== true) {
          event.preventDefault();
          onSelect(entry.id);
          onClose();
        }
        break;
      }
      default:
        break;
    }
  };

  const handleSelect = (entry: MenuEntry) => {
    if (entry.disabled === true) return;
    onSelect(entry.id);
    onClose();
  };

  const handleItemMouseDown = (event: ReactMouseEvent<HTMLButtonElement>) => {
    // 防止点击菜单时把页面已有输入焦点移走；按钮点击仍正常触发。
    event.preventDefault();
  };

  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label={ariaLabel}
      data-testid={testId}
      className="ui-menu"
      style={{ left: placement.left, top: placement.top }}
      onKeyDown={handleMenuKeyDown}
      onMouseDown={(event) => event.preventDefault()}
    >
      {items.map((entry, index) => {
        const itemClasses = ['ui-menu-item'];
        if (entry.danger === true) itemClasses.push('ui-menu-item-danger');
        return (
          <Fragment key={entry.id}>
            {entry.separatorBefore === true ? (
              <div className="ui-menu-separator" role="separator" />
            ) : null}
            <button
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              type="button"
              role="menuitem"
              aria-disabled={entry.disabled === true ? 'true' : undefined}
              data-testid={entry.testId}
              data-project-dir={entry.dataDir}
              data-selected={activeIndex === index ? 'true' : 'false'}
              className={itemClasses.join(' ')}
              disabled={entry.disabled}
              onClick={() => handleSelect(entry)}
              onMouseEnter={() => {
                if (entry.disabled !== true) setActiveIndex(index);
              }}
              onMouseDown={handleItemMouseDown}
            >
              <span>{entry.label}</span>
              {entry.hint !== undefined && entry.hint !== '' ? (
                <span className="ui-menu-hint">{entry.hint}</span>
              ) : null}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}

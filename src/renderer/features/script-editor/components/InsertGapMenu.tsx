import { useEffect, useRef, useState } from 'react';
import { ELEMENT_KINDS, ELEMENT_KIND_LABELS, type ElementKind } from '@core/model/element';
import type { InsertMenuState } from '../editor/plugins';

export interface InsertGapMenuProps {
  readonly state: InsertMenuState;
  readonly onSelect: (kind: ElementKind) => void;
  readonly onClose: () => void;
}

/** 菜单宽度（与 editor.css `.sp-gap-menu` 一致）；高度按标题 + 六项 32px + 内边距估算。 */
const MENU_WIDTH = 224;
const MENU_HEIGHT = 28 + ELEMENT_KINDS.length * 32 + 8;
const EDGE_GAP = 8;

/**
 * 右键间隙插入菜单：六项固定顺序；编号 01–06 由 `data-index` + CSS `::before` 生成，
 * 按钮 textContent 只保留中文标签。定位按锚点做视口内翻转 / 夹取。
 */
export function InsertGapMenu({ state, onSelect, onClose }: InsertGapMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const placement = (() => {
    let left = state.x;
    let top = state.y;
    if (left + MENU_WIDTH > window.innerWidth - EDGE_GAP) left = state.x - MENU_WIDTH;
    if (top + MENU_HEIGHT > window.innerHeight - EDGE_GAP) top = state.y - MENU_HEIGHT;
    left = Math.min(Math.max(left, EDGE_GAP), window.innerWidth - MENU_WIDTH - EDGE_GAP);
    top = Math.min(Math.max(top, EDGE_GAP), window.innerHeight - MENU_HEIGHT - EDGE_GAP);
    return { left, top };
  })();

  useEffect(() => {
    const onPointerDown = (event: globalThis.MouseEvent) => {
      if (rootRef.current !== null && rootRef.current.contains(event.target as Node)) return;
      onClose();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        setActiveIndex((activeIndex + 1) % ELEMENT_KINDS.length);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        setActiveIndex((activeIndex - 1 + ELEMENT_KINDS.length) % ELEMENT_KINDS.length);
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(ELEMENT_KINDS[activeIndex]!);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, onSelect, activeIndex]);

  useEffect(() => {
    rootRef.current?.querySelector('button')?.focus();
  }, []);

  return (
    <div
      ref={rootRef}
      className="sp-gap-menu"
      data-testid="insert-gap-menu"
      role="menu"
      aria-label="在此处插入"
      style={{ left: placement.left, top: placement.top }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="sp-gap-menu-title">在此处插入</div>
      {ELEMENT_KINDS.map((kind, index) => (
        <button
          key={kind}
          type="button"
          role="menuitem"
          data-testid="insert-gap-item"
          data-kind={kind}
          data-index={String(index + 1).padStart(2, '0')}
          aria-current={activeIndex === index ? 'true' : undefined}
          onClick={() => onSelect(kind)}
          onMouseEnter={() => setActiveIndex(index)}
        >
          {ELEMENT_KIND_LABELS[kind]}
        </button>
      ))}
    </div>
  );
}

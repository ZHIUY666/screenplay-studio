import { useEffect, useRef, useState } from 'react';
import { ELEMENT_KINDS, ELEMENT_KIND_LABELS, type ElementKind } from '@core/model/element';
import type { BlockConvertMenuState } from '../editor/plugins';

export interface ElementConvertMenuProps {
  readonly state: BlockConvertMenuState;
  readonly onSelect: (kind: ElementKind) => void;
  /** 关闭菜单；`reason` 区分 Esc 关闭（焦点应回到编辑器）与外部点击关闭。 */
  readonly onClose: (reason?: 'escape' | 'outside') => void;
}

/** 菜单宽度（与 editor.css `.sp-gap-menu` 一致）；高度按标题 + 六项 32px + 内边距估算。 */
const MENU_WIDTH = 224;
const MENU_HEIGHT = 28 + ELEMENT_KINDS.length * 32 + 8;
const EDGE_GAP = 8;

/**
 * 右键元素转换菜单：六项固定顺序；编号 01–06 由 `data-index` + CSS `::before` 生成，
 * 按钮 textContent 只保留中文标签；当前类型项用 `aria-checked="true"` + `data-current="true"`
 * 标识，「当前」徽标由 CSS 生成。定位按锚点做视口内翻转 / 夹取。
 */
export function ElementConvertMenu({ state, onSelect, onClose }: ElementConvertMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(() => {
    const current = ELEMENT_KINDS.indexOf(state.currentKind);
    return current >= 0 ? current : 0;
  });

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
      onClose('outside');
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose('escape');
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        setActiveIndex((activeIndex + 1) % ELEMENT_KINDS.length);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        setActiveIndex((activeIndex - 1 + ELEMENT_KINDS.length) % ELEMENT_KINDS.length);
      } else if (event.key === 'Home') {
        event.preventDefault();
        setActiveIndex(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        setActiveIndex(ELEMENT_KINDS.length - 1);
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

  // 挂载时聚焦当前活动项（初始为当前类型项），保证焦点环与当前/活动项一致。
  useEffect(() => {
    const buttons = rootRef.current?.querySelectorAll('button');
    const target = buttons?.[activeIndex] ?? buttons?.[0];
    target?.focus();
    // 仅在挂载时聚焦；后续方向键由键盘处理器驱动高亮。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={rootRef}
      className="sp-gap-menu sp-convert-menu"
      data-testid="convert-menu"
      role="menu"
      aria-label="转换元素"
      style={{ left: placement.left, top: placement.top }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="sp-gap-menu-title">转换元素</div>
      {ELEMENT_KINDS.map((kind, index) => {
        const isCurrent = kind === state.currentKind;
        return (
          <button
            key={kind}
            type="button"
            role="menuitemradio"
            data-testid="convert-menu-item"
            data-kind={kind}
            data-index={String(index + 1).padStart(2, '0')}
            aria-checked={isCurrent ? 'true' : 'false'}
            data-current={isCurrent ? 'true' : undefined}
            aria-current={activeIndex === index ? 'true' : undefined}
            onClick={() => onSelect(kind)}
            onMouseEnter={() => setActiveIndex(index)}
          >
            {ELEMENT_KIND_LABELS[kind]}
          </button>
        );
      })}
    </div>
  );
}

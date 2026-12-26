import type { MouseEvent, ReactNode } from 'react';

export interface IconButtonProps {
  /** 无障碍标签，同时作为 Tooltip / title 文案；图标按钮必须有文字标签。 */
  readonly label: string;
  readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly children: ReactNode;
  readonly testId?: string;
  /** 尺寸档位：28（默认）或 32，px。 */
  readonly size?: 28 | 32;
  /** 选中/展开态：渲染 `data-active="true"`，底色使用 selected token。 */
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly ariaHasPopup?: 'menu';
  readonly ariaExpanded?: boolean;
}

/** 纯图标按钮原语：固定 28/32px，必须带 `aria-label`；点击事件透传原生鼠标事件，便于阻止冒泡。 */
export function IconButton({
  label,
  onClick,
  children,
  testId,
  size = 28,
  active,
  disabled,
  className,
  ariaHasPopup,
  ariaExpanded,
}: IconButtonProps) {
  const classes = ['ui-icon-button'];
  if (className !== undefined && className !== '') classes.push(className);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid={testId}
      data-active={active === true ? 'true' : 'false'}
      data-size={size}
      disabled={disabled}
      aria-haspopup={ariaHasPopup}
      aria-expanded={ariaExpanded}
      onClick={onClick}
      className={classes.join(' ')}
    >
      {children}
    </button>
  );
}

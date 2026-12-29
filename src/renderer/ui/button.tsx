import type { ReactNode } from 'react';

type ButtonKind = 'default' | 'primary' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  readonly testId?: string;
  readonly onClick?: (() => void) | undefined;
  readonly disabled?: boolean | undefined;
  readonly kind?: ButtonKind;
  readonly type?: 'button' | 'submit';
  /** 高度档位：sm=28px，md=32px（默认），lg=36px。 */
  readonly size?: ButtonSize;
  /** 追加到按钮上的额外类名，用于页面级微调；不含公共原语类。 */
  readonly className?: string;
  /** 原生 `title` 提示（快捷键说明等）。 */
  readonly title?: string;
  readonly children: ReactNode;
}

const SIZE_CLASS: Readonly<Record<ButtonSize, string>> = {
  sm: 'btn-sm',
  md: '',
  lg: 'btn-lg',
};

/** 通用按钮原语：默认=次级（raised 底 + 描边），primary=accent，danger=danger；外观由 base.css 按 token 区分。 */
export function Button({
  testId,
  onClick,
  disabled,
  kind = 'default',
  type = 'button',
  size = 'md',
  className,
  title,
  children,
}: ButtonProps) {
  const classes = ['btn', `btn-${kind}`, SIZE_CLASS[size]];
  if (className !== undefined && className !== '') classes.push(className);
  return (
    <button
      type={type}
      data-testid={testId}
      data-kind={kind}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={classes.filter(Boolean).join(' ')}
    >
      {children}
    </button>
  );
}

import type { ReactNode } from 'react';

export interface KbdProps {
  readonly children: ReactNode;
  readonly className?: string;
}

/** 键盘按键展示原语：mono 字体、panel 底 + 细边框；修饰键文案由平台映射生成，组件内不硬编码。 */
export function Kbd({ children, className }: KbdProps) {
  const classes = ['ui-kbd'];
  if (className !== undefined && className !== '') classes.push(className);
  return <kbd className={classes.join(' ')}>{children}</kbd>;
}

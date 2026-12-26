import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// vitest 默认未开启全局 globals，@testing-library/react 的自动清理不会注册；
// 每个用例结束后手动卸载已挂载组件，避免跨用例残留 DOM。
afterEach(() => {
  cleanup();
});

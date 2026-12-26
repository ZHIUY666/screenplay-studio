import type { ScreenplayBridge } from '@shared/bridge';

/**
 * 返回 preload 注入的桥接对象。浏览器开发模式或未挂载 preload 时为 null，
 * 调用方必须走 services 适配层，不允许直接访问 `window.screenplay`。
 */
export function getBridge(): ScreenplayBridge | null {
  return typeof window === 'undefined' ? null : (window.screenplay ?? null);
}

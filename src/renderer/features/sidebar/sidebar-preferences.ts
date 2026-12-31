/**
 * 侧栏折叠 / 宽度偏好本地存储 helper：剧本编辑台与分镜创作台共用。
 *
 * 全部读写 try/catch 容错：localStorage 不可用（隐私模式、被禁用）时回退内存默认值，
 * 不阻塞交互；不进日志、不写正文 / 标题。
 */

/** 折叠偏好的 localStorage 键；与剧本编辑台共享同一策略。 */
export const SIDEBAR_COLLAPSED_KEY = 'screenplay.sidebarCollapsed';

/** 分镜创作台侧栏宽度偏好的 localStorage 键。 */
export const STORYBOARD_SIDEBAR_WIDTH_KEY = 'screenplay.storyboardSidebarWidth';

/** 窗口窄于该宽度时侧栏默认收起，并以浮层抽屉形式展开。 */
export const NARROW_WIDTH_PX = 1180;

/** 侧栏宽度档位：默认 248px，最小 200px，最大 420px。 */
export const SIDEBAR_WIDTH_DEFAULT = 248;
export const SIDEBAR_WIDTH_MIN = 200;
export const SIDEBAR_WIDTH_MAX = 420;

/** 把任意宽度夹取到合法区间；非法 / 非数值回退默认值。 */
export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_WIDTH_DEFAULT;
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.round(width)));
}

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* 存储不可用时忽略，偏好只保留在内存。 */
  }
}

/** 读取初始折叠态：有存储值按存储值；无值或存储异常时按窗口宽度判断。 */
export function readInitialCollapsed(): boolean {
  const stored = readRaw(SIDEBAR_COLLAPSED_KEY);
  if (stored !== null) return stored === 'true';
  return typeof window !== 'undefined' && window.innerWidth < NARROW_WIDTH_PX;
}

/** 写回折叠偏好。 */
export function persistCollapsed(collapsed: boolean): void {
  writeRaw(SIDEBAR_COLLAPSED_KEY, collapsed ? 'true' : 'false');
}

/** 读取分镜侧栏宽度；损坏 / 越界 / 非法值回退默认 248px。 */
export function readSidebarWidth(): number {
  const raw = readRaw(STORYBOARD_SIDEBAR_WIDTH_KEY);
  if (raw === null) return SIDEBAR_WIDTH_DEFAULT;
  return clampSidebarWidth(Number.parseInt(raw, 10));
}

/** 写回分镜侧栏宽度（仅保存夹取后的合法整数）。 */
export function persistSidebarWidth(width: number): void {
  writeRaw(STORYBOARD_SIDEBAR_WIDTH_KEY, String(clampSidebarWidth(width)));
}

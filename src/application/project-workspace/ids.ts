/** 工具处理器用的不透明 id 生成（纯 Web Crypto，不依赖 node:crypto，供共享层复用）。 */
function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** 生成新分镜 id：`sb_` + 12 位 hex。 */
export function nextStoryboardId(): string {
  return `sb_${randomHex(6)}`;
}

/** 生成新镜头 id：`sh_` + 12 位 hex。 */
export function nextShotId(): string {
  return `sh_${randomHex(6)}`;
}
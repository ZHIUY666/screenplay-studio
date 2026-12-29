import { randomBytes } from 'node:crypto';

/** 随机段：hex，与主进程 id 生成器保持同格式（`sb_` / `sh_` 前缀）。 */
function randomHex(bytes: number): string {
  return randomBytes(bytes).toString('hex');
}

/** 生成新分镜 id：`sb_` + 12 位 hex。 */
export function nextStoryboardId(): string {
  return `sb_${randomHex(6)}`;
}

/** 生成新镜头 id：`sh_` + 12 位 hex。 */
export function nextShotId(): string {
  return `sh_${randomHex(6)}`;
}

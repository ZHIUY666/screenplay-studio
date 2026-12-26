import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Clock } from '@application/ports/clock';

/** 每个集成测试使用独立临时目录，afterEach 统一清理。 */
export async function makeTempDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'sp-int-'));
}

export async function cleanup(dir: string): Promise<void> {
  // Windows 上刚 rename 过的目录可能被瞬时锁定，递归删除偶发 ENOTEMPTY；少量重试兜底。
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true });
      return;
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  }
}

/** 可控时钟：测试备份轮转 / 时间戳时注入。 */
export function createTestClock(initialMs: number): Clock & { advance: (ms: number) => void } {
  let now = initialMs;
  return {
    nowMs: () => now,
    nowIso: () => new Date(now).toISOString(),
    advance: (ms) => {
      now += ms;
    },
  };
}

/** 最小合法 .screenplay 夹具（Part 1 解析器未就绪时仓库层按 parseOk:false 兜底）。 */
export const SAMPLE_SCREENPLAY = `%screenplay 1
%id sp_x
%title 测试
%author 作者甲

@action{id=a1} 你好
`;

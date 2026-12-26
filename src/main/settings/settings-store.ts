import { readFileSync } from 'node:fs';
import type { AppSettings } from '@shared/types';
import { atomicWriteFile } from '../persistence/atomic-writer';

/**
 * 设置存储：`<userData>/settings.json`。缺失 / 损坏时回退默认值，不抛异常；
 * 只接受两个布尔字段，合并后原子写入。内存缓存为权威值，落盘失败不回退用户选择。
 */

const DEFAULT_SETTINGS: AppSettings = {
  remoteErrorReportingEnabled: false,
  debugLoggingEnabled: false,
};

function normalize(value: unknown): AppSettings {
  const candidate = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  return {
    remoteErrorReportingEnabled: candidate.remoteErrorReportingEnabled === true,
    debugLoggingEnabled: candidate.debugLoggingEnabled === true,
  };
}

function load(filePath: string): AppSettings {
  try {
    return normalize(JSON.parse(readFileSync(filePath, 'utf8')) as unknown);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export interface SettingsStore {
  readonly get: () => AppSettings;
  readonly update: (patch: Partial<AppSettings>) => AppSettings;
  /** 等待已调度的落盘写入全部完成；写入失败已内部吞掉，不会 reject。 */
  readonly flush: () => Promise<void>;
}

export function createSettingsStore(filePath: string): SettingsStore {
  let cached: AppSettings | null = null;
  /** 落盘 Promise 链：多次 update 串行写同一文件，避免并发写交错；flush 可等待尾部写入。 */
  let pending: Promise<void> = Promise.resolve();

  function current(): AppSettings {
    if (cached === null) cached = load(filePath);
    return cached;
  }

  function scheduleWrite(data: string): void {
    pending = pending
      .then(() => atomicWriteFile(filePath, data))
      .catch(() => undefined);
  }

  return {
    get: () => ({ ...current() }),
    update: (patch) => {
      const base = current();
      const next: AppSettings = {
        remoteErrorReportingEnabled:
          patch.remoteErrorReportingEnabled ?? base.remoteErrorReportingEnabled,
        debugLoggingEnabled: patch.debugLoggingEnabled ?? base.debugLoggingEnabled,
      };
      cached = next;
      scheduleWrite(`${JSON.stringify(next, null, 2)}\n`);
      return next;
    },
    flush: () => pending,
  };
}

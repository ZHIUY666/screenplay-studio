import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSettingsStore } from '../../src/main/settings/settings-store';
import { cleanup, makeTempDir } from './helpers';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await cleanup(dir);
  tempDirs.length = 0;
});

describe('SettingsStore', () => {
  it('缺失文件回退默认值；损坏 JSON 不抛异常', async () => {
    const dir = await makeTempDir();
    tempDirs.push(dir);
    const store = createSettingsStore(path.join(dir, 'settings.json'));
    expect(store.get()).toEqual({ remoteErrorReportingEnabled: false, debugLoggingEnabled: false });

    writeFileSync(path.join(dir, 'settings.json'), '{not json', 'utf8');
    const reopened = createSettingsStore(path.join(dir, 'settings.json'));
    expect(reopened.get()).toEqual({ remoteErrorReportingEnabled: false, debugLoggingEnabled: false });
  });

  it('update 合并布尔字段，忽略未知键，原子写入文件', async () => {
    const dir = await makeTempDir();
    tempDirs.push(dir);
    const store = createSettingsStore(path.join(dir, 'settings.json'));
    const next = store.update({ debugLoggingEnabled: true });
    expect(next).toEqual({ remoteErrorReportingEnabled: false, debugLoggingEnabled: true });

    // 等待落盘链收尾，再轮询磁盘文件直到内容匹配；不依赖固定延时，避免并发负载下的竞态。
    await store.flush();
    await vi.waitFor(() => {
      const parsed = JSON.parse(readFileSync(path.join(dir, 'settings.json'), 'utf8')) as Record<
        string,
        unknown
      >;
      expect(parsed.debugLoggingEnabled).toBe(true);
      expect(parsed.remoteErrorReportingEnabled).toBe(false);
    });

    const reopened = createSettingsStore(path.join(dir, 'settings.json'));
    await reopened.flush();
    expect(reopened.get().debugLoggingEnabled).toBe(true);
  });

  it('部分更新保留另一字段', async () => {
    const dir = await makeTempDir();
    tempDirs.push(dir);
    const store = createSettingsStore(path.join(dir, 'settings.json'));
    store.update({ remoteErrorReportingEnabled: true });
    const next = store.update({ debugLoggingEnabled: true });
    expect(next.remoteErrorReportingEnabled).toBe(true);
    expect(next.debugLoggingEnabled).toBe(true);
    // 收尾挂起的落盘写入，确保 afterEach 清理临时目录前文件句柄已释放。
    await store.flush();
  });
});

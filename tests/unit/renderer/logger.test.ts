import { describe, expect, it } from 'vitest';
import { IpcLogger } from '@renderer/services/logger';
import type { ScreenplayBridge } from '@shared/bridge';
import type { LogRecord } from '@shared/types';

describe('IpcLogger', () => {
  it('setAppVersion 后新记录携带真实应用版本号', async () => {
    const batches: LogRecord[][] = [];
    const bridge = {
      log: {
        append: async (records: readonly LogRecord[]) => {
          batches.push([...records]);
          return { ok: true, value: null };
        },
      },
    } as unknown as ScreenplayBridge;
    const logger = new IpcLogger(bridge, '0.0.0', { nowIso: () => '2026-01-01T00:00:00.000Z' });
    logger.log({ level: 'info', event: 'boot', traceId: 'tr_before' });
    logger.setAppVersion('0.1.0');
    logger.log({ level: 'info', event: 'script.opened', traceId: 'tr_1' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const all = batches.flat();
    expect(all.find((record) => record.traceId === 'tr_before')?.appVersion).toBe('0.0.0');
    expect(all.find((record) => record.traceId === 'tr_1')?.appVersion).toBe('0.1.0');
  });
});
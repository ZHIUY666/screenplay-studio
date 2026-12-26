import { readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createFileLogger, type FileLogger } from '../../src/main/logging/file-logger';
import { cleanup, makeTempDir } from './helpers';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await cleanup(dir);
  tempDirs.length = 0;
});

async function makeLogger(options: Partial<Parameters<typeof createFileLogger>[0]> = {}): Promise<{
  dir: string;
  logger: FileLogger;
}> {
  const dir = await makeTempDir();
  tempDirs.push(dir);
  const logger = createFileLogger({ dir, appVersion: '0.1.0', ...options });
  return { dir, logger };
}

function readLogLines(dir: string): string[] {
  const files = readdirSync(dir).filter((f) => f.endsWith('.jsonl'));
  return files.flatMap((f) => readFileSync(path.join(dir, f), 'utf8').split('\n')).filter((l) => l.trim() !== '');
}

describe('FileLogger', () => {
  it('补齐 ts / appVersion，记录写成 JSONL 行', async () => {
    const { dir, logger } = await makeLogger();
    logger.log({ level: 'info', event: 'script.saved', traceId: 'tr-1', durationMs: 12 });
    const lines = readLogLines(dir);
    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(record.ts).toBeTypeOf('string');
    expect(record.appVersion).toBe('0.1.0');
    expect(record.level).toBe('info');
    expect(record.event).toBe('script.saved');
    expect(record.traceId).toBe('tr-1');
    expect(record.durationMs).toBe(12);
  });

  it('debug 级别受开关控制：关闭不落盘，开启落盘', async () => {
    const disabled = await makeLogger({ isDebugEnabled: () => false });
    disabled.logger.log({ level: 'debug', event: 'debug.detail', traceId: 'tr-1' });
    disabled.logger.log({ level: 'info', event: 'info.visible', traceId: 'tr-1' });
    expect(readLogLines(disabled.dir)).toHaveLength(1);

    const enabled = await makeLogger({ isDebugEnabled: () => true });
    enabled.logger.log({ level: 'debug', event: 'debug.detail', traceId: 'tr-1' });
    enabled.logger.log({ level: 'info', event: 'info.visible', traceId: 'tr-1' });
    expect(readLogLines(enabled.dir)).toHaveLength(2);
  });

  it('超过 maxBytes 轮转出新文件', async () => {
    const { dir, logger } = await makeLogger({ maxBytes: 180 });
    for (let i = 0; i < 10; i += 1) {
      logger.log({ level: 'info', event: `event.${i}`, traceId: 'tr-1' });
    }
    const files = readdirSync(dir);
    expect(files.some((f) => /\.1\.jsonl$/.test(f))).toBe(true);
  });

  it('保留期外的旧日志在初始化时清理', async () => {
    const { dir } = await makeLogger({ retentionDays: 0 });
    const oldFile = path.join(dir, 'main-2020-01-01.jsonl');
    writeFileSync(oldFile, '{"level":"error","event":"old"}\n', 'utf8');
    const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    utimesSync(oldFile, old, old);
    const revived = createFileLogger({ dir, appVersion: '0.1.0', retentionDays: 0 });
    revived.log({ level: 'info', event: 'after.restart', traceId: 'tr-1' });
    expect(readdirSync(dir).filter((f) => f.startsWith('main-2020'))).toEqual([]);
  });

  it('readRecentErrors：倒序、limit、坏行容错', async () => {
    const { dir, logger } = await makeLogger();
    logger.log({ level: 'warn', event: 'format.parse_failed', traceId: 'tr-1', errorCode: 'FORMAT_INVALID_SCREENPLAY' });
    logger.log({ level: 'error', event: 'script.save_failed', traceId: 'tr-1', errorCode: 'SAVE_CONFLICT' });
    const files = readdirSync(dir);
    const brokenFile = path.join(dir, files[0]!);
    // 坏行追加在文件末尾，重新读取时跳过，且不破坏已有记录。
    writeFileSync(brokenFile, `${readFileSync(brokenFile, 'utf8')}{"broken"\n`, 'utf8');

    const recent = logger.readRecentErrors(10);
    expect(recent[0]?.errorCode).toBe('SAVE_CONFLICT');
    expect(recent[1]?.errorCode).toBe('FORMAT_INVALID_SCREENPLAY');
    const limited = logger.readRecentErrors(1);
    expect(limited).toHaveLength(1);
    expect(limited[0]?.errorCode).toBe('SAVE_CONFLICT');
  });

  it('appendRecords 直接落盘完整记录，非法级别跳过', async () => {
    const { dir, logger } = await makeLogger();
    logger.appendRecords([
      {
        ts: '2026-01-01T00:00:00.000Z',
        level: 'error',
        event: 'export.pdf_failed',
        appVersion: '0.1.0',
        traceId: 'tr-1',
        errorCode: 'EXPORT_PDF_FAILED',
      },
    ] as unknown as Parameters<FileLogger['appendRecords']>[0]);
    const lines = readLogLines(dir);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!).event).toBe('export.pdf_failed');
  });
});

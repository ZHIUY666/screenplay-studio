import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { rotateBackups } from '../../../src/main/persistence/backup-rotator';

const DAY_MS = 24 * 60 * 60 * 1000;
const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await rm(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-rot-'));
  tempDirs.push(dir);
  return dir;
}

async function touch(dir: string, name: string, content: string, mtimeMs: number): Promise<void> {
  await writeFile(path.join(dir, name), content, 'utf8');
  utimesSync(path.join(dir, name), new Date(mtimeMs), new Date(mtimeMs));
}

describe('rotateBackups 版本轮转隔离', () => {
  it('旧自动备份过期清理；手动版本与 sidecar 全部保留', async () => {
    const dir = await makeTempDir();
    const now = Date.now();
    const old = now - 10 * DAY_MS;

    for (let i = 1; i <= 25; i += 1) {
      await touch(dir, `auto-${String(i).padStart(2, '0')}.screenplay`, `v${i}`, old);
    }
    for (let i = 1; i <= 3; i += 1) {
      await touch(dir, `v-manual-${i}.screenplay`, `里程碑${i}`, old);
      await touch(dir, `v-manual-${i}.screenplay.meta.json`, `{ "label": "里程碑${i}" }`, old);
    }

    await rotateBackups(dir, now);

    const entries = await readdir(dir);
    const auto = entries.filter((n) => n.endsWith('.screenplay') && !n.startsWith('v-'));
    const manual = entries.filter((n) => n.startsWith('v-') && n.endsWith('.screenplay'));
    const meta = entries.filter((n) => n.endsWith('.meta.json'));
    expect(auto).toHaveLength(0);
    expect(manual).toHaveLength(3);
    expect(meta).toHaveLength(3);
  });

  it('近期自动备份只保留最近 20 份；手动版本不占轮转名额', async () => {
    const dir = await makeTempDir();
    const now = Date.now();

    for (let i = 1; i <= 25; i += 1) {
      // mtime 递增，便于按时间排序保留最近 20 份。
      await touch(
        dir,
        `auto-${String(i).padStart(2, '0')}.screenplay`,
        `v${i}`,
        now - (25 - i) * 1000,
      );
    }
    for (let i = 1; i <= 3; i += 1) {
      await touch(dir, `v-manual-${i}.screenplay`, `里程碑${i}`, now - i * 1000);
      await touch(
        dir,
        `v-manual-${i}.screenplay.meta.json`,
        `{ "label": "里程碑${i}" }`,
        now - i * 1000,
      );
    }

    await rotateBackups(dir, now);

    const entries = await readdir(dir);
    const auto = entries.filter((n) => n.endsWith('.screenplay') && !n.startsWith('v-'));
    const manual = entries.filter((n) => n.startsWith('v-') && n.endsWith('.screenplay'));
    const meta = entries.filter((n) => n.endsWith('.meta.json'));
    expect(auto).toHaveLength(20);
    expect(manual).toHaveLength(3);
    expect(meta).toHaveLength(3);
    // 保留的是最近 20 份（auto-06 .. auto-25）。
    expect(auto).toContain('auto-25.screenplay');
    expect(auto).not.toContain('auto-01.screenplay');
  });
});

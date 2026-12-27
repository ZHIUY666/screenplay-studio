import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  isAutoVersionFileName,
  pruneAutoVersions,
  sanitizeTimestamp,
  writeAutoVersion,
} from '../../../src/main/persistence/backup-rotator';
import { AUTO_VERSION_FILE_NAME } from '@shared/constants';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await rm(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-auto-'));
  tempDirs.push(dir);
  return dir;
}

async function touch(dir: string, name: string, content: string, mtimeMs: number): Promise<void> {
  await writeFile(path.join(dir, name), content, 'utf8');
  utimesSync(path.join(dir, name), new Date(mtimeMs), new Date(mtimeMs));
}

async function listAll(dir: string): Promise<string[]> {
  return (await readdir(dir)).sort();
}

function autoFiles(entries: readonly string[]): string[] {
  return entries.filter((name) => name.endsWith('.screenplay') && !name.startsWith('v-'));
}

describe('writeAutoVersion 唯一自动快照', () => {
  it('目录不存在时自动创建，并原子写入 autosave.screenplay', async () => {
    const backupRoot = await makeTempDir();
    const result = await writeAutoVersion({
      backupRoot,
      scriptId: 'sp_01',
      content: Buffer.from('第一次保存的新文本', 'utf8'),
    });
    expect(result.backupFileName).toBe(AUTO_VERSION_FILE_NAME);
    const dir = path.join(backupRoot, 'sp_01');
    expect(await listAll(dir)).toEqual([AUTO_VERSION_FILE_NAME]);
    expect(await readFile(path.join(dir, AUTO_VERSION_FILE_NAME), 'utf8')).toBe(
      '第一次保存的新文本',
    );
  });

  it('多次写入只保留唯一 autosave.screenplay 且内容为最新，不留临时文件', async () => {
    const backupRoot = await makeTempDir();
    await writeAutoVersion({ backupRoot, scriptId: 'sp_01', content: 'v1' });
    await writeAutoVersion({ backupRoot, scriptId: 'sp_01', content: 'v2' });
    await writeAutoVersion({ backupRoot, scriptId: 'sp_01', content: Buffer.from('v3', 'utf8') });

    const dir = path.join(backupRoot, 'sp_01');
    const entries = await listAll(dir);
    expect(entries).toEqual([AUTO_VERSION_FILE_NAME]);
    expect(await readFile(path.join(dir, AUTO_VERSION_FILE_NAME), 'utf8')).toBe('v3');
  });

  it('备份目录被同名文件占位时写入失败并向上抛出（由仓库层映射 SAVE_BACKUP_FAILED）', async () => {
    const backupRoot = await makeTempDir();
    await writeFile(path.join(backupRoot, 'sp_01'), '占位文件', 'utf8');
    await expect(
      writeAutoVersion({ backupRoot, scriptId: 'sp_01', content: '新文本' }),
    ).rejects.toBeTruthy();
  });
});

describe('pruneAutoVersions 只保留唯一自动快照', () => {
  it('已有 autosave.screenplay：删除所有历史自动文件，手动版本与 sidecar 完整保留', async () => {
    const dir = await makeTempDir();
    await touch(dir, AUTO_VERSION_FILE_NAME, '最新自动', 9000);
    await touch(dir, 'auto-01.screenplay', '旧自动1', 1000);
    await touch(dir, 'auto-02.screenplay', '旧自动2', 2000);
    await touch(dir, '2026-01-01T00-00-00-000Z.screenplay', '旧时间戳', 3000);
    await touch(dir, 'v-manual-1.screenplay', '里程碑1', 500);
    await touch(dir, 'v-manual-1.screenplay.meta.json', '{ "label": "里程碑1" }', 500);
    await touch(dir, 'v-manual-2.screenplay', '里程碑2', 400);
    await touch(dir, 'v-manual-2.screenplay.meta.json', '{ "label": "里程碑2" }', 400);

    await pruneAutoVersions(dir);

    const entries = await listAll(dir);
    expect(autoFiles(entries)).toEqual([AUTO_VERSION_FILE_NAME]);
    expect(entries.filter((n) => n.startsWith('v-') && n.endsWith('.screenplay'))).toEqual([
      'v-manual-1.screenplay',
      'v-manual-2.screenplay',
    ]);
    expect(entries.filter((n) => n.endsWith('.meta.json'))).toEqual([
      'v-manual-1.screenplay.meta.json',
      'v-manual-2.screenplay.meta.json',
    ]);
    expect(await readFile(path.join(dir, AUTO_VERSION_FILE_NAME), 'utf8')).toBe('最新自动');
  });

  it('无 autosave.screenplay（历史数据）：按 mtime 保留最新一份自动备份，删其余', async () => {
    const dir = await makeTempDir();
    await touch(dir, 'auto-01.screenplay', '最旧', 1000);
    await touch(dir, 'auto-03.screenplay', '最新', 5000);
    await touch(dir, 'auto-02.screenplay', '中间', 3000);
    await touch(dir, 'v-manual-1.screenplay', '里程碑', 500);
    await touch(dir, 'v-manual-1.screenplay.meta.json', '{ "label": "里程碑" }', 500);

    await pruneAutoVersions(dir);

    const entries = await listAll(dir);
    expect(autoFiles(entries)).toEqual(['auto-03.screenplay']);
    expect(entries).toContain('v-manual-1.screenplay');
    expect(entries).toContain('v-manual-1.screenplay.meta.json');
    expect(await readFile(path.join(dir, 'auto-03.screenplay'), 'utf8')).toBe('最新');
  });

  it('指定 keepFileName 时保留指定自动文件（如刚写入的 autosave.screenplay），删除其余', async () => {
    const dir = await makeTempDir();
    await touch(dir, AUTO_VERSION_FILE_NAME, '当前', 1000);
    await touch(dir, 'auto-9.screenplay', '更晚但历史', 9000);

    await pruneAutoVersions(dir, AUTO_VERSION_FILE_NAME);

    const entries = await listAll(dir);
    expect(autoFiles(entries)).toEqual([AUTO_VERSION_FILE_NAME]);
    await expect(stat(path.join(dir, AUTO_VERSION_FILE_NAME))).resolves.toBeTruthy();
  });

  it('目录不存在或无自动文件时不抛错，手动版本不受影响', async () => {
    const root = await makeTempDir();
    await expect(pruneAutoVersions(path.join(root, 'missing'))).resolves.toBeUndefined();

    const dir = await makeTempDir();
    await touch(dir, 'v-only.screenplay', '里程碑', 1000);
    await touch(dir, 'v-only.screenplay.meta.json', '{ "label": "只有手动" }', 1000);
    await pruneAutoVersions(dir);
    expect(await listAll(dir)).toEqual(['v-only.screenplay', 'v-only.screenplay.meta.json']);
  });
});

describe('命名辅助', () => {
  it('isAutoVersionFileName：自动快照/历史时间戳为 true，手动 v- 前缀与非法名为 false', () => {
    expect(isAutoVersionFileName(AUTO_VERSION_FILE_NAME)).toBe(true);
    expect(isAutoVersionFileName('2026-01-01T00-00-00-000Z.screenplay')).toBe(true);
    expect(isAutoVersionFileName('auto-1.screenplay')).toBe(true);
    expect(isAutoVersionFileName('v-20260101T103012-000Z.screenplay')).toBe(false);
    expect(isAutoVersionFileName('v-a.screenplay.meta.json')).toBe(false);
    expect(isAutoVersionFileName('../escape.screenplay')).toBe(false);
  });

  it('sanitizeTimestamp 把 ISO 中的冒号与点替换为短横线', () => {
    expect(sanitizeTimestamp('2026-01-01T10:30:12.000Z')).toBe('2026-01-01T10-30-12-000Z');
  });
});

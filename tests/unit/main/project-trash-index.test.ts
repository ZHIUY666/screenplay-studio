import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path, { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createProjectTrashIndexStore,
  type TrashedProjectEntry,
} from '../../../src/main/project-registry/project-trash-index';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await rm(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

async function makeDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-trash-index-'));
  tempDirs.push(dir);
  return dir;
}

function entry(over: Partial<TrashedProjectEntry> = {}): TrashedProjectEntry {
  return {
    id: 'trp_test01',
    parentDir: '/tmp/parents',
    trashName: '夜班-lfu8abc',
    originalDir: '/tmp/parents/夜班',
    name: '夜班剧场',
    deletedAtMs: 1_700_000_000_000,
    ...over,
  };
}

describe('ProjectTrashIndexStore', () => {
  it('缺失文件回退空表；损坏 JSON 不抛异常', async () => {
    const dir = await makeDir();
    const store = createProjectTrashIndexStore(path.join(dir, 'trash-index.json'));
    expect(store.list()).toEqual([]);

    writeFileSync(path.join(dir, 'trash-index.json'), '{bad json', 'utf8');
    const reopened = createProjectTrashIndexStore(path.join(dir, 'trash-index.json'));
    expect(reopened.list()).toEqual([]);
  });

  it('schemaVersion 不符 / 非法条目回退空表或被过滤', async () => {
    const dir = await makeDir();
    const file = path.join(dir, 'trash-index.json');
    writeFileSync(
      file,
      JSON.stringify({ schemaVersion: 99, entries: [entry()] }),
      'utf8',
    );
    expect(createProjectTrashIndexStore(file).list()).toEqual([]);

    writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 1,
        entries: [
          entry({ id: '../evil' }),
          entry({ trashName: '../escape' }),
          entry({ parentDir: '' }),
          entry({ deletedAtMs: Number.NaN }),
          entry(),
        ],
      }),
      'utf8',
    );
    const store = createProjectTrashIndexStore(file);
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0]?.id).toBe('trp_test01');
  });

  it('add 插入并串行落盘；重复 id 覆盖；remove 移除', async () => {
    const dir = await makeDir();
    const file = path.join(dir, 'trash-index.json');
    const store = createProjectTrashIndexStore(file);

    store.add(entry());
    store.add(entry({ name: '夜班剧场改名' }));
    await store.flush();

    const onDisk = JSON.parse(readFileSync(file, 'utf8')) as {
      schemaVersion: number;
      entries: TrashedProjectEntry[];
    };
    expect(onDisk.schemaVersion).toBe(1);
    expect(onDisk.entries).toHaveLength(1);
    expect(onDisk.entries[0]?.name).toBe('夜班剧场改名');

    store.remove('trp_test01');
    await store.flush();
    expect(store.list()).toEqual([]);
    const reopened = createProjectTrashIndexStore(file);
    expect(reopened.list()).toEqual([]);
  });

  it('重新打开后保留已落盘条目', async () => {
    const dir = await makeDir();
    const file = path.join(dir, 'trash-index.json');
    const first = createProjectTrashIndexStore(file);
    first.add(entry());
    await first.flush();

    const reopened = createProjectTrashIndexStore(file);
    expect(reopened.list()).toHaveLength(1);
    expect(reopened.list()[0]?.originalDir).toBe(resolve('/tmp/parents/夜班'));
  });
});

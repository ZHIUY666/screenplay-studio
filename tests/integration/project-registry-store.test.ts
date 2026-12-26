import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectRegistryStore } from '../../src/main/project-registry/project-registry-store';
import { cleanup, makeTempDir } from './helpers';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await cleanup(dir);
  tempDirs.length = 0;
});

describe('ProjectRegistryStore', () => {
  it('缺失文件回退空表；损坏 JSON 不抛异常', async () => {
    const dir = await makeTempDir();
    tempDirs.push(dir);
    const store = createProjectRegistryStore(path.join(dir, 'projects.json'));
    expect(store.list()).toEqual([]);

    writeFileSync(path.join(dir, 'projects.json'), '{bad json', 'utf8');
    const reopened = createProjectRegistryStore(path.join(dir, 'projects.json'));
    expect(reopened.list()).toEqual([]);
  });

  it('register 插入；重复注册保留 createdAtMs，刷新名称与 lastOpenedAtMs', async () => {
    const dir = await makeTempDir();
    tempDirs.push(dir);
    const store = createProjectRegistryStore(path.join(dir, 'projects.json'));

    store.register({ dir: path.join(dir, 'A'), name: '甲', createdAtMs: 100, lastOpenedAtMs: 100 });
    store.register({ dir: path.join(dir, 'A'), name: '甲改', createdAtMs: 999, lastOpenedAtMs: 200 });
    await store.flush();

    const list = store.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: '甲改', createdAtMs: 100, lastOpenedAtMs: 200 });

    const onDisk = JSON.parse(readFileSync(path.join(dir, 'projects.json'), 'utf8')) as {
      projects: Array<{ readonly createdAtMs: number }>;
    };
    expect(onDisk.projects).toHaveLength(1);
    expect(onDisk.projects[0]?.createdAtMs).toBe(100);
  });

  it('按规范化路径去重（Windows 大小写不敏感）', async () => {
    const dir = await makeTempDir();
    tempDirs.push(dir);
    const store = createProjectRegistryStore(path.join(dir, 'projects.json'));

    const first =
      process.platform === 'win32' ? path.join(dir, 'ProjectA') : path.join(dir, 'projecta');
    store.register({ dir: first, name: '甲', createdAtMs: 1, lastOpenedAtMs: 1 });
    const second =
      process.platform === 'win32' ? path.join(dir, 'PROJECTA') : path.join(dir, 'projecta');
    store.register({ dir: second, name: '甲二', createdAtMs: 2, lastOpenedAtMs: 2 });

    expect(store.list()).toHaveLength(1);
    expect(store.list()[0]?.name).toBe('甲二');
  });

  it('rename 与 remove 更新表并串行落盘', async () => {
    const dir = await makeTempDir();
    tempDirs.push(dir);
    const store = createProjectRegistryStore(path.join(dir, 'projects.json'));

    store.register({ dir: path.join(dir, 'A'), name: '甲', createdAtMs: 1, lastOpenedAtMs: 1 });
    store.rename(path.join(dir, 'A'), '甲新');
    expect(store.list()[0]?.name).toBe('甲新');
    store.remove(path.join(dir, 'A'));
    await store.flush();

    expect(store.list()).toEqual([]);
    const onDisk = JSON.parse(readFileSync(path.join(dir, 'projects.json'), 'utf8')) as {
      projects: unknown[];
    };
    expect(onDisk.projects).toEqual([]);
  });
});

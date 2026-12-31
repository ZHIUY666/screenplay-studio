import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Project } from '@core/model/project';
import { PROJECT_FILE_NAME, SCRIPTS_DIR_NAME, TRASH_DIR_NAME } from '@shared/constants';
import { createProjectRegistryStore } from '../../src/main/project-registry/project-registry-store';
import { createProjectTrashIndexStore } from '../../src/main/project-registry/project-trash-index';
import { createFsProjectCatalog } from '../../src/main/project-registry/fs-project-catalog';
import { cleanup, createTestClock, makeTempDir, SAMPLE_SCREENPLAY } from './helpers';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await cleanup(dir);
  tempDirs.length = 0;
});

async function seedProject(
  rootDir: string,
  folder: string,
  name: string,
  updatedAtMs: number,
): Promise<string> {
  const dir = join(rootDir, folder);
  await mkdir(join(dir, SCRIPTS_DIR_NAME), { recursive: true });
  const project: Project = {
    schemaVersion: 1,
    id: `prj_${folder}`,
    name,
    preset: 'us-feature',
    autosaveMs: 1200,
    createdAt: new Date(updatedAtMs - 1000).toISOString(),
    updatedAt: new Date(updatedAtMs).toISOString(),
  };
  await writeFile(join(dir, PROJECT_FILE_NAME), `${JSON.stringify(project, null, 2)}\n`);
  await writeFile(join(dir, SCRIPTS_DIR_NAME, 'a.screenplay'), SAMPLE_SCREENPLAY);
  return dir;
}

function makeCatalog(root: string, withIndex: boolean) {
  const clock = createTestClock(1_000_000);
  const registry = createProjectRegistryStore(join(root, 'projects.json'));
  const trashIndex = withIndex
    ? createProjectTrashIndexStore(join(root, 'trash-index.json'))
    : undefined;
  const catalog = createFsProjectCatalog({
    registry,
    clock,
    revealDirectory: async () => null,
    trashIndex,
    newTrashId: () => 'trp_test_id',
  });
  return { clock, registry, trashIndex, catalog };
}

describe('项目回收站（索引 + 历史扫描）', () => {
  it('删除写入索引；列出可恢复；恢复后移回原目录、重新注册并移除索引', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const { registry, trashIndex, catalog, clock } = makeCatalog(root, true);

    const dir = await seedProject(root, 'p1', '夜班剧场', 900_000);
    await catalog.registerProject({ dir, traceId: 'tr-1' });

    const trashed = await catalog.trashProject({ dir, traceId: 'tr-1' });
    expect(trashed.ok).toBe(true);
    expect(trashIndex?.list()).toHaveLength(1);

    const listed = await catalog.listTrashedProjects({ traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value).toHaveLength(1);
    const item = listed.value[0]!;
    expect(item.id).toBe('trp_test_id');
    expect(item.name).toBe('夜班剧场');
    expect(item.recoverable).toBe(true);
    expect(item.deletedAtMs).toBe(clock.nowMs());
    // 摘要不回传绝对路径字段。
    expect('dir' in item).toBe(false);

    const restored = await catalog.restoreTrashedProject({ trashedId: item.id, traceId: 'tr-1' });
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.value.dir).toBe(dir);
    expect(registry.list()).toHaveLength(1);
    expect(trashIndex?.list()).toEqual([]);

    const back = await catalog.listProjects({ traceId: 'tr-1' });
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value.some((p) => p.dir === dir)).toBe(true);

    const afterRestore = await catalog.listTrashedProjects({ traceId: 'tr-1' });
    expect(afterRestore.ok).toBe(true);
    if (!afterRestore.ok) return;
    expect(afterRestore.value).toEqual([]);
  });

  it('原目录已存在时恢复自动生成 `-恢复` 目录，不覆盖原目录', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const { catalog, trashIndex } = makeCatalog(root, true);

    const dir = await seedProject(root, 'p1', '夜班剧场', 900_000);
    await catalog.registerProject({ dir, traceId: 'tr-1' });
    await catalog.trashProject({ dir, traceId: 'tr-1' });

    // 原路径被另一个项目占用。
    const occupant = await seedProject(root, 'p1', '占用项目', 950_000);
    await catalog.registerProject({ dir: occupant, traceId: 'tr-1' });

    const listed = await catalog.listTrashedProjects({ traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const restored = await catalog.restoreTrashedProject({
      trashedId: listed.value[0]!.id,
      traceId: 'tr-1',
    });
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;

    // 占用项目未被覆盖。
    const occupantRaw = JSON.parse(await readFile(join(occupant, PROJECT_FILE_NAME), 'utf8')) as {
      name: string;
    };
    expect(occupantRaw.name).toBe('占用项目');
    expect(restored.value.dir).toBe(join(root, 'p1-恢复'));
    expect(trashIndex?.list()).toEqual([]);

    const restoredStat = await stat(restored.value.dir);
    expect(restoredStat.isDirectory()).toBe(true);
  });

  it('历史未索引 `.trash` 条目经已注册父目录扫描列出并可恢复', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const { catalog, registry } = makeCatalog(root, false);

    // 已注册项目，其父目录纳入历史扫描范围。
    const other = await seedProject(root, 'other', '其它项目', 900_000);
    await catalog.registerProject({ dir: other, traceId: 'tr-1' });

    // 手工构造历史回收目录：`<folder>-<stamp>`。
    const trashRoot = join(root, TRASH_DIR_NAME);
    await mkdir(trashRoot, { recursive: true });
    const legacyDir = join(trashRoot, '旧项目-lfu8abc');
    await mkdir(join(legacyDir, SCRIPTS_DIR_NAME), { recursive: true });
    const legacyProject: Project = {
      schemaVersion: 1,
      id: 'prj_legacy',
      name: '旧项目',
      preset: 'us-feature',
      autosaveMs: 1200,
      createdAt: new Date(900_000).toISOString(),
      updatedAt: new Date(900_000).toISOString(),
    };
    await writeFile(join(legacyDir, PROJECT_FILE_NAME), JSON.stringify(legacyProject, null, 2));

    const listed = await catalog.listTrashedProjects({ traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value).toHaveLength(1);
    const legacy = listed.value[0]!;
    expect(legacy.id.startsWith('legacy_')).toBe(true);
    expect(legacy.name).toBe('旧项目');
    expect(legacy.recoverable).toBe(true);

    const restored = await catalog.restoreTrashedProject({ trashedId: legacy.id, traceId: 'tr-1' });
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.value.dir).toBe(join(root, '旧项目'));
    expect(registry.list().some((e) => e.dir === join(root, '旧项目'))).toBe(true);
  });

  it('损坏 project.json 标记不可恢复；恢复拒绝且不丢索引条目；缺失目录被忽略', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const { catalog, trashIndex, registry } = makeCatalog(root, true);

    const dir = await seedProject(root, 'p1', '夜班剧场', 900_000);
    await catalog.registerProject({ dir, traceId: 'tr-1' });
    await catalog.trashProject({ dir, traceId: 'tr-1' });

    // 损坏回收目录内的 project.json。
    const trashRoot = join(root, TRASH_DIR_NAME);
    const trashEntries = await readdir(trashRoot);
    const trashDir = join(trashRoot, trashEntries[0]!);
    await writeFile(join(trashDir, PROJECT_FILE_NAME), '{bad json', 'utf8');

    const listed = await catalog.listTrashedProjects({ traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value).toHaveLength(1);
    expect(listed.value[0]!.recoverable).toBe(false);

    const restore = await catalog.restoreTrashedProject({
      trashedId: listed.value[0]!.id,
      traceId: 'tr-1',
    });
    expect(restore.ok).toBe(false);
    if (restore.ok) return;
    expect(restore.error.code).toBe('SYSTEM_PROJECT_INVALID');
    // 索引条目保留，注册表未被污染。
    expect(trashIndex?.list()).toHaveLength(1);
    expect(registry.list()).toEqual([]);

    // 另一条目磁盘目录被移除后，索引条目被忽略。
    const missing = await seedProject(root, 'missing', '丢失项目', 900_000);
    await catalog.trashProject({ dir: missing, traceId: 'tr-1' });
    const movedMissing = (await readdir(trashRoot)).filter((n) => n.startsWith('missing-'))[0]!;
    await rm(join(trashRoot, movedMissing), { recursive: true, force: true });
    const listedAfter = await catalog.listTrashedProjects({ traceId: 'tr-1' });
    expect(listedAfter.ok).toBe(true);
    if (!listedAfter.ok) return;
    expect(listedAfter.value).toHaveLength(1); // 仅剩损坏条目
  });

  it('越界 / 非法索引条目被拒绝，不移动、不注册', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const { catalog, trashIndex, registry } = makeCatalog(root, true);

    // 1) trashName 含路径穿越：列表忽略、恢复找不到。
    trashIndex?.add({
      id: 'trp_evil',
      parentDir: root,
      trashName: '../escape',
      originalDir: join(root, 'escape'),
      name: '越界条目',
      deletedAtMs: 1_700_000_000_000,
    });

    // 2) originalDir 越出父目录：构造合法回收源目录，但恢复应拒绝且不移动。
    const trashRoot = join(root, TRASH_DIR_NAME);
    const evilSource = join(trashRoot, 'fake-lfu8abc');
    await mkdir(join(evilSource, SCRIPTS_DIR_NAME), { recursive: true });
    const evilProject: Project = {
      schemaVersion: 1,
      id: 'prj_evil',
      name: '越界条目',
      preset: 'us-feature',
      autosaveMs: 500,
      createdAt: new Date(900_000).toISOString(),
      updatedAt: new Date(900_000).toISOString(),
    };
    await writeFile(join(evilSource, PROJECT_FILE_NAME), JSON.stringify(evilProject, null, 2));
    trashIndex?.add({
      id: 'trp_evil2',
      parentDir: root,
      trashName: 'fake-lfu8abc',
      originalDir: join(root, '..', 'outside-project'),
      name: '越界条目',
      deletedAtMs: 1_700_000_000_000,
    });
    await trashIndex?.flush();

    const listed = await catalog.listTrashedProjects({ traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    // 穿越 trashName 被忽略；originalDir 越界条目仍列出但标记不可恢复。
    expect(listed.value).toHaveLength(1);
    expect(listed.value[0]!.id).toBe('trp_evil2');

    const restore = await catalog.restoreTrashedProject({
      trashedId: 'trp_evil2',
      traceId: 'tr-1',
    });
    expect(restore.ok).toBe(false);
    if (restore.ok) return;
    expect(restore.error.code).toBe('FS_INVALID_PATH');
    // 源目录仍在 .trash，注册表未被污染。
    await expect(stat(evilSource)).resolves.toBeDefined();
    expect(registry.list()).toEqual([]);
  });
});

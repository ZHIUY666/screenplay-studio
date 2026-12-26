import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Project } from '@core/model/project';
import { BACKUP_DIR_NAME, PROJECT_FILE_NAME, SCRIPTS_DIR_NAME, TRASH_DIR_NAME } from '@shared/constants';
import { createProjectRegistryStore } from '../../src/main/project-registry/project-registry-store';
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
  scripts: ReadonlyArray<{ readonly fileName: string; readonly text: string }>,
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
  for (const script of scripts) {
    await writeFile(join(dir, SCRIPTS_DIR_NAME, script.fileName), script.text);
  }
  return dir;
}

describe('FsProjectCatalog', () => {
  it('registerProject 注册；listProjects 派生 ok 摘要（剧本数、字数、修改时间）', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const clock = createTestClock(1_000_000);
    const registry = createProjectRegistryStore(join(root, 'projects.json'));
    const catalog = createFsProjectCatalog({
      registry,
      clock,
      revealDirectory: async () => null,
    });

    const dir = await seedProject(root, 'p1', '夜班剧场', [{ fileName: 'a.screenplay', text: SAMPLE_SCREENPLAY }], 900_000);
    const registered = await catalog.registerProject({ dir, traceId: 'tr-1' });
    expect(registered.ok).toBe(true);

    const listed = await catalog.listProjects({ traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value).toHaveLength(1);
    const summary = listed.value[0];
    expect(summary?.status).toBe('ok');
    expect(summary?.name).toBe('夜班剧场');
    expect(summary?.scriptCount).toBe(1);
    expect(summary?.scripts[0]?.wordCount).toBeGreaterThan(0);
    expect(summary?.projectId).toBe('prj_p1');
  });

  it('missing / invalid：目录缺失为 missing，project.json 损坏为 invalid，单条失败不影响其它项目', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const clock = createTestClock(1_000_000);
    const registry = createProjectRegistryStore(join(root, 'projects.json'));
    const catalog = createFsProjectCatalog({ registry, clock, revealDirectory: async () => null });

    const validDir = await seedProject(root, 'p1', '正常项目', [], 900_000);
    await catalog.registerProject({ dir: validDir, traceId: 'tr-1' });

    const corruptDir = join(root, 'p2');
    await mkdir(corruptDir, { recursive: true });
    await writeFile(join(corruptDir, PROJECT_FILE_NAME), '{bad json', 'utf8');
    // 损坏项目无法经 registerProject 入库；直接写入注册表模拟“曾经正常、后被损坏”的条目。
    registry.register({ dir: corruptDir, name: '损坏项目', createdAtMs: 1, lastOpenedAtMs: 1 });

    // 已注册后磁盘目录被移除 → missing
    const removedDir = await seedProject(root, 'p3', '被删除项目', [], 900_000);
    await catalog.registerProject({ dir: removedDir, traceId: 'tr-1' });
    await rename(removedDir, join(root, 'orphan'));

    const listed = await catalog.listProjects({ traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const byName = Object.fromEntries(listed.value.map((s) => [s.name, s.status]));
    expect(byName['正常项目']).toBe('ok');
    expect(byName['被删除项目']).toBe('missing');
    const corrupt = listed.value.find((s) => s.dir === corruptDir);
    expect(corrupt?.status).toBe('invalid');
  });

  it('排序：lastOpenedAtMs 降序；同值按 modifiedAtMs 降序，再按名称升序', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const clock = createTestClock(1_000_000);
    const registry = createProjectRegistryStore(join(root, 'projects.json'));
    const catalog = createFsProjectCatalog({ registry, clock, revealDirectory: async () => null });

    const older = await seedProject(root, 'p-a', '乙项目', [], 800_000);
    const newer = await seedProject(root, 'p-b', '甲项目', [], 950_000);
    await catalog.registerProject({ dir: older, traceId: 'tr-1' });
    clock.advance(1000);
    await catalog.registerProject({ dir: newer, traceId: 'tr-1' });

    const listed = await catalog.listProjects({ traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value.map((s) => s.name)).toEqual(['甲项目', '乙项目']);

    // 相同 lastOpenedAtMs：名称升序
    const root2 = await makeTempDir();
    tempDirs.push(root2);
    const registry2 = createProjectRegistryStore(join(root2, 'projects.json'));
    const catalog2 = createFsProjectCatalog({ registry: registry2, clock, revealDirectory: async () => null });
    const beta = await seedProject(root2, 'p-b', 'Beta', [], 900_000);
    const alpha = await seedProject(root2, 'p-a', 'Alpha', [], 900_000);
    await catalog2.registerProject({ dir: beta, traceId: 'tr-1' });
    await catalog2.registerProject({ dir: alpha, traceId: 'tr-1' });
    const listed2 = await catalog2.listProjects({ traceId: 'tr-1' });
    expect(listed2.ok).toBe(true);
    if (!listed2.ok) return;
    expect(listed2.value.map((s) => s.name)).toEqual(['Alpha', 'Beta']);
  });

  it('renameProject：备份旧 project.json，写新名称，不改文件夹名并同步注册表', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const clock = createTestClock(1_000_000);
    const registry = createProjectRegistryStore(join(root, 'projects.json'));
    const catalog = createFsProjectCatalog({ registry, clock, revealDirectory: async () => null });

    const dir = await seedProject(root, 'p1', '旧名', [], 900_000);
    await catalog.registerProject({ dir, traceId: 'tr-1' });

    const renamed = await catalog.renameProject({ dir, name: '新名', traceId: 'tr-1' });
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    expect(renamed.value.name).toBe('新名');

    // 旧文件已备份到 .backup/
    const backups = await readdir(join(dir, BACKUP_DIR_NAME));
    expect(backups.some((name) => name.startsWith('project-') && name.endsWith('.json'))).toBe(true);

    const raw = JSON.parse(await readFile(join(dir, PROJECT_FILE_NAME), 'utf8')) as { name: string };
    expect(raw.name).toBe('新名');
    // 文件夹名未改
    expect(join(root, 'p1')).toBe(dir);

    const listed = await catalog.listProjects({ traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value[0]?.name).toBe('新名');
  });

  it('trashProject：存在则移入父目录 .trash 并移除注册；不存在仅移除注册', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const clock = createTestClock(1_000_000);
    const registry = createProjectRegistryStore(join(root, 'projects.json'));
    const catalog = createFsProjectCatalog({ registry, clock, revealDirectory: async () => null });

    const existing = await seedProject(root, 'p1', '待删除', [], 900_000);
    await catalog.registerProject({ dir: existing, traceId: 'tr-1' });
    const trashed = await catalog.trashProject({ dir: existing, traceId: 'tr-1' });
    expect(trashed.ok).toBe(true);
    if (!trashed.ok) return;
    expect(trashed.value).toEqual({ trashed: true });

    await expect(stat(existing)).rejects.toThrow();
    const trashEntries = await readdir(join(root, TRASH_DIR_NAME));
    expect(trashEntries.some((name) => name.startsWith('p1-'))).toBe(true);
    expect(registry.list()).toEqual([]);

    // 目录本就不存在 → 仅移除注册
    const missing = join(root, 'p-missing');
    await registry.register({ dir: missing, name: '幽灵', createdAtMs: 1, lastOpenedAtMs: 1 });
    const missingTrash = await catalog.trashProject({ dir: missing, traceId: 'tr-1' });
    expect(missingTrash.ok).toBe(true);
    if (!missingTrash.ok) return;
    expect(missingTrash.value).toEqual({ trashed: false });
    expect(registry.list()).toEqual([]);
  });

  it('revealProject：存在目录调用注入函数；打开失败映射 FS_READ_FAILED', async () => {
    const root = await makeTempDir();
    tempDirs.push(root);
    const clock = createTestClock(1_000_000);
    const revealed: string[] = [];
    const registry = createProjectRegistryStore(join(root, 'projects.json'));
    const catalog = createFsProjectCatalog({
      registry,
      clock,
      revealDirectory: async (dir) => {
        revealed.push(dir);
        return null;
      },
    });
    const dir = await seedProject(root, 'p1', '项目', [], 900_000);

    const ok = await catalog.revealProject({ dir, traceId: 'tr-1' });
    expect(ok.ok).toBe(true);
    expect(revealed).toEqual([dir]);

    const failingRegistry = createProjectRegistryStore(join(root, 'projects2.json'));
    const failingCatalog = createFsProjectCatalog({
      registry: failingRegistry,
      clock,
      revealDirectory: async () => 'boom',
    });
    const failed = await failingCatalog.revealProject({ dir, traceId: 'tr-1' });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe('FS_READ_FAILED');
  });
});

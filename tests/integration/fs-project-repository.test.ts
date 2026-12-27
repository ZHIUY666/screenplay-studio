import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { utimesSync } from 'node:fs';
import path from 'node:path';
import { describe, afterEach, expect, it } from 'vitest';
import { createFsProjectRepository } from '../../src/main/persistence/fs-project-repository';
import { systemClock } from '../../src/main/system/clock';
import { createSystemIdGenerator } from '../../src/main/system/id-generator';
import {
  BACKUP_DIR_NAME,
  MANUAL_VERSION_META_SUFFIX,
  PROJECT_FILE_NAME,
  SCRIPTS_DIR_NAME,
  TRASH_DIR_NAME,
} from '@shared/constants';
import type { ProjectRepository } from '@application/ports/project-repository';
import type { FileStamp } from '@shared/types';
import { parseScreenplay, serializeScreenplay } from '@core/screenplay-format';
import type { Screenplay } from '@core/model/screenplay';
import { cleanup, createTestClock, makeTempDir, SAMPLE_SCREENPLAY } from './helpers';

interface Harness {
  readonly dir: string;
  readonly repo: ProjectRepository;
}

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await cleanup(dir);
  tempDirs.length = 0;
});

async function harness(): Promise<Harness> {
  const dir = await makeTempDir();
  tempDirs.push(dir);
  const repo = createFsProjectRepository({ clock: systemClock, ids: createSystemIdGenerator() });
  return { dir, repo };
}

async function createSampleProject(h: Harness, name = '夜班'): Promise<string> {
  const result = await h.repo.createProject({ parentDir: h.dir, name, traceId: 'tr-test' });
  expect(result.ok).toBe(true);
  return (result as { value: { dir: string } }).value.dir;
}

describe('FsProjectRepository', () => {
  it('createProject：创建目录结构与合法 project.json', async () => {
    const h = await harness();
    const result = await h.repo.createProject({ parentDir: h.dir, name: '夜班', traceId: 'tr-1' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const projectDir = result.value.dir;
    for (const sub of [SCRIPTS_DIR_NAME, 'exports', BACKUP_DIR_NAME, TRASH_DIR_NAME]) {
      const info = await stat(path.join(projectDir, sub));
      expect(info.isDirectory()).toBe(true);
    }
    const raw = await readFile(path.join(projectDir, PROJECT_FILE_NAME), 'utf8');
    const json = JSON.parse(raw) as {
      schemaVersion: number;
      id: string;
      name: string;
      preset: string;
      autosaveMs: number;
      createdAt: string;
      updatedAt: string;
    };
    expect(json.schemaVersion).toBe(1);
    expect(json.id).toMatch(/^prj_/);
    expect(json.name).toBe('夜班');
    expect(json.preset).toBe('us-feature');
    expect(json.autosaveMs).toBe(1200);
    expect(Number.isNaN(Date.parse(json.createdAt))).toBe(false);
    expect(Number.isNaN(Date.parse(json.updatedAt))).toBe(false);
    expect(result.value.scripts).toEqual([]);
  });

  it('createProject：父目录已存在 → FS_ALREADY_EXISTS；父目录缺失 → FS_NOT_FOUND', async () => {
    const h = await harness();
    await h.repo.createProject({ parentDir: h.dir, name: '项目甲', traceId: 'tr-1' });
    const duplicate = await h.repo.createProject({
      parentDir: h.dir,
      name: '项目甲',
      traceId: 'tr-1',
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error.code).toBe('FS_ALREADY_EXISTS');

    const missingParent = await h.repo.createProject({
      parentDir: path.join(h.dir, 'no-such-dir'),
      name: '项目乙',
      traceId: 'tr-1',
    });
    expect(missingParent.ok).toBe(false);
    if (!missingParent.ok) expect(missingParent.error.code).toBe('FS_NOT_FOUND');
  });

  it('openProject：目录缺失 → FS_NOT_FOUND；project.json 缺失/损坏/高版本 → SYSTEM_PROJECT_INVALID', async () => {
    const h = await harness();
    const missingDir = await h.repo.openProject({ dir: path.join(h.dir, 'nope'), traceId: 'tr-1' });
    expect(missingDir.ok).toBe(false);
    if (!missingDir.ok) expect(missingDir.error.code).toBe('FS_NOT_FOUND');

    const projectDir = await createSampleProject(h);
    await writeFile(path.join(projectDir, PROJECT_FILE_NAME), '{{{ not json', 'utf8');
    const corrupt = await h.repo.openProject({ dir: projectDir, traceId: 'tr-1' });
    expect(corrupt.ok).toBe(false);
    if (!corrupt.ok) expect(corrupt.error.code).toBe('SYSTEM_PROJECT_INVALID');

    await writeFile(
      path.join(projectDir, PROJECT_FILE_NAME),
      JSON.stringify({
        schemaVersion: 99,
        id: 'prj_x',
        name: '夜班',
        preset: 'us-feature',
        autosaveMs: 1200,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
      'utf8',
    );
    const highVersion = await h.repo.openProject({ dir: projectDir, traceId: 'tr-1' });
    expect(highVersion.ok).toBe(false);
    if (!highVersion.ok) expect(highVersion.error.code).toBe('SYSTEM_PROJECT_INVALID');

    await writeFile(path.join(projectDir, PROJECT_FILE_NAME), '{"schemaVersion":1}', 'utf8');
    const incomplete = await h.repo.openProject({ dir: projectDir, traceId: 'tr-1' });
    expect(incomplete.ok).toBe(false);
    if (!incomplete.ok) expect(incomplete.error.code).toBe('SYSTEM_PROJECT_INVALID');
  });

  it('openProject / listScripts：扫描剧本并按文件名升序', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'b.screenplay',
      text: SAMPLE_SCREENPLAY,
      traceId: 'tr-1',
    });
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'a.screenplay',
      text: SAMPLE_SCREENPLAY,
      traceId: 'tr-1',
    });
    const opened = await h.repo.openProject({ dir: projectDir, traceId: 'tr-1' });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.value.scripts.map((s) => s.fileName)).toEqual(['a.screenplay', 'b.screenplay']);

    const listed = await h.repo.listScripts({ dir: projectDir, traceId: 'tr-1' });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value.map((s) => s.fileName)).toEqual(['a.screenplay', 'b.screenplay']);
  });

  it('createScript：成功返回摘要；重复 → FS_ALREADY_EXISTS；非法文件名 → FS_INVALID_PATH', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    const created = await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: SAMPLE_SCREENPLAY,
      traceId: 'tr-1',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.fileName).toBe('ep-01.screenplay');
    expect(created.value.sizeBytes).toBeGreaterThan(0);

    const duplicate = await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: 'x',
      traceId: 'tr-1',
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error.code).toBe('FS_ALREADY_EXISTS');

    for (const bad of ['../x.screenplay', 'a/b.screenplay', '.hidden.screenplay', 'x.txt']) {
      const rejected = await h.repo.createScript({
        dir: projectDir,
        fileName: bad,
        text: 'x',
        traceId: 'tr-1',
      });
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.error.code).toBe('FS_INVALID_PATH');
    }
  });

  it('readScript：返回文本与版本戳', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: SAMPLE_SCREENPLAY,
      traceId: 'tr-1',
    });
    const read = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.text).toBe(SAMPLE_SCREENPLAY);
    expect(read.value.stamp.mtimeMs).toBeGreaterThan(0);
    expect(read.value.stamp.size).toBe(Buffer.byteLength(SAMPLE_SCREENPLAY, 'utf8'));
  });

  it('saveScript：覆盖前写备份，备份内容为旧文本，返回新戳与备份文件名', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: '旧文本',
      traceId: 'tr-1',
    });
    const before = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(before.ok).toBe(true);
    if (!before.ok) return;

    const saved = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: '新文本',
      expectedStamp: before.value.stamp,
      allowOverwrite: false,
      traceId: 'tr-1',
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.value.backupFileName).not.toBeNull();
    expect(saved.value.stamp.size).toBe(Buffer.byteLength('新文本', 'utf8'));

    const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
    const backupFiles = await readdir(backupDir);
    expect(backupFiles).toHaveLength(1);
    const backupText = await readFile(path.join(backupDir, backupFiles[0]!), 'utf8');
    expect(backupText).toBe('旧文本');

    const after = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value.text).toBe('新文本');
  });

  it('saveScript：连续保存产生多份备份', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: 'v0',
      traceId: 'tr-1',
    });
    let stamp: FileStamp | null = null;
    for (let i = 1; i <= 3; i += 1) {
      const read = await h.repo.readScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        traceId: 'tr-1',
      });
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      stamp = read.value.stamp;
      const saved = await h.repo.saveScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        scriptId: 'sp_x',
        text: `v${i}`,
        expectedStamp: stamp,
        allowOverwrite: false,
        traceId: 'tr-1',
      });
      expect(saved.ok).toBe(true);
    }
    const backups = await h.repo.listBackups({
      dir: projectDir,
      scriptId: 'sp_x',
      traceId: 'tr-1',
    });
    expect(backups.ok).toBe(true);
    if (!backups.ok) return;
    expect(backups.value).toHaveLength(3);
  });

  it('saveScript：外部修改后未覆盖 → SAVE_CONFLICT，磁盘保留外部版本', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    const target = path.join(projectDir, SCRIPTS_DIR_NAME, 'ep-01.screenplay');
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: '初始',
      traceId: 'tr-1',
    });
    const before = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    await writeFile(target, '外部改动', 'utf8');

    const conflict = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: '内部版本',
      expectedStamp: before.value.stamp,
      allowOverwrite: false,
      traceId: 'tr-1',
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.error.code).toBe('SAVE_CONFLICT');
    expect(await readFile(target, 'utf8')).toBe('外部改动');
  });

  it('saveScript：allowOverwrite=true 覆盖成功，备份为外部版本', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    const target = path.join(projectDir, SCRIPTS_DIR_NAME, 'ep-01.screenplay');
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: '初始',
      traceId: 'tr-1',
    });
    const before = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    await writeFile(target, '外部改动', 'utf8');

    const saved = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: '内部版本',
      expectedStamp: before.value.stamp,
      allowOverwrite: true,
      traceId: 'tr-1',
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
    const backupFiles = await readdir(backupDir);
    const backupText = await readFile(path.join(backupDir, backupFiles[0]!), 'utf8');
    expect(backupText).toBe('外部改动');
    expect(await readFile(target, 'utf8')).toBe('内部版本');
  });

  it('saveScript：备份目录被文件占位 → SAVE_BACKUP_FAILED，原文件不变', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: '初始',
      traceId: 'tr-1',
    });
    const before = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    await writeFile(path.join(projectDir, BACKUP_DIR_NAME, 'sp_x'), '占位', 'utf8');

    const failed = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: '新内容',
      expectedStamp: before.value.stamp,
      allowOverwrite: false,
      traceId: 'tr-1',
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe('SAVE_BACKUP_FAILED');
    expect(
      await readFile(path.join(projectDir, SCRIPTS_DIR_NAME, 'ep-01.screenplay'), 'utf8'),
    ).toBe('初始');
  });

  it('saveScript：目标缺失 → FS_NOT_FOUND；非法 scriptId / fileName 被拒', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    const missing = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ghost.screenplay',
      scriptId: 'sp_x',
      text: 'x',
      expectedStamp: null,
      allowOverwrite: false,
      traceId: 'tr-1',
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('FS_NOT_FOUND');

    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: '初始',
      traceId: 'tr-1',
    });
    const badId = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp bad!',
      text: 'x',
      expectedStamp: null,
      allowOverwrite: true,
      traceId: 'tr-1',
    });
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.error.code).toBe('FS_INVALID_PATH');

    const badName = await h.repo.saveScript({
      dir: projectDir,
      fileName: '../escape.screenplay',
      scriptId: 'sp_x',
      text: 'x',
      expectedStamp: null,
      allowOverwrite: true,
      traceId: 'tr-1',
    });
    expect(badName.ok).toBe(false);
    if (!badName.ok) expect(badName.error.code).toBe('FS_INVALID_PATH');
  });

  it('renameScript：成功改名；目标存在 → FS_ALREADY_EXISTS；戳过期 → SAVE_CONFLICT', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'old.screenplay',
      text: SAMPLE_SCREENPLAY,
      traceId: 'tr-1',
    });
    const before = await h.repo.readScript({
      dir: projectDir,
      fileName: 'old.screenplay',
      traceId: 'tr-1',
    });
    expect(before.ok).toBe(true);
    if (!before.ok) return;

    const renamed = await h.repo.renameScript({
      dir: projectDir,
      fileName: 'old.screenplay',
      newFileName: 'new.screenplay',
      text: SAMPLE_SCREENPLAY,
      expectedStamp: before.value.stamp,
      traceId: 'tr-1',
    });
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    expect(renamed.value.summary.fileName).toBe('new.screenplay');
    await expect(
      readFile(path.join(projectDir, SCRIPTS_DIR_NAME, 'new.screenplay'), 'utf8'),
    ).resolves.toBe(SAMPLE_SCREENPLAY);
    await expect(
      stat(path.join(projectDir, SCRIPTS_DIR_NAME, 'old.screenplay')),
    ).rejects.toBeTruthy();

    await h.repo.createScript({
      dir: projectDir,
      fileName: 'other.screenplay',
      text: '其他',
      traceId: 'tr-1',
    });
    const targetExists = await h.repo.renameScript({
      dir: projectDir,
      fileName: 'new.screenplay',
      newFileName: 'other.screenplay',
      text: SAMPLE_SCREENPLAY,
      expectedStamp: renamed.value.stamp,
      traceId: 'tr-1',
    });
    expect(targetExists.ok).toBe(false);
    if (!targetExists.ok) expect(targetExists.error.code).toBe('FS_ALREADY_EXISTS');

    const stale = await h.repo.renameScript({
      dir: projectDir,
      fileName: 'new.screenplay',
      newFileName: 'stale.screenplay',
      text: SAMPLE_SCREENPLAY,
      expectedStamp: { mtimeMs: 1, size: 1 },
      traceId: 'tr-1',
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error.code).toBe('SAVE_CONFLICT');
  });

  it('deleteScript：移入 .trash 且内容保留；再次删除 → FS_NOT_FOUND', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: '待删除',
      traceId: 'tr-1',
    });
    const deleted = await h.repo.deleteScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(deleted.ok).toBe(true);

    const trashFiles = await readdir(path.join(projectDir, TRASH_DIR_NAME));
    expect(trashFiles).toHaveLength(1);
    expect(await readFile(path.join(projectDir, TRASH_DIR_NAME, trashFiles[0]!), 'utf8')).toBe(
      '待删除',
    );

    const again = await h.repo.deleteScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe('FS_NOT_FOUND');
  });

  it('listBackups 倒序；readBackup 内容正确；非法备份名被拒', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: 'v0',
      traceId: 'tr-1',
    });
    for (let i = 1; i <= 2; i += 1) {
      const read = await h.repo.readScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        traceId: 'tr-1',
      });
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      await h.repo.saveScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        scriptId: 'sp_x',
        text: `v${i}`,
        expectedStamp: read.value.stamp,
        allowOverwrite: false,
        traceId: 'tr-1',
      });
    }
    const backups = await h.repo.listBackups({
      dir: projectDir,
      scriptId: 'sp_x',
      traceId: 'tr-1',
    });
    expect(backups.ok).toBe(true);
    if (!backups.ok) return;
    expect(backups.value).toHaveLength(2);
    expect(backups.value[0]!.savedAtMs).toBeGreaterThanOrEqual(backups.value[1]!.savedAtMs);

    const latest = backups.value[0]!;
    const readBackup = await h.repo.readBackup({
      dir: projectDir,
      scriptId: 'sp_x',
      backupFileName: latest.fileName,
      traceId: 'tr-1',
    });
    expect(readBackup.ok).toBe(true);
    if (!readBackup.ok) return;
    expect(readBackup.value.text).toBe('v1');

    const badName = await h.repo.readBackup({
      dir: projectDir,
      scriptId: 'sp_x',
      backupFileName: '../escape.screenplay',
      traceId: 'tr-1',
    });
    expect(badName.ok).toBe(false);
    if (!badName.ok) expect(badName.error.code).toBe('FS_INVALID_PATH');
  });

  it('备份轮转：保留最近 20 份，超 7 天的旧备份被清理', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: 'v0',
      traceId: 'tr-1',
    });
    for (let i = 1; i <= 22; i += 1) {
      const read = await h.repo.readScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        traceId: 'tr-1',
      });
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      await h.repo.saveScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        scriptId: 'sp_x',
        text: `v${i}`,
        expectedStamp: read.value.stamp,
        allowOverwrite: true,
        traceId: 'tr-1',
      });
    }
    const backups = await h.repo.listBackups({
      dir: projectDir,
      scriptId: 'sp_x',
      traceId: 'tr-1',
    });
    expect(backups.ok).toBe(true);
    if (!backups.ok) return;
    expect(backups.value.length).toBeLessThanOrEqual(20);

    // 把除最新一份外的备份回拨到 10 天前，再触发一次保存，验证过期清理。
    const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
    const old = Date.now() - 10 * 24 * 60 * 60 * 1000;
    const files = await readdir(backupDir);
    for (const file of files.slice(0, -1)) {
      utimesSync(path.join(backupDir, file), new Date(old), new Date(old));
    }
    const read = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: 'v23',
      expectedStamp: read.value.stamp,
      allowOverwrite: true,
      traceId: 'tr-1',
    });
    const after = await h.repo.listBackups({ dir: projectDir, scriptId: 'sp_x', traceId: 'tr-1' });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const backup of after.value) {
      expect(backup.savedAtMs).toBeGreaterThanOrEqual(weekAgo);
    }
  });

  it('保存后 scripts 目录不留临时文件', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: 'v0',
      traceId: 'tr-1',
    });
    const read = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: 'v1',
      expectedStamp: read.value.stamp,
      allowOverwrite: true,
      traceId: 'tr-1',
    });
    const leftovers = (await readdir(path.join(projectDir, SCRIPTS_DIR_NAME))).filter((f) =>
      f.endsWith('.tmp'),
    );
    expect(leftovers).toEqual([]);
  });

  it('解析→序列化→仓库写入→读回全链路往返：六类元素与多行文本一致，改名/重开后仍可解析', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);

    const source: Screenplay = {
      schemaVersion: 1,
      id: 'sp_roundtrip',
      meta: { title: '往返测试', author: '测试作者' },
      elements: [
        { kind: 'sceneHeading', id: 's01', number: '1', text: 'INT. 便利店 - 夜' },
        { kind: 'action', id: 'a01', text: '白炽灯嗡嗡作响。\n收银台后，店员刷着手机。' },
        { kind: 'character', id: 'c01', text: '店员' },
        { kind: 'parenthetical', id: 'p01', text: '（头也不抬）' },
        { kind: 'dialogue', id: 'd01', text: '欢迎光临。\n还有别的吗？' },
        { kind: 'transition', id: 't01', text: 'CUT TO:' },
      ],
    };
    const written = serializeScreenplay(source);

    // 1. 经 createScript 写入磁盘。
    const created = await h.repo.createScript({
      dir: projectDir,
      fileName: 'roundtrip.screenplay',
      text: written,
      traceId: 'tr-rt',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.scriptId).toBe(source.id);
    expect(created.value.parseOk).toBe(true);

    // 2. readScript 读回，解析后与原始模型深度相等，再序列化与写入文本逐字符相等。
    const firstRead = await h.repo.readScript({
      dir: projectDir,
      fileName: 'roundtrip.screenplay',
      traceId: 'tr-rt',
    });
    expect(firstRead.ok).toBe(true);
    if (!firstRead.ok) return;

    const firstParse = parseScreenplay(firstRead.value.text);
    expect(firstParse.ok).toBe(true);
    if (!firstParse.ok) return;
    expect(firstParse.screenplay).toEqual(source);
    expect(serializeScreenplay(firstParse.screenplay)).toBe(written);

    // 3. 再经 saveScript 带戳覆盖写一次，读回仍一致。
    const saved = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'roundtrip.screenplay',
      scriptId: source.id,
      text: written,
      expectedStamp: firstRead.value.stamp,
      allowOverwrite: false,
      traceId: 'tr-rt',
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    // 4. 改名后经 openProject 重开，扫描摘要可解析且 scriptId 不变。
    const renamed = await h.repo.renameScript({
      dir: projectDir,
      fileName: 'roundtrip.screenplay',
      newFileName: 'renamed.screenplay',
      text: written,
      expectedStamp: saved.value.stamp,
      traceId: 'tr-rt',
    });
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;

    const reopened = await h.repo.openProject({ dir: projectDir, traceId: 'tr-rt' });
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) return;
    const reopenedSummary = reopened.value.scripts.find((s) => s.fileName === 'renamed.screenplay');
    expect(reopenedSummary?.parseOk).toBe(true);
    expect(reopenedSummary?.scriptId).toBe(source.id);

    // 5. 改名后读回文件，再次解析与序列化仍与原始模型 / 写入文本一致。
    const renamedRead = await h.repo.readScript({
      dir: projectDir,
      fileName: 'renamed.screenplay',
      traceId: 'tr-rt',
    });
    expect(renamedRead.ok).toBe(true);
    if (!renamedRead.ok) return;
    const secondParse = parseScreenplay(renamedRead.value.text);
    expect(secondParse.ok).toBe(true);
    if (!secondParse.ok) return;
    expect(secondParse.screenplay).toEqual(source);
    expect(serializeScreenplay(secondParse.screenplay)).toBe(written);
  });

  it('stamp 归一化：保存返回整数 mtimeMs，且与再次读取的 stamp 严格相等', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: 'v0',
      traceId: 'tr-1',
    });
    const before = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(before.ok).toBe(true);
    if (!before.ok) return;

    const saved = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: 'v1',
      expectedStamp: before.value.stamp,
      allowOverwrite: false,
      traceId: 'tr-1',
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(Number.isInteger(saved.value.stamp.mtimeMs)).toBe(true);
    expect(saved.value.stamp.mtimeMs).toBeGreaterThanOrEqual(0);

    const after = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(saved.value.stamp).toEqual(after.value.stamp);
  });

  describe('版本管理（手动里程碑版本）', () => {
    async function placeBackup(
      backupDir: string,
      name: string,
      content: string,
      mtimeMs: number,
    ): Promise<void> {
      await writeFile(path.join(backupDir, name), content, 'utf8');
      utimesSync(path.join(backupDir, name), new Date(mtimeMs), new Date(mtimeMs));
    }

    it('createVersion：写入快照 + sidecar，返回手动版本信息', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        text: '正文内容',
        traceId: 'tr-1',
      });

      const created = await h.repo.createVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        fileName: 'ep-01.screenplay',
        label: '  第二稿  ',
        traceId: 'tr-1',
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      const info = created.value;
      expect(info.kind).toBe('manual');
      expect(info.fileName.startsWith('v-')).toBe(true);
      expect(info.label).toBe('第二稿');
      expect(info.sizeBytes).toBe(Buffer.byteLength('正文内容'));

      const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
      const snapshotRaw = await readFile(path.join(backupDir, info.fileName), 'utf8');
      expect(snapshotRaw).toBe('正文内容');
      const metaRaw = await readFile(
        path.join(backupDir, `${info.fileName}${MANUAL_VERSION_META_SUFFIX}`),
        'utf8',
      );
      const meta = JSON.parse(metaRaw) as {
        schemaVersion: number;
        label: string | null;
        createdAtMs: number;
      };
      expect(meta.schemaVersion).toBe(1);
      expect(meta.label).toBe('第二稿');
      expect(meta.createdAtMs).toBe(info.savedAtMs);
    });

    it('createVersion：空白标签归一化为 null；超长标签拒绝 SYSTEM_INVALID_INPUT', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        text: '正文',
        traceId: 'tr-1',
      });

      const blank = await h.repo.createVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        fileName: 'ep-01.screenplay',
        label: '   ',
        traceId: 'tr-1',
      });
      expect(blank.ok).toBe(true);
      if (blank.ok) expect(blank.value.label).toBeNull();

      const longLabel = 'x'.repeat(61);
      const rejected = await h.repo.createVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        fileName: 'ep-01.screenplay',
        label: longLabel,
        traceId: 'tr-1',
      });
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.error.code).toBe('SYSTEM_INVALID_INPUT');
    });

    it('createVersion：非法 scriptId / fileName 被拒；脚本缺失 → FS_NOT_FOUND', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        text: '正文',
        traceId: 'tr-1',
      });

      const badId = await h.repo.createVersion({
        dir: projectDir,
        scriptId: 'sp bad!',
        fileName: 'ep-01.screenplay',
        label: null,
        traceId: 'tr-1',
      });
      expect(badId.ok).toBe(false);
      if (!badId.ok) expect(badId.error.code).toBe('FS_INVALID_PATH');

      const badName = await h.repo.createVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        fileName: '../evil.screenplay',
        label: null,
        traceId: 'tr-1',
      });
      expect(badName.ok).toBe(false);
      if (!badName.ok) expect(badName.error.code).toBe('FS_INVALID_PATH');

      const missing = await h.repo.createVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        fileName: 'ghost.screenplay',
        label: null,
        traceId: 'tr-1',
      });
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.error.code).toBe('FS_NOT_FOUND');
    });

    it('createVersion：同毫秒重名追加 -1，快照与 sidecar 两份并存', async () => {
      const clock = createTestClock(1_700_000_000_000);
      const repo = createFsProjectRepository({ clock, ids: createSystemIdGenerator() });
      const dir = await makeTempDir();
      tempDirs.push(dir);
      const project = await repo.createProject({ parentDir: dir, name: '夜班', traceId: 'tr-1' });
      expect(project.ok).toBe(true);
      if (!project.ok) return;
      const projectDir = project.value.dir;
      await repo.createScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        text: 'v1',
        traceId: 'tr-1',
      });

      const first = await repo.createVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        fileName: 'ep-01.screenplay',
        label: null,
        traceId: 'tr-1',
      });
      const second = await repo.createVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        fileName: 'ep-01.screenplay',
        label: null,
        traceId: 'tr-1',
      });
      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      if (!first.ok || !second.ok) return;
      expect(first.value.fileName).not.toBe(second.value.fileName);
      expect(second.value.fileName.endsWith('-1.screenplay')).toBe(true);
      const entries = await readdir(path.join(projectDir, BACKUP_DIR_NAME, 'sp_x'));
      expect(entries.filter((n) => n.endsWith('.screenplay'))).toHaveLength(2);
      expect(entries.filter((n) => n.endsWith(MANUAL_VERSION_META_SUFFIX))).toHaveLength(2);
    });

    it('listBackups：自动 + 手动混合时间线，sidecar 缺失/非法回退 mtimeMs', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        text: 'v0',
        traceId: 'tr-1',
      });
      const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
      await mkdir(backupDir, { recursive: true });

      await placeBackup(backupDir, 'auto-1.screenplay', 'auto1', 1000);
      await placeBackup(backupDir, 'auto-2.screenplay', 'auto2', 4000);
      await placeBackup(backupDir, 'v-a.screenplay', '里程碑 A', 100);
      await writeFile(
        path.join(backupDir, 'v-a.screenplay.meta.json'),
        JSON.stringify({ schemaVersion: 1, label: '里程碑 A', createdAtMs: 3000 }),
        'utf8',
      );
      await placeBackup(backupDir, 'v-b.screenplay', '里程碑 B', 2000);
      await writeFile(path.join(backupDir, 'v-b.screenplay.meta.json'), '{ bad json', 'utf8');
      await placeBackup(backupDir, 'v-c.screenplay', '里程碑 C', 1500);
      // 孤儿 sidecar：不应出现在版本列表中。
      await writeFile(path.join(backupDir, 'v-d.screenplay.meta.json'), '{}', 'utf8');

      const backups = await h.repo.listBackups({
        dir: projectDir,
        scriptId: 'sp_x',
        traceId: 'tr-1',
      });
      expect(backups.ok).toBe(true);
      if (!backups.ok) return;
      const byName = Object.fromEntries(backups.value.map((b) => [b.fileName, b]));
      expect(byName['auto-1.screenplay']).toMatchObject({ kind: 'auto', label: null });
      expect(byName['auto-2.screenplay']).toMatchObject({ kind: 'auto', label: null });
      expect(byName['v-a.screenplay']).toMatchObject({
        kind: 'manual',
        label: '里程碑 A',
        savedAtMs: 3000,
      });
      expect(byName['v-b.screenplay']).toMatchObject({
        kind: 'manual',
        label: null,
        savedAtMs: 2000,
      });
      expect(byName['v-c.screenplay']).toMatchObject({
        kind: 'manual',
        label: null,
        savedAtMs: 1500,
      });
      expect(byName['v-d.screenplay.meta.json']).toBeUndefined();

      expect(backups.value.map((b) => b.fileName)).toEqual([
        'auto-2.screenplay',
        'v-a.screenplay',
        'v-b.screenplay',
        'v-c.screenplay',
        'auto-1.screenplay',
      ]);

      const readManual = await h.repo.readBackup({
        dir: projectDir,
        scriptId: 'sp_x',
        backupFileName: 'v-a.screenplay',
        traceId: 'tr-1',
      });
      expect(readManual.ok).toBe(true);
      if (readManual.ok) expect(readManual.value.text).toBe('里程碑 A');
    });

    it('deleteVersion：删除快照与 sidecar；拒绝自动备份名 / 穿越 / sidecar 名；不存在 → FS_NOT_FOUND', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        text: '正文',
        traceId: 'tr-1',
      });
      const created = await h.repo.createVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        fileName: 'ep-01.screenplay',
        label: '里程碑',
        traceId: 'tr-1',
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
      const metaName = `${created.value.fileName}${MANUAL_VERSION_META_SUFFIX}`;

      const deleted = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: created.value.fileName,
        traceId: 'tr-1',
      });
      expect(deleted.ok).toBe(true);
      await expect(stat(path.join(backupDir, created.value.fileName))).rejects.toBeTruthy();
      await expect(stat(path.join(backupDir, metaName))).rejects.toBeTruthy();

      await placeBackup(backupDir, 'auto-1.screenplay', 'auto', 1000);
      const rejected = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: 'auto-1.screenplay',
        traceId: 'tr-1',
      });
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.error.code).toBe('SYSTEM_INVALID_INPUT');
      await expect(stat(path.join(backupDir, 'auto-1.screenplay'))).resolves.toBeTruthy();

      const traversal = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: '../escape.screenplay',
        traceId: 'tr-1',
      });
      expect(traversal.ok).toBe(false);
      if (!traversal.ok) expect(traversal.error.code).toBe('SYSTEM_INVALID_INPUT');

      const metaReject = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: 'v-a.screenplay.meta.json',
        traceId: 'tr-1',
      });
      expect(metaReject.ok).toBe(false);
      if (!metaReject.ok) expect(metaReject.error.code).toBe('SYSTEM_INVALID_INPUT');

      const missing = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: 'v-ghost.screenplay',
        traceId: 'tr-1',
      });
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.error.code).toBe('FS_NOT_FOUND');
    });
  });
});

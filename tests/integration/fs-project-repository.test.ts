import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { utimesSync } from 'node:fs';
import path from 'node:path';
import { describe, afterEach, expect, it } from 'vitest';
import { createFsProjectRepository } from '../../src/main/persistence/fs-project-repository';
import { systemClock } from '../../src/main/system/clock';
import { createSystemIdGenerator } from '../../src/main/system/id-generator';
import {
  AUTO_VERSION_FILE_NAME,
  BACKUP_DIR_NAME,
  MANUAL_VERSION_META_SUFFIX,
  PROJECT_FILE_NAME,
  SCRIPTS_DIR_NAME,
  TRASH_DIR_NAME,
} from '@shared/constants';
import type { ProjectRepository } from '@application/ports/project-repository';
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

  it('saveScript：先原子写唯一自动快照 autosave.screenplay，内容为当前修改后的新文本，返回新戳与备份文件名', async () => {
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
    expect(saved.value.backupFileName).toBe(AUTO_VERSION_FILE_NAME);
    expect(saved.value.stamp.size).toBe(Buffer.byteLength('新文本', 'utf8'));

    const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
    const backupFiles = await readdir(backupDir);
    expect(backupFiles).toEqual([AUTO_VERSION_FILE_NAME]);
    const backupText = await readFile(path.join(backupDir, AUTO_VERSION_FILE_NAME), 'utf8');
    expect(backupText).toBe('新文本');

    const after = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value.text).toBe('新文本');
  });

  it('saveScript：连续保存多次仍只有唯一 autosave.screenplay，内容为最后版本', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: 'v0',
      traceId: 'tr-1',
    });
    for (let i = 1; i <= 3; i += 1) {
      const read = await h.repo.readScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        traceId: 'tr-1',
      });
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      const saved = await h.repo.saveScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        scriptId: 'sp_x',
        text: `v${i}`,
        expectedStamp: read.value.stamp,
        allowOverwrite: false,
        traceId: 'tr-1',
      });
      expect(saved.ok).toBe(true);
    }
    const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
    expect(await readdir(backupDir)).toEqual([AUTO_VERSION_FILE_NAME]);
    expect(await readFile(path.join(backupDir, AUTO_VERSION_FILE_NAME), 'utf8')).toBe('v3');
    const backups = await h.repo.listBackups({
      dir: projectDir,
      scriptId: 'sp_x',
      traceId: 'tr-1',
    });
    expect(backups.ok).toBe(true);
    if (!backups.ok) return;
    expect(backups.value).toHaveLength(1);
    expect(backups.value[0]).toMatchObject({
      fileName: AUTO_VERSION_FILE_NAME,
      kind: 'auto',
      label: null,
    });
  });

  it('saveScript：新旧内容完全相同 → no-op：不写主文件、不更新自动快照、不改 mtime，backupFileName=null', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    const target = path.join(projectDir, SCRIPTS_DIR_NAME, 'ep-01.screenplay');
    await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      text: '初始内容',
      traceId: 'tr-1',
    });
    const first = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const saved = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: '第一次修改后内容',
      expectedStamp: first.value.stamp,
      allowOverwrite: false,
      traceId: 'tr-1',
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
    const snapshotPath = path.join(backupDir, AUTO_VERSION_FILE_NAME);
    const beforeRead = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      traceId: 'tr-1',
    });
    expect(beforeRead.ok).toBe(true);
    if (!beforeRead.ok) return;
    const diskBefore = await stat(target);
    const snapshotBefore = await stat(snapshotPath);

    const again = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: '第一次修改后内容',
      expectedStamp: beforeRead.value.stamp,
      allowOverwrite: false,
      traceId: 'tr-1',
    });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.value.backupFileName).toBeNull();
    expect(again.value.stamp).toEqual(beforeRead.value.stamp);
    expect(again.value.fileName).toBe('ep-01.screenplay');
    expect((await stat(target)).mtimeMs).toBe(diskBefore.mtimeMs);
    expect((await stat(snapshotPath)).mtimeMs).toBe(snapshotBefore.mtimeMs);
    expect(await readFile(snapshotPath, 'utf8')).toBe('第一次修改后内容');
    expect(await readFile(target, 'utf8')).toBe('第一次修改后内容');

    // 即使 .backup 被占位导致无法写快照，内容相同的保存也不写快照、不报 SAVE_BACKUP_FAILED。
    await rm(backupDir, { recursive: true, force: true });
    await writeFile(backupDir, '占位', 'utf8');
    const noopBlocked = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep-01.screenplay',
      scriptId: 'sp_x',
      text: '第一次修改后内容',
      expectedStamp: beforeRead.value.stamp,
      allowOverwrite: false,
      traceId: 'tr-1',
    });
    expect(noopBlocked.ok).toBe(true);
    if (noopBlocked.ok) expect(noopBlocked.value.backupFileName).toBeNull();
    expect(await readFile(target, 'utf8')).toBe('第一次修改后内容');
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

  it('saveScript：allowOverwrite=true 覆盖成功，自动快照写入当前修改后的版本', async () => {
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
    expect(saved.value.backupFileName).toBe(AUTO_VERSION_FILE_NAME);
    const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
    expect(await readdir(backupDir)).toEqual([AUTO_VERSION_FILE_NAME]);
    const backupText = await readFile(path.join(backupDir, AUTO_VERSION_FILE_NAME), 'utf8');
    expect(backupText).toBe('内部版本');
    expect(await readFile(target, 'utf8')).toBe('内部版本');
  });

  it('saveScript：自动快照目录被文件占位 → SAVE_BACKUP_FAILED，原文件不变', async () => {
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

  it('含空格标题经仓库写盘：读回与 openProject 摘要均为干净标题，再保存不叠加引号/反斜杠', async () => {
    const h = await harness();
    const projectDir = await createSampleProject(h);
    const title = '第1集 前情轮回·天台篇';
    const source: Screenplay = {
      schemaVersion: 1,
      id: 'sp_title_1',
      meta: { title, author: '林默' },
      elements: [{ kind: 'action', id: 'a1', text: '正文' }],
    };
    const written = serializeScreenplay(source);
    expect(written).toContain(`%title "${title}"`);

    const created = await h.repo.createScript({
      dir: projectDir,
      fileName: 'ep1.screenplay',
      text: written,
      traceId: 'tr-title',
    });
    expect(created.ok).toBe(true);

    const read1 = await h.repo.readScript({
      dir: projectDir,
      fileName: 'ep1.screenplay',
      traceId: 'tr-title',
    });
    expect(read1.ok).toBe(true);
    if (!read1.ok) return;
    const parsed1 = parseScreenplay(read1.value.text);
    expect(parsed1.ok).toBe(true);
    if (!parsed1.ok) return;
    expect(parsed1.screenplay.meta.title).toBe(title);

    const opened1 = await h.repo.openProject({ dir: projectDir, traceId: 'tr-title' });
    expect(opened1.ok).toBe(true);
    if (!opened1.ok) return;
    const summary1 = opened1.value.scripts.find((s) => s.fileName === 'ep1.screenplay');
    expect(summary1?.parseOk).toBe(true);
    expect(summary1?.scriptId).toBe('sp_title_1');
    expect(summary1?.title).toBe(title);

    // 再保存（同内容幂等 no-op）并重开：标题仍干净、文件中不出现叠加转义。
    const saved = await h.repo.saveScript({
      dir: projectDir,
      fileName: 'ep1.screenplay',
      scriptId: source.id,
      text: serializeScreenplay(parsed1.screenplay),
      expectedStamp: read1.value.stamp,
      allowOverwrite: false,
      traceId: 'tr-title',
    });
    expect(saved.ok).toBe(true);
    const raw = await readFile(path.join(projectDir, SCRIPTS_DIR_NAME, 'ep1.screenplay'), 'utf8');
    expect(raw).toContain(`%title "${title}"`);
    expect(raw).not.toContain('\\"');
    expect(raw).not.toContain('\\\\');

    const opened2 = await h.repo.openProject({ dir: projectDir, traceId: 'tr-title' });
    expect(opened2.ok).toBe(true);
    if (!opened2.ok) return;
    expect(opened2.value.scripts.find((s) => s.fileName === 'ep1.screenplay')?.title).toBe(title);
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

  it('listBackups 返回唯一自动快照且内容为最后保存版本；readBackup 内容正确；非法备份名被拒', async () => {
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
    expect(backups.value).toHaveLength(1);
    const latest = backups.value[0]!;
    expect(latest.fileName).toBe(AUTO_VERSION_FILE_NAME);
    expect(latest.kind).toBe('auto');
    const readBackup = await h.repo.readBackup({
      dir: projectDir,
      scriptId: 'sp_x',
      backupFileName: latest.fileName,
      traceId: 'tr-1',
    });
    expect(readBackup.ok).toBe(true);
    if (!readBackup.ok) return;
    expect(readBackup.value.text).toBe('v2');

    const badName = await h.repo.readBackup({
      dir: projectDir,
      scriptId: 'sp_x',
      backupFileName: '../escape.screenplay',
      traceId: 'tr-1',
    });
    expect(badName.ok).toBe(false);
    if (!badName.ok) expect(badName.error.code).toBe('FS_INVALID_PATH');
  });

  it('保存：连续多次真实保存只保留唯一 autosave.screenplay，清理历史多份自动快照，手动版本与 sidecar 保留', async () => {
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
    // 历史遗留的多份自动备份 + 手动版本与 sidecar。
    await writeFile(path.join(backupDir, 'auto-01.screenplay'), '旧自动1', 'utf8');
    await writeFile(path.join(backupDir, 'auto-02.screenplay'), '旧自动2', 'utf8');
    await writeFile(
      path.join(backupDir, '2026-01-01T00-00-00-000Z.screenplay'),
      '旧时间戳',
      'utf8',
    );
    await writeFile(path.join(backupDir, 'v-a.screenplay'), '里程碑 A', 'utf8');
    await writeFile(
      path.join(backupDir, `v-a.screenplay${MANUAL_VERSION_META_SUFFIX}`),
      JSON.stringify({ schemaVersion: 1, label: '里程碑 A', createdAtMs: 500 }),
      'utf8',
    );

    for (let i = 1; i <= 3; i += 1) {
      const read = await h.repo.readScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        traceId: 'tr-1',
      });
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      const saved = await h.repo.saveScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        scriptId: 'sp_x',
        text: `v${i}`,
        expectedStamp: read.value.stamp,
        allowOverwrite: true,
        traceId: 'tr-1',
      });
      expect(saved.ok).toBe(true);
    }

    const entries = (await readdir(backupDir)).sort();
    expect(entries).toEqual([
      AUTO_VERSION_FILE_NAME,
      'v-a.screenplay',
      `v-a.screenplay${MANUAL_VERSION_META_SUFFIX}`,
    ]);
    expect(await readFile(path.join(backupDir, AUTO_VERSION_FILE_NAME), 'utf8')).toBe('v3');

    const backups = await h.repo.listBackups({
      dir: projectDir,
      scriptId: 'sp_x',
      traceId: 'tr-1',
    });
    expect(backups.ok).toBe(true);
    if (!backups.ok) return;
    expect(backups.value.filter((b) => b.kind === 'auto')).toHaveLength(1);
    expect(backups.value.filter((b) => b.kind === 'manual')).toHaveLength(1);
    const latestAuto = backups.value.find((b) => b.kind === 'auto');
    expect(latestAuto?.fileName).toBe(AUTO_VERSION_FILE_NAME);
    const readAuto = await h.repo.readBackup({
      dir: projectDir,
      scriptId: 'sp_x',
      backupFileName: AUTO_VERSION_FILE_NAME,
      traceId: 'tr-1',
    });
    expect(readAuto.ok).toBe(true);
    if (readAuto.ok) expect(readAuto.value.text).toBe('v3');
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

    it('listBackups：唯一自动 + 手动混合时间线，历史多份自动备份被迁移清理只留最新 1 份；sidecar 缺失/非法回退 mtimeMs', async () => {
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
      // 历史多份自动备份只保留 mtime 最新的 auto-2，其余被清理。
      expect(byName['auto-1.screenplay']).toBeUndefined();
      expect(byName['auto-2.screenplay']).toMatchObject({ kind: 'auto', label: null });
      expect(backups.value.filter((b) => b.kind === 'auto')).toHaveLength(1);
      expect(await readdir(backupDir)).not.toContain('auto-1.screenplay');
      expect(await readdir(backupDir)).toContain('auto-2.screenplay');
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
      // 手动版本与 sidecar 全部保留（含孤儿 sidecar 不参与列表但文件不删）。
      expect((await readdir(backupDir)).sort()).toEqual([
        'auto-2.screenplay',
        'v-a.screenplay',
        'v-a.screenplay.meta.json',
        'v-b.screenplay',
        'v-b.screenplay.meta.json',
        'v-c.screenplay',
        'v-d.screenplay.meta.json',
      ]);

      expect(backups.value.map((b) => b.fileName)).toEqual([
        'auto-2.screenplay',
        'v-a.screenplay',
        'v-b.screenplay',
        'v-c.screenplay',
      ]);

      const readManual = await h.repo.readBackup({
        dir: projectDir,
        scriptId: 'sp_x',
        backupFileName: 'v-a.screenplay',
        traceId: 'tr-1',
      });
      expect(readManual.ok).toBe(true);
      if (readManual.ok) expect(readManual.value.text).toBe('里程碑 A');

      // 被保留的历史自动文件名仍可直接读取（兼容旧数据）。
      const readLegacyAuto = await h.repo.readBackup({
        dir: projectDir,
        scriptId: 'sp_x',
        backupFileName: 'auto-2.screenplay',
        traceId: 'tr-1',
      });
      expect(readLegacyAuto.ok).toBe(true);
      if (readLegacyAuto.ok) expect(readLegacyAuto.value.text).toBe('auto2');
    });

    it('listBackups：已有 autosave.screenplay 时删除所有历史自动文件并保留 autosave；手动版本与 sidecar 完整保留', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        text: '正文',
        traceId: 'tr-1',
      });
      const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');
      await mkdir(backupDir, { recursive: true });
      await placeBackup(backupDir, AUTO_VERSION_FILE_NAME, '当前最新自动快照', 1000);
      await placeBackup(backupDir, 'auto-1.screenplay', '历史1', 9000);
      await placeBackup(backupDir, '2026-01-01T00-00-00-000Z.screenplay', '历史2', 8000);
      await placeBackup(backupDir, 'v-m.screenplay', '里程碑', 500);
      await writeFile(
        path.join(backupDir, 'v-m.screenplay.meta.json'),
        JSON.stringify({ schemaVersion: 1, label: '定稿', createdAtMs: 500 }),
        'utf8',
      );

      const backups = await h.repo.listBackups({
        dir: projectDir,
        scriptId: 'sp_x',
        traceId: 'tr-1',
      });
      expect(backups.ok).toBe(true);
      if (!backups.ok) return;
      expect(backups.value.map((b) => b.fileName)).toEqual([
        AUTO_VERSION_FILE_NAME,
        'v-m.screenplay',
      ]);
      const auto = backups.value.find((b) => b.kind === 'auto');
      expect(auto?.fileName).toBe(AUTO_VERSION_FILE_NAME);
      expect((await readdir(backupDir)).sort()).toEqual([
        AUTO_VERSION_FILE_NAME,
        'v-m.screenplay',
        'v-m.screenplay.meta.json',
      ]);
      expect(await readFile(path.join(backupDir, AUTO_VERSION_FILE_NAME), 'utf8')).toBe(
        '当前最新自动快照',
      );
    });

    it('deleteVersion：可删自动快照（只删快照）与手动版本（快照 + sidecar）；拒绝穿越 / sidecar 名；不存在 → FS_NOT_FOUND', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        text: '正文',
        traceId: 'tr-1',
      });
      const backupDir = path.join(projectDir, BACKUP_DIR_NAME, 'sp_x');

      // 先真实保存一次，产生唯一自动快照 autosave.screenplay。
      const read = await h.repo.readScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        traceId: 'tr-1',
      });
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      const saved = await h.repo.saveScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        scriptId: 'sp_x',
        text: '保存后的内容',
        expectedStamp: read.value.stamp,
        allowOverwrite: false,
        traceId: 'tr-1',
      });
      expect(saved.ok).toBe(true);

      const manual = await h.repo.createVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        fileName: 'ep-01.screenplay',
        label: '里程碑',
        traceId: 'tr-1',
      });
      expect(manual.ok).toBe(true);
      if (!manual.ok) return;
      const metaName = `${manual.value.fileName}${MANUAL_VERSION_META_SUFFIX}`;

      // 删除自动快照：只删 autosave.screenplay，手动版本与 sidecar 保留。
      expect(await readdir(backupDir)).toContain(AUTO_VERSION_FILE_NAME);
      const deletedAuto = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: AUTO_VERSION_FILE_NAME,
        traceId: 'tr-1',
      });
      expect(deletedAuto.ok).toBe(true);
      await expect(stat(path.join(backupDir, AUTO_VERSION_FILE_NAME))).rejects.toBeTruthy();
      await expect(stat(path.join(backupDir, manual.value.fileName))).resolves.toBeTruthy();
      await expect(stat(path.join(backupDir, metaName))).resolves.toBeTruthy();

      // 删除历史自动文件名同样允许（兼容旧数据）。
      await placeBackup(backupDir, 'auto-1.screenplay', 'auto', 1000);
      const deletedLegacy = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: 'auto-1.screenplay',
        traceId: 'tr-1',
      });
      expect(deletedLegacy.ok).toBe(true);
      await expect(stat(path.join(backupDir, 'auto-1.screenplay'))).rejects.toBeTruthy();

      // 删除手动版本：快照与 sidecar 一并删除。
      const deletedManual = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: manual.value.fileName,
        traceId: 'tr-1',
      });
      expect(deletedManual.ok).toBe(true);
      await expect(stat(path.join(backupDir, manual.value.fileName))).rejects.toBeTruthy();
      await expect(stat(path.join(backupDir, metaName))).rejects.toBeTruthy();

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

      const autoMetaReject = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: 'autosave.screenplay.meta.json',
        traceId: 'tr-1',
      });
      expect(autoMetaReject.ok).toBe(false);
      if (!autoMetaReject.ok) expect(autoMetaReject.error.code).toBe('SYSTEM_INVALID_INPUT');

      const missingManual = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: 'v-ghost.screenplay',
        traceId: 'tr-1',
      });
      expect(missingManual.ok).toBe(false);
      if (!missingManual.ok) expect(missingManual.error.code).toBe('FS_NOT_FOUND');

      const missingAuto = await h.repo.deleteVersion({
        dir: projectDir,
        scriptId: 'sp_x',
        versionFileName: AUTO_VERSION_FILE_NAME,
        traceId: 'tr-1',
      });
      expect(missingAuto.ok).toBe(false);
      if (!missingAuto.ok) expect(missingAuto.error.code).toBe('FS_NOT_FOUND');
    });
  });

  describe('剧本回收站：listTrashedScripts / restoreTrashedScript', () => {
    it('删除剧本后列出条目：原名/大小/可恢复，按删除时间倒序', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'a.screenplay',
        text: '甲内容',
        traceId: 'tr-trash',
      });
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'b.screenplay',
        text: '乙',
        traceId: 'tr-trash',
      });
      await h.repo.deleteScript({ dir: projectDir, fileName: 'a.screenplay', traceId: 'tr-trash' });
      await h.repo.deleteScript({ dir: projectDir, fileName: 'b.screenplay', traceId: 'tr-trash' });

      const listed = await h.repo.listTrashedScripts({ dir: projectDir, traceId: 'tr-trash' });
      expect(listed.ok).toBe(true);
      if (!listed.ok) return;
      expect(listed.value).toHaveLength(2);
      const byName = Object.fromEntries(listed.value.map((s) => [s.originalFileName, s]));
      expect(byName['a.screenplay']?.recoverable).toBe(true);
      expect(byName['a.screenplay']?.sizeBytes).toBeGreaterThan(0);
      expect(byName['b.screenplay']?.deletedAtMs).toBeGreaterThanOrEqual(
        byName['a.screenplay']!.deletedAtMs,
      );
      expect(listed.value[0]!.trashName.endsWith('__b.screenplay')).toBe(true);
    });

    it('恢复：内容可读、listScripts 可见，摘要文件名与解析正确', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        text: SAMPLE_SCREENPLAY,
        traceId: 'tr-trash',
      });
      await h.repo.deleteScript({ dir: projectDir, fileName: 'ep-01.screenplay', traceId: 'tr-trash' });

      const listed = await h.repo.listTrashedScripts({ dir: projectDir, traceId: 'tr-trash' });
      expect(listed.ok).toBe(true);
      if (!listed.ok) return;
      const entry = listed.value[0]!;
      expect(entry.originalFileName).toBe('ep-01.screenplay');

      const restored = await h.repo.restoreTrashedScript({
        dir: projectDir,
        trashName: entry.trashName,
        traceId: 'tr-trash',
      });
      expect(restored.ok).toBe(true);
      if (!restored.ok) return;
      expect(restored.value.fileName).toBe('ep-01.screenplay');
      expect(restored.value.parseOk).toBe(true);

      const scripts = await h.repo.listScripts({ dir: projectDir, traceId: 'tr-trash' });
      expect(scripts.ok).toBe(true);
      if (!scripts.ok) return;
      expect(scripts.value.map((s) => s.fileName)).toContain('ep-01.screenplay');

      const read = await h.repo.readScript({
        dir: projectDir,
        fileName: 'ep-01.screenplay',
        traceId: 'tr-trash',
      });
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.value.text).toBe(SAMPLE_SCREENPLAY);
    });

    it('同名冲突：自动 -恢复 / -恢复-2，不覆盖现有文件', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'night.screenplay',
        text: '现存版本',
        traceId: 'tr-trash',
      });
      const trashDir = path.join(projectDir, TRASH_DIR_NAME);
      await mkdir(trashDir, { recursive: true });
      await writeFile(path.join(trashDir, 'stamp1__night.screenplay'), '被删版本一', 'utf8');
      await writeFile(path.join(trashDir, 'stamp2-1__night.screenplay'), '被删版本二', 'utf8');

      const first = await h.repo.restoreTrashedScript({
        dir: projectDir,
        trashName: 'stamp1__night.screenplay',
        traceId: 'tr-trash',
      });
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      expect(first.value.fileName).toBe('night-恢复.screenplay');

      const second = await h.repo.restoreTrashedScript({
        dir: projectDir,
        trashName: 'stamp2-1__night.screenplay',
        traceId: 'tr-trash',
      });
      expect(second.ok).toBe(true);
      if (!second.ok) return;
      expect(second.value.fileName).toBe('night-恢复-2.screenplay');

      const scriptsDir = path.join(projectDir, SCRIPTS_DIR_NAME);
      expect(await readFile(path.join(scriptsDir, 'night.screenplay'), 'utf8')).toBe('现存版本');
      expect(await readFile(path.join(scriptsDir, 'night-恢复.screenplay'), 'utf8')).toBe('被删版本一');
      expect(await readFile(path.join(scriptsDir, 'night-恢复-2.screenplay'), 'utf8')).toBe(
        '被删版本二',
      );
    });

    it('忽略子目录、非剧本文件与非法条目名', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      const trashDir = path.join(projectDir, TRASH_DIR_NAME);
      await mkdir(path.join(trashDir, 'subdir'), { recursive: true });
      await writeFile(path.join(trashDir, 'notes.txt'), '说明', 'utf8');
      await writeFile(path.join(trashDir, 'bad!__x.screenplay'), '非法前缀', 'utf8');
      await writeFile(path.join(trashDir, 'autosave.screenplay'), '无分隔符', 'utf8');

      const listed = await h.repo.listTrashedScripts({ dir: projectDir, traceId: 'tr-trash' });
      expect(listed.ok).toBe(true);
      if (!listed.ok) return;
      expect(listed.value).toHaveLength(0);
    });

    it('stamp 无法解码时 deletedAtMs 回退条目 mtimeMs', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      const trashDir = path.join(projectDir, TRASH_DIR_NAME);
      await mkdir(trashDir, { recursive: true });
      const legacyName = '0__legacy.screenplay';
      await writeFile(path.join(trashDir, legacyName), '旧条目', 'utf8');
      const legacyMs = 1_600_000_000_000;
      utimesSync(path.join(trashDir, legacyName), new Date(legacyMs), new Date(legacyMs));

      const listed = await h.repo.listTrashedScripts({ dir: projectDir, traceId: 'tr-trash' });
      expect(listed.ok).toBe(true);
      if (!listed.ok) return;
      expect(listed.value).toHaveLength(1);
      expect(listed.value[0]!.deletedAtMs).toBe(legacyMs);
    });

    it('恢复缺失 / 非法条目返回明确错误，且不破坏现有条目', async () => {
      const h = await harness();
      const projectDir = await createSampleProject(h);
      await h.repo.createScript({
        dir: projectDir,
        fileName: 'keep.screenplay',
        text: '保留',
        traceId: 'tr-trash',
      });
      const trashDir = path.join(projectDir, TRASH_DIR_NAME);
      await mkdir(trashDir, { recursive: true });
      await writeFile(path.join(trashDir, 'stamp__ghost.screenplay'), '幽灵', 'utf8');

      const missing = await h.repo.restoreTrashedScript({
        dir: projectDir,
        trashName: 'stamp__ghost-2.screenplay',
        traceId: 'tr-trash',
      });
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.error.code).toBe('FS_NOT_FOUND');

      const traversal = await h.repo.restoreTrashedScript({
        dir: projectDir,
        trashName: '../escape.screenplay',
        traceId: 'tr-trash',
      });
      expect(traversal.ok).toBe(false);
      if (!traversal.ok) expect(traversal.error.code).toBe('FS_INVALID_PATH');

      // 现有剧本与未恢复条目均未被破坏。
      const scripts = await h.repo.listScripts({ dir: projectDir, traceId: 'tr-trash' });
      expect(scripts.ok).toBe(true);
      if (scripts.ok) expect(scripts.value.map((s) => s.fileName)).toEqual(['keep.screenplay']);
      expect(await readFile(path.join(trashDir, 'stamp__ghost.screenplay'), 'utf8')).toBe('幽灵');
    });

    it('项目目录不存在时 .trash 列表返回空', async () => {
      const h = await harness();
      const listed = await h.repo.listTrashedScripts({
        dir: path.join(h.dir, 'no-such-project'),
        traceId: 'tr-trash',
      });
      expect(listed.ok).toBe(true);
      if (listed.ok) expect(listed.value).toEqual([]);
    });
  });
});

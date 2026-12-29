import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createFsStoryboardRepository } from '../../src/main/storyboard/fs-storyboard-repository';
import type { Screenplay } from '@core/model/screenplay';
import type { Storyboard, StoryboardShot } from '@core/storyboard/types';
import { parseStoryboardCsv } from '@core/storyboard';
import { serializeStoryboardXlsx } from '@core/storyboard/xlsx';
import {
  BACKUP_DIR_NAME,
  STORYBOARD_ASSETS_DIR_NAME,
  STORYBOARD_BACKUP_SUBDIR,
  STORYBOARDS_DIR_NAME,
} from '@shared/constants';
import { isSafeStoryboardBackupFileName, storyboardFileNameFor } from '@shared/file-name';
import type { StoryboardSaveAsset } from '@shared/types';
import { cleanup, createTestClock, makeTempDir } from './helpers';

const SCRIPT_ID = 'sp_test1';
const SHOT_ID = 'sh_test1';
const TRACE = 'tr-storyboard-1';

/** 1×1 透明 PNG（base64）。 */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await cleanup(dir);
  tempDirs.length = 0;
  delete process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT;
  delete process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMAGE;
  delete process.env.SCREENPLAY_E2E_SAVE_STORYBOARD_DIR;
});

async function harness() {
  const dir = await makeTempDir();
  tempDirs.push(dir);
  const clock = createTestClock(1_000_000);
  const repo = createFsStoryboardRepository({ clock });
  return { dir, repo, clock };
}

function asset(name: string, base64: string): StoryboardSaveAsset {
  return { fileName: name, base64 };
}

/** 构造一份含单个镜头的剧本 + 分镜夹具，供 xlsx 序列化 / 解析回读使用。 */
function makeStoryboardFixture(): { screenplay: Screenplay; storyboard: Storyboard } {
  const screenplay: Screenplay = {
    schemaVersion: 1,
    id: SCRIPT_ID,
    meta: { title: '测试剧本' },
    elements: [],
  };
  const shot: StoryboardShot = {
    id: SHOT_ID,
    sceneRef: null,
    sceneTitle: '',
    sceneOrdinal: 0,
    shotNo: '1',
    title: '开场镜头',
    shotSize: 'unspecified',
    cameraMove: 'unspecified',
    durationSec: 3,
    description: '主角走入房间',
    dialogue: '',
    note: '',
    image: null,
  };
  const storyboard: Storyboard = {
    format: 'storyboard',
    version: 1,
    id: 'sb_test1',
    scriptId: SCRIPT_ID,
    scriptTitle: '测试剧本',
    title: '测试剧本 分镜',
    updatedAtMs: 1000,
    shots: [shot],
  };
  return { screenplay, storyboard };
}

describe('FsStoryboardRepository', () => {
  it('readStoryboard：文件不存在 → ok(null)', async () => {
    const { dir, repo } = await harness();
    const result = await repo.readStoryboard({ dir, scriptId: SCRIPT_ID, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBeNull();
  });

  it('saveStoryboard：新建落盘到 storyboards/<scriptId>.storyboard，文本与版本戳正确', async () => {
    const { dir, repo } = await harness();
    const text = '{"format":"storyboard","version":1,"shots":[]}';
    const saved = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text,
      expectedStamp: null,
      allowOverwrite: false,
      createBackup: false,
      assets: [],
      traceId: TRACE,
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.value.fileName).toBe(storyboardFileNameFor(SCRIPT_ID));
    expect(saved.value.backupFileName).toBeNull();
    expect(saved.value.stamp.size).toBe(Buffer.byteLength(text, 'utf8'));

    const target = join(dir, STORYBOARDS_DIR_NAME, storyboardFileNameFor(SCRIPT_ID));
    const info = await stat(target);
    expect(info.isFile()).toBe(true);
    const readBack = await readFile(target, 'utf8');
    expect(readBack).toBe(text);

    const read = await repo.readStoryboard({ dir, scriptId: SCRIPT_ID, traceId: TRACE });
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.value?.text).toBe(text);
      expect(read.value?.stamp.size).toBe(saved.value.stamp.size);
    }
  });

  it('saveStoryboard：内容相同 → 幂等 no-op，不备份、沿用现有 stamp', async () => {
    const { dir, repo } = await harness();
    const text = '{"format":"storyboard","version":1}';
    const first = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text,
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: true,
      assets: [],
      traceId: TRACE,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text,
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: true,
      assets: [],
      traceId: TRACE,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.backupFileName).toBeNull();
    expect(second.value.stamp).toEqual(first.value.stamp);
  });

  it('saveStoryboard：冲突检测（缺/多文件、戳不一致），allowOverwrite 后可覆盖', async () => {
    const { dir, repo } = await harness();
    const text = 'v1';
    await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text,
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: false,
      assets: [],
      traceId: TRACE,
    });

    // 现有存在但 expectedStamp 为 null 且未允许覆盖 → 冲突。
    const conflictNull = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: 'v2',
      expectedStamp: null,
      allowOverwrite: false,
      createBackup: false,
      assets: [],
      traceId: TRACE,
    });
    expect(conflictNull.ok).toBe(false);
    if (!conflictNull.ok) expect(conflictNull.error.code).toBe('SAVE_CONFLICT');

    // 戳不一致 → 冲突。
    const conflictStamp = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: 'v2',
      expectedStamp: { mtimeMs: 999, size: 1 },
      allowOverwrite: false,
      createBackup: false,
      assets: [],
      traceId: TRACE,
    });
    expect(conflictStamp.ok).toBe(false);
    if (!conflictStamp.ok) expect(conflictStamp.error.code).toBe('SAVE_CONFLICT');

    // 允许覆盖后写入成功。
    const overwrite = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: 'v2',
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: false,
      assets: [],
      traceId: TRACE,
    });
    expect(overwrite.ok).toBe(true);
    if (overwrite.ok) expect(overwrite.value.stamp.size).toBe(Buffer.byteLength('v2', 'utf8'));

    // 现有不存在却携带非空 expectedStamp → 冲突。
    const missingWithStamp = await repo.saveStoryboard({
      dir,
      scriptId: 'sp_absent',
      text: 'v3',
      expectedStamp: { mtimeMs: 1, size: 1 },
      allowOverwrite: false,
      createBackup: false,
      assets: [],
      traceId: TRACE,
    });
    expect(missingWithStamp.ok).toBe(false);
    if (!missingWithStamp.ok) expect(missingWithStamp.error.code).toBe('SAVE_CONFLICT');
  });

  it('saveStoryboard：覆盖前自动备份，备份内容等于旧文本且命名合法；无旧文件不备份', async () => {
    const { dir, repo } = await harness();
    const oldText = '旧分镜内容';
    const newText = '新分镜内容';
    await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: oldText,
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: false,
      assets: [],
      traceId: TRACE,
    });

    const saved = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: newText,
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: true,
      assets: [],
      traceId: TRACE,
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.value.backupFileName).not.toBeNull();
    expect(isSafeStoryboardBackupFileName(saved.value.backupFileName!)).toBe(true);

    const backupDir = join(dir, BACKUP_DIR_NAME, SCRIPT_ID, STORYBOARD_BACKUP_SUBDIR);
    const backups = await readdir(backupDir);
    expect(backups).toHaveLength(1);
    const backupText = await readFile(join(backupDir, backups[0]!), 'utf8');
    expect(backupText).toBe(oldText);

    // 首次保存（无旧文件）不产生备份。
    const firstSave = await repo.saveStoryboard({
      dir,
      scriptId: 'sp_second',
      text: '首个分镜',
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: true,
      assets: [],
      traceId: TRACE,
    });
    expect(firstSave.ok).toBe(true);
    if (firstSave.ok) expect(firstSave.value.backupFileName).toBeNull();
  });

  it('saveStoryboard：备份目录被占用为同名文件 → SAVE_BACKUP_FAILED，原文件不变', async () => {
    const { dir, repo } = await harness();
    const oldText = '旧内容';
    const newText = '新内容';
    await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: oldText,
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: false,
      assets: [],
      traceId: TRACE,
    });

    // 把备份目录占位成同名常规文件，使 mkdir 递归失败。
    const blockedBackupDir = join(dir, BACKUP_DIR_NAME, SCRIPT_ID, STORYBOARD_BACKUP_SUBDIR);
    await mkdir(join(dir, BACKUP_DIR_NAME, SCRIPT_ID), { recursive: true });
    await writeFile(blockedBackupDir, 'blocked');

    const saved = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: newText,
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: true,
      assets: [],
      traceId: TRACE,
    });
    expect(saved.ok).toBe(false);
    if (!saved.ok) expect(saved.error.code).toBe('SAVE_BACKUP_FAILED');

    const unchanged = await readFile(
      join(dir, STORYBOARDS_DIR_NAME, storyboardFileNameFor(SCRIPT_ID)),
      'utf8',
    );
    expect(unchanged).toBe(oldText);
  });

  it('assets：先写图片到 assets/<scriptId>/<fileName>，readAsset 回读 mime 与 base64', async () => {
    const { dir, repo } = await harness();
    const saved = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: '{}',
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: false,
      assets: [asset(`${SHOT_ID}.png`, PNG_BASE64)],
      traceId: TRACE,
    });
    expect(saved.ok).toBe(true);

    const target = join(
      dir,
      STORYBOARDS_DIR_NAME,
      STORYBOARD_ASSETS_DIR_NAME,
      SCRIPT_ID,
      `${SHOT_ID}.png`,
    );
    expect((await stat(target)).isFile()).toBe(true);

    const readAsset = await repo.readAsset({
      dir,
      scriptId: SCRIPT_ID,
      assetFileName: `${SHOT_ID}.png`,
      traceId: TRACE,
    });
    expect(readAsset.ok).toBe(true);
    if (readAsset.ok) {
      expect(readAsset.value.mimeType).toBe('image/png');
      expect(readAsset.value.base64).toBe(PNG_BASE64);
    }
  });

  it('assets：非法文件名 / 空 base64 / 超数量上限 → 拒绝且不落盘', async () => {
    const { dir, repo } = await harness();

    const badName = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: '{}',
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: false,
      assets: [asset('../escape.png', PNG_BASE64)],
      traceId: TRACE,
    });
    expect(badName.ok).toBe(false);
    if (!badName.ok) expect(badName.error.code).toBe('SYSTEM_INVALID_INPUT');

    const emptyBase64 = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: '{}',
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: false,
      assets: [asset(`${SHOT_ID}.png`, '')],
      traceId: TRACE,
    });
    expect(emptyBase64.ok).toBe(false);
    if (!emptyBase64.ok) expect(emptyBase64.error.code).toBe('SYSTEM_INVALID_INPUT');

    const tooMany = await repo.saveStoryboard({
      dir,
      scriptId: SCRIPT_ID,
      text: '{}',
      expectedStamp: null,
      allowOverwrite: true,
      createBackup: false,
      assets: Array.from({ length: 41 }, (_, i) => asset(`sh_${i}.png`, PNG_BASE64)),
      traceId: TRACE,
    });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error.code).toBe('STORYBOARD_IMPORT_TOO_LARGE');
  });

  it('readAsset：不存在 → FS_NOT_FOUND；穿越文件名 → SYSTEM_INVALID_INPUT', async () => {
    const { dir, repo } = await harness();
    const missing = await repo.readAsset({
      dir,
      scriptId: SCRIPT_ID,
      assetFileName: 'sh_missing.png',
      traceId: TRACE,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('FS_NOT_FOUND');

    const traversal = await repo.readAsset({
      dir,
      scriptId: SCRIPT_ID,
      assetFileName: '../escape.png',
      traceId: TRACE,
    });
    expect(traversal.ok).toBe(false);
    if (!traversal.ok) expect(traversal.error.code).toBe('SYSTEM_INVALID_INPUT');
  });

  it('pickImport：env 注入 .storyboard，收集同目录图片（排序、跳过非图片）', async () => {
    const { dir, repo } = await harness();
    const sourceDir = join(dir, 'source');
    await mkdir(sourceDir, { recursive: true });
    const sourceFile = join(sourceDir, 'import.storyboard');
    await writeFile(sourceFile, '分镜原文内容', 'utf8');
    await writeFile(join(sourceDir, 'zebra.png'), Buffer.from(PNG_BASE64, 'base64'));
    await writeFile(join(sourceDir, 'apple.png'), Buffer.from(PNG_BASE64, 'base64'));
    await writeFile(join(sourceDir, 'notes.txt'), '忽略');

    process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT = sourceFile;
    const picked = await repo.pickImport({ traceId: TRACE });
    expect(picked.ok).toBe(true);
    if (!picked.ok) return;
    expect(picked.value?.fileName).toBe('import.storyboard');
    expect(picked.value?.format).toBe('storyboard');
    expect(picked.value?.text).toBe('分镜原文内容');
    expect(picked.value?.images.map((image) => image.ref)).toEqual(['apple.png', 'zebra.png']);
    expect(picked.value?.images[0]?.mimeType).toBe('image/png');
  });

  it('pickImport：.csv 识别格式；不支持扩展名 / 超 2MB 被拒', async () => {
    const { dir, repo } = await harness();
    const csvSource = join(dir, 'import.csv');
    await writeFile(csvSource, '场次序号,镜号\n1,1', 'utf8');
    process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT = csvSource;
    const csv = await repo.pickImport({ traceId: TRACE });
    expect(csv.ok).toBe(true);
    if (csv.ok) {
      expect(csv.value?.format).toBe('csv');
      expect(csv.value?.fileName).toBe('import.csv');
    }

    const txtSource = join(dir, 'notes.txt');
    await writeFile(txtSource, '文本', 'utf8');
    process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT = txtSource;
    const unsupported = await repo.pickImport({ traceId: TRACE });
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) expect(unsupported.error.code).toBe('STORYBOARD_IMPORT_UNSUPPORTED');

    const hugeSource = join(dir, 'huge.storyboard');
    await writeFile(hugeSource, Buffer.alloc(2 * 1024 * 1024 + 1, 65));
    process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT = hugeSource;
    const tooLarge = await repo.pickImport({ traceId: TRACE });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error.code).toBe('STORYBOARD_IMPORT_TOO_LARGE');
  });

  it('pickImport：.xlsx 识别格式，转换后 CSV 可被解析，同目录图片仍收集', async () => {
    const { dir, repo } = await harness();
    const sourceDir = join(dir, 'source');
    await mkdir(sourceDir, { recursive: true });
    const { screenplay, storyboard } = makeStoryboardFixture();
    const xlsxBytes = Buffer.from(serializeStoryboardXlsx(screenplay, storyboard));
    const sourceFile = join(sourceDir, 'import.xlsx');
    await writeFile(sourceFile, xlsxBytes);
    await writeFile(join(sourceDir, 'cover.png'), Buffer.from(PNG_BASE64, 'base64'));

    process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT = sourceFile;
    const picked = await repo.pickImport({ traceId: TRACE });
    expect(picked.ok).toBe(true);
    if (!picked.ok) return;
    expect(picked.value?.fileName).toBe('import.xlsx');
    expect(picked.value?.format).toBe('xlsx');
    expect(picked.value?.sizeBytes).toBe(xlsxBytes.length);
    expect(picked.value?.images.map((image) => image.ref)).toEqual(['cover.png']);

    const parsed = parseStoryboardCsv(picked.value!.text);
    expect(parsed.diagnostics.some((diag) => diag.severity === 'error')).toBe(false);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0]?.description).toBe('主角走入房间');
  });

  it('pickImport：.xlsm 与损坏 xlsx 被拒（STORYBOARD_IMPORT_UNSUPPORTED）', async () => {
    const { dir, repo } = await harness();
    const { screenplay, storyboard } = makeStoryboardFixture();
    const xlsxBytes = Buffer.from(serializeStoryboardXlsx(screenplay, storyboard));

    const xlsmSource = join(dir, 'macro.xlsm');
    await writeFile(xlsmSource, xlsxBytes);
    process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT = xlsmSource;
    const xlsm = await repo.pickImport({ traceId: TRACE });
    expect(xlsm.ok).toBe(false);
    if (!xlsm.ok) expect(xlsm.error.code).toBe('STORYBOARD_IMPORT_UNSUPPORTED');

    const corruptSource = join(dir, 'broken.xlsx');
    await writeFile(corruptSource, Buffer.from('not-a-zip-package', 'utf8'));
    process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT = corruptSource;
    const corrupt = await repo.pickImport({ traceId: TRACE });
    expect(corrupt.ok).toBe(false);
    if (!corrupt.ok) expect(corrupt.error.code).toBe('STORYBOARD_IMPORT_UNSUPPORTED');
  });

  it('pickImage：env 注入图片，复制到资产目录并回传 data；不支持扩展名被拒', async () => {
    const { dir, repo } = await harness();
    const sourceImage = join(dir, 'source.png');
    await writeFile(sourceImage, Buffer.from(PNG_BASE64, 'base64'));
    process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMAGE = sourceImage;

    const picked = await repo.pickImage({
      dir,
      scriptId: SCRIPT_ID,
      shotId: SHOT_ID,
      traceId: TRACE,
    });
    expect(picked.ok).toBe(true);
    if (!picked.ok) return;
    expect(picked.value?.assetFileName).toBe(`${SHOT_ID}.png`);
    expect(picked.value?.mimeType).toBe('image/png');
    expect(picked.value?.base64).toBe(PNG_BASE64);
    expect(picked.value?.sizeBytes).toBe(Buffer.from(PNG_BASE64, 'base64').length);

    const target = join(
      dir,
      STORYBOARDS_DIR_NAME,
      STORYBOARD_ASSETS_DIR_NAME,
      SCRIPT_ID,
      `${SHOT_ID}.png`,
    );
    expect((await stat(target)).isFile()).toBe(true);

    const sourceText = join(dir, 'source.txt');
    await writeFile(sourceText, '文本', 'utf8');
    process.env.SCREENPLAY_E2E_PICK_STORYBOARD_IMAGE = sourceText;
    const unsupported = await repo.pickImage({
      dir,
      scriptId: SCRIPT_ID,
      shotId: SHOT_ID,
      traceId: TRACE,
    });
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) expect(unsupported.error.code).toBe('STORYBOARD_IMPORT_UNSUPPORTED');
  });

  it('exportStoryboard：env 目录，净化文件名并强制扩展名；CSV 强制 .csv', async () => {
    const { dir, repo } = await harness();
    const exportDir = join(dir, 'export');
    process.env.SCREENPLAY_E2E_SAVE_STORYBOARD_DIR = exportDir;

    const exported = await repo.exportStoryboard({
      fileName: 'a/b: 分镜.png',
      format: 'storyboard',
      text: '{}',
      traceId: TRACE,
    });
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.value.filePath).not.toBeNull();
    expect(exported.value.filePath?.endsWith('ab 分镜.storyboard')).toBe(true);

    const exportedCsv = await repo.exportStoryboard({
      fileName: '分镜导出',
      format: 'csv',
      text: '表头,镜头',
      traceId: TRACE,
    });
    expect(exportedCsv.ok).toBe(true);
    if (exportedCsv.ok) {
      expect(exportedCsv.value.filePath?.endsWith('分镜导出.csv')).toBe(true);
    }
  });

  it('exportStoryboard：xlsx 以 base64 入参落盘，字节与原始一致并强制 .xlsx 扩展名', async () => {
    const { dir, repo } = await harness();
    const exportDir = join(dir, 'export');
    process.env.SCREENPLAY_E2E_SAVE_STORYBOARD_DIR = exportDir;
    const { screenplay, storyboard } = makeStoryboardFixture();
    const xlsxBytes = Buffer.from(serializeStoryboardXlsx(screenplay, storyboard));

    const exported = await repo.exportStoryboard({
      fileName: 'a/b: 镜头.png',
      format: 'xlsx',
      text: xlsxBytes.toString('base64'),
      traceId: TRACE,
    });
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.value.filePath?.endsWith('ab 镜头.xlsx')).toBe(true);

    const written = await readFile(exported.value.filePath!);
    expect(written.equals(xlsxBytes)).toBe(true);
  });

  it('路径穿越 / 非法 ID 被拒绝（scriptId、shotId、assetFileName）', async () => {
    const { dir, repo } = await harness();
    const badScriptId = await repo.readStoryboard({
      dir,
      scriptId: '../x',
      traceId: TRACE,
    });
    expect(badScriptId.ok).toBe(false);
    if (!badScriptId.ok) expect(badScriptId.error.code).toBe('SYSTEM_INVALID_INPUT');

    const badShotId = await repo.pickImage({
      dir,
      scriptId: SCRIPT_ID,
      shotId: '../x',
      traceId: TRACE,
    });
    expect(badShotId.ok).toBe(false);
    if (!badShotId.ok) expect(badShotId.error.code).toBe('SYSTEM_INVALID_INPUT');

    const traversalAsset = await repo.readAsset({
      dir,
      scriptId: SCRIPT_ID,
      assetFileName: 'sh_x.png/../y.png',
      traceId: TRACE,
    });
    expect(traversalAsset.ok).toBe(false);
    if (!traversalAsset.ok) expect(traversalAsset.error.code).toBe('SYSTEM_INVALID_INPUT');
  });
});

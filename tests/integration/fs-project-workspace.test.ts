import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TOOLS as CATALOG_TOOLS } from '@application/project-workspace';
import { createEmptyStoryboard, type Storyboard } from '@core/storyboard';
import { McpProject, FileSystemProjectWorkspace as McpFsWorkspace } from '@mcp/project';
import { TOOLS as MCP_TOOLS } from '@mcp/tools';
import {
  BACKUP_DIR_NAME,
  EXPORTS_DIR_NAME,
  PROJECT_FILE_NAME,
  SCRIPTS_DIR_NAME,
  STORYBOARDS_DIR_NAME,
  STORYBOARD_AUTO_VERSION_FILE_NAME,
  STORYBOARD_BACKUP_PREFIX,
  STORYBOARD_BACKUP_SUBDIR,
} from '@shared/constants';
import { FileSystemProjectWorkspace } from '../../src/main/project-workspace/fs-project-workspace';
import { cleanup, makeTempDir } from './helpers';

const SCRIPT_FILE = 'demo.screenplay';
const SCRIPT_ID = 'sp_demo';

const SCREENPLAY = `%screenplay 1
%id sp_demo
%title 测试剧本

@scene{id=s_a, number=1} 内景 房间 夜

@action{id=a1} 他看向窗外
`;

interface Harness {
  readonly dir: string;
  readonly ws: FileSystemProjectWorkspace;
}

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await cleanup(dir);
  tempDirs.length = 0;
});

async function makeProject(readOnly = false): Promise<Harness> {
  const dir = await makeTempDir();
  tempDirs.push(dir);
  await mkdir(path.join(dir, SCRIPTS_DIR_NAME), { recursive: true });
  await writeFile(
    path.join(dir, PROJECT_FILE_NAME),
    JSON.stringify({
      schemaVersion: 1,
      id: 'prj_test',
      name: '测试项目',
      preset: 'us-feature',
    }),
    'utf8',
  );
  await writeFile(path.join(dir, SCRIPTS_DIR_NAME, SCRIPT_FILE), SCREENPLAY, 'utf8');
  const ws = new FileSystemProjectWorkspace(dir, readOnly);
  await ws.loadProject();
  return { dir, ws };
}

function makeStoryboard(title: string, updatedAtMs: number): Storyboard {
  return createEmptyStoryboard({
    id: 'sb_test1',
    scriptId: SCRIPT_ID,
    scriptTitle: '测试剧本',
    title,
    nowMs: updatedAtMs,
  });
}

/** 断言 Promise 以指定业务错误码拒绝。 */
async function expectCode(p: Promise<unknown>, code: string): Promise<void> {
  await expect(p).rejects.toMatchObject({ code });
}

describe('FileSystemProjectWorkspace 无头项目能力', () => {
  it('loadProject 读取 project.json 元信息', async () => {
    const { ws } = await makeProject();
    const meta = ws.getProjectMeta();
    expect(meta.id).toBe('prj_test');
    expect(meta.name).toBe('测试项目');
  });

  it('listScripts 解析剧本索引，readScriptFile 返回版本戳', async () => {
    const { ws } = await makeProject();
    const scripts = await ws.listScripts();
    expect(scripts).toHaveLength(1);
    expect(scripts[0]!.scriptId).toBe(SCRIPT_ID);
    expect(scripts[0]!.parseOk).toBe(true);
    const file = await ws.readScriptFile(SCRIPT_FILE);
    expect(file.stamp.mtimeMs).toBeGreaterThanOrEqual(0);
    expect(file.stamp.size).toBeGreaterThan(0);
  });

  it('saveStoryboard 原子写后读回内容一致，不留临时文件', async () => {
    const { dir, ws } = await makeProject();
    const storyboard = makeStoryboard('夜班分镜', 1_700_000_000_000);

    const saved = await ws.saveStoryboard(SCRIPT_ID, storyboard, null, false);
    expect(saved.stamp.mtimeMs).toBeGreaterThanOrEqual(0);
    expect(saved.stamp.size).toBeGreaterThan(0);

    const back = await ws.readStoryboard(SCRIPT_ID);
    expect(back.exists).toBe(true);
    expect(back.storyboard).toEqual(storyboard);

    const raw = await readFile(
      path.join(dir, STORYBOARDS_DIR_NAME, `${SCRIPT_ID}.storyboard`),
      'utf8',
    );
    expect(JSON.parse(raw) as unknown).toEqual(JSON.parse(JSON.stringify(storyboard)));

    const leftovers = await readdir(path.join(dir, STORYBOARDS_DIR_NAME));
    expect(leftovers.some((name) => name.endsWith('.tmp'))).toBe(false);
  });

  it('stamp 冲突时拒绝写入且不覆盖旧内容', async () => {
    const { ws } = await makeProject();
    const first = makeStoryboard('第一版', 1_700_000_000_000);
    const second = makeStoryboard('第二版', 1_700_000_001_000);
    const savedFirst = await ws.saveStoryboard(SCRIPT_ID, first, null, false);

    // 陈旧 stamp：文件已存在但期望戳不匹配。
    await expectCode(
      ws.saveStoryboard(SCRIPT_ID, second, { mtimeMs: 1, size: 1 }, false),
      'CONFLICT',
    );
    // 文件已存在但 expectedStamp 为 null，同样视为冲突。
    await expectCode(ws.saveStoryboard(SCRIPT_ID, second, null, false), 'CONFLICT');

    const back = await ws.readStoryboard(SCRIPT_ID);
    expect(back.storyboard!.title).toBe('第一版');

    // 携带当前 stamp 才允许覆盖。
    const savedSecond = await ws.saveStoryboard(SCRIPT_ID, second, savedFirst.stamp, false);
    expect(savedSecond.stamp).not.toEqual(savedFirst.stamp);
    const after = await ws.readStoryboard(SCRIPT_ID);
    expect(after.storyboard!.title).toBe('第二版');
  });

  it('createBackup 在覆盖前生成 .backup/<scriptId>/storyboards/storyboard-v-* 备份', async () => {
    const { dir, ws } = await makeProject();
    const first = makeStoryboard('第一版', 1_700_000_000_000);
    const second = makeStoryboard('第二版', 1_700_000_001_000);
    const savedFirst = await ws.saveStoryboard(SCRIPT_ID, first, null, false);
    const rawFirst = await readFile(
      path.join(dir, STORYBOARDS_DIR_NAME, `${SCRIPT_ID}.storyboard`),
      'utf8',
    );

    await ws.saveStoryboard(SCRIPT_ID, second, savedFirst.stamp, true);

    const backupDir = path.join(dir, BACKUP_DIR_NAME, SCRIPT_ID, STORYBOARD_BACKUP_SUBDIR);
    const entries = await readdir(backupDir);
    const backups = entries.filter((name) => name.startsWith(STORYBOARD_BACKUP_PREFIX));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^storyboard-v-.*\.storyboard$/);
    const backupContent = await readFile(path.join(backupDir, backups[0]!), 'utf8');
    expect(backupContent).toBe(rawFirst);
  });

  it('每次保存刷新自动备份点 autosave.storyboard 为最新内容', async () => {
    const { dir, ws } = await makeProject();
    const first = makeStoryboard('第一版', 1_700_000_000_000);
    const second = makeStoryboard('第二版', 1_700_000_001_000);
    const savedFirst = await ws.saveStoryboard(SCRIPT_ID, first, null, false);

    const autoPath = path.join(
      dir,
      BACKUP_DIR_NAME,
      SCRIPT_ID,
      STORYBOARD_BACKUP_SUBDIR,
      STORYBOARD_AUTO_VERSION_FILE_NAME,
    );
    const autoStat1 = await stat(autoPath);
    const auto1 = JSON.parse(await readFile(autoPath, 'utf8')) as { title: string };
    expect(auto1.title).toBe('第一版');

    await ws.saveStoryboard(SCRIPT_ID, second, savedFirst.stamp, false);
    const autoStat2 = await stat(autoPath);
    const auto2 = JSON.parse(await readFile(autoPath, 'utf8')) as { title: string };
    expect(auto2.title).toBe('第二版');
    // 自动快照被刷新（mtime 或大小至少有一项变化）。
    expect(autoStat2.mtimeMs !== autoStat1.mtimeMs || autoStat2.size !== autoStat1.size).toBe(true);
  });

  it('非法 scriptId / fileName 与路径穿越被拒绝（INVALID_INPUT）', async () => {
    const { ws } = await makeProject();
    await expectCode(ws.readStoryboard('../evil'), 'INVALID_INPUT');
    await expectCode(ws.readStoryboard('sp_demo/../../x'), 'INVALID_INPUT');
    await expectCode(ws.resolveScriptRef({ fileName: '../secret.screenplay' }), 'INVALID_INPUT');
    await expectCode(ws.resolveScriptRef({ scriptId: '../sp_demo' }), 'INVALID_INPUT');
    await expectCode(ws.readScriptFile('../secret.screenplay'), 'INVALID_INPUT');
    // 合法但不存在的 scriptId / fileName 走 NOT_FOUND，而不是越界。
    await expectCode(ws.resolveScriptRef({ scriptId: 'sp_missing' }), 'NOT_FOUND');
    await expectCode(ws.readScriptFile('missing.screenplay'), 'NOT_FOUND');
  });

  it('只读模式下读操作正常，写操作与导出返回 READ_ONLY', async () => {
    const { ws } = await makeProject(true);
    const scripts = await ws.listScripts();
    expect(scripts).toHaveLength(1);

    const storyboard = makeStoryboard('只读保存', 1_700_000_000_000);
    await expectCode(ws.saveStoryboard(SCRIPT_ID, storyboard, null, false), 'READ_ONLY');
    await expectCode(ws.exportFile('read-only.csv', Buffer.from('x'), false), 'READ_ONLY');
  });

  it('exportFile 默认不覆盖（FILE_EXISTS），overwrite:true 才覆盖', async () => {
    const { dir, ws } = await makeProject();
    await ws.exportFile('round-trip.csv', Buffer.from('aaa'), false);
    await expectCode(ws.exportFile('round-trip.csv', Buffer.from('bbb'), false), 'FILE_EXISTS');

    const kept = await readFile(path.join(dir, EXPORTS_DIR_NAME, 'round-trip.csv'), 'utf8');
    expect(kept).toBe('aaa');

    const overwritten = await ws.exportFile('round-trip.csv', Buffer.from('bbb'), true);
    expect(overwritten.relativePath).toBe('exports/round-trip.csv');
    expect(overwritten.bytes).toBe(3);
    const replaced = await readFile(path.join(dir, EXPORTS_DIR_NAME, 'round-trip.csv'), 'utf8');
    expect(replaced).toBe('bbb');
  });

  it('损坏的分镜文件读取返回 PARSE_FAILED', async () => {
    const { dir, ws } = await makeProject();
    await mkdir(path.join(dir, STORYBOARDS_DIR_NAME), { recursive: true });
    await writeFile(
      path.join(dir, STORYBOARDS_DIR_NAME, `${SCRIPT_ID}.storyboard`),
      '{ 不是合法 json',
      'utf8',
    );
    await expectCode(ws.readStoryboard(SCRIPT_ID), 'PARSE_FAILED');
  });

  it('不存在的分镜读取返回 exists:false，不抛错', async () => {
    const { ws } = await makeProject();
    const file = await ws.readStoryboard('sp_missing');
    expect(file.exists).toBe(false);
    expect(file.storyboard).toBeNull();
    expect(file.stamp).toBeNull();
  });

  it('与 MCP 共用同一实现：McpProject 即 FileSystemProjectWorkspace，工具处理器同源', () => {
    // MCP 适配层复用主进程文件实现，类引用必须一致。
    expect(McpProject).toBe(FileSystemProjectWorkspace);
    expect(McpFsWorkspace).toBe(FileSystemProjectWorkspace);

    const mcpByName = new Map(MCP_TOOLS.map((tool) => [tool.name, tool]));
    expect(MCP_TOOLS).toHaveLength(16);
    expect(mcpByName.has('get_active_context')).toBe(false);

    for (const catalogTool of CATALOG_TOOLS) {
      const mcpTool = mcpByName.get(catalogTool.name);
      if (catalogTool.exposure === 'in-app') {
        expect(mcpTool).toBeUndefined();
      } else {
        expect(mcpTool).toBeDefined();
        expect(mcpTool!.run).toBe(catalogTool.run);
        expect(mcpTool!.schema).toBe(catalogTool.schema);
        expect(mcpTool!.inputSchema).toBe(catalogTool.inputSchema);
      }
    }
  });
});

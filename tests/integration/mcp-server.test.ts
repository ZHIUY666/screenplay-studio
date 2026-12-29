import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Screenplay } from '@core/model/screenplay';
import type { Storyboard } from '@core/storyboard';
import { serializeStoryboardXlsx } from '@core/storyboard';

const root = path.resolve(import.meta.dirname, '../..');
const serverPath = path.join(root, 'dist/mcp', 'server.cjs');

const SCREENPLAY = `%screenplay 1
%id sp_demo
%title 测试剧本

@scene{id=s_a, number=1} 内景 房间 夜

@action{id=a1} 他看向窗外，3秒

@dialogue{id=d1} 你好

@scene{id=s_b, number=2} 外景 街道 日

@action{id=a2} 人群走过
`;

const SCRIPT_FILE = 'demo.screenplay';

interface CallResult {
  readonly content: readonly { readonly type: 'text'; readonly text: string }[];
  readonly structuredContent: unknown;
  readonly isError: boolean;
}

/** 简易 stdio MCP 客户端：逐行收发 JSON-RPC，按 id 配对响应。 */
class McpClient {
  private readonly child: ChildProcess;
  private readonly pending = new Map<number, (resp: unknown) => void>();
  private buffer = '';
  private reqId = 0;
  readonly stdoutLines: string[] = [];
  readonly stderrText: string[] = [];

  constructor(args: readonly string[]) {
    this.child = spawn(process.execPath, [serverPath, ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: root,
    });
    this.child.stdout?.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      let idx: number;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (line === '') continue;
        this.stdoutLines.push(line);
        let parsed: { id?: number; [key: string]: unknown };
        try {
          parsed = JSON.parse(line) as { id?: number };
        } catch {
          continue;
        }
        const resolve = this.pending.get(parsed.id ?? -1);
        if (resolve) {
          this.pending.delete(parsed.id ?? -1);
          resolve(parsed);
        }
      }
    });
    this.child.stderr?.on('data', (chunk: Buffer) => {
      this.stderrText.push(chunk.toString('utf8'));
    });
  }

  send(
    method: string,
    params?: unknown,
  ): Promise<{ result?: unknown; error?: unknown; [key: string]: unknown }> {
    const id = ++this.reqId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`等待 ${method} 响应超时`)), 10000);
      this.pending.set(id, (resp) => {
        clearTimeout(timer);
        resolve(resp as Record<string, unknown>);
      });
      this.child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<CallResult> {
    const resp = await this.send('tools/call', { name, arguments: args });
    expect(resp.error).toBeUndefined();
    return resp.result as CallResult;
  }

  async callToolError(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{
    readonly code: string;
    readonly message: string;
    readonly details?: unknown;
  }> {
    const result = await this.callTool(name, args);
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content[0]!.text) as {
      error: { code: string; message: string; details?: unknown };
    };
    return body.error;
  }

  close(): void {
    this.child.kill();
  }
}

let tmpDir: string;
let client: McpClient;
let readOnlyClient: McpClient;

beforeAll(() => {
  execFileSync(process.execPath, ['scripts/build-mcp.mjs'], { cwd: root, stdio: 'pipe' });
});

describe('MCP 服务器集成', () => {
  beforeAll(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'sp-mcp-'));
    await mkdir(path.join(tmpDir, 'scripts'), { recursive: true });
    const now = new Date().toISOString();
    await writeFile(
      path.join(tmpDir, 'project.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'prj_test',
        name: '测试项目',
        preset: 'us-feature',
        autosaveMs: 1200,
        createdAt: now,
        updatedAt: now,
      }),
      'utf8',
    );
    await writeFile(path.join(tmpDir, 'scripts', SCRIPT_FILE), SCREENPLAY, 'utf8');
    client = new McpClient(['--project', tmpDir]);
    readOnlyClient = new McpClient(['--project', tmpDir, '--read-only']);
  });

  afterAll(async () => {
    client.close();
    readOnlyClient.close();
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('initialize 返回协议版本、能力与服务端信息', async () => {
    const resp = await client.send('initialize', { protocolVersion: '2025-06-18' });
    expect(resp.error).toBeUndefined();
    expect(resp.result).toEqual({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'paper-studio-mcp', version: '0.1.0' },
    });
    await client.send('notifications/initialized');
  });

  it('ping 返回空对象', async () => {
    const resp = await client.send('ping');
    expect(resp.result).toEqual({});
  });

  it('tools/list 列出全部工具且 schema 关闭 additionalProperties', async () => {
    const resp = await client.send('tools/list');
    const tools = (
      resp.result as {
        tools: Array<{
          name: string;
          inputSchema: { additionalProperties: boolean };
        }>;
      }
    ).tools;
    expect(tools).toHaveLength(16);
    for (const tool of tools) expect(tool.inputSchema.additionalProperties).toBe(false);
  });

  it('未知方法返回 -32601', async () => {
    const resp = await client.send('fictional/method');
    expect((resp.error as { code: number }).code).toBe(-32601);
  });

  it('project_info 返回项目信息与计数', async () => {
    const result = await client.callTool('project_info', {});
    const value = result.structuredContent as {
      project: { id: string; name: string };
      counts: { scripts: number; storyboards: number };
      capabilities: { readOnly: boolean };
    };
    expect(value.project.name).toBe('测试项目');
    expect(value.counts.scripts).toBe(1);
    expect(value.capabilities.readOnly).toBe(false);
  });

  it('list_scripts 列出剧本且 parseOk', async () => {
    const result = await client.callTool('list_scripts', {});
    const scripts = (result.structuredContent as { scripts: unknown[] }).scripts;
    expect(scripts).toHaveLength(1);
    const first = scripts[0] as {
      fileName: string;
      scriptId: string;
      parseOk: boolean;
      sceneCount: number;
      wordCount: number;
    };
    expect(first.fileName).toBe(SCRIPT_FILE);
    expect(first.scriptId).toBe('sp_demo');
    expect(first.parseOk).toBe(true);
    expect(first.sceneCount).toBe(2);
    expect(first.wordCount).toBeGreaterThan(0);
  });

  it('read_script 支持 scriptId 与 fileName 两种定位', async () => {
    const byId = await client.callTool('read_script', { scriptId: 'sp_demo' });
    expect((byId.structuredContent as { scenes: unknown[] }).scenes).toHaveLength(2);
    const byName = await client.callTool('read_script', { fileName: SCRIPT_FILE });
    expect((byName.structuredContent as { scriptId: string }).scriptId).toBe('sp_demo');
  });

  it('read_script 两种定位同时给出返回 INVALID_INPUT', async () => {
    const error = await client.callToolError('read_script', {
      scriptId: 'sp_demo',
      fileName: SCRIPT_FILE,
    });
    expect(error.code).toBe('INVALID_INPUT');
  });

  it('read_script 找不到剧本返回 NOT_FOUND', async () => {
    const error = await client.callToolError('read_script', { scriptId: 'sp_missing' });
    expect(error.code).toBe('NOT_FOUND');
  });

  it('list_storyboards 初始全部不存在', async () => {
    const result = await client.callTool('list_storyboards', {});
    const storyboards = (result.structuredContent as { storyboards: Array<{ exists: boolean }> })
      .storyboards;
    expect(storyboards).toHaveLength(1);
    expect(storyboards[0]!.exists).toBe(false);
  });

  it('create_storyboard 创建成功，重复创建返回 CONFLICT', async () => {
    const created = await client.callTool('create_storyboard', {
      scriptId: 'sp_demo',
      title: '夜班分镜',
      expectedStamp: null,
    });
    const value = created.structuredContent as {
      stamp: { mtimeMs: number; size: number };
      storyboard: { title: string; shots: unknown[] };
    };
    expect(value.storyboard.title).toBe('夜班分镜');
    expect(value.storyboard.shots).toHaveLength(0);

    const conflict = await client.callToolError('create_storyboard', {
      scriptId: 'sp_demo',
      expectedStamp: null,
    });
    expect(conflict.code).toBe('CONFLICT');
  });

  it('set_storyboard_title 更新标题', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const updated = await client.callTool('set_storyboard_title', {
      scriptId: 'sp_demo',
      title: '最终分镜',
      expectedStamp: stamp,
    });
    expect((updated.structuredContent as { storyboard: { title: string } }).storyboard.title).toBe(
      '最终分镜',
    );
  });

  it('add_shot append 添加未关联镜头', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const added = await client.callTool('add_shot', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      shot: { title: '开场镜头', durationSec: 4 },
      position: { mode: 'append' },
    });
    const value = added.structuredContent as {
      shot: { id: string };
      storyboard: { shots: unknown[] };
    };
    expect(value.storyboard.shots).toHaveLength(1);
    expect(value.shot.id).toBeTruthy();
  });

  it('add_shot sceneEnd 添加到指定场次末尾', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    await client.callTool('add_shot', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      shot: { sceneRef: 's_a', title: '房间内镜头', description: '动作' },
      position: { mode: 'sceneEnd' },
    });
    const after = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const storyboard = (
      after.structuredContent as { storyboard: { shots: Array<{ sceneRef: string | null }> } }
    ).storyboard;
    expect(storyboard.shots).toHaveLength(2);
  });

  it('read_storyboard 返回 stats 与 view 分组', async () => {
    const result = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const value = result.structuredContent as {
      stats: { totalSec: number; sceneDurations: Array<{ sceneId: string; durationSec: number }> };
      view: { groups: Array<{ kind: string; shots: unknown[] }> };
    };
    expect(value.stats.totalSec).toBeGreaterThan(0);
    expect(value.view.groups.length).toBeGreaterThanOrEqual(2);
  });

  it('add_shots 批量插入到锚点之后', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const shots = (before.structuredContent as { storyboard: { shots: Array<{ id: string }> } })
      .storyboard.shots;
    const after = await client.callTool('add_shots', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      sceneRef: 's_a',
      afterShotId: shots[0]!.id,
      shots: [{ title: '批量一' }, { title: '批量二' }],
    });
    const value = after.structuredContent as {
      shotIds: string[];
      storyboard: { shots: unknown[] };
    };
    expect(value.shotIds).toHaveLength(2);
    expect(value.storyboard.shots).toHaveLength(4);
  });

  it('update_shot 更新字段并跨场改 sceneRef', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const shots = (
      before.structuredContent as {
        storyboard: { shots: Array<{ id: string; sceneRef: string | null }> };
      }
    ).storyboard.shots;
    const target = shots.find((shot) => shot.sceneRef === null) ?? shots[0]!;
    const updated = await client.callTool('update_shot', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      shotId: target.id,
      patch: { title: '改后标题', sceneRef: 's_b' },
    });
    const shot = (
      updated.structuredContent as { shot: { sceneRef: string | null; sceneTitle: string } }
    ).shot;
    expect(shot.sceneRef).toBe('s_b');
    expect(shot.sceneTitle).toBe('外景 街道 日');
  });

  it('update_shot 非法图片名返回 INVALID_INPUT', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const shots = (before.structuredContent as { storyboard: { shots: Array<{ id: string }> } })
      .storyboard.shots;
    const error = await client.callToolError('update_shot', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      shotId: shots[0]!.id,
      patch: { image: '../evil.png' },
    });
    expect(error.code).toBe('INVALID_INPUT');
  });

  it('breakdown_scene 返回候选镜头', async () => {
    const result = await client.callTool('breakdown_scene', {
      scriptId: 'sp_demo',
      sceneRef: 's_a',
    });
    const value = result.structuredContent as { candidates: Array<{ description: string }> };
    expect(value.candidates.length).toBeGreaterThan(0);
  });

  it('move_shots 相对移动到锚点之后', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const shots = (before.structuredContent as { storyboard: { shots: Array<{ id: string }> } })
      .storyboard.shots;
    const [first, second] = shots;
    await client.callTool('move_shots', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      shotIds: [first!.id],
      target: { targetShotId: second!.id, position: 'after' },
    });
    const after = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const order = (
      after.structuredContent as { storyboard: { shots: Array<{ id: string }> } }
    ).storyboard.shots.map((shot) => shot.id);
    expect(order[1]).toBe(first!.id);
  });

  it('move_shots 移动到指定场次末尾', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const shots = (
      before.structuredContent as {
        storyboard: { shots: Array<{ id: string; sceneRef: string | null }> };
      }
    ).storyboard.shots;
    const target = shots.find((shot) => shot.sceneRef !== 's_b') ?? shots[0]!;
    await client.callTool('move_shots', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      shotIds: [target.id],
      target: { sceneRef: 's_b' },
    });
  });

  it('renumber_shots 重写镜号', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    await client.callTool('renumber_shots', { scriptId: 'sp_demo', expectedStamp: stamp });
  });

  it('delete_shots 删除镜头并返回 deletedIds', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const shots = (before.structuredContent as { storyboard: { shots: Array<{ id: string }> } })
      .storyboard.shots;
    const toDelete = shots[0]!;
    const result = await client.callTool('delete_shots', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      shotIds: [toDelete.id, 'sh_not_exist'],
    });
    const value = result.structuredContent as { deletedIds: string[] };
    expect(value.deletedIds).toEqual([toDelete.id]);
  });

  it('import_storyboard 以 csv 追加导入', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const storyboard = (before.structuredContent as { storyboard: { shots: unknown[] } })
      .storyboard;
    const csv = await client.callTool('export_storyboard', {
      scriptId: 'sp_demo',
      format: 'csv',
      fileName: 'round-trip',
    });
    const csvText = await readFile(
      path.join(
        tmpDir,
        'exports',
        (csv.structuredContent as { relativePath: string }).relativePath.replace(/^exports\//, ''),
      ),
      'utf8',
    );
    const imported = await client.callTool('import_storyboard', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      format: 'csv',
      content: csvText,
      mode: 'append',
    });
    const value = imported.structuredContent as {
      importedCount: number;
      storyboard: { shots: unknown[] };
    };
    expect(value.importedCount).toBe(storyboard.shots.length);
  });

  it('import_storyboard replace 模式生成 .backup 备份', async () => {
    const before = await client.callTool('read_storyboard', { scriptId: 'sp_demo' });
    const stamp = (before.structuredContent as { stamp: { mtimeMs: number; size: number } }).stamp;
    const storyboard = (before.structuredContent as { storyboard: Storyboard }).storyboard;
    const xlsxBytes = Buffer.from(serializeStoryboardXlsx(await resolveScreenplay(), storyboard));
    const imported = await client.callTool('import_storyboard', {
      scriptId: 'sp_demo',
      expectedStamp: stamp,
      format: 'xlsx',
      content: xlsxBytes.toString('base64'),
      mode: 'replace',
    });
    expect((imported.structuredContent as { importedCount: number }).importedCount).toBeGreaterThan(
      0,
    );
    const backupDir = path.join(tmpDir, '.backup', 'sp_demo', 'storyboards');
    const backups = await readdir(backupDir).catch(() => [] as string[]);
    expect(backups.length).toBeGreaterThan(0);
  });

  it('export_storyboard 三种格式落盘 exports/，默认不覆盖', async () => {
    for (const format of ['storyboard', 'csv', 'xlsx'] as const) {
      const first = await client.callTool('export_storyboard', { scriptId: 'sp_demo', format });
      const rel = (first.structuredContent as { relativePath: string }).relativePath;
      expect(rel.startsWith('exports/')).toBe(true);
      await expect(stat(path.join(tmpDir, rel))).resolves.toBeTruthy();
      const exists = await client.callToolError('export_storyboard', {
        scriptId: 'sp_demo',
        format,
      });
      expect(exists.code).toBe('FILE_EXISTS');
      const overwritten = await client.callTool('export_storyboard', {
        scriptId: 'sp_demo',
        format,
        overwrite: true,
      });
      expect((overwritten.structuredContent as { bytes: number }).bytes).toBeGreaterThan(0);
    }
  });

  it('stamp 过期返回 CONFLICT 且不覆盖', async () => {
    const stale = { mtimeMs: 1, size: 1 };
    const error = await client.callToolError('set_storyboard_title', {
      scriptId: 'sp_demo',
      title: '冲突标题',
      expectedStamp: stale,
    });
    expect(error.code).toBe('CONFLICT');
    expect(error.details).toBeDefined();
  });

  it('路径穿越的 scriptId / fileName 被拒绝', async () => {
    const badId = await client.callToolError('read_storyboard', { scriptId: '../sp_demo' });
    expect(badId.code).toBe('INVALID_INPUT');
    const badFile = await client.callToolError('read_script', { fileName: '../secret.screenplay' });
    expect(badFile.code).toBe('INVALID_INPUT');
  });

  it('只读模式下读工具正常，写工具返回 READ_ONLY', async () => {
    const readResult = await readOnlyClient.callTool('list_scripts', {});
    expect(readResult.isError).toBe(false);
    const error = await readOnlyClient.callToolError('add_shot', {
      scriptId: 'sp_demo',
      expectedStamp: null,
      shot: { title: 'x' },
      position: { mode: 'append' },
    });
    expect(error.code).toBe('READ_ONLY');
  });

  it('stdout 每行都可 JSON 解析，协议响应不被 stderr 污染', () => {
    for (const line of client.stdoutLines) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
  });
});

/** 读取当前临时项目剧本（供 xlsx 序列化使用）。 */
async function resolveScreenplay(): Promise<Screenplay> {
  const { parseScreenplay } = await import('@core/screenplay-format');
  const text = await readFile(path.join(tmpDir, 'scripts', SCRIPT_FILE), 'utf8');
  const parsed = parseScreenplay(text);
  if (!parsed.ok) throw new Error('测试剧本解析失败');
  return parsed.screenplay;
}

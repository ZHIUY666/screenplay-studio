import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildDoubaoArgs,
  classifyExit,
  classifySpawnError,
  createDoubaoCliRunner,
  detectCliKind,
  extractJsonText,
  resolveDoubaoCli,
  wrapDoubaoPrompt,
  type DoubaoChildLike,
  type DoubaoFs,
} from '../../../src/main/agent/doubao-cli';

/* -------------------------------------------------------------------------- */
/* 纯函数                                                                      */
/* -------------------------------------------------------------------------- */

describe('doubao-cli 纯函数', () => {
  it('只读 / 修改提示词前缀不同，用户原文拼在其后', () => {
    const readonly = wrapDoubaoPrompt('readonly', '帮我看看');
    expect(readonly.startsWith('你正在以只读咨询模式')).toBe(true);
    expect(readonly).toContain('帮我看看');
    const modify = wrapDoubaoPrompt('modify', '改一下标题');
    expect(modify.startsWith('你被允许修改当前工作目录')).toBe(true);
    expect(modify).toContain('改一下标题');
  });

  it('classic 只读用 ask_always，修改用 ask_risky，绝不使用 always_allow', () => {
    const readonlyArgs = buildDoubaoArgs({ kind: 'classic', mode: 'readonly', dir: '/proj', prompt: 'p' });
    expect(readonlyArgs).toEqual(['-C', '/proj', '--permission-mode', 'ask_always', '-p', 'p']);
    const modifyArgs = buildDoubaoArgs({ kind: 'classic', mode: 'modify', dir: '/proj', prompt: 'p' });
    expect(modifyArgs).toEqual(['-C', '/proj', '--permission-mode', 'ask_risky', '-p', 'p']);
    expect([...readonlyArgs, ...modifyArgs]).not.toContain('always_allow');
  });

  it('desktop-sessions 两种模式都走 sessions create + AskOnRisk + json', () => {
    const args = buildDoubaoArgs({ kind: 'desktop-sessions', mode: 'readonly', dir: '/proj', prompt: 'p' });
    expect(args).toEqual([
      '--platform',
      'doubao',
      'sessions',
      'create',
      'p',
      '--runtime',
      'local',
      '--workspace',
      '/proj',
      '--permission',
      'AskOnRisk',
      '--wait',
      '--json',
    ]);
    const modifyArgs = buildDoubaoArgs({ kind: 'desktop-sessions', mode: 'modify', dir: '/proj', prompt: 'p' });
    expect(modifyArgs[modifyArgs.indexOf('--permission') + 1]).toBe('AskOnRisk');
    expect(modifyArgs).not.toContain('FullAccess');
  });

  it('help 文本同时含 --platform 与 sessions 判定为 desktop-sessions', () => {
    expect(detectCliKind('--platform doubao  sessions create  --wait')).toBe('desktop-sessions');
    expect(detectCliKind('-C, --directory  -p, --prompt  --permission-mode')).toBe('classic');
  });

  it('错误分类：未登录 → LOGIN_REQUIRED；拒绝权限 → DENIED；其余 → FAILED', () => {
    expect(classifyExit({ exitCode: 1, stdout: '', stderr: '未登录，请先 doubao login' }).errorCode).toBe(
      'AGENT_DOUBAO_CLI_LOGIN_REQUIRED',
    );
    expect(classifyExit({ exitCode: 1, stdout: '', stderr: '401 unauthorized' }).errorCode).toBe(
      'AGENT_DOUBAO_CLI_LOGIN_REQUIRED',
    );
    expect(classifyExit({ exitCode: 1, stdout: '', stderr: 'permission denied' }).errorCode).toBe(
      'AGENT_DOUBAO_CLI_DENIED',
    );
    expect(classifyExit({ exitCode: 2, stdout: '', stderr: 'boom' }).errorCode).toBe('AGENT_DOUBAO_CLI_FAILED');
  });

  it('spawn ENOENT → NOT_FOUND，EACCES → UNAVAILABLE', () => {
    expect(classifySpawnError({ code: 'ENOENT' } as NodeJS.ErrnoException).errorCode).toBe(
      'AGENT_DOUBAO_CLI_NOT_FOUND',
    );
    expect(classifySpawnError({ code: 'EACCES' } as NodeJS.ErrnoException).errorCode).toBe(
      'AGENT_DOUBAO_CLI_UNAVAILABLE',
    );
  });

  it('JSON 输出提取 response/text/result/content，非 JSON 原样返回', () => {
    expect(extractJsonText(JSON.stringify({ response: '你好' }))).toBe('你好');
    expect(extractJsonText(JSON.stringify({ result: { text: '嵌套' } }))).toBe('嵌套');
    expect(extractJsonText('纯文本输出')).toBe('纯文本输出');
  });
});

/* -------------------------------------------------------------------------- */
/* 可注入 fs 的解析器                                                           */
/* -------------------------------------------------------------------------- */

function makeFs(paths: Record<string, 'file' | 'symlink'>): DoubaoFs {
  return {
    existsSync: (p) => paths[p] !== undefined,
    statSync: (p) => ({
      isFile: () => paths[p] === 'file',
      isDirectory: () => false,
      isSymbolicLink: () => paths[p] === 'symlink',
      size: 10,
    }),
  };
}

describe('resolveDoubaoCli 路径解析', () => {
  const base = { env: {}, nodeExecPath: 'node', platform: 'win32' as const };

  it('配置路径优先；不存在返回 NOT_FOUND', () => {
    const miss = resolveDoubaoCli({ ...base, configuredPath: 'C:/tools/missing.exe', fs: makeFs({}) });
    expect(miss.ok).toBe(false);
    if (miss.ok === false) expect(miss.errorCode).toBe('AGENT_DOUBAO_CLI_NOT_FOUND');

    const hit = resolveDoubaoCli({
      ...base,
      configuredPath: 'C:/tools/doubao.exe',
      fs: makeFs({ 'C:/tools/doubao.exe': 'file' }),
    });
    expect(hit.ok).toBe(true);
    if (hit.ok) expect(hit.cli.source).toBe('config');
  });

  it('其次读取 SCREENPLAY_DOUBAO_CLI_PATH / DOUBAO_CLI_PATH', () => {
    const env = { SCREENPLAY_DOUBAO_CLI_PATH: 'C:/env/doubao.exe' };
    const hit = resolveDoubaoCli({ ...base, configuredPath: '', env, fs: makeFs({ 'C:/env/doubao.exe': 'file' }) });
    expect(hit.ok).toBe(true);
    if (hit.ok) expect(hit.cli.source).toBe('env');

    const env2 = { DOUBAO_CLI_PATH: 'C:/env2/doubao.exe' };
    const hit2 = resolveDoubaoCli({ ...base, configuredPath: '', env: env2, fs: makeFs({ 'C:/env2/doubao.exe': 'file' }) });
    expect(hit2.ok).toBe(true);
  });

  it('PATH 目录自动探测 doubao.exe', () => {
    const env = { PATH: 'C:/npm;C:/other' };
    const exe = resolve('C:/npm', 'doubao.exe');
    const hit = resolveDoubaoCli({
      ...base,
      configuredPath: '',
      env,
      fs: makeFs({ [exe]: 'file' }),
    });
    expect(hit.ok).toBe(true);
    if (hit.ok) expect(hit.cli.source).toBe('auto');
  });

  it('.cmd 垫片能解析到 run.cjs 时用 Node 入口；否则 UNAVAILABLE', () => {
    const shim = resolve('C:/npm', 'doubao.cmd');
    const runCjs = resolve('C:/npm', 'node_modules/@bytedance/doubao-cli/scripts/run.cjs');
    const ok = resolveDoubaoCli({
      ...base,
      configuredPath: shim,
      fs: makeFs({ [shim]: 'file', [runCjs]: 'file' }),
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.cli.leadingArgs).toEqual([runCjs]);

    const broken = resolveDoubaoCli({ ...base, configuredPath: shim, fs: makeFs({ [shim]: 'file' }) });
    expect(broken.ok).toBe(false);
    if (broken.ok === false) expect(broken.errorCode).toBe('AGENT_DOUBAO_CLI_UNAVAILABLE');
  });

  it('符号链接拒绝执行', () => {
    const sym = resolveDoubaoCli({
      ...base,
      configuredPath: 'C:/lnk',
      fs: makeFs({ 'C:/lnk': 'symlink' }),
    });
    expect(sym.ok).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* runner（fake child / spawn）                                                 */
/* -------------------------------------------------------------------------- */

class FakeStream extends EventEmitter {
  private buffered: unknown[] = [];
  override emit(event: string | symbol, ...args: unknown[]): boolean {
    if (event === 'data') this.buffered.push(args[0]);
    return super.emit(event, ...args);
  }
  override on(event: string | symbol, cb: (...args: unknown[]) => void): this {
    super.on(event, cb);
    if (event === 'data') {
      for (const chunk of this.buffered) cb(chunk);
      this.buffered = [];
    }
    return this;
  }
}

class FakeChild {
  readonly pid = 4242;
  readonly stdout = new FakeStream();
  readonly stderr = new FakeStream();
  readonly stdin = null;
  private readonly emitter = new EventEmitter();
  killed = false;
  on(event: 'exit' | 'error', cb: (...args: unknown[]) => void): this {
    this.emitter.on(event, cb);
    return this;
  }
  kill(): boolean {
    this.killed = true;
    setImmediate(() => this.emitter.emit('exit', null, 'SIGKILL'));
    return true;
  }
  exit(code: number): void {
    setImmediate(() => this.emitter.emit('exit', code, null));
  }
  fail(err: NodeJS.ErrnoException): void {
    setImmediate(() => this.emitter.emit('error', err));
  }
}

function makeRunner(options: {
  readonly fs: DoubaoFs;
  readonly children: FakeChild[];
  readonly timeoutMs?: number;
  readonly env?: Record<string, string | undefined>;
}) {
  const calls: Array<{ cmd: string; args: readonly string[]; cwd: string }> = [];
  const children = [...options.children];
  const runner = createDoubaoCliRunner({
    fs: options.fs,
    env: options.env ?? {},
    timeoutMs: options.timeoutMs ?? 30_000,
    probeTimeoutMs: 1_000,
    spawnImpl: ((cmd, args, childOptions) => {
      calls.push({ cmd, args, cwd: childOptions.cwd });
      const child = children.shift();
      if (child === undefined) throw new Error('no fake child');
      return child as DoubaoChildLike;
    }),
  });
  return { runner, calls };
}

describe('runner 探测与执行', () => {
  it('CLI 不存在时 probe 返回 not_found，不抛异常', async () => {
    const { runner } = makeRunner({ fs: makeFs({}), children: [] });
    const result = await runner.probe('');
    expect(result.state).toBe('not_found');
  });

  it('classic 完整链路：help + auth 探测就绪，run 成功且参数精确', async () => {
    const help = new FakeChild();
    help.stdout.emit('data', '-C, --directory  -p, --prompt');
  help.exit(0);
    const auth = new FakeChild();
    auth.exit(0);
    const run = new FakeChild();
    run.stdout.emit('data', '分析结论：分镜齐全。');
    run.exit(0);

    const exe = 'C:/tools/doubao.exe';
    const { runner, calls } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, auth, run] });

    const probe = await runner.probe(exe);
    expect(probe.state).toBe('ready');
    expect(probe.cliKind).toBe('classic');

    const result = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: '分析一下',
  signal: new AbortController().signal,
      cliPath: exe,
    });
    expect(result.status).toBe('completed');
    expect(result.output).toBe('分析结论：分镜齐全。');
    const last = calls[calls.length - 1];
    expect(last?.args).toEqual(['-C', '/proj', '--permission-mode', 'ask_always', '-p', expect.stringContaining('分析一下')]);
  });

  it('并发第二个 run 返回 BUSY', async () => {
    const busyChild = new FakeChild();
    const exe = 'C:/tools/doubao.exe';
    const { runner } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [busyChild] });
    const first = runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: 'a',
      signal: new AbortController().signal,
      cliPath: exe,
    });
    const second = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: 'b',
      signal: new AbortController().signal,
      cliPath: exe,
    });
    expect(second.errorCode).toBe('AGENT_DOUBAO_CLI_BUSY');
    busyChild.exit(0);
    await first;
  });

  it('退出码 1 + 未登录文本 → LOGIN_REQUIRED', async () => {
    const help = new FakeChild();
    help.exit(0);
    const run = new FakeChild();
    run.stderr.emit('data', '请先登录 doubao login');
    run.exit(1);
    const exe = 'C:/tools/doubao.exe';
    const { runner } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, run] });
    const result = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: 'x',
      signal: new AbortController().signal,
      cliPath: exe,
    });
    expect(result.status).toBe('failed');
    expect(result.errorCode).toBe('AGENT_DOUBAO_CLI_LOGIN_REQUIRED');
  });

  it('spawn ENOENT → NOT_FOUND', async () => {
    const help = new FakeChild();
    help.exit(0);
    const run = new FakeChild();
    run.fail({ code: 'ENOENT' } as NodeJS.ErrnoException);
    const exe = 'C:/tools/doubao.exe';
    const { runner } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, run] });
    const result = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: 'x',
      signal: new AbortController().signal,
      cliPath: exe,
    });
    expect(result.errorCode).toBe('AGENT_DOUBAO_CLI_NOT_FOUND');
  });

  it('AbortSignal 取消 → cancelled', async () => {
    const help = new FakeChild();
    help.exit(0);
    const run = new FakeChild();
    const exe = 'C:/tools/doubao.exe';
    const { runner } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, run] });
    const controller = new AbortController();
    const pending = runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: 'x',
      signal: controller.signal,
      cliPath: exe,
    });
    controller.abort();
    const result = await pending;
    expect(result.status).toBe('cancelled');
  });

  it('超时 → TIMEOUT', async () => {
    const help = new FakeChild();
    help.exit(0);
    const run = new FakeChild();
    const exe = 'C:/tools/doubao.exe';
    const { runner } = makeRunner({
      fs: makeFs({ [exe]: 'file' }),
      children: [help, run],
      timeoutMs: 20,
    });
    const result = await runner.run({
      mode: 'modify',
      dir: '/proj',
      projectId: 'prj',
      prompt: 'x',
      signal: new AbortController().signal,
      cliPath: exe,
    });
    expect(result.status).toBe('timeout');
    expect(result.errorCode).toBe('AGENT_DOUBAO_CLI_TIMEOUT');
  });

  it('stdout 逐块经 onOutput 回调转发', async () => {
    const help = new FakeChild();
    help.exit(0);
    const run = new FakeChild();
    const exe = 'C:/tools/doubao.exe';
  const chunks: string[] = [];
    const { runner } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, run] });
    const pending = runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: 'x',
      signal: new AbortController().signal,
      cliPath: exe,
      onOutput: (text) => chunks.push(text),
    });
    run.stdout.emit('data', '第一块');
    run.stdout.emit('data', '第二块');
    run.exit(0);
    await pending;
    expect(chunks).toEqual(['第一块', '第二块']);
  });
});

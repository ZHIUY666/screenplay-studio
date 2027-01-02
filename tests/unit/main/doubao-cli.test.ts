import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildDoubaoArgs,
  classifyExit,
  classifySpawnError,
  createDoubaoOutputParser,
  createDoubaoCliRunner,
  detectDoubaoCliCapabilities,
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

  it('classic 只读用 ask_risky（非交互可自动放行读取），修改用 always_allow（仅确认后），支持时附带 stream-json', () => {
    const readonlyArgs = buildDoubaoArgs({
      kind: 'classic',
      mode: 'readonly',
      dir: '/proj',
      prompt: 'p',
      supportsStreamJson: true,
    });
    expect(readonlyArgs).toEqual([
      '-C',
      '/proj',
      '--permission-mode',
      'ask_risky',
      '--output-format',
      'stream-json',
      '-p',
      'p',
    ]);
    const modifyArgs = buildDoubaoArgs({ kind: 'classic', mode: 'modify', dir: '/proj', prompt: 'p' });
    expect(modifyArgs).toEqual(['-C', '/proj', '--permission-mode', 'always_allow', '-p', 'p']);
  });

  it('help 声明 --output-format 与 stream-json 时启用 stream-json 能力；desktop 不启用', () => {
    expect(detectDoubaoCliCapabilities('-p <提示词> --output-format text|json|stream-json')).toEqual({
      kind: 'classic',
      supportsStreamJson: true,
    });
    expect(detectDoubaoCliCapabilities('-C <目录> -p <提示词>')).toEqual({
      kind: 'classic',
      supportsStreamJson: false,
    });
    expect(
      detectDoubaoCliCapabilities('--platform doubao sessions create --output-format stream-json'),
    ).toEqual({ kind: 'desktop-sessions', supportsStreamJson: false });
  });

  it('NDJSON 解析：跨块增量回调只输出正文，最终取 result.content，不把协议 JSON 当正文', () => {
    const chunks: string[] = [];
    const parser = createDoubaoOutputParser((text) => chunks.push(text));
    parser.feed('{"type":"system","subtype":"init","session_id":"s1"}\n{"type":"stream_event","session_');
    parser.feed(
      'id":"s1","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"分析"}}}\n',
    );
    parser.feed(
      '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"完成"}}}\n{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"分析完成"}]}}\n{"type":"result","subtype":"success","is_error":false,"ok":true,"result":{"type":"text","content":"分析完成：结论"}',
    );
    parser.feed('}\n');
    const summary = parser.finish();
    expect(chunks).toEqual(['分析', '完成']);
    expect(summary.text).toBe('分析完成：结论');
    expect(summary.streamedText).toBe('分析完成');
    expect(summary.sawStructuredEvents).toBe(true);
    expect(summary.isError).toBe(false);
  });

  it('NDJSON 解析：result 错误与 permission_denials 提取为可见错误详情', () => {
    const parser = createDoubaoOutputParser();
    parser.feed(
      '{"type":"result","subtype":"error_during_execution","is_error":true,"ok":false,"code":"interaction_required","errors":["User input is required..."],"denials":["write"]}\n',
    );
    const summary = parser.finish();
    expect(summary.isError).toBe(true);
    expect(summary.errorCode).toBe('interaction_required');
    expect(summary.errors.join('\n')).toContain('User input is required');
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
  on(event: 'exit' | 'close' | 'error', cb: (...args: unknown[]) => void): this {
    this.emitter.on(event, cb);
    return this;
  }
  kill(): boolean {
    this.killed = true;
    setImmediate(() => {
      this.emitter.emit('exit', null, 'SIGKILL');
      this.emitter.emit('close', null, 'SIGKILL');
    });
    return true;
  }
  exit(code: number): void {
    setImmediate(() => {
      this.emitter.emit('exit', code, null);
      this.emitter.emit('close', code, null);
    });
  }
  /** 模拟真实子进程：`exit` 先触发，尾部 stdout 数据随后到达，最后才是 `close`。 */
  exitWithLateOutput(code: number, lateOutput: () => void): void {
    setImmediate(() => {
      this.emitter.emit('exit', code, null);
      setImmediate(() => {
        lateOutput();
        this.emitter.emit('close', code, null);
      });
    });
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

  it('classic 完整链路：help + auth status（不带 --json）探测就绪，stream-json 成功输出且参数精确', async () => {
    const help = new FakeChild();
    help.stdout.emit(
      'data',
      '-C, --directory  -p, --prompt  --permission-mode ask_always|ask_risky|always_allow  --output-format text|json|stream-json',
    );
    help.exit(0);
    const auth = new FakeChild();
    auth.stdout.emit('data', '已登录\n');
    auth.exit(0);
    const run = new FakeChild();
    run.stdout.emit('data', '{"type":"system","subtype":"init","session_id":"s1"}\n');
    run.stdout.emit(
      'data',
      '{"type":"stream_event","session_id":"s1","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"分析结论："}}}\n',
    );
    run.stdout.emit(
      'data',
      '{"type":"stream_event","session_id":"s1","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"分镜齐全。"}}}\n',
    );
    run.stdout.emit(
      'data',
      '{"type":"assistant","session_id":"s1","message":{"role":"assistant","content":[{"type":"text","text":"分析结论：分镜齐全。"}]}}\n',
    );
    run.stdout.emit(
      'data',
      '{"type":"result","subtype":"success","is_error":false,"ok":true,"result":{"type":"text","content":"分析结论：分镜齐全。"}}\n',
    );
    run.exit(0);

    const exe = 'C:/tools/doubao.exe';
    const { runner, calls } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, auth, run] });

    const probe = await runner.probe(exe);
    expect(probe.state).toBe('ready');
    expect(probe.cliKind).toBe('classic');
    expect(calls[0]?.args).toEqual(['--help']);
    expect(calls[1]?.args).toEqual(['auth', 'status']);

    const chunks: string[] = [];
    const result = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: '分析一下',
      signal: new AbortController().signal,
      cliPath: exe,
      onOutput: (text) => chunks.push(text),
    });
    expect(result.status).toBe('completed');
    expect(result.output).toBe('分析结论：分镜齐全。');
    expect(chunks).toEqual(['分析结论：', '分镜齐全。']);
    const last = calls[calls.length - 1];
    expect(last?.args).toEqual([
      '-C',
      '/proj',
      '--permission-mode',
      'ask_risky',
      '--output-format',
      'stream-json',
      '-p',
      expect.stringContaining('分析一下'),
    ]);
  });

  it('异步到达的 stdout（spawn 返回后才 emit，且尾部数据晚于 exit、早于 close）仍被完整捕获并解析', async () => {
    // 回归：attachOutput 若返回字符串值快照，真实子进程异步 data 会丢失，导致 help 探测失配、
    // 最终输出为空并误报「未返回任何分析内容」；waitExit 若只等 exit 会丢掉最终 result 行。
    const help = new FakeChild();
    setImmediate(() => {
      help.stdout.emit('data', '-p <提示词> --output-format text|json|stream-json');
      help.exit(0);
    });
    const auth = new FakeChild();
    setImmediate(() => {
      auth.stderr.emit('data', '已登录\n');
      auth.exit(0);
    });
    const run = new FakeChild();
    setImmediate(() => {
      run.stdout.emit('data', '{"type":"system","subtype":"init","session_id":"s1"}\n');
    });
    run.exitWithLateOutput(0, () => {
      run.stdout.emit(
        'data',
        '{"type":"stream_event","session_id":"s1","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"异步分析结论"}}}\n',
      );
      run.stdout.emit(
        'data',
        '{"type":"result","subtype":"success","is_error":false,"ok":true,"result":{"type":"text","content":"异步分析结论"}}\n',
      );
    });

    const exe = 'C:/tools/doubao.exe';
    const { runner, calls } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, auth, run] });
    const probe = await runner.probe(exe);
    expect(probe.state).toBe('ready');

    const chunks: string[] = [];
    const result = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: '分析一下',
      signal: new AbortController().signal,
      cliPath: exe,
      onOutput: (text) => chunks.push(text),
    });
    expect(result.status).toBe('completed');
    expect(result.output).toBe('异步分析结论');
    expect(chunks).toEqual(['异步分析结论']);
    const runCall = calls[calls.length - 1];
    expect(runCall?.args).toContain('--output-format');
    expect(runCall?.args).toContain('stream-json');
  });

  it('异步到达的 stderr（未登录）在进程 close 后仍参与错误分类与可见详情', async () => {
    const help = new FakeChild();
    setImmediate(() => {
      help.stdout.emit('data', '--output-format text|json|stream-json');
      help.exit(0);
    });
    const auth = new FakeChild();
    setImmediate(() => {
      auth.stderr.emit('data', '已登录\n');
      auth.exit(0);
    });
    const run = new FakeChild();
    run.exitWithLateOutput(4, () => {
      run.stderr.emit('data', 'login_required: 需要登录，请在终端运行 doubao login 后重新启动 CLI。\n');
    });

    const exe = 'C:/tools/doubao.exe';
    const { runner } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, auth, run] });
    await runner.probe(exe);
    const result = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: '分析一下',
      signal: new AbortController().signal,
      cliPath: exe,
    });
    expect(result.status).toBe('failed');
    expect(result.errorCode).toBe('AGENT_DOUBAO_CLI_LOGIN_REQUIRED');
    expect(result.output).toContain('login_required');
  });

  it('未登录时 probe 返回 login_required（auth status stderr login_required + exit 4）', async () => {
    const help = new FakeChild();
    help.stdout.emit('data', '-p <提示词> --output-format stream-json');
    help.exit(0);
    const auth = new FakeChild();
    auth.stderr.emit('data', 'login_required: 当前未登录，请运行 `doubao login` 登录\n');
    auth.exit(4);
    const exe = 'C:/tools/doubao.exe';
    const { runner, calls } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, auth] });
    const probe = await runner.probe(exe);
    expect(probe.state).toBe('login_required');
    expect(probe.message).toContain('doubao login');
    expect(calls[1]?.args).toEqual(['auth', 'status']);
  });

  it('stream-json 错误 result（login_required）→ 失败且 output 带可见错误详情', async () => {
    const help = new FakeChild();
    help.stdout.emit('data', '-p <提示词> --output-format stream-json');
    help.exit(0);
    const run = new FakeChild();
    run.stdout.emit(
      'data',
      '{"type":"result","subtype":"error_during_execution","is_error":true,"ok":false,"code":"login_required","errors":["login_required: 当前未登录，请运行 doubao login 登录"]}\n',
    );
    run.stderr.emit('data', 'login_required: 当前未登录，请运行 `doubao login` 登录\n');
    run.exit(4);
    const exe = 'C:/tools/doubao.exe';
    const { runner } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, run] });
    const result = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: '分析',
      signal: new AbortController().signal,
      cliPath: exe,
    });
    expect(result.status).toBe('failed');
    expect(result.errorCode).toBe('AGENT_DOUBAO_CLI_LOGIN_REQUIRED');
    expect(result.output).toContain('login_required');
    expect(result.errorMessage).toContain('doubao login');
  });

  it('stream-json 成功但无正文 → 失败并提示未返回分析内容', async () => {
    const help = new FakeChild();
    help.stdout.emit('data', '-p <提示词> --output-format stream-json');
    help.exit(0);
    const run = new FakeChild();
    run.stdout.emit(
      'data',
      '{"type":"result","subtype":"success","is_error":false,"ok":true,"result":{"type":"text","content":""}}\n',
    );
    run.exit(0);
    const exe = 'C:/tools/doubao.exe';
    const { runner } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, run] });
    const result = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: '分析',
      signal: new AbortController().signal,
      cliPath: exe,
    });
    expect(result.status).toBe('failed');
    expect(result.errorCode).toBe('AGENT_DOUBAO_CLI_FAILED');
    expect(result.errorMessage).toContain('未返回任何分析内容');
  });

  it('stream-json 非交互审批被自动拒绝（interaction_required）→ DENIED 且带可操作提示', async () => {
    const help = new FakeChild();
    help.stdout.emit('data', '-p <提示词> --output-format stream-json');
    help.exit(0);
    const run = new FakeChild();
    run.stdout.emit(
      'data',
      '{"type":"result","subtype":"error_during_execution","is_error":true,"ok":false,"code":"interaction_required","errors":["User input is required."]}\n',
    );
    run.stderr.emit('data', '· Automatically rejected: file edit execution approval (approvals are unavailable in non-interactive mode)\n');
    run.exit(0);
    const exe = 'C:/tools/doubao.exe';
    const { runner } = makeRunner({ fs: makeFs({ [exe]: 'file' }), children: [help, run] });
    const result = await runner.run({
      mode: 'readonly',
      dir: '/proj',
      projectId: 'prj',
      prompt: '分析',
      signal: new AbortController().signal,
      cliPath: exe,
    });
    expect(result.status).toBe('failed');
    expect(result.errorCode).toBe('AGENT_DOUBAO_CLI_DENIED');
    expect(result.output).toContain('Automatically rejected');
  });

  it('text 输出失败时把 stderr（未登录）写入 output，避免空白失败气泡', async () => {
    const help = new FakeChild();
    help.exit(0);
    const run = new FakeChild();
    run.stderr.emit('data', 'login_required: 需要登录，请在终端运行 doubao login 后重新启动 CLI。\n');
    run.exit(4);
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
    expect(result.output).toContain('login_required');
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

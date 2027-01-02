import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AgentDoubaoProbeResult, AgentDoubaoProbeState } from '@shared/agent';
import type { ErrorCode } from '@shared/errors';
import type { Logger } from '@application/ports/logger';

/**
 * 受控本地豆包 CLI 执行层。
 *
 * 安全边界：
 * - 所有命令一律经参数数组 spawn（`shell: false`），不拼接 shell 字符串；
 * - 子进程环境变量走最小白名单，不携带 API Key / 项目密钥；
 * - 单飞互斥：同一实例同时只跑一个子进程；
 * - 工作目录固定为当前项目目录；参数中不出现项目密钥；
 * - 日志只记录引擎 / 模式 / cliKind / 退出码 / 耗时，不含路径、正文与提示词。
 *
 * 真实 CLI 契约（2.43.1 `@bytedance/doubao-cli`，classic）：
 * - `-C <dir>` 工作目录；`-p <prompt>` 非交互执行；
 * - `--permission-mode ask_always | ask_risky | always_allow`（本宿主绝不使用 `always_allow`）。
 * 另一个 0.x 同名包（macOS 桌面版后端）走 `--platform doubao sessions create ...` 契约，
 * 仅在 `--help` 同时包含 `--platform` 与 `sessions` 时才按 desktop-sessions 适配。
 */

export type DoubaoCliKind = 'classic' | 'desktop-sessions';
export type DoubaoRunMode = 'readonly' | 'modify';

export type DoubaoRunStatus = 'completed' | 'failed' | 'cancelled' | 'timeout';

export interface DoubaoRunResult {
  readonly status: DoubaoRunStatus;
  readonly output: string;
  readonly errorCode?: ErrorCode;
  readonly errorMessage?: string;
  readonly cliKind?: DoubaoCliKind | null;
  readonly exitCode?: number;
}

export interface DoubaoRunInput {
  readonly mode: DoubaoRunMode;
  readonly dir: string;
  readonly projectId: string;
  readonly prompt: string;
  /** 配置中的 CLI 路径；空串表示自动探测。 */
  readonly cliPath: string;
  readonly signal: AbortSignal;
  readonly onOutput?: (text: string) => void;
}

export interface DoubaoRunner {
  readonly probe: (configPath: string) => Promise<AgentDoubaoProbeResult>;
  readonly run: (input: DoubaoRunInput) => Promise<DoubaoRunResult>;
}

/* -------------------------------------------------------------------------- */
/* 纯函数：提示词包装、参数构造、能力探测、错误分类                                */
/* -------------------------------------------------------------------------- */

const READONLY_PREFIX =
  '你正在以只读咨询模式协助处理当前项目。不要创建、修改或删除任何文件，也不要执行会修改项目或系统的命令，只分析并给出建议。';
const MODIFY_PREFIX =
  '你被允许修改当前工作目录内的项目文件，请只修改当前项目目录内的必要文件，不要访问项目目录之外的文件，修改前先阅读现有内容并保持项目原有格式。';

/** 在用户原文前附加模式说明；不向参数中写入任何密钥。 */
export function wrapDoubaoPrompt(mode: DoubaoRunMode, userMessage: string): string {
  const prefix = mode === 'readonly' ? READONLY_PREFIX : MODIFY_PREFIX;
  return `${prefix}\n\n${userMessage}`;
}

export interface DoubaoArgsInput {
  readonly kind: DoubaoCliKind;
  readonly mode: DoubaoRunMode;
  readonly dir: string;
  readonly prompt: string;
}

/** 按探测出的 CLI 契约构造参数数组；绝不生成 `always_allow`。 */
export function buildDoubaoArgs({ kind, mode, dir, prompt }: DoubaoArgsInput): readonly string[] {
  if (kind === 'desktop-sessions') {
    return [
      '--platform',
      'doubao',
      'sessions',
      'create',
      prompt,
      '--runtime',
      'local',
      '--workspace',
      dir,
      '--permission',
      'AskOnRisk',
      '--wait',
      '--json',
    ];
  }
  const permissionMode = mode === 'readonly' ? 'ask_always' : 'ask_risky';
  return ['-C', dir, '--permission-mode', permissionMode, '-p', prompt];
}

/** 由 `--help` 文本判定 CLI 契约；无明确桌面版特征时回退官方 classic。 */
export function detectCliKind(helpText: string): DoubaoCliKind {
  if (helpText.includes('--platform') && helpText.includes('sessions')) {
    return 'desktop-sessions';
  }
  return 'classic';
}

const LOGIN_PATTERN = /login_required|未登录|not logged in|请先登录|401/i;
const DENIED_PATTERN = /permission[ _]denied|需要授权|拒绝权限|denied to/i;

export interface DoubaoClassification {
  readonly errorCode: ErrorCode;
  readonly message: string;
}

export const USER_FACING_LOGIN_HINT = '豆包 CLI 尚未登录，请在终端运行 doubao login 完成登录后重试。';

/** spawn 阶段错误分类：ENOENT → NOT_FOUND；EACCES/EPERM 等 → UNAVAILABLE。 */
export function classifySpawnError(err: NodeJS.ErrnoException): DoubaoClassification {
  if (err.code === 'ENOENT') {
    return {
      errorCode: 'AGENT_DOUBAO_CLI_NOT_FOUND',
      message: '未找到豆包 CLI 可执行文件，请检查设置中的路径或重新安装 CLI。',
    };
  }
  return {
    errorCode: 'AGENT_DOUBAO_CLI_UNAVAILABLE',
    message: '豆包 CLI 无法启动（权限不足或二进制不可用），请检查安装后重试。',
  };
}

/** 按退出码与输出文本分类错误；不回传项目路径。 */
export function classifyExit(input: {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}): DoubaoClassification {
  const combined = `${input.stdout}\n${input.stderr}`;
  if (LOGIN_PATTERN.test(combined)) {
    return { errorCode: 'AGENT_DOUBAO_CLI_LOGIN_REQUIRED', message: USER_FACING_LOGIN_HINT };
  }
  if (DENIED_PATTERN.test(combined)) {
    return {
      errorCode: 'AGENT_DOUBAO_CLI_DENIED',
      message: '豆包 CLI 未获得所需权限，请在授权提示中确认，或检查所选的运行模式。',
    };
  }
  return {
    errorCode: 'AGENT_DOUBAO_CLI_FAILED',
    message: '豆包 CLI 执行失败，请查看输出中的错误信息后重试。',
  };
}

/** 尝试从 0.x sessions 的 JSON 单块输出中提取可读文本；取不到则原样返回。 */
export function extractJsonText(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return stdout;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch {
    return stdout;
  }
  return extractTextField(parsed) ?? stdout;
}

function extractTextField(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  for (const key of ['response', 'text', 'result', 'content', 'message', 'output']) {
    const direct = extractTextField(record[key]);
    if (direct !== null) return direct;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* 可注入文件系统 / 进程形状                                                    */
/* -------------------------------------------------------------------------- */

export interface DoubaoFs {
  readonly existsSync: (p: string) => boolean;
  readonly statSync: (p: string) => {
    readonly isFile: () => boolean;
    readonly isSymbolicLink: () => boolean;
  };
}

export interface DoubaoChildStream {
  readonly on: (event: 'data', cb: (chunk: Buffer | string) => void) => void;
}

export interface DoubaoChildLike {
  readonly pid?: number;
  readonly stdout: DoubaoChildStream | null;
  readonly stderr: DoubaoChildStream | null;
  readonly stdin: null;
  readonly kill: (signal?: NodeJS.Signals) => boolean;
  readonly on: (event: 'exit' | 'error', cb: (...args: unknown[]) => void) => void;
}

export type SpawnImpl = (
  cmd: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly shell: boolean;
    readonly windowsHide: boolean;
    readonly stdio: ['ignore', 'pipe', 'pipe'];
    readonly env: Record<string, string>;
  },
) => DoubaoChildLike;

interface ResolvedCli {
  readonly executable: string;
  /** 经 Node 入口启动时的前置参数（如 run.cjs）；原生二进制为空数组。 */
  readonly leadingArgs: readonly string[];
  readonly source: 'config' | 'env' | 'auto';
}

type ResolveOutcome =
  | { readonly ok: true; readonly cli: ResolvedCli }
  | { readonly ok: false; readonly errorCode: ErrorCode; readonly message: string };

interface ResolverInput {
  readonly configuredPath: string;
  readonly env: Record<string, string | undefined>;
  readonly fs: DoubaoFs;
  readonly nodeExecPath: string;
  readonly platform: NodeJS.Platform;
}

const DOUBAO_CLI_SCRIPT = 'node_modules/@bytedance/doubao-cli/scripts/run.cjs';

function autoCandidates(env: Record<string, string | undefined>, platform: NodeJS.Platform): string[] {
  const names =
    platform === 'win32' ? ['doubao.exe', 'doubao.cmd', 'doubao.bat', 'doubao'] : ['doubao'];
  const dirs: string[] = [];
  const pathVar = env.PATH;
  if (typeof pathVar === 'string' && pathVar !== '') {
    dirs.push(...pathVar.split(platform === 'win32' ? ';' : ':'));
  }
  if (platform === 'win32') {
    const appData = env.APPDATA;
    const localAppData = env.LOCALAPPDATA;
    const userProfile = env.USERPROFILE;
    if (typeof appData === 'string') dirs.push(join(appData, 'npm'));
    if (typeof localAppData === 'string') {
      dirs.push(join(localAppData, 'npm'));
      dirs.push(join(localAppData, 'Programs', 'doubao-cli'));
    }
    if (typeof userProfile === 'string') dirs.push(join(userProfile, '.doubao', 'bin'));
  } else {
    const home = env.HOME ?? '';
    dirs.push('/usr/local/bin', '/opt/homebrew/bin', `${home}/.local/bin`, `${home}/.doubao/bin`);
  }
  const candidates: string[] = [];
  for (const dir of dirs) {
    if (dir === '') continue;
    for (const name of names) candidates.push(resolve(dir, name));
  }
  return candidates;
}

function resolveCandidate(
  candidate: string,
  source: ResolvedCli['source'],
  input: ResolverInput,
): ResolveOutcome {
  const { fs, nodeExecPath, platform } = input;
  let stat: { readonly isFile: () => boolean; readonly isSymbolicLink: () => boolean };
  try {
    stat = fs.statSync(candidate);
  } catch {
    return {
      ok: false,
      errorCode: 'AGENT_DOUBAO_CLI_NOT_FOUND',
      message: '未找到豆包 CLI，可在助手设置中填写本机 doubao CLI 路径。',
    };
  }
  if (stat.isSymbolicLink()) {
    return {
      ok: false,
      errorCode: 'AGENT_DOUBAO_CLI_NOT_FOUND',
      message: '指定路径是符号链接，已拒绝执行；请填写原生 doubao 二进制或 .exe 路径。',
    };
  }
  const lower = candidate.toLowerCase();
  if (platform === 'win32' && (lower.endsWith('.cmd') || lower.endsWith('.bat'))) {
    const runCjs = resolve(join(candidate, '..'), DOUBAO_CLI_SCRIPT);
    if (fs.existsSync(runCjs)) {
      return { ok: true, cli: { executable: nodeExecPath, leadingArgs: [runCjs], source } };
    }
    return {
      ok: false,
      errorCode: 'AGENT_DOUBAO_CLI_UNAVAILABLE',
      message: '无法安全启动 .cmd 垫片：请在设置中填写原生 doubao 可执行文件（.exe）或 Node 入口脚本路径。',
    };
  }
  return { ok: true, cli: { executable: candidate, leadingArgs: [], source } };
}

/** 解析 CLI 可执行文件：配置路径 → 环境变量 → PATH / 常见位置自动探测。 */
export function resolveDoubaoCli(input: ResolverInput): ResolveOutcome {
  const configured = input.configuredPath.trim();
  if (configured !== '') {
    if (!input.fs.existsSync(configured)) {
      return {
        ok: false,
        errorCode: 'AGENT_DOUBAO_CLI_NOT_FOUND',
        message: '设置中填写的豆包 CLI 路径不存在，请修正路径或留空使用自动探测。',
      };
    }
    return resolveCandidate(configured, 'config', input);
  }
  const envPath = input.env.SCREENPLAY_DOUBAO_CLI_PATH ?? input.env.DOUBAO_CLI_PATH;
  if (typeof envPath === 'string' && envPath.trim() !== '') {
    if (!input.fs.existsSync(envPath)) {
      return {
        ok: false,
        errorCode: 'AGENT_DOUBAO_CLI_NOT_FOUND',
        message: '环境变量指定的豆包 CLI 路径不存在，请检查 SCREENPLAY_DOUBAO_CLI_PATH。',
      };
    }
    return resolveCandidate(envPath, 'env', input);
  }
  for (const candidate of autoCandidates(input.env, input.platform)) {
    if (!input.fs.existsSync(candidate)) continue;
    const outcome = resolveCandidate(candidate, 'auto', input);
    if (outcome.ok) return outcome;
  }
  return {
    ok: false,
    errorCode: 'AGENT_DOUBAO_CLI_NOT_FOUND',
    message:
      '未在 PATH 或常见目录中检测到 doubao。请先安装 @bytedance/doubao-cli（npm install -g @bytedance/doubao-cli），或在助手设置中填写本机路径。',
  };
}

/* -------------------------------------------------------------------------- */
/* 运行工厂                                                                     */
/* -------------------------------------------------------------------------- */

const DEFAULT_TIMEOUT_MS = 300_000;
const DEFAULT_PROBE_TIMEOUT_MS = 5_000;
const STDOUT_LIMIT_BYTES = 200 * 1024;
const ENV_WHITELIST = [
  'PATH',
  'SystemRoot',
  'WINDIR',
  'COMSPEC',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'USERNAME',
  'APPDATA',
  'LOCALAPPDATA',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'TERM',
  'LANG',
  'LC_ALL',
] as const;

export interface DoubaoCliRunnerOptions {
  readonly spawnImpl?: SpawnImpl;
  readonly fs?: DoubaoFs;
  readonly env?: Record<string, string | undefined>;
  readonly timeoutMs?: number;
  readonly probeTimeoutMs?: number;
  readonly logger?: Logger;
  readonly now?: () => number;
  readonly nodeExecPath?: string;
  readonly platform?: NodeJS.Platform;
}

interface ProbeState {
  readonly cliKind: DoubaoCliKind;
  readonly checkedAt: number;
}

interface ChildExit {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly spawnError: NodeJS.ErrnoException | null;
}

function buildChildEnv(env: Record<string, string | undefined>): Record<string, string> {
  const childEnv: Record<string, string> = {};
  for (const key of ENV_WHITELIST) {
    const value = env[key];
    if (value !== undefined) childEnv[key] = value;
  }
  if (process.versions.electron !== undefined) {
    childEnv.ELECTRON_RUN_AS_NODE = '1';
  }
  return childEnv;
}

/** 创建可注入依赖的豆包 CLI runner；测试可注入 fake spawn / fs / 时钟。 */
export function createDoubaoCliRunner(options: DoubaoCliRunnerOptions = {}): DoubaoRunner {
  const fs: DoubaoFs = options.fs ?? { existsSync, statSync };
  const env = options.env ?? process.env;
  const nodeExecPath = options.nodeExecPath ?? process.execPath;
  const platform = options.platform ?? process.platform;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const probeTimeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());
  const logger = options.logger;
  const spawnImpl: SpawnImpl =
    options.spawnImpl ??
    ((cmd, args, childOptions) => spawn(cmd, args as string[], childOptions) as unknown as DoubaoChildLike);

  const helpCache = new Map<string, ProbeState>();
  let activeChild: DoubaoChildLike | null = null;
  let runInFlight = false;

  function resolve(configuredPath: string): ResolveOutcome {
    return resolveDoubaoCli({ configuredPath, env, fs, nodeExecPath, platform });
  }

  function attachOutput(
    child: DoubaoChildLike,
    onOutput?: (text: string) => void,
  ): { stdout: string; stderr: string } {
    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    if (child.stdout !== null) {
      child.stdout.on('data', (chunk: Buffer | string) => {
        const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        stdoutBytes += Buffer.byteLength(text, 'utf8');
        if (stdoutBytes <= STDOUT_LIMIT_BYTES) {
          stdout += text;
          onOutput?.(text);
        }
      });
    }
    if (child.stderr !== null) {
      child.stderr.on('data', (chunk: Buffer | string) => {
        const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        stderrBytes += Buffer.byteLength(text, 'utf8');
        if (stderrBytes <= STDOUT_LIMIT_BYTES) stderr += text;
      });
    }
    return { stdout, stderr };
  }

  function waitExit(child: DoubaoChildLike): Promise<ChildExit> {
    return new Promise((resolveWait) => {
      let settled = false;
      let spawnError: NodeJS.ErrnoException | null = null;
      const finish = (exit: Partial<ChildExit>): void => {
        if (settled) return;
        settled = true;
        resolveWait({ code: null, signal: null, spawnError, ...exit });
      };
      child.on('exit', (code, signal) =>
        finish({ code: typeof code === 'number' ? code : null, signal: (signal as NodeJS.Signals | null) ?? null }),
      );
      child.on('error', (err: unknown) => {
        spawnError = err as NodeJS.ErrnoException;
        finish({ spawnError });
      });
    });
  }

  function killTree(child: DoubaoChildLike): void {
    if (child.pid !== undefined && platform === 'win32') {
      try {
        spawnImpl('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
          cwd: process.cwd(),
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: buildChildEnv(env),
        });
        return;
      } catch {
        // 落到 child.kill 兜底。
      }
    }
  try {
      child.kill('SIGKILL');
    } catch {
      // 进程可能已退出。
    }
  }

  async function runOnce(
    cli: ResolvedCli,
    args: readonly string[],
    cwd: string,
    timeout: number,
    signal: AbortSignal,
    onOutput?: (text: string) => void,
  ): Promise<{ stdout: string; stderr: string; exit: ChildExit; aborted: boolean }> {
    const child = spawnImpl(cli.executable, [...cli.leadingArgs, ...args], {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildChildEnv(env),
    });
    activeChild = child;
    const collected = attachOutput(child, onOutput);

    let aborted = false;
    const abortHandler = (): void => {
      aborted = true;
      killTree(child);
    };
    if (signal.aborted) {
      aborted = true;
      killTree(child);
    } else {
      signal.addEventListener('abort', abortHandler, { once: true });
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    const exitPromise = waitExit(child).then((exit) => {
      if (timer !== null) clearTimeout(timer);
      signal.removeEventListener('abort', abortHandler);
      if (activeChild === child) activeChild = null;
      return exit;
    });

    if (timeout > 0) {
      timer = setTimeout(() => {
        aborted = true;
        killTree(child);
      }, timeout);
      timer.unref();
    }

    const exit = await exitPromise;
    return { stdout: collected.stdout, stderr: collected.stderr, exit, aborted };
  }

  async function ensureKind(cli: ResolvedCli, traceId: string): Promise<DoubaoCliKind | null> {
    const cacheKey = `${cli.executable}\u0000${cli.leadingArgs.join('\u0000')}`;
    const cached = helpCache.get(cacheKey);
    if (cached !== undefined) return cached.cliKind;
    const probe = await runOnce(cli, ['--help'], process.cwd(), probeTimeoutMs, new AbortController().signal);
    if (probe.exit.code !== 0) return null;
    const kind = detectCliKind(probe.stdout);
    helpCache.set(cacheKey, { cliKind: kind, checkedAt: now() });
    logger?.log({ level: 'info', event: 'agent.doubao_probe', traceId, model: kind });
    return kind;
  }

  async function probe(configuredPath: string): Promise<AgentDoubaoProbeResult> {
    if (runInFlight) {
      return { state: 'error', message: '豆包 CLI 正在执行任务，请等待当前任务结束后再重新检测。' };
    }
    const outcome = resolve(configuredPath);
    if (!outcome.ok) {
      const state: AgentDoubaoProbeState =
        outcome.errorCode === 'AGENT_DOUBAO_CLI_NOT_FOUND' ? 'not_found' : 'error';
      return { state, message: outcome.message };
    }
    const cli = outcome.cli;
    let kind: DoubaoCliKind | null;
    try {
      kind = await ensureKind(cli, 'probe');
    } catch {
      kind = null;
    }
    if (kind === null) {
      return { state: 'error', message: '豆包 CLI 无法响应，请检查二进制是否完整后重试。', cliKind: null };
    }
    const auth = await runOnce(
      cli,
      ['auth', 'status', '--json'],
      process.cwd(),
      probeTimeoutMs,
      new AbortController().signal,
    );
    const combined = `${auth.stdout}\n${auth.stderr}`;
    if (auth.exit.code === 0) {
      return { state: 'ready', message: '豆包 CLI 可用。', cliKind: kind };
    }
    if (LOGIN_PATTERN.test(combined)) {
      return { state: 'login_required', message: USER_FACING_LOGIN_HINT, cliKind: kind };
    }
    return {
      state: 'error',
      message: '豆包 CLI 状态校验失败，请运行 doctor 或重新安装后重试。',
      cliKind: kind,
    };
  }

  async function run(input: DoubaoRunInput): Promise<DoubaoRunResult> {
    if (activeChild !== null || runInFlight) {
      return {
        status: 'failed',
        output: '',
        errorCode: 'AGENT_DOUBAO_CLI_BUSY',
        errorMessage: '豆包 CLI 正在执行其它任务，请等待当前任务结束后再试。',
      };
    }
    runInFlight = true;
    try {
      const resolved = resolve(input.cliPath);
      if (!resolved.ok) {
        return { status: 'failed', output: '', errorCode: resolved.errorCode, errorMessage: resolved.message };
      }
      const cli = resolved.cli;
      if (input.signal.aborted) {
        return { status: 'cancelled', output: '', cliKind: null };
      }
      const kind = await ensureKind(cli, 'run');
      if (kind === null) {
        return {
          status: 'failed',
          output: '',
          errorCode: 'AGENT_DOUBAO_CLI_UNAVAILABLE',
          errorMessage: '豆包 CLI 无法识别，请重新安装或在设置中检查路径。',
        };
      }
      if (input.signal.aborted) {
        return { status: 'cancelled', output: '', cliKind: kind };
      }
      const prompt = wrapDoubaoPrompt(input.mode, input.prompt);
      const args = buildDoubaoArgs({ kind, mode: input.mode, dir: input.dir, prompt });

      const startedAt = now();
      let result: DoubaoRunResult;
      try {
        const childResult = await runOnce(cli, args, input.dir, timeoutMs, input.signal, input.onOutput);
        if (input.signal.aborted) {
          result = { status: 'cancelled', output: childResult.stdout, cliKind: kind };
        } else if (childResult.aborted && childResult.exit.code === null) {
          result = {
            status: 'timeout',
            output: childResult.stdout,
            errorCode: 'AGENT_DOUBAO_CLI_TIMEOUT',
            errorMessage: '豆包 CLI 执行超时，已终止本次任务。',
            cliKind: kind,
          };
        } else if (childResult.exit.spawnError !== null) {
          const classification = classifySpawnError(childResult.exit.spawnError);
          result = {
            status: 'failed',
            output: childResult.stdout,
            errorCode: classification.errorCode,
            errorMessage: classification.message,
            cliKind: kind,
          };
        } else if (childResult.exit.code === 0) {
          result = { status: 'completed', output: extractJsonText(childResult.stdout), cliKind: kind, exitCode: 0 };
        } else {
          const classification = classifyExit({
            exitCode: childResult.exit.code ?? -1,
            stdout: childResult.stdout,
            stderr: childResult.stderr,
          });
          result = {
            status: 'failed',
            output: childResult.stdout,
            errorCode: classification.errorCode,
            errorMessage: classification.message,
            cliKind: kind,
            ...(childResult.exit.code !== null ? { exitCode: childResult.exit.code } : {}),
          };
        }
      } catch (error) {
        result = {
          status: 'failed',
          output: '',
          errorCode: 'AGENT_DOUBAO_CLI_FAILED',
          errorMessage: error instanceof Error ? error.message : String(error),
          cliKind: kind,
        };
      } finally {
        activeChild = null;
      }
      logger?.log({
        level: result.status === 'completed' ? 'info' : 'warn',
        event: 'agent.doubao_cli_finished',
        traceId: 'run',
        provider: input.mode,
        model: kind,
        durationMs: Math.max(0, now() - startedAt),
        ...(result.errorCode !== undefined ? { errorCode: result.errorCode } : {}),
        ...(result.exitCode !== undefined ? { steps: result.exitCode } : {}),
      });
      return result;
    } finally {
      runInFlight = false;
    }
  }

  return { probe, run };
}

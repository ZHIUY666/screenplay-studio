import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { resolve, sep } from 'node:path';
import type { Logger } from '@application/ports/logger';
import type { AppError } from '@shared/errors';
import { createPluginError } from '@application/plugins/plugin-errors';
import type { PluginProcessHostPort } from '@application/plugins/plugin-contracts';
import { PLUGIN_PROCESS_METHODS, type PluginReadSnapshot } from '@shared/plugins';

/**
 * Tier B 进程外只读工具/报告宿主：每插件一条懒启动的持久子进程，JSON-RPC 2.0 NDJSON。
 *
 * 安全边界：
 * - 入口必须解析后位于安装目录内；
 * - 子进程环境变量走最小白名单，不携带项目路径、密钥或 NODE_ENV；
 * - 超时 / 取消 / 崩溃一律终止进程树，pending 按错误码拒绝；
 * - stderr 仅收集截断用于诊断，绝不写入日志或回传给调用方。
 */

const DEFAULT_PROCESS_TIMEOUT_MS = 10_000;
const DEFAULT_INITIALIZE_TIMEOUT_MS = 5_000;
const DEFAULT_CANCEL_GRACE_MS = 2_000;
const STDERR_LIMIT_BYTES = 8 * 1024;
const MAX_RESULT_BYTES = 10 * 1024 * 1024;
const MAX_RESULT_DEPTH = 20;

/** 允许传给子进程的环境变量白名单（不含 NODE_ENV / APPDATA / 项目路径 / 密钥）。 */
const ENV_WHITELIST = ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR'] as const;

export interface PluginProcessHostOptions {
  readonly processTimeoutMs?: number;
  readonly initializeTimeoutMs?: number;
  readonly cancelGraceMs?: number;
  readonly nodeExecPath?: string;
  readonly logger?: Logger;
  readonly now?: () => number;
}

export interface PluginProcessHost extends PluginProcessHostPort {
  /** 取消指定插件（或指定调用）的全部在途请求；宽限后终止进程树。 */
  cancel(pluginId: string, callId?: string): void;
}

interface PendingCall {
  readonly callId: string;
  readonly pluginVersion: string;
  readonly contributionType: 'tool' | 'report';
  readonly contributionId: string;
  readonly method: string;
  readonly traceId: string;
  readonly startedAt: number;
  resolve: (value: unknown) => void;
  reject: (error: AppError) => void;
}

interface ProcessState {
  readonly pluginId: string;
  readonly installDir: string;
  readonly child: ChildProcessWithoutNullStreams;
  readonly pending: Map<number, PendingCall>;
  readonly timers: Map<number, NodeJS.Timeout>;
  capabilities: string[];
  initPromise: Promise<void>;
  nextId: number;
  disposed: boolean;
  stdoutBuf: string;
  stderrBuf: string;
}

interface RpcMessage {
  readonly jsonrpc: '2.0';
  readonly id?: number;
  readonly method: string;
  readonly params: unknown;
}

function depthOf(value: unknown, depth = 0): number {
  if (depth >= MAX_RESULT_DEPTH) return depth;
  if (typeof value !== 'object' || value === null) return depth;
  const children = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
  if (children.length === 0) return depth;
  return Math.max(...children.map((child) => depthOf(child, depth + 1)));
}

/** 校验返回结果可 JSON 序列化、大小与嵌套深度在限额内；否则按非法输出拒绝。 */
function assertResultShape(value: unknown): void {
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw createPluginError('PLUGIN_INVALID_OUTPUT', '插件返回的结果无法序列化。', 'plugin-host');
  }
  if (serialized.length > MAX_RESULT_BYTES) {
    throw createPluginError('PLUGIN_INVALID_OUTPUT', '插件返回的结果超过大小上限。', 'plugin-host');
  }
  if (depthOf(value) > MAX_RESULT_DEPTH) {
    throw createPluginError('PLUGIN_INVALID_OUTPUT', '插件返回的结果嵌套层数过深。', 'plugin-host');
  }
}

/** 构造最小环境变量：仅白名单 + 协议标记；Electron 下以 Node 模式运行。 */
function buildPluginEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ENV_WHITELIST) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  env.PAPER_PLUGIN_PROTOCOL = '1';
  if (process.versions.electron !== undefined) {
    env.ELECTRON_RUN_AS_NODE = '1';
  }
  return env;
}

interface InvokeInput {
  readonly pluginId: string;
  readonly pluginVersion: string;
  readonly installDir: string;
  readonly entry: string;
  readonly contributionType: 'tool' | 'report';
  readonly contributionId: string;
  readonly method: string;
  readonly input: unknown;
  readonly snapshot: PluginReadSnapshot;
  readonly timeoutMs?: number;
  readonly traceId: string;
}

/** 进程宿主端口实现：供报告服务与工具适配器调用。 */
export function createPluginProcessHost(options: PluginProcessHostOptions = {}): PluginProcessHost {
  const processTimeoutMs = options.processTimeoutMs ?? DEFAULT_PROCESS_TIMEOUT_MS;
  const initializeTimeoutMs = options.initializeTimeoutMs ?? DEFAULT_INITIALIZE_TIMEOUT_MS;
  const cancelGraceMs = options.cancelGraceMs ?? DEFAULT_CANCEL_GRACE_MS;
  const nodeExecPath = options.nodeExecPath ?? process.execPath;
  const logger = options.logger;
  const now = options.now ?? (() => Date.now());
  const processes = new Map<string, ProcessState>();

  function logFailure(
    proc: ProcessState,
    pending: PendingCall,
    errorCode: AppError['code'],
    event: 'plugin.invoke_failed' | 'plugin.crashed',
  ): void {
    logger?.log({
      level: 'warn',
      event,
      traceId: pending.traceId,
      durationMs: now() - pending.startedAt,
      errorCode,
      pluginId: proc.pluginId,
      pluginVersion: pending.pluginVersion,
      contributionType: pending.contributionType,
      contributionId: pending.contributionId,
    });
  }

  function clearTimer(proc: ProcessState, id: number): void {
    const timer = proc.timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      proc.timers.delete(id);
    }
  }

  function rejectAll(
    proc: ProcessState,
    error: AppError,
    event: 'plugin.invoke_failed' | 'plugin.crashed',
  ): void {
    for (const [id, pending] of proc.pending) {
      clearTimer(proc, id);
      logFailure(proc, pending, error.code, event);
      pending.reject(error);
    }
    proc.pending.clear();
  }

  function killTree(proc: ProcessState): Promise<void> {
    return new Promise((resolve) => {
      if (proc.disposed) {
        resolve();
        return;
      }
      proc.disposed = true;
      const pid = proc.child.pid;
      if (pid === undefined) {
        resolve();
        return;
      }
      let settled = false;
      const done = (): void => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      proc.child.once('exit', done);
      proc.child.once('error', done);
      // 兜底：即使终止信号事件未回流，也不无限等待。
      setTimeout(done, 1000).unref();

      if (process.platform === 'win32') {
        const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
        killer.on('error', () => {
          proc.child.kill('SIGKILL');
        });
        killer.on('exit', () => {
          setTimeout(done, 50).unref();
        });
      } else {
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {
          proc.child.kill('SIGKILL');
        }
      }
    });
  }

  function writeLine(proc: ProcessState, message: RpcMessage): void {
    if (proc.disposed || proc.child.stdin.destroyed) return;
    proc.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  function validateInitResult(proc: ProcessState, result: unknown, traceId: string): void {
    if (typeof result !== 'object' || result === null || Array.isArray(result)) {
      throw createPluginError('PLUGIN_CRASHED', '插件初始化结果不合法。', traceId);
    }
    const init = result as {
      readonly protocolVersion?: unknown;
      readonly apiVersion?: unknown;
      readonly capabilities?: unknown;
    };
    if (init.protocolVersion !== 1 || init.apiVersion !== 1) {
      throw createPluginError('PLUGIN_CRASHED', '插件协议版本不受支持。', traceId);
    }
    if (!Array.isArray(init.capabilities) || !init.capabilities.every((c) => typeof c === 'string')) {
      throw createPluginError('PLUGIN_CRASHED', '插件声明的能力列表不合法。', traceId);
    }
    proc.capabilities = init.capabilities as string[];
  }

  function spawnProcess(
    input: { readonly pluginId: string; readonly installDir: string; readonly entry: string; readonly traceId: string },
  ): ProcessState {
    const installDirAbs = resolve(input.installDir);
    const entryAbs = resolve(installDirAbs, input.entry);
    if (entryAbs !== installDirAbs && !entryAbs.startsWith(installDirAbs + sep)) {
      throw createPluginError('PLUGIN_PACKAGE_UNSAFE', '插件入口文件不在安装目录内。', input.traceId);
    }
    const child = spawn(nodeExecPath, [entryAbs], {
      cwd: installDirAbs,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
      env: buildPluginEnv(),
      detached: process.platform !== 'win32',
    });

    const proc: ProcessState = {
      pluginId: input.pluginId,
      installDir: installDirAbs,
      child,
      pending: new Map(),
      timers: new Map(),
      capabilities: [],
      initPromise: Promise.resolve(),
      nextId: 1,
      disposed: false,
      stdoutBuf: '',
      stderrBuf: '',
    };

    const initMessageId = proc.nextId++;
    const initPending: PendingCall = {
      callId: `${input.pluginId}:init`,
      pluginVersion: '',
      contributionType: 'report',
      contributionId: '',
      method: PLUGIN_PROCESS_METHODS.initialize,
      traceId: input.traceId,
      startedAt: now(),
      resolve: () => undefined,
      reject: () => undefined,
    };
    proc.pending.set(initMessageId, initPending);

    proc.initPromise = new Promise<void>((resolveInit, rejectInit) => {
      const initTimer = setTimeout(() => {
        rejectInit(createPluginError('PLUGIN_CRASHED', '插件初始化超时。', input.traceId));
        killTree(proc);
      }, initializeTimeoutMs);
      initTimer.unref();
      proc.timers.set(initMessageId, initTimer);
      initPending.resolve = (value: unknown) => {
        try {
          validateInitResult(proc, value, input.traceId);
          resolveInit();
        } catch (error) {
          rejectInit(error as AppError);
          killTree(proc);
        }
      };
      initPending.reject = (error: AppError) => {
        rejectInit(error);
        killTree(proc);
      };
    });

    writeLine(proc, {
      jsonrpc: '2.0',
      id: initMessageId,
      method: PLUGIN_PROCESS_METHODS.initialize,
      params: {
        protocolVersion: 1,
        apiVersion: 1,
        pluginId: input.pluginId,
        supportedContributionTypes: ['tools', 'reports'],
      },
    });

    child.stdout.on('data', (chunk: Buffer | string) => {
      proc.stdoutBuf += chunk.toString('utf8');
      let newlineIndex = proc.stdoutBuf.indexOf('\n');
      while (newlineIndex >= 0) {
        const line = proc.stdoutBuf.slice(0, newlineIndex).replace(/\r$/, '');
        proc.stdoutBuf = proc.stdoutBuf.slice(newlineIndex + 1);
        newlineIndex = proc.stdoutBuf.indexOf('\n');
        if (line.trim().length === 0) continue;
        handleLine(proc, line);
      }
    });

    child.stderr.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString('utf8');
      proc.stderrBuf = (proc.stderrBuf + text).slice(0, STDERR_LIMIT_BYTES);
    });

    const handleExit = () => {
      if (proc.disposed) return;
      proc.disposed = true;
      rejectAll(
        proc,
        createPluginError('PLUGIN_CRASHED', '插件进程异常退出。', input.traceId),
        'plugin.crashed',
      );
      for (const timer of proc.timers.values()) clearTimeout(timer);
      proc.timers.clear();
      processes.delete(input.pluginId);
    };
    child.on('exit', handleExit);
    child.on('error', handleExit);

    processes.set(input.pluginId, proc);
    return proc;
  }

  function handleLine(proc: ProcessState, line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line) as unknown;
    } catch {
      rejectInvalidOutput(proc, '插件输出了无法解析的消息。');
      return;
    }
    if (typeof message !== 'object' || message === null || Array.isArray(message)) {
      rejectInvalidOutput(proc, '插件输出了格式不合法的消息。');
      return;
    }
    const response = message as {
      readonly jsonrpc?: unknown;
      readonly id?: unknown;
      readonly error?: unknown;
      readonly result?: unknown;
    };
    if (response.jsonrpc !== '2.0') {
      rejectInvalidOutput(proc, '插件消息缺少 JSON-RPC 版本标识。');
      return;
    }
    const id = typeof response.id === 'number' ? response.id : undefined;
    if (id === undefined) return;
    const pending = proc.pending.get(id);
    if (pending === undefined) return;

    if (response.error !== undefined) {
      clearTimer(proc, id);
      proc.pending.delete(id);
      pending.reject(createPluginError('PLUGIN_CRASHED', '插件调用返回了错误。', pending.traceId));
      return;
    }
    try {
      assertResultShape(response.result);
    } catch (error) {
      clearTimer(proc, id);
      proc.pending.delete(id);
      pending.reject(error as AppError);
      return;
    }
    clearTimer(proc, id);
    proc.pending.delete(id);
    pending.resolve(response.result);
  }

  function rejectInvalidOutput(proc: ProcessState, message: string): void {
    rejectAll(
      proc,
      createPluginError('PLUGIN_INVALID_OUTPUT', message, 'plugin-host'),
      'plugin.invoke_failed',
    );
  }

  function getOrSpawn(input: InvokeInput): ProcessState {
    let proc = processes.get(input.pluginId);
    if (proc === undefined || proc.disposed) {
      proc = spawnProcess(input);
    }
    return proc;
  }

  async function invoke(input: InvokeInput): Promise<unknown> {
    const proc = getOrSpawn(input);
    await proc.initPromise;

    const expectedCapability = input.contributionType === 'tool' ? 'tools' : 'reports';
    if (!proc.capabilities.includes(expectedCapability)) {
      throw createPluginError(
        'PLUGIN_CRASHED',
        '插件声明的能力与贡献点不匹配。',
        input.traceId,
      );
    }

    const id = proc.nextId++;
    const callId = `${proc.pluginId}:${id}`;
    let resolvePending: (value: unknown) => void = () => undefined;
    let rejectPending: (error: AppError) => void = () => undefined;
    const pending: PendingCall = {
      callId,
      pluginVersion: input.pluginVersion,
      contributionType: input.contributionType,
      contributionId: input.contributionId,
      method: input.method,
      traceId: input.traceId,
      startedAt: now(),
      resolve: (value) => resolvePending(value),
      reject: (error) => rejectPending(error),
    };
    const promise = new Promise<unknown>((resolve, reject) => {
      resolvePending = resolve;
      rejectPending = reject;
    });
    proc.pending.set(id, pending);

    const timer = setTimeout(() => {
      writeLine(proc, {
        jsonrpc: '2.0',
        method: PLUGIN_PROCESS_METHODS.cancel,
        params: { callId, id },
      });
      killTree(proc);
      rejectPending(
        createPluginError('PLUGIN_TIMEOUT', '插件响应超时，本次调用已终止。', input.traceId),
      );
    }, input.timeoutMs ?? processTimeoutMs);
    timer.unref();
    proc.timers.set(id, timer);

    writeLine(proc, {
      jsonrpc: '2.0',
      id,
      method: PLUGIN_PROCESS_METHODS.invoke,
      params: {
        callId,
        contributionType: input.contributionType,
        contributionId: input.contributionId,
        input: input.input,
        context: input.snapshot,
      },
    });

    return promise;
  }

  async function disposePlugin(pluginId: string): Promise<void> {
    const proc = processes.get(pluginId);
    if (proc === undefined) return;
    processes.delete(pluginId);
    rejectAll(
      proc,
      createPluginError('PLUGIN_CRASHED', '插件调用已取消。', 'plugin-host'),
      'plugin.crashed',
    );
    await killTree(proc);
  }

  async function disposeAll(): Promise<void> {
    for (const pluginId of [...processes.keys()]) {
      await disposePlugin(pluginId);
    }
  }

  // 初始化响应在 initPromise 中已由 initPending 接管；这里补充结果校验挂接。
  const host: PluginProcessHost = {
    invoke,
    disposePlugin,
    disposeAll,
    cancel(pluginId: string, callId?: string): void {
      const proc = processes.get(pluginId);
      if (proc === undefined || proc.disposed) return;
      const pendingIds = [...proc.pending.keys()];
      const callIds = callId !== undefined ? [callId] : [...proc.pending.values()].map((p) => p.callId);
      const firstPendingId = pendingIds[0];
      writeLine(proc, {
        jsonrpc: '2.0',
        method: PLUGIN_PROCESS_METHODS.cancel,
        params: callId !== undefined && firstPendingId !== undefined ? { callId, id: firstPendingId } : { callIds },
      });
      for (const [id, pending] of proc.pending) {
        clearTimer(proc, id);
        pending.reject(createPluginError('PLUGIN_CRASHED', '插件调用已取消。', pending.traceId));
      }
      proc.pending.clear();
      const timer = setTimeout(() => {
        killTree(proc);
      }, cancelGraceMs);
      timer.unref();
    },
  };

  return host;
}

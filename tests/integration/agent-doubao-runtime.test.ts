import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Logger } from '@application/ports/logger';
import type {
  AgentDoubaoProbeResult,
  AgentEvent,
  AgentRunEngine,
} from '@shared/agent';
import type { ChatModel } from '@application/agent/ports/chat-model';
import { createAgentRuntime } from '../../src/main/agent/runtime';
import { createAgentConfigStore } from '../../src/main/agent/config-store';
import { createAgentSecretStore, type SafeStorageLike } from '../../src/main/agent/secret-store';
import { createAgentSessionStore } from '../../src/main/agent/session-store';
import { createAgentEventBus } from '../../src/main/agent/event-bus';
import type { DoubaoRunInput, DoubaoRunResult } from '../../src/main/agent/doubao-cli';

const PROJECT_ID = 'prj_doubao';
const TRACE_ID = 'tr_doubao';
const USER_PROBE_MESSAGE = '豆包 CLI 尚未登录，请在终端运行 doubao login 完成登录后重试。';

function fakeSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain) => Buffer.from(plain, 'utf8'),
    decryptString: (encrypted) => encrypted.toString('utf8'),
  };
}

interface FakeDoubao {
  enabled: boolean;
  probeResult: AgentDoubaoProbeResult;
  runResult: DoubaoRunResult;
  emitOutput: boolean;
  runCalls: DoubaoRunInput[];
  backupCalls: Array<{ readonly projectId: string; readonly dir: string }>;
  backupThrows: boolean;
  /** 控制 pending run 的 promise，用于并发 BUSY 场景。 */
  pending: { readonly promise: Promise<DoubaoRunResult>; readonly resolve: (result: DoubaoRunResult) => void } | null;
}

interface DoubaoEnv {
  readonly runtime: ReturnType<typeof createAgentRuntime>;
  readonly bus: ReturnType<typeof createAgentEventBus>;
  readonly events: AgentEvent[];
  readonly fake: FakeDoubao;
  readonly sessionId: string;
  readonly close: () => Promise<void>;
}

async function buildEnv(): Promise<DoubaoEnv> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'sp-doubao-user-'));
  const projectDir = await mkdtemp(path.join(os.tmpdir(), 'sp-doubao-project-'));
  const configStore = createAgentConfigStore(path.join(userData, 'agent-config.json'));
  const secretStore = createAgentSecretStore({
    filePath: path.join(userData, 'agent-secrets.json'),
    safeStorage: fakeSafeStorage(),
  });
  const sessionStore = createAgentSessionStore({
    rootDir: path.join(userData, 'agent', 'sessions'),
    now: () => Date.now(),
    newId: () => `id_${Math.random().toString(16).slice(2)}`,
  });
  const bus = createAgentEventBus();
  const events: AgentEvent[] = [];
  bus.subscribe((event) => events.push(event));
  const logger: Logger = { log: () => undefined };

  const fake: FakeDoubao = {
    enabled: true,
    probeResult: { state: 'ready', message: 'ok', cliKind: 'classic' },
    runResult: { status: 'completed', output: '分析结论：分镜完整。', cliKind: 'classic' },
    emitOutput: true,
    runCalls: [],
    backupCalls: [],
    backupThrows: false,
    pending: null,
  };

  const provider = {
    streamChat: () => {
      throw new Error('内置模型在豆包 CLI 引擎下不应被调用');
    },
  } as unknown as ChatModel;

  const runtime = createAgentRuntime({
    configStore,
    secretStore,
    sessionStore,
    workspaceFactory: async () => {
      throw new Error('workspaceFactory 在豆包 CLI 引擎下不应被调用');
    },
    provider,
    fetchImpl: globalThis.fetch,
    logger,
    events: bus,
    now: () => Date.now(),
    newId: () => `id_${Math.random().toString(16).slice(2)}`,
    doubao: {
      enabled: async () => fake.enabled,
      probe: async () => fake.probeResult,
      run: async (input) => {
        fake.runCalls.push(input);
        if (fake.emitOutput) input.onOutput?.('片段A');
        if (fake.pending !== null) return fake.pending.promise;
        return fake.runResult;
      },
      backup: async (projectId, dir) => {
        fake.backupCalls.push({ projectId, dir });
        if (fake.backupThrows) throw new Error('快照失败');
        return { snapshotName: 'snap-1' };
      },
    },
  });

  await runtime.updateConfig({ privacyAccepted: true }, TRACE_ID);
  const session = await runtime.createSession(PROJECT_ID, null, TRACE_ID);

  return {
    runtime,
    bus,
    events,
    fake,
    sessionId: session.id,
    close: async () => {
      runtime.dispose();
      await rm(userData, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    },
  };
}

const closed: DoubaoEnv[] = [];
afterEach(async () => {
  for (const env of closed) await env.close();
  closed.length = 0;
});

function terminalEvents(events: AgentEvent[]): AgentEvent[] {
  return events.filter((event) =>
    ['run_completed', 'run_failed', 'run_cancelled'].includes(event.type),
  );
}

/** 轮询等待条件成立，避免负载下固定 setTimeout 时序抖动。 */
async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('等待条件超时');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function makeActiveContext() {
  return {
    view: 'script' as const,
    scriptFileName: null,
    scriptId: 'sp_main',
    scriptTitle: '夜班',
    sceneId: null,
    sceneHeading: null,
    storyboardTitle: null,
    storyboardExists: false,
    selectionText: null,
  };
}

async function startDoubaoRun(env: DoubaoEnv, engine: AgentRunEngine, message: string): Promise<string> {
  const { runId } = await env.runtime.startRun({
    projectId: PROJECT_ID,
    dir: '/tmp/projects/test',
    sessionId: env.sessionId,
    userMessage: message,
    activeContext: makeActiveContext(),
    engine,
    traceId: TRACE_ID,
  });
  return runId;
}

describe('Agent Runtime：豆包 CLI 引擎', () => {
  it('只读模式：无 API Key 也可运行，不触发内置 provider，不备份、不 document-changed', async () => {
    const env = await buildEnv();
    closed.push(env);

    await startDoubaoRun(env, 'doubao-cli-readonly', '分析一下场次');
    await waitFor(() => terminalEvents(env.events).length >= 1);

    const terminal = terminalEvents(env.events);
    expect(terminal).toHaveLength(1);
    expect(terminal[0]?.type).toBe('run_completed');

    const stages = env.events.filter((e) => e.type === 'run_stage').map((e) => e.stage);
    expect(stages).toEqual(['preparing', 'running', 'finalizing']);
    expect(env.fake.backupCalls).toHaveLength(0);
    expect(env.events.filter((e) => e.type === 'document-changed')).toHaveLength(0);

    const deltas = env.events
      .filter((e) => e.type === 'assistant_delta')
      .map((e) => (e.type === 'assistant_delta' ? e.delta : ''));
    expect(deltas).toContain('片段A');
    const session = await env.runtime.getSession(PROJECT_ID, env.sessionId, TRACE_ID);
    const last = session.messages[session.messages.length - 1];
    expect(last?.status).toBe('completed');
    expect(last?.text).toContain('分析结论：分镜完整。');
    expect(env.fake.runCalls[0]?.mode).toBe('readonly');
  });

  it('修改模式：先备份，成功后 emit document-changed 与 backing_up 阶段', async () => {
    const env = await buildEnv();
    closed.push(env);

    await startDoubaoRun(env, 'doubao-cli-modify', '把标题改一下');
    await waitFor(() => terminalEvents(env.events).length >= 1);

    expect(env.fake.backupCalls).toHaveLength(1);
    expect(env.fake.backupCalls[0]?.projectId).toBe(PROJECT_ID);
    const stages = env.events.filter((e) => e.type === 'run_stage').map((e) => e.stage);
    expect(stages).toEqual(['preparing', 'backing_up', 'running', 'finalizing']);
    const changed = env.events.filter((e) => e.type === 'document-changed');
    expect(changed).toHaveLength(1);
    if (changed[0]?.type === 'document-changed') expect(changed[0].scriptId).toBe('sp_main');
  });

  it('插件停用 → startRun 拒绝 AGENT_DOUBAO_CLI_UNAVAILABLE', async () => {
    const env = await buildEnv();
    closed.push(env);
    env.fake.enabled = false;

  await expect(
      env.runtime.startRun({
        projectId: PROJECT_ID,
        dir: '/tmp/projects/test',
        sessionId: env.sessionId,
        userMessage: 'x',
        activeContext: null,
        engine: 'doubao-cli-readonly',
        traceId: TRACE_ID,
      }),
    ).rejects.toMatchObject({ code: 'AGENT_DOUBAO_CLI_UNAVAILABLE' });
  });

  it('probeDoubao：插件停用返回 unavailable，启用后透传探测结果', async () => {
    const env = await buildEnv();
    closed.push(env);
    env.fake.enabled = false;
    expect((await env.runtime.probeDoubao(TRACE_ID)).state).toBe('unavailable');
    env.fake.enabled = true;
    const probe = await env.runtime.probeDoubao(TRACE_ID);
    expect(probe.state).toBe('ready');
    expect(probe.cliKind).toBe('classic');
  });

  it('失败：消息标记 failed，run_failed 携带错误码，activeRun 释放后可再跑', async () => {
    const env = await buildEnv();
    closed.push(env);
    env.fake.runResult = {
      status: 'failed',
      output: 'stderr: 未登录',
      errorCode: 'AGENT_DOUBAO_CLI_LOGIN_REQUIRED',
      errorMessage: USER_PROBE_MESSAGE,
    };

    await startDoubaoRun(env, 'doubao-cli-readonly', '再来');
    await waitFor(() => terminalEvents(env.events).length >= 1);
    const failed = env.events.find((e) => e.type === 'run_failed');
    expect(failed?.type).toBe('run_failed');
    if (failed?.type === 'run_failed') expect(failed.errorCode).toBe('AGENT_DOUBAO_CLI_LOGIN_REQUIRED');

    // 失败后不卡住 activeRun：再来一次只读成功。
    env.fake.runResult = { status: 'completed', output: 'ok', cliKind: 'classic' };
    await startDoubaoRun(env, 'doubao-cli-readonly', '再试一次');
    await waitFor(() => terminalEvents(env.events).length >= 2);
    expect(terminalEvents(env.events).filter((e) => e.type === 'run_completed')).toHaveLength(1);
  });

  it('失败且 runner 无输出时，失败助手消息以错误说明兜底（不出现空白失败消息）', async () => {
    const env = await buildEnv();
    closed.push(env);
    env.fake.emitOutput = false;
    env.fake.runResult = {
      status: 'failed',
      output: '',
      errorCode: 'AGENT_DOUBAO_CLI_FAILED',
      errorMessage: '豆包 CLI 已完成，但未返回任何分析内容。请重试。',
    };
    await startDoubaoRun(env, 'doubao-cli-readonly', '分析一下');
    await waitFor(() => terminalEvents(env.events).length >= 1);
    const session = await env.runtime.getSession(PROJECT_ID, env.sessionId, TRACE_ID);
    const last = session.messages[session.messages.length - 1];
    expect(last?.status).toBe('failed');
    expect(last?.errorCode).toBe('AGENT_DOUBAO_CLI_FAILED');
    expect(last?.text).toContain('未返回任何分析内容');
    const failedEvent = [...env.events].reverse().find((event) => event.type === 'assistant_message');
    expect(failedEvent?.type).toBe('assistant_message');
    if (failedEvent?.type === 'assistant_message') {
      expect(failedEvent.message.text).toContain('未返回任何分析内容');
    }
  });

  it('超时：runner 返回 timeout → AGENT_DOUBAO_CLI_TIMEOUT 失败', async () => {
    const env = await buildEnv();
    closed.push(env);
    env.fake.runResult = {
      status: 'timeout',
      output: '',
      errorCode: 'AGENT_DOUBAO_CLI_TIMEOUT',
      errorMessage: '超时',
    };
    await startDoubaoRun(env, 'doubao-cli-modify', '改');
    await waitFor(() => terminalEvents(env.events).length >= 1);
    const failed = env.events.find((e) => e.type === 'run_failed');
    if (failed?.type === 'run_failed') expect(failed.errorCode).toBe('AGENT_DOUBAO_CLI_TIMEOUT');
  });

  it('取消：runner 返回 cancelled → run_cancelled，消息 cancelled', async () => {
    const env = await buildEnv();
    closed.push(env);
    env.fake.runResult = { status: 'cancelled', output: '', cliKind: 'classic' };
    await startDoubaoRun(env, 'doubao-cli-readonly', '取消我');
    await waitFor(() => terminalEvents(env.events).length >= 1);
    expect(terminalEvents(env.events)[0]?.type).toBe('run_cancelled');
  });

  it('备份失败：中止 modify，runner.run 不被调用', async () => {
    const env = await buildEnv();
    closed.push(env);
    env.fake.backupThrows = true;
    await startDoubaoRun(env, 'doubao-cli-modify', '改');
    await waitFor(() => terminalEvents(env.events).length >= 1);
    expect(env.fake.runCalls).toHaveLength(0);
    const failed = env.events.find((e) => e.type === 'run_failed');
    expect(failed?.type).toBe('run_failed');
  });

  it('并发：首个在途期间第二个请求返回 BUSY', async () => {
    const env = await buildEnv();
    closed.push(env);
    let resolvePending!: (result: DoubaoRunResult) => void;
    const pendingPromise = new Promise<DoubaoRunResult>((resolve) => {
      resolvePending = resolve;
    });
    env.fake.pending = { promise: pendingPromise, resolve: resolvePending };

    const first = env.runtime.startRun({
      projectId: PROJECT_ID,
      dir: '/tmp/projects/test',
      sessionId: env.sessionId,
      userMessage: '第一个',
      activeContext: null,
      engine: 'doubao-cli-readonly',
      traceId: TRACE_ID,
    });
    await waitFor(() => env.fake.runCalls.length >= 1);
    await expect(
      env.runtime.startRun({
        projectId: PROJECT_ID,
        dir: '/tmp/projects/test',
        sessionId: env.sessionId,
        userMessage: '第二个',
        activeContext: null,
        engine: 'doubao-cli-readonly',
        traceId: TRACE_ID,
      }),
    ).rejects.toMatchObject({ code: 'AGENT_DOUBAO_CLI_BUSY' });

    resolvePending({ status: 'completed', output: 'done', cliKind: 'classic' });
    await first;
    await waitFor(() => terminalEvents(env.events).length >= 1);
  });

  it('配置 doubaoCliPath 可读写往返；非法换行被拒绝', async () => {
    const env = await buildEnv();
    closed.push(env);
  const updated = await env.runtime.updateConfig({ doubaoCliPath: 'C:/tools/doubao.exe' }, TRACE_ID);
    expect(updated.doubaoCliPath).toBe('C:/tools/doubao.exe');
    await expect(
      env.runtime.updateConfig({ doubaoCliPath: 'C:/x.exe\n' }, TRACE_ID),
    ).rejects.toMatchObject({ code: 'SYSTEM_INVALID_INPUT' });
  });
});

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BACKUP_DIR_NAME,
  STORYBOARDS_DIR_NAME,
  STORYBOARD_AUTO_VERSION_FILE_NAME,
  STORYBOARD_BACKUP_PREFIX,
  STORYBOARD_BACKUP_SUBDIR,
} from '@shared/constants';
import { serializeStoryboard, type Storyboard } from '@core/storyboard';
import type { Logger } from '@application/ports/logger';
import type { LogEventInput } from '@shared/types';
import type { AgentEvent, AgentSession } from '@shared/agent';
import { createAgentRuntime, type AgentRuntime } from '../../src/main/agent/runtime';
import { createAgentConfigStore } from '../../src/main/agent/config-store';
import { createAgentSecretStore, type SafeStorageLike } from '../../src/main/agent/secret-store';
import { createAgentSessionStore } from '../../src/main/agent/session-store';
import { createAgentEventBus, type AgentEventBus } from '../../src/main/agent/event-bus';
import { createOpenAiCompatibleProvider } from '../../src/main/agent/providers/openai-compatible';
import { FileSystemProjectWorkspace } from '../../src/main/project-workspace/fs-project-workspace';

const PROJECT_ID = 'prj_test';
const SCRIPT_ID = 'sp_main';
const TRACE_ID = 'tr_agent';

/* -------------------------------------------------------------------------- */
/* 本地 mock OpenAI 兼容服务                                                    */
/* -------------------------------------------------------------------------- */

type MockResponse = {
  readonly status?: number;
  readonly sse?: string;
  readonly body?: string;
  readonly hold?: boolean;
};

interface MockServer {
  readonly baseUrl: string;
  readonly requests: Array<{ readonly method: string; readonly url: string; readonly body: unknown }>;
  readonly queue: MockResponse[];
  close(): Promise<void>;
}

async function startMockServer(): Promise<MockServer> {
  const requests: MockServer['requests'] = [];
  const queue: MockResponse[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      let body: unknown;
      try {
        body = raw.trim() === '' ? undefined : (JSON.parse(raw) as unknown);
      } catch {
        body = raw;
      }
      requests.push({ method: req.method ?? '', url: req.url ?? '', body });
      const response = queue.shift() ?? { status: 500, body: '{"error":"no queued response"}' };
      if (response.hold) return;
      res.writeHead(response.status ?? 200, { 'Content-Type': 'text/event-stream' });
      res.end(response.sse ?? response.body ?? '{}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    requests,
    queue,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

function sseFrame(data: string): string {
  return `data: ${data}\n\n`;
}

function finalTextSse(text: string): string {
  return (
    sseFrame(JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] })) +
    sseFrame('[DONE]')
  );
}

function toolCallSse(id: string, name: string, args: Record<string, unknown>): string {
  return (
    sseFrame(
      JSON.stringify({
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id, function: { name, arguments: JSON.stringify(args) } },
              ],
            },
          },
        ],
      }),
    ) + sseFrame('[DONE]')
  );
}

/* -------------------------------------------------------------------------- */
/* 夹具与运行时装配                                                            */
/* -------------------------------------------------------------------------- */

function fakeSafeStorage(available: boolean): SafeStorageLike {
  const key = 'agent-test-key';
  return {
    isEncryptionAvailable: () => available,
    encryptString(plainText: string): Buffer {
      const bytes = Buffer.from(plainText, 'utf8');
      return Buffer.from(bytes.map((byte, index) => byte ^ key.charCodeAt(index % key.length)));
    },
    decryptString(encrypted: Buffer): string {
      return Buffer.from(
        encrypted.map((byte, index) => byte ^ key.charCodeAt(index % key.length)),
      ).toString('utf8');
    },
  };
}

function makeShot(id: string, title: string, durationSec: number) {
  return {
    id,
    sceneRef: null,
    sceneTitle: '',
    sceneOrdinal: 0,
    shotNo: '1',
    title,
    shotSize: 'unspecified' as const,
    cameraMove: 'unspecified' as const,
    durationSec,
    description: '画面描述',
    dialogue: '',
    note: '',
    image: null,
  };
}

function fixtureStoryboard(title: string): Storyboard {
  return {
    format: 'storyboard',
    version: 1,
    id: 'sb_1',
    scriptId: SCRIPT_ID,
    scriptTitle: '夜班',
    title,
    updatedAtMs: 1_000,
    shots: [makeShot('sh_1', '开场镜头', 5)],
  };
}

async function makeProject(projectDir: string, storyboardTitle: string): Promise<void> {
  await mkdir(path.join(projectDir, 'scripts'), { recursive: true });
  await writeFile(
    path.join(projectDir, 'project.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        id: PROJECT_ID,
        name: '测试项目',
        preset: 'us-feature',
        autosaveMs: 500,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  await writeFile(
    path.join(projectDir, 'scripts', 'main.screenplay'),
    [
      '%screenplay 1',
      `%id ${SCRIPT_ID}`,
      '%title 夜班',
      '%author 林默',
      '',
      '@scene{id=s01, number=1} INT. 便利店 - 夜',
      '',
      '@action{id=a01} 白炽灯嗡嗡作响。',
      '',
    ].join('\n'),
    'utf8',
  );
  await mkdir(path.join(projectDir, STORYBOARDS_DIR_NAME), { recursive: true });
  await writeFile(
    path.join(projectDir, STORYBOARDS_DIR_NAME, `${SCRIPT_ID}.storyboard`),
    serializeStoryboard(fixtureStoryboard(storyboardTitle)),
    'utf8',
  );
}

interface Env {
  readonly runtime: AgentRuntime;
  readonly server: MockServer;
  readonly bus: AgentEventBus;
  readonly events: AgentEvent[];
  readonly loggerRecords: LogEventInput[];
  readonly userData: string;
  readonly projectDir: string;
  readonly sessionId: string;
  readonly close: () => Promise<void>;
}

async function buildEnv(options: {
  readonly requestTimeoutMs?: number;
  readonly runTimeoutMs?: number;
  readonly initialStoryboardTitle?: string;
} = {}): Promise<Env> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'sp-agent-user-'));
  const projectDir = await mkdtemp(path.join(os.tmpdir(), 'sp-agent-project-'));
  await makeProject(projectDir, options.initialStoryboardTitle ?? '旧分镜标题');
  const server = await startMockServer();

  let clock = 1_700_000_000_000;
  const now = () => (clock += 1);
  let idCounter = 0;
  const newId = () => `id_${++idCounter}`;

  const configStore = createAgentConfigStore(path.join(userData, 'agent-config.json'));
  const secretStore = createAgentSecretStore({
    filePath: path.join(userData, 'agent-secrets.json'),
    safeStorage: fakeSafeStorage(true),
  });
  const sessionStore = createAgentSessionStore({
    rootDir: path.join(userData, 'agent', 'sessions'),
    now,
    newId,
  });
  const bus = createAgentEventBus();
  const events: AgentEvent[] = [];
  bus.subscribe((event) => events.push(event));
  const loggerRecords: LogEventInput[] = [];
  const logger: Logger = { log: (event) => loggerRecords.push(event) };
  const provider = createOpenAiCompatibleProvider({ fetchImpl: globalThis.fetch });

  const runtime = createAgentRuntime({
    configStore,
    secretStore,
    sessionStore,
    workspaceFactory: async (dir) => {
      const workspace = new FileSystemProjectWorkspace(dir, false);
      await workspace.loadProject();
      return workspace;
    },
    provider,
    fetchImpl: globalThis.fetch,
    logger,
    events: bus,
    now,
    newId,
    requestTimeoutMs: options.requestTimeoutMs ?? 5_000,
    runTimeoutMs: options.runTimeoutMs ?? 20_000,
  });

  await runtime.updateConfig(
    { baseUrl: server.baseUrl, model: 'mock-model', privacyAccepted: true },
    TRACE_ID,
  );
  await runtime.setApiKey('test-key', TRACE_ID);

  const session = await runtime.createSession(PROJECT_ID, null, TRACE_ID);

  return {
    runtime,
    server,
    bus,
    events,
    loggerRecords,
    userData,
    projectDir,
    sessionId: session.id,
    close: async () => {
      runtime.dispose();
      await server.close();
      await rm(userData, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    },
  };
}

function storyboardPath(projectDir: string): string {
  return path.join(projectDir, STORYBOARDS_DIR_NAME, `${SCRIPT_ID}.storyboard`);
}

async function readStoryboardText(projectDir: string): Promise<string> {
  return readFile(storyboardPath(projectDir), 'utf8');
}

async function currentStamp(projectDir: string): Promise<{ readonly mtimeMs: number; readonly size: number }> {
  const info = await stat(storyboardPath(projectDir));
  return { mtimeMs: Math.floor(info.mtimeMs), size: info.size };
}

function once<K extends AgentEvent['type']>(
  bus: AgentEventBus,
  type: K,
  predicate?: (event: Extract<AgentEvent, { readonly type: K }>) => boolean,
): Promise<Extract<AgentEvent, { readonly type: K }>> {
  return new Promise((resolve) => {
    const off = bus.subscribe((event) => {
      if (event.type === type && (!predicate || predicate(event as Extract<AgentEvent, { readonly type: K }>))) {
        off();
        resolve(event as Extract<AgentEvent, { readonly type: K }>);
      }
    });
  });
}

async function startRun(env: Env, userMessage: string): Promise<string> {
  const { runId } = await env.runtime.startRun({
    projectId: PROJECT_ID,
    dir: env.projectDir,
    sessionId: env.sessionId,
    userMessage,
    activeContext: null,
    traceId: TRACE_ID,
  });
  return runId;
}

const closedEnv: Env[] = [];
afterEach(async () => {
  for (const env of closedEnv) await env.close();
  closedEnv.length = 0;
});

describe('Agent Runtime 集成（本地 mock HTTP + 临时项目夹具）', () => {
  it('a. 只读问答：read 工具自动执行，无写盘，会话保存', async () => {
    const env = await buildEnv();
    closedEnv.push(env);
    const before = await readStoryboardText(env.projectDir);
    env.server.queue.push(
      { sse: toolCallSse('call_1', 'read_script', { scriptId: SCRIPT_ID }) },
      { sse: finalTextSse('这是一份关于夜班便利店的剧本。') },
    );

    await startRun(env, '读一下当前剧本');
    const completed = await once(env.bus, 'run_completed');
    expect(completed.sessionId).toBe(env.sessionId);

    const readCompleted = env.events.find(
      (event) =>
        event.type === 'tool_completed' && event.toolCall.name === 'read_script' && event.toolCall.status === 'executed',
    );
    expect(readCompleted).not.toBeUndefined();

    const after = await readStoryboardText(env.projectDir);
    expect(after).toBe(before);

    const session: AgentSession = await env.runtime.getSession(PROJECT_ID, env.sessionId, TRACE_ID);
    // user + 助手工具调用消息 + 助手最终回答消息
    expect(session.messages).toHaveLength(3);
    expect(session.messages[0]!.role).toBe('user');
    expect(session.messages[1]!.role).toBe('assistant');
    expect(session.messages[2]!.role).toBe('assistant');
    expect(session.messages[2]!.status).toBe('completed');
  });

  it('b. 写工具审批：批准前零写盘，批准后落盘 + 备份 + document-changed', async () => {
    const env = await buildEnv();
    closedEnv.push(env);
    const before = await readStoryboardText(env.projectDir);
    const stamp = await currentStamp(env.projectDir);

    env.server.queue.push(
      {
        sse: toolCallSse('call_1', 'set_storyboard_title', {
          scriptId: SCRIPT_ID,
          title: '批准后的新标题',
          expectedStamp: stamp,
        }),
      },
      { sse: finalTextSse('标题已更新。') },
    );

    await startRun(env, '把分镜标题改成批准后的新标题');
    const approval = await once(env.bus, 'approval_requested');
    expect(approval.request.toolName).toBe('set_storyboard_title');
    expect(approval.request.stamp).toEqual(stamp);

    // 批准前：分镜文件字节未变。
    expect(await readStoryboardText(env.projectDir)).toBe(before);

    const accepted = await env.runtime.respondApproval({
      runId: approval.runId,
      toolCallId: approval.request.toolCallId,
      decision: 'approve',
    });
    expect(accepted.accepted).toBe(true);

    const changed = await once(env.bus, 'document-changed');
    expect(changed.scriptId).toBe(SCRIPT_ID);

    const after = await readStoryboardText(env.projectDir);
    expect(after).not.toBe(before);
    expect(after).toContain('批准后的新标题');

    // 写前备份：`.backup/<scriptId>/storyboards/` 存在 storyboard-v-* 旧版本与自动快照。
    const backupDir = path.join(env.projectDir, BACKUP_DIR_NAME, SCRIPT_ID, STORYBOARD_BACKUP_SUBDIR);
    const backupEntries = await readdir(backupDir);
    expect(backupEntries.some((entry) => entry.startsWith(STORYBOARD_BACKUP_PREFIX))).toBe(true);
    expect(backupEntries).toContain(STORYBOARD_AUTO_VERSION_FILE_NAME);

    const session: AgentSession = await env.runtime.getSession(PROJECT_ID, env.sessionId, TRACE_ID);
    const assistant = session.messages.find((message) => message.toolCalls !== undefined)!;
    const call = assistant.toolCalls![0]!;
    expect(call.status).toBe('executed');
    expect(call.newStamp).not.toBeNull();
  });

  it('c. 拒绝审批：文件不变，模型收到 rejected 结果并收尾', async () => {
    const env = await buildEnv();
    closedEnv.push(env);
    const before = await readStoryboardText(env.projectDir);
    const stamp = await currentStamp(env.projectDir);

    env.server.queue.push(
      {
        sse: toolCallSse('call_1', 'set_storyboard_title', {
          scriptId: SCRIPT_ID,
          title: '被拒绝的标题',
          expectedStamp: stamp,
        }),
      },
      { sse: finalTextSse('好的，已取消该修改。') },
    );

    await startRun(env, '尝试改标题');
    const approval = await once(env.bus, 'approval_requested');
    const rejected = once(env.bus, 'approval_resolved', (event) => event.decision === 'rejected');
    await env.runtime.respondApproval({
      runId: approval.runId,
      toolCallId: approval.request.toolCallId,
      decision: 'reject',
    });
    const rejectedEvent = await rejected;
    expect(rejectedEvent.toolCallId).toBe(approval.request.toolCallId);

    expect(await readStoryboardText(env.projectDir)).toBe(before);
    await once(env.bus, 'run_completed');

    // 第二轮请求的 messages 中包含 rejected 工具结果。
    const secondRequest = env.server.requests[1]!.body as { messages: Array<{ role: string; content?: string }> };
    const toolResult = secondRequest.messages.find((message) => message.role === 'tool');
    expect(toolResult?.content ?? '').toContain('rejected');
  });

  it('d. 审批期间外部改写：stale 不覆盖磁盘，模型收到 AGENT_APPROVAL_STALE', async () => {
    const env = await buildEnv();
    closedEnv.push(env);
    const stamp = await currentStamp(env.projectDir);

    env.server.queue.push(
      {
        sse: toolCallSse('call_1', 'set_storyboard_title', {
          scriptId: SCRIPT_ID,
          title: '提议的新标题',
          expectedStamp: stamp,
        }),
      },
      { sse: finalTextSse('文件已被其他人修改，我先不改动。') },
    );

    await startRun(env, '提议改标题');
    const approval = await once(env.bus, 'approval_requested');

    // 挂起审批期间，外部进程直接改写分镜文件（stamp 变化）。
    await writeFile(
      storyboardPath(env.projectDir),
      serializeStoryboard(fixtureStoryboard('外部改写标题')),
      'utf8',
    );

    await env.runtime.respondApproval({
      runId: approval.runId,
      toolCallId: approval.request.toolCallId,
      decision: 'approve',
    });
    const stale = await once(env.bus, 'approval_resolved', (event) => event.decision === 'stale');
    expect(stale.toolCallId).toBe(approval.request.toolCallId);

    // 磁盘保留外部改写内容，未被提议覆盖。
    const after = await readStoryboardText(env.projectDir);
    expect(after).toContain('外部改写标题');
    expect(after).not.toContain('提议的新标题');

    await once(env.bus, 'run_completed');

    const session: AgentSession = await env.runtime.getSession(PROJECT_ID, env.sessionId, TRACE_ID);
    const assistant = session.messages.find((message) => message.toolCalls !== undefined)!;
    expect(assistant.toolCalls![0]!.status).toBe('stale');
    expect(assistant.toolCalls![0]!.errorCode).toBe('AGENT_APPROVAL_STALE');

    const secondRequest = env.server.requests[1]!.body as { messages: Array<{ role: string; content?: string }> };
    const toolResult = secondRequest.messages.find((message) => message.role === 'tool');
    expect(toolResult?.content ?? '').toContain('AGENT_APPROVAL_STALE');
  });

  it('e. 运行中取消：run_cancelled，挂起审批作废，不记错误，会话消息 cancelled', async () => {
    const env = await buildEnv({ requestTimeoutMs: 2_000 });
    closedEnv.push(env);
    env.server.queue.push({ hold: true });

    const runId = await startRun(env, '卡住的任务');
    // 等待模型请求真正发出后再取消。
    await new Promise((resolve) => setTimeout(resolve, 150));
    // 取消需要等待挂起的 fetch 被传输层中止；个别 Node/undici 版本不会在 abort 后立即
    // reject，故给较宽窗口，避免把传输层中止延迟误判为超时。
    const terminal = Promise.race([
      once(env.bus, 'run_cancelled'),
      once(env.bus, 'run_failed'),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('未收到终止事件')), 8_000)),
    ]);
    const cancelRes = await env.runtime.cancelRun(runId);
    expect(cancelRes.cancelled).toBe(true);
    const terminalEvent = await terminal;

    expect(terminalEvent.type).toBe('run_cancelled');
    expect((terminalEvent as { runId: string }).runId).toBe(runId);
    expect(env.events.some((event) => event.type === 'run_failed')).toBe(false);

    const session: AgentSession = await env.runtime.getSession(PROJECT_ID, env.sessionId, TRACE_ID);
    const assistant = session.messages.find((message) => message.role === 'assistant');
    expect(assistant?.status).toBe('cancelled');
    expect(env.loggerRecords.some((record) => record.event === 'agent.tool_failed')).toBe(false);
  });

  it('f. 超过最大步数：AGENT_LIMIT_EXCEEDED', async () => {
    const env = await buildEnv();
    closedEnv.push(env);
    await env.runtime.updateConfig({ maxSteps: 2 }, TRACE_ID);
    // 模型每轮都返回只读工具调用，直到步数上限。
    env.server.queue.push(
      { sse: toolCallSse('call_1', 'list_scripts', {}) },
      { sse: toolCallSse('call_2', 'list_scripts', {}) },
    );

    await startRun(env, '反复列剧本');
    const failed = await once(env.bus, 'run_failed');
    expect(failed.errorCode).toBe('AGENT_LIMIT_EXCEEDED');
  });

  it('g. 会话重启恢复：消息保留；running 会话加载时归一化为 interrupted', async () => {
    const env = await buildEnv();
    closedEnv.push(env);
    env.server.queue.push(
      { sse: toolCallSse('call_1', 'read_script', { scriptId: SCRIPT_ID }) },
      { sse: finalTextSse('已读取剧本。') },
    );
    await startRun(env, '读剧本');
    await once(env.bus, 'run_completed');

    // 用新的 store 实例读取同一 userData 会话，消息仍在。
    const reopenedSessionStore = createAgentSessionStore({
      rootDir: path.join(env.userData, 'agent', 'sessions'),
      now: () => 1_700_000_001_000,
      newId: () => 'reopened',
    });
    const reopened = await reopenedSessionStore.get(PROJECT_ID, env.sessionId);
    expect(reopened).not.toBeNull();
    expect(reopened!.messages).toHaveLength(3);

    // 直接把会话文件改写为 running，再次读取应归一化为 interrupted（不重放）。
    const sessionFile = path.join(
      env.userData,
      'agent',
      'sessions',
      PROJECT_ID,
      `${env.sessionId}.json`,
    );
    const onDisk = JSON.parse(await readFile(sessionFile, 'utf8')) as AgentSession;
    await writeFile(
      sessionFile,
      `${JSON.stringify({ ...onDisk, status: 'running' }, null, 2)}\n`,
      'utf8',
    );
    const afterRestart = await reopenedSessionStore.get(PROJECT_ID, env.sessionId);
    expect(afterRestart!.status).toBe('interrupted');
  });

  it('h1. 401 映射 AGENT_AUTH_FAILED，日志只含白名单字段', async () => {
    const env = await buildEnv();
    closedEnv.push(env);
    env.server.queue.push({ status: 401, body: '{"error":"bad key"}' });

    await startRun(env, '需要鉴权的请求');
    const failed = await once(env.bus, 'run_failed');
    expect(failed.errorCode).toBe('AGENT_AUTH_FAILED');

    const modelFailures = env.loggerRecords.filter((record) => record.event === 'agent.model_request_failed');
    expect(modelFailures.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(env.loggerRecords);
    expect(serialized).not.toContain('test-key');
    expect(serialized).not.toContain(env.userData);
    expect(serialized).not.toContain(env.projectDir);
  });

  it('h2. 429 映射 AGENT_RATE_LIMITED', async () => {
    const env = await buildEnv();
    closedEnv.push(env);
    env.server.queue.push({ status: 429, body: '{"error":"slow down"}' });

    await startRun(env, '限流场景');
    const failed = await once(env.bus, 'run_failed');
    expect(failed.errorCode).toBe('AGENT_RATE_LIMITED');
  });

  it('h3. 单次请求超时映射 AGENT_REQUEST_TIMEOUT', async () => {
    const env = await buildEnv({ requestTimeoutMs: 300 });
    closedEnv.push(env);
    env.server.queue.push({ hold: true });

    await startRun(env, '超时场景');
    const failed = await once(env.bus, 'run_failed');
    expect(failed.errorCode).toBe('AGENT_REQUEST_TIMEOUT');
  });
});

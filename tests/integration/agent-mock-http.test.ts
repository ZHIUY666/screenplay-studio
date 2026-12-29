import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createOpenAiCompatibleProvider,
  testOpenAiCompatibleConnection,
  type FetchLike,
} from '../../src/main/agent/providers/openai-compatible';
import { AgentRequestError } from '../../src/main/agent/providers/errors';
import type { ChatModel } from '@application/agent/ports/chat-model';

type MockHandler = (req: { readonly method: string; readonly url: string; readonly body: unknown }) => {
  readonly status?: number;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly stream?: string;
  readonly hold?: boolean;
};

interface MockServer {
  readonly baseUrl: string;
  readonly server: Server;
  readonly requests: Array<{ readonly method: string; readonly url: string; readonly body: unknown }>;
  setHandler(handler: MockHandler): void;
  close(): Promise<void>;
}

async function startMockServer(): Promise<MockServer> {
  let handler: MockHandler = () => ({ status: 500, body: 'not configured' });
  const requests: MockServer['requests'] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      let body: unknown = undefined;
      if (raw.trim() !== '') {
        try {
          body = JSON.parse(raw) as unknown;
        } catch {
          body = raw;
        }
      }
      const record = { method: req.method ?? '', url: req.url ?? '', body };
      requests.push(record);
      let response: ReturnType<MockHandler>;
      try {
        response = handler(record);
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(String(error));
        return;
      }
      if (response.hold) {
        // 故意不结束响应，供取消 / 超时场景使用；close 时随套接字释放。
        return;
      }
      const headers: Record<string, string> = {
        'Content-Type': response.headers?.['Content-Type'] ?? 'application/json',
        ...response.headers,
      };
      res.writeHead(response.status ?? 200, headers);
      if (response.stream !== undefined) {
        res.end(response.stream);
      } else {
        res.end(response.body ?? '{}');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    server,
    requests,
    setHandler(next: MockHandler) {
      handler = next;
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

const servers: MockServer[] = [];

afterEach(async () => {
  for (const server of servers) await server.close();
  servers.length = 0;
});

async function startServer(): Promise<MockServer> {
  const server = await startMockServer();
  servers.push(server);
  return server;
}

function sseFrame(data: string): string {
  return `data: ${data}\n\n`;
}

function makeRequest(model: ChatModel, overrides: Partial<Parameters<ChatModel['streamChat']>[0]> = {}) {
  return model.streamChat({
    baseUrl: 'http://127.0.0.1:0/v1',
    apiKey: 'test-key',
    model: 'mock-model',
    messages: [{ role: 'user', content: 'ping' }],
    tools: [],
    signal: new AbortController().signal,
    timeoutMs: 5_000,
    ...overrides,
  });
}

async function collectEvents(stream: AsyncIterable<unknown>): Promise<unknown[]> {
  const events: unknown[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe('OpenAI 兼容 Provider（本地 mock HTTP）', () => {
  it('流式文本：逐段 content 拼接，结束发出 finish', async () => {
    const server = await startServer();
    const provider = createOpenAiCompatibleProvider({ fetchImpl: globalThis.fetch as FetchLike });
    server.setHandler(() => ({
      stream:
        sseFrame(JSON.stringify({ choices: [{ delta: { content: '你好' } }] })) +
        sseFrame(JSON.stringify({ choices: [{ delta: { content: '，世界' } }] })) +
        sseFrame('[DONE]'),
    }));

    const stream = makeRequest(provider, { baseUrl: server.baseUrl });
    const events = await collectEvents(stream);
    const text = events
      .filter((event) => (event as { type: string }).type === 'text-delta')
      .map((event) => (event as { delta: string }).delta)
      .join('');
    expect(text).toBe('你好，世界');
    const finish = events.find((event) => (event as { type: string }).type === 'finish');
    expect(finish).not.toBeUndefined();
  });

  it('tool_calls 增量分片拼接：id/name 首片携带，arguments 跨片累积', async () => {
    const server = await startServer();
    const provider = createOpenAiCompatibleProvider({ fetchImpl: globalThis.fetch as FetchLike });
    server.setHandler(() => ({
      stream:
        sseFrame(
          JSON.stringify({
            choices: [
              { delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_storyboard', arguments: '{"script' } }] } },
            ],
          }),
        ) +
        sseFrame(
          JSON.stringify({
            choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'Id":"sp_1"}' } }] } }],
          }),
        ) +
        sseFrame(
          JSON.stringify({
            choices: [
              { delta: { tool_calls: [{ index: 1, id: 'c2', function: { name: 'project_info', arguments: '{}' } }] } },
            ],
          }),
        ) +
        sseFrame('[DONE]'),
    }));

    const stream = makeRequest(provider, { baseUrl: server.baseUrl });
    const events = await collectEvents(stream);
    const toolDeltas = events.filter(
      (event) => (event as { type: string }).type === 'tool-call-delta',
    ) as Array<{ index: number; id?: string; name?: string; argumentsDelta?: string }>;
    expect(toolDeltas).toHaveLength(2);
    const first = toolDeltas.find((entry) => entry.index === 0)!;
    expect(first.id).toBe('c1');
    expect(first.name).toBe('read_storyboard');
    expect(first.argumentsDelta).toBe('{"scriptId":"sp_1"}');
    const second = toolDeltas.find((entry) => entry.index === 1)!;
    expect(second.name).toBe('project_info');
    expect(second.argumentsDelta).toBe('{}');
  });

  it.each([
    [401, 'AGENT_AUTH_FAILED'],
    [403, 'AGENT_AUTH_FAILED'],
    [429, 'AGENT_RATE_LIMITED'],
    [500, 'AGENT_NETWORK_FAILED'],
  ])('HTTP %s 映射为 %s', async (status, expectedCode) => {
    const server = await startServer();
    const provider = createOpenAiCompatibleProvider({ fetchImpl: globalThis.fetch as FetchLike });
    server.setHandler(() => ({ status, body: '{"error":"boom"}' }));
    await expect(collectEvents(makeRequest(provider, { baseUrl: server.baseUrl }))).rejects.toMatchObject({
      code: expectedCode,
    });
  });

  it('请求超时映射为 AGENT_REQUEST_TIMEOUT', async () => {
    const server = await startServer();
    const provider = createOpenAiCompatibleProvider({ fetchImpl: globalThis.fetch as FetchLike });
    server.setHandler(() => ({ hold: true }));
    await expect(
      collectEvents(
        makeRequest(provider, { baseUrl: server.baseUrl, timeoutMs: 60 }),
      ),
    ).rejects.toMatchObject({ code: 'AGENT_REQUEST_TIMEOUT' });
  });

  it('非法 SSE 响应映射为 AGENT_PROVIDER_INVALID_RESPONSE', async () => {
    const server = await startServer();
    const provider = createOpenAiCompatibleProvider({ fetchImpl: globalThis.fetch as FetchLike });
    server.setHandler(() => ({ stream: 'data: {这不是合法 JSON\n\n' }));
    await expect(
      collectEvents(makeRequest(provider, { baseUrl: server.baseUrl })),
    ).rejects.toMatchObject({ code: 'AGENT_PROVIDER_INVALID_RESPONSE' });
  });

  it('外部 AbortSignal 取消请求抛出 AbortError（不映射为超时）', async () => {
    const server = await startServer();
    const provider = createOpenAiCompatibleProvider({ fetchImpl: globalThis.fetch as FetchLike });
    server.setHandler(() => ({ hold: true }));
    const controller = new AbortController();
    const stream = makeRequest(provider, { baseUrl: server.baseUrl, signal: controller.signal });
    const pending = collectEvents(stream);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('testOpenAiCompatibleConnection：成功返回 latencyMs，401 映射鉴权错误', async () => {
    const server = await startServer();
    const fetchImpl = globalThis.fetch as FetchLike;
    server.setHandler(() => ({ body: JSON.stringify({ choices: [{ index: 0 }] }) }));
    await expect(
      testOpenAiCompatibleConnection({ fetchImpl, baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }),
    ).resolves.toMatchObject({ latencyMs: expect.any(Number) });

    server.setHandler(() => ({ status: 401, body: '{"error":"bad key"}' }));
    await expect(
      testOpenAiCompatibleConnection({ fetchImpl, baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }),
    ).rejects.toBeInstanceOf(AgentRequestError);
  });

  it('testOpenAiCompatibleConnection：响应缺少 choices 映射为非法响应', async () => {
    const server = await startServer();
    server.setHandler(() => ({ body: JSON.stringify({ hello: 'world' }) }));
    await expect(
      testOpenAiCompatibleConnection({
        fetchImpl: globalThis.fetch as FetchLike,
        baseUrl: server.baseUrl,
        apiKey: 'k',
        model: 'm',
      }),
    ).rejects.toMatchObject({ code: 'AGENT_PROVIDER_INVALID_RESPONSE' });
  });
});

import type {
  ChatCompletionRequest,
  ChatMessage,
  ChatModel,
  ChatStreamEvent,
  ChatToolDefinition,
} from '@application/agent/ports/chat-model';
import { createSseParser, ToolCallAccumulator } from '../sse';
import { AgentRequestError, isAbortLikeError } from './errors';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface OpenAiCompatibleOptions {
  readonly fetchImpl: FetchLike;
  /** 单次模型请求超时（毫秒）；默认 60s。 */
  readonly defaultTimeoutMs?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

function chatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`;
}

function mapMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === 'assistant') {
    return {
      role: 'assistant',
      content: message.content ?? '',
      ...(message.tool_calls !== undefined && message.tool_calls.length > 0
        ? { tool_calls: message.tool_calls }
        : {}),
    };
  }
  if (message.role === 'tool') {
    return {
      role: 'tool',
      tool_call_id: message.tool_call_id,
      ...(message.name !== undefined ? { name: message.name } : {}),
      content: message.content,
    };
  }
  return { role: message.role, content: message.content };
}

function buildHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey.trim() !== '') headers.Authorization = `Bearer ${apiKey.trim()}`;
  return headers;
}

function mapHttpStatus(status: number): AgentRequestErrorCodeLike {
  if (status === 401 || status === 403) return 'AGENT_AUTH_FAILED';
  if (status === 429) return 'AGENT_RATE_LIMITED';
  if (status >= 500) return 'AGENT_NETWORK_FAILED';
  return 'AGENT_PROVIDER_INVALID_RESPONSE';
}

type AgentRequestErrorCodeLike =
  | 'AGENT_AUTH_FAILED'
  | 'AGENT_RATE_LIMITED'
  | 'AGENT_NETWORK_FAILED'
  | 'AGENT_PROVIDER_INVALID_RESPONSE';

interface StreamState {
  finishReason: string | null;
  usage: { inputTokens?: number; outputTokens?: number } | undefined;
}

function parseChunk(
  json: unknown,
  emit: (event: ChatStreamEvent) => void,
  state: StreamState,
): void {
  if (typeof json !== 'object' || json === null) {
    throw new AgentRequestError('AGENT_PROVIDER_INVALID_RESPONSE', '响应片段不是 JSON 对象');
  }
  const record = json as Record<string, unknown>;
  if (record.error !== undefined) {
    throw new AgentRequestError('AGENT_PROVIDER_INVALID_RESPONSE', '模型服务返回错误片段');
  }
  const usageRaw = record.usage;
  if (typeof usageRaw === 'object' && usageRaw !== null) {
    const usage = usageRaw as Record<string, unknown>;
    state.usage = {
      ...(typeof usage.prompt_tokens === 'number' ? { inputTokens: usage.prompt_tokens } : {}),
      ...(typeof usage.completion_tokens === 'number'
        ? { outputTokens: usage.completion_tokens }
        : {}),
    };
  }
  const choices = record.choices;
  if (!Array.isArray(choices) || choices.length === 0) return;
  const choice = choices[0] as Record<string, unknown>;
  if (typeof choice.finish_reason === 'string') state.finishReason = choice.finish_reason;
  const delta = choice.delta;
  if (typeof delta !== 'object' || delta === null) return;
  const deltaRecord = delta as Record<string, unknown>;
  if (typeof deltaRecord.content === 'string' && deltaRecord.content !== '') {
    emit({ type: 'text-delta', delta: deltaRecord.content });
  }
  const toolCalls = deltaRecord.tool_calls;
  if (Array.isArray(toolCalls)) {
    for (const rawCall of toolCalls) {
      if (typeof rawCall !== 'object' || rawCall === null) continue;
      const call = rawCall as Record<string, unknown>;
      const index = typeof call.index === 'number' ? call.index : 0;
      const fn =
        typeof call.function === 'object' && call.function !== null
          ? (call.function as Record<string, unknown>)
          : {};
      emit({
        type: 'tool-call-delta',
        index,
        ...(typeof call.id === 'string' ? { id: call.id } : {}),
        ...(typeof fn.name === 'string' ? { name: fn.name } : {}),
        ...(typeof fn.arguments === 'string' ? { argumentsDelta: fn.arguments } : {}),
      });
    }
  }
}

export function createOpenAiCompatibleProvider(options: OpenAiCompatibleOptions): ChatModel {
  const { fetchImpl } = options;
  const defaultTimeout = options.defaultTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

  return {
    async *streamChat(request: ChatCompletionRequest): AsyncIterable<ChatStreamEvent> {
      if (request.baseUrl.trim() === '' || request.model.trim() === '') {
        throw new AgentRequestError('AGENT_NOT_CONFIGURED', '缺少 Base URL 或模型');
      }
      const controller = new AbortController();
      let timedOut = false;
      const onExternalAbort = (): void => controller.abort();
      if (request.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      request.signal.addEventListener('abort', onExternalAbort, { once: true });
      const timeoutMs = request.timeoutMs > 0 ? request.timeoutMs : defaultTimeout;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      const body = {
        model: request.model,
        messages: request.messages.map(mapMessage),
        tools: request.tools.map((tool: ChatToolDefinition) => tool),
        tool_choice: 'auto',
        stream: true,
      };

      let response: Response;
      try {
        response = await fetchImpl(chatCompletionsUrl(request.baseUrl), {
          method: 'POST',
          headers: buildHeaders(request.apiKey),
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (error) {
        clearTimeout(timer);
        request.signal.removeEventListener('abort', onExternalAbort);
        if (request.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        if (timedOut) throw new AgentRequestError('AGENT_REQUEST_TIMEOUT', '模型请求超时');
        if (isAbortLikeError(error)) throw new DOMException('Aborted', 'AbortError');
        throw new AgentRequestError('AGENT_NETWORK_FAILED', '无法连接模型服务');
      }

      try {
        if (!response.ok) {
          throw new AgentRequestError(mapHttpStatus(response.status), `HTTP ${response.status}`);
        }
        const stream = response.body;
        if (stream === null) {
          throw new AgentRequestError('AGENT_PROVIDER_INVALID_RESPONSE', '响应缺少正文流');
        }
        const reader = stream.getReader();
        const decoder = new TextDecoder();
        const accumulator = new ToolCallAccumulator();
        const state: StreamState = { finishReason: null, usage: undefined };
        let doneSeen = false;

        // 因 generator 不能从回调内 yield，这里用队列缓冲本轮解析出的事件。
        const emitted: ChatStreamEvent[] = [];
        const handleData = (data: string): void => {
          const trimmed = data.trim();
          if (trimmed === '') return;
          if (trimmed === '[DONE]') {
            doneSeen = true;
            return;
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(trimmed) as unknown;
          } catch {
            throw new AgentRequestError('AGENT_PROVIDER_INVALID_RESPONSE', 'SSE 数据不是合法 JSON');
          }
          parseChunk(parsed, (event) => {
            if (event.type === 'tool-call-delta') {
              accumulator.addDelta(event);
            } else if (event.type === 'text-delta') {
              emitted.push(event);
            }
          }, state);
        };

        const parser = createSseParser((data) => {
          handleData(data);
        });

        while (!doneSeen) {
          let chunk: ReadableStreamReadResult<Uint8Array>;
          try {
            chunk = await reader.read();
          } catch (error) {
            if (request.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            if (timedOut) throw new AgentRequestError('AGENT_REQUEST_TIMEOUT', '模型请求超时');
            if (isAbortLikeError(error)) throw new DOMException('Aborted', 'AbortError');
            throw new AgentRequestError('AGENT_NETWORK_FAILED', '读取模型响应流失败');
          }
          if (chunk.done) break;
          parser.feed(decoder.decode(chunk.value, { stream: true }));
          while (emitted.length > 0) {
            yield emitted.shift()!;
          }
          if (doneSeen) break;
        }
        parser.feed(decoder.decode());
        parser.flush();
        while (emitted.length > 0) {
          yield emitted.shift()!;
        }
        // 流结束时才发出累计的 tool_calls（增量分片已全部拼接）。
        for (const draft of accumulator.finish()) {
          yield {
            type: 'tool-call-delta',
            index: draft.index,
            id: draft.id,
            name: draft.name,
            argumentsDelta: draft.arguments,
          };
        }
        yield {
          type: 'finish',
          finishReason: state.finishReason,
          ...(state.usage !== undefined ? { usage: state.usage } : {}),
        };
      } finally {
        clearTimeout(timer);
        request.signal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

/** 测试连接：发送非流式最小请求，校验端点/密钥/模型可用。 */
export async function testOpenAiCompatibleConnection(input: {
  readonly fetchImpl: FetchLike;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly timeoutMs?: number;
}): Promise<{ readonly latencyMs: number }> {
  if (input.baseUrl.trim() === '' || input.model.trim() === '') {
    throw new AgentRequestError('AGENT_NOT_CONFIGURED', '缺少 Base URL 或模型');
  }
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, input.timeoutMs ?? 15_000);
  const startedAt = Date.now();
  try {
    let response: Response;
    try {
      response = await input.fetchImpl(chatCompletionsUrl(input.baseUrl), {
        method: 'POST',
        headers: buildHeaders(input.apiKey),
        body: JSON.stringify({
          model: input.model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          stream: false,
        }),
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) throw new AgentRequestError('AGENT_REQUEST_TIMEOUT', '连接测试超时');
      if (isAbortLikeError(error)) throw new AgentRequestError('AGENT_REQUEST_TIMEOUT', '连接测试超时');
      throw new AgentRequestError('AGENT_NETWORK_FAILED', '无法连接模型服务');
    }
    if (!response.ok) {
      throw new AgentRequestError(mapHttpStatus(response.status), `HTTP ${response.status}`);
    }
    let parsed: unknown;
    try {
      parsed = (await response.json()) as unknown;
    } catch {
      throw new AgentRequestError('AGENT_PROVIDER_INVALID_RESPONSE', '连接测试响应不是合法 JSON');
    }
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as { choices?: unknown }).choices)) {
      throw new AgentRequestError('AGENT_PROVIDER_INVALID_RESPONSE', '连接测试响应缺少 choices');
    }
    return { latencyMs: Math.max(0, Date.now() - startedAt) };
  } finally {
    clearTimeout(timer);
  }
}
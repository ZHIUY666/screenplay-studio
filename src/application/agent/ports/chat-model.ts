/** Agent 模型端口：OpenAI 兼容 Chat Completions 流式对话抽象。 */

export interface ChatToolDefinition {
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: Record<string, unknown>;
  };
}

export interface ChatToolCall {
  readonly id: string;
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly arguments: string;
  };
}

export interface ChatToolResultMessage {
  readonly role: 'tool';
  readonly tool_call_id: string;
  readonly name?: string;
  readonly content: string;
}

export interface ChatAssistantMessage {
  readonly role: 'assistant';
  readonly content: string | null;
  readonly tool_calls?: readonly ChatToolCall[];
}

export interface ChatUserMessage {
  readonly role: 'user' | 'system';
  readonly content: string;
}

export type ChatMessage =
  | ChatUserMessage
  | ChatAssistantMessage
  | ChatToolResultMessage;

export interface ChatCompletionRequest {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly tools: readonly ChatToolDefinition[];
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
}

export type ChatStreamEvent =
  | { readonly type: 'text-delta'; readonly delta: string }
  | {
      readonly type: 'tool-call-delta';
      readonly index: number;
      readonly id?: string;
      readonly name?: string;
      readonly argumentsDelta?: string;
    }
  | {
      readonly type: 'finish';
      readonly finishReason: string | null;
      readonly usage?: { readonly inputTokens?: number; readonly outputTokens?: number };
    };

export interface ChatModel {
  streamChat(request: ChatCompletionRequest): AsyncIterable<ChatStreamEvent>;
}
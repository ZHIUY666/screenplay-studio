/**
 * 纯 SSE 解析模块（不依赖 Electron / Node 流）：
 * 逐块喂入文本，按空行切分事件，合并多行 `data:`，忽略注释行，支持 CRLF 跨块边界。
 */
export type SseEventHandler = (data: string, event: string | null) => void;

export interface SseParser {
  feed(chunk: string): void;
  flush(): void;
}

export function createSseParser(onEvent: SseEventHandler): SseParser {
  let buffer = '';
  let dataLines: string[] = [];
  let eventName: string | null = null;

  function dispatch(): void {
    if (dataLines.length === 0) {
      eventName = null;
      return;
    }
    const data = dataLines.join('\n');
    const event = eventName;
    dataLines = [];
    eventName = null;
    onEvent(data, event);
  }

  function processLine(rawLine: string): void {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') {
      dataLines.push(value);
    } else if (field === 'event') {
      eventName = value;
    }
    // id / retry 等字段忽略。
  }

  return {
    feed(chunk: string): void {
      buffer += chunk;
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        processLine(line);
        newlineIndex = buffer.indexOf('\n');
      }
    },
    flush(): void {
      if (buffer.length > 0) {
        processLine(buffer);
        buffer = '';
      }
      dispatch();
    },
  };
}

export interface StreamedToolCallDraft {
  readonly index: number;
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

/** 增量累积 tool_calls（OpenAI 流式 delta 按 index 分片，id/name 仅首个分片携带）。 */
export class ToolCallAccumulator {
  private readonly drafts = new Map<number, { id: string; name: string; arguments: string }>();

  addDelta(delta: {
    readonly index: number;
    readonly id?: string | undefined;
    readonly name?: string | undefined;
    readonly argumentsDelta?: string | undefined;
  }): void {
    const current = this.drafts.get(delta.index) ?? { id: '', name: '', arguments: '' };
    this.drafts.set(delta.index, {
      id: delta.id !== undefined && delta.id !== '' ? delta.id : current.id,
      name: delta.name !== undefined && delta.name !== '' ? delta.name : current.name,
      arguments: current.arguments + (delta.argumentsDelta ?? ''),
    });
  }

  finish(): StreamedToolCallDraft[] {
    return [...this.drafts.entries()]
      .sort(([a], [b]) => a - b)
      .map(([index, draft]) => ({ index, ...draft }));
  }

  get size(): number {
    return this.drafts.size;
  }
}
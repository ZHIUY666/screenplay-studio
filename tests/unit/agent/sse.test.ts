import { describe, expect, it } from 'vitest';
import { createSseParser, ToolCallAccumulator } from '../../../src/main/agent/sse';

interface CapturedEvent {
  readonly data: string;
  readonly event: string | null;
}

/** 收集 SSE 解析出的事件。 */
function collectEvents() {
  const events: CapturedEvent[] = [];
  const parser = createSseParser((data, event) => events.push({ data, event }));
  return { events, parser };
}

describe('SSE 分块解析（createSseParser）', () => {
  it('解析单行 data 事件并剥离前导空格', () => {
    const { events, parser } = collectEvents();
    parser.feed('data: {"text": "你好"}\n\n');
    parser.flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toBe('{"text": "你好"}');
    expect(events[0]!.event).toBeNull();
  });

  it('支持 CRLF 行尾', () => {
    const { events, parser } = collectEvents();
    parser.feed('data: 第一行\r\n\r\n');
    parser.flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toBe('第一行');
  });

  it('合并多行 data（按 \\n 连接）', () => {
    const { events, parser } = collectEvents();
    parser.feed('data: line one\ndata: line two\n\n');
    parser.flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toBe('line one\nline two');
  });

  it('处理跨块边界的行（先喂半行，再喂剩余部分）', () => {
    const { events, parser } = collectEvents();
    parser.feed('data: 跨');
    parser.feed('块文本\n\n');
    parser.flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toBe('跨块文本');
  });

  it('忽略注释行（以冒号开头）', () => {
    const { events, parser } = collectEvents();
    parser.feed(': ping keep-alive\ndata: 真实内容\n\n');
    parser.flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toBe('真实内容');
  });

  it('识别 event 字段并随 data 一起派发', () => {
    const { events, parser } = collectEvents();
    parser.feed('event: delta\ndata: 片段\n\n');
    parser.flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.event).toBe('delta');
    expect(events[0]!.data).toBe('片段');
  });

  it('flush 派发尚未以空行结束的尾部事件', () => {
    const { events, parser } = collectEvents();
    parser.feed('data: 尾部未闭合');
    parser.flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toBe('尾部未闭合');
  });

  it('空事件（无 data）不派发', () => {
    const { events, parser } = collectEvents();
    parser.feed(': 仅注释\n\n');
    parser.flush();
    expect(events).toHaveLength(0);
  });

  it('多个事件依次派发', () => {
    const { events, parser } = collectEvents();
    parser.feed('data: 一\n\ndata: 二\n\n');
    parser.flush();
    expect(events.map((entry) => entry.data)).toEqual(['一', '二']);
  });
});

describe('工具调用增量累积（ToolCallAccumulator）', () => {
  it('拼接分片的 id/name/arguments，并按 index 排序', () => {
    const accumulator = new ToolCallAccumulator();
    // 第 1 个调用：首片携带 id/name，arguments 分两片到达。
    accumulator.addDelta({ index: 0, id: 'call_1', name: 'read_storyboard', argumentsDelta: '{"script' });
    accumulator.addDelta({ index: 0, argumentsDelta: 'Id": "sp_1"}' });
    // 第 2 个调用：乱序到达。
    accumulator.addDelta({ index: 1, id: 'call_2', name: 'set_storyboard_title', argumentsDelta: '{"title": "新标题"}' });

    expect(accumulator.size).toBe(2);
    const drafts = accumulator.finish();
    expect(drafts).toHaveLength(2);
    expect(drafts[0]!.index).toBe(0);
    expect(drafts[0]!.id).toBe('call_1');
    expect(drafts[0]!.name).toBe('read_storyboard');
    expect(drafts[0]!.arguments).toBe('{"scriptId": "sp_1"}');
    expect(drafts[1]!.index).toBe(1);
    expect(drafts[1]!.id).toBe('call_2');
    expect(drafts[1]!.name).toBe('set_storyboard_title');
    expect(drafts[1]!.arguments).toBe('{"title": "新标题"}');
  });

  it('后续分片不覆盖首片已携带的 id/name', () => {
    const accumulator = new ToolCallAccumulator();
    accumulator.addDelta({ index: 0, id: 'call_x', name: 'list_scripts', argumentsDelta: '{}' });
    accumulator.addDelta({ index: 0, id: '', name: '', argumentsDelta: '' });
    const [draft] = accumulator.finish();
    expect(draft!.id).toBe('call_x');
    expect(draft!.name).toBe('list_scripts');
    expect(draft!.arguments).toBe('{}');
  });

  it('空 argumentsDelta 不累积', () => {
    const accumulator = new ToolCallAccumulator();
    accumulator.addDelta({ index: 0, id: 'call_y', name: 'project_info' });
    accumulator.addDelta({ index: 0, argumentsDelta: '' });
    const [draft] = accumulator.finish();
    expect(draft!.arguments).toBe('');
  });
});

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROTOCOL_VERSION,
  PROTOCOL_ERROR,
  buildErrorResponse,
  buildResultResponse,
  decodeFrame,
  resolveProtocolVersion,
} from '@mcp/protocol';
import { TOOLS, findTool } from '@mcp/tools';

const EXPECTED_TOOL_NAMES = [
  'project_info',
  'list_scripts',
  'read_script',
  'list_storyboards',
  'read_storyboard',
  'create_storyboard',
  'set_storyboard_title',
  'add_shot',
  'add_shots',
  'update_shot',
  'delete_shots',
  'move_shots',
  'renumber_shots',
  'breakdown_scene',
  'import_storyboard',
  'export_storyboard',
] as const;

describe('decodeFrame 行帧解析', () => {
  it('合法请求解码为 request', () => {
    const frame = decodeFrame(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }));
    expect(frame.kind).toBe('request');
    if (frame.kind === 'request') {
      expect(frame.request.id).toBe(1);
      expect(frame.request.method).toBe('ping');
    }
  });

  it('无 id 的帧解码为 notification', () => {
    const frame = decodeFrame(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    );
    expect(frame.kind).toBe('notification');
  });

  it('非法 JSON 返回 -32700', () => {
    const frame = decodeFrame('{not-json');
    expect(frame.kind).toBe('protocolError');
    if (frame.kind === 'protocolError') {
      expect(frame.code).toBe(PROTOCOL_ERROR.PARSE_ERROR);
      expect(frame.id).toBeNull();
    }
  });

  it('非对象返回 -32600', () => {
    for (const bad of ['[1,2]', '42', '"text"', 'null']) {
      const frame = decodeFrame(bad);
      expect(frame.kind).toBe('protocolError');
      if (frame.kind === 'protocolError') expect(frame.code).toBe(PROTOCOL_ERROR.INVALID_REQUEST);
    }
  });

  it('缺 method 返回 -32600', () => {
    const frame = decodeFrame(JSON.stringify({ jsonrpc: '2.0', id: 9, params: {} }));
    expect(frame.kind).toBe('protocolError');
    if (frame.kind === 'protocolError') {
      expect(frame.code).toBe(PROTOCOL_ERROR.INVALID_REQUEST);
      expect(frame.id).toBe(9);
    }
  });

  it('jsonrpc 版本不符返回 -32600', () => {
    const frame = decodeFrame(JSON.stringify({ jsonrpc: '1.0', id: 1, method: 'ping' }));
    expect(frame.kind).toBe('protocolError');
    if (frame.kind === 'protocolError') expect(frame.code).toBe(PROTOCOL_ERROR.INVALID_REQUEST);
  });

  it('params 缺省视为 undefined', () => {
    const frame = decodeFrame(JSON.stringify({ id: 'a', method: 'ping' }));
    expect(frame.kind).toBe('request');
    if (frame.kind === 'request') expect(frame.request.params).toBeUndefined();
  });
});

describe('resolveProtocolVersion', () => {
  it('支持的版本原样回显', () => {
    expect(resolveProtocolVersion('2025-06-18')).toBe('2025-06-18');
  });
  it('未知版本回退默认版本', () => {
    expect(resolveProtocolVersion('1999-01-01')).toBe(DEFAULT_PROTOCOL_VERSION);
  });
  it('非字符串回退默认版本', () => {
    expect(resolveProtocolVersion(42)).toBe(DEFAULT_PROTOCOL_VERSION);
    expect(resolveProtocolVersion(undefined)).toBe(DEFAULT_PROTOCOL_VERSION);
  });
});

describe('响应构造', () => {
  it('成功响应带 jsonrpc 与 id', () => {
    const response = buildResultResponse(7, { ok: true });
    expect(response).toEqual({ jsonrpc: '2.0', id: 7, result: { ok: true } });
  });
  it('错误响应带 code/message，details 可选', () => {
    const response = buildErrorResponse(3, -32601, '未知方法');
    expect(response).toEqual({
      jsonrpc: '2.0',
      id: 3,
      error: { code: -32601, message: '未知方法' },
    });
    const withDetails = buildErrorResponse(3, -32602, '参数非法', { a: 1 });
    expect(withDetails.error).toEqual({ code: -32602, message: '参数非法', details: { a: 1 } });
  });
});

describe('工具注册表', () => {
  it('包含全部 16 个固定工具，无遗漏', () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual([...EXPECTED_TOOL_NAMES]);
  });

  it('每个工具的 inputSchema 关闭 additionalProperties', () => {
    for (const tool of TOOLS) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(typeof tool.inputSchema.properties).toBe('object');
    }
  });

  it('findTool 命中与未命中', () => {
    expect(findTool('read_script')?.name).toBe('read_script');
    expect(findTool('does_not_exist')).toBeUndefined();
  });
});

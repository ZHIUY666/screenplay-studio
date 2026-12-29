/**
 * MCP 协议层：JSON-RPC 2.0 行帧解码、响应构造与协议版本协商。
 * 本模块只做纯函数处理，不触碰 stdin/stdout 与文件系统，便于单测。
 */

/** 服务端声明支持的 MCP 协议版本集合。 */
export const SUPPORTED_PROTOCOL_VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18'] as const;

/** 客户端请求版本不受支持时回退的默认版本。 */
export const DEFAULT_PROTOCOL_VERSION = '2024-11-05';

/** JSON-RPC 协议级错误码（规范固定值，禁止改动）。 */
export const PROTOCOL_ERROR = {
  /** 无法解析 JSON。 */
  PARSE_ERROR: -32700,
  /** 请求不是合法的 JSON-RPC 对象。 */
  INVALID_REQUEST: -32600,
  /** 未知方法。 */
  METHOD_NOT_FOUND: -32601,
  /** 参数结构非法（如缺 name、arguments 不是对象）。 */
  INVALID_PARAMS: -32602,
} as const;

/** JSON-RPC 请求 id：字符串、数字或 null；通知无 id。 */
export type JsonRpcId = string | number | null;

/** 一条带 id 的请求。 */
export interface JsonRpcRequest {
  readonly id: JsonRpcId;
  readonly method: string;
  readonly params: unknown;
}

/** 一条无 id 的通知（不产生任何响应）。 */
export interface JsonRpcNotification {
  readonly method: string;
  readonly params: unknown;
}

/** 解码结果：请求 / 通知 / 协议错误三选一。 */
export type DecodedFrame =
  | { readonly kind: 'request'; readonly request: JsonRpcRequest }
  | { readonly kind: 'notification'; readonly notification: JsonRpcNotification }
  | {
      readonly kind: 'protocolError';
      readonly code: number;
      readonly message: string;
      readonly id: JsonRpcId;
    };

/** 归一化 id：非字符串/数字视为 null。 */
function normalizeId(raw: unknown): JsonRpcId {
  if (typeof raw === 'string' || typeof raw === 'number') return raw;
  return null;
}

/**
 * 把一行 stdin 文本解码为协议帧。
 *
 * @param line 一行 JSON（兼容 \r\n 由调用方裁剪）。
 * @returns 解码后的帧；JSON 非法 / 结构非法 / 缺 method / jsonrpc 版本不符时返回协议错误。
 */
export function decodeFrame(line: string): DecodedFrame {
  let raw: unknown;
  try {
    raw = JSON.parse(line) as unknown;
  } catch {
    return {
      kind: 'protocolError',
      code: PROTOCOL_ERROR.PARSE_ERROR,
      message: '请求不是合法 JSON',
      id: null,
    };
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      kind: 'protocolError',
      code: PROTOCOL_ERROR.INVALID_REQUEST,
      message: '请求必须是 JSON 对象',
      id: null,
    };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.jsonrpc !== undefined && obj.jsonrpc !== '2.0') {
    return {
      kind: 'protocolError',
      code: PROTOCOL_ERROR.INVALID_REQUEST,
      message: 'jsonrpc 版本不受支持',
      id: normalizeId(obj.id),
    };
  }

  if (typeof obj.method !== 'string' || obj.method.trim() === '') {
    return {
      kind: 'protocolError',
      code: PROTOCOL_ERROR.INVALID_REQUEST,
      message: '缺少合法 method',
      id: normalizeId(obj.id),
    };
  }

  const params = 'params' in obj ? obj.params : undefined;
  const hasId = 'id' in obj;

  if (hasId) {
    return {
      kind: 'request',
      request: { id: normalizeId(obj.id), method: obj.method, params },
    };
  }
  return {
    kind: 'notification',
    notification: { method: obj.method, params },
  };
}

/** 成功结果响应。 */
export function buildResultResponse(id: JsonRpcId, result: unknown): Record<string, unknown> {
  return { jsonrpc: '2.0', id, result };
}

/** 协议错误响应。`details` 可选，携带诊断明细。 */
export function buildErrorResponse(
  id: JsonRpcId,
  code: number,
  message: string,
  details?: unknown,
): Record<string, unknown> {
  const error: Record<string, unknown> = { code, message };
  if (details !== undefined) error.details = details;
  return { jsonrpc: '2.0', id, error };
}

/**
 * 协议版本协商：优先回显客户端请求版本；不在支持集合内则回退默认版本。
 *
 * @param requested 客户端 `initialize.params.protocolVersion`（未知类型安全兜底）。
 * @returns 协商后的协议版本字符串。
 */
export function resolveProtocolVersion(requested: unknown): string {
  if (typeof requested !== 'string') return DEFAULT_PROTOCOL_VERSION;
  return (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : DEFAULT_PROTOCOL_VERSION;
}

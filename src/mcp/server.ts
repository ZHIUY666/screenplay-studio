import { createInterface, type ReadLine } from 'node:readline';
import type { Writable } from 'node:stream';
import {
  PROTOCOL_ERROR,
  buildErrorResponse,
  buildResultResponse,
  decodeFrame,
  resolveProtocolVersion,
} from './protocol';
import { McpError, type McpErrorCode } from './errors';
import { findTool, TOOLS, type McpContext, type ToolDefinition } from './tools';

/** 服务端身份信息（稳定契约）。 */
const SERVER_INFO = { name: 'paper-studio-mcp', version: '0.1.0' } as const;

/** tools/call 成功结果形状。 */
interface CallSuccess {
  readonly content: readonly { readonly type: 'text'; readonly text: string }[];
  readonly structuredContent: unknown;
  readonly isError: false;
}

/** tools/call 业务错误结果形状。 */
interface CallFailure {
  readonly content: readonly { readonly type: 'text'; readonly text: string }[];
  readonly structuredContent: {
    readonly error: {
      readonly code: McpErrorCode;
      readonly message: string;
      readonly details?: unknown;
    };
  };
  readonly isError: true;
}

function businessErrorBody(code: McpErrorCode, message: string, details?: unknown) {
  const error: { code: McpErrorCode; message: string; details?: unknown } = { code, message };
  if (details !== undefined) error.details = details;
  return { error };
}

function successResult(structuredContent: unknown): CallSuccess {
  return {
    content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    structuredContent,
    isError: false,
  };
}

function failureResult(code: McpErrorCode, message: string, details?: unknown): CallFailure {
  const body = businessErrorBody(code, message, details);
  return {
    content: [{ type: 'text', text: JSON.stringify(body) }],
    structuredContent: body,
    isError: true,
  };
}

export interface McpServerDeps {
  readonly context: McpContext;
  /** 可注入的标准输入（默认 process.stdin）。 */
  readonly stdin: NodeJS.ReadableStream;
  /** 可注入的标准输出（默认 process.stdout）。 */
  readonly stdout: Writable;
  /** 可选的错误输出（默认 process.stderr）；仅写日志，不污染 stdout。 */
  readonly stderr?: Writable;
}

/**
 * 启动 stdio MCP 服务器。同一进程内串行处理工具调用（Promise 队列），
 * 保证每次写入前项目状态一致；stdout 只输出协议响应，日志写 stderr。
 *
 * @returns stdin 关闭后 resolve。
 */
export function startMcpServer(deps: McpServerDeps): Promise<void> {
  const { context, stdin, stdout } = deps;
  const stderr = deps.stderr ?? process.stderr;

  const rl: ReadLine = createInterface({ input: stdin, terminal: false });
  let queue: Promise<void> = Promise.resolve();

  const writeResponse = (response: Record<string, unknown>): void => {
    stdout.write(`${JSON.stringify(response)}\n`);
  };

  const dispatch = async (method: string, params: unknown): Promise<unknown> => {
    switch (method) {
      case 'initialize': {
        const requested =
          typeof params === 'object' && params !== null && !Array.isArray(params)
            ? (params as Record<string, unknown>).protocolVersion
            : undefined;
        return {
          protocolVersion: resolveProtocolVersion(requested),
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        };
      }
      case 'ping':
        return {};
      case 'tools/list':
        return {
          tools: TOOLS.map((tool: ToolDefinition) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          })),
        };
      case 'tools/call':
        return dispatchToolCall(context, params);
      default:
        throw new McpError('UNKNOWN_TOOL' as McpErrorCode, `未知方法 ${method}`);
    }
  };

  const handleFrame = (line: string): void => {
    const decoded = decodeFrame(line);
    if (decoded.kind === 'notification') return;

    if (decoded.kind === 'protocolError') {
      writeResponse(buildErrorResponse(decoded.id, decoded.code, decoded.message));
      return;
    }

    const { id, method, params } = decoded.request;
    queue = queue.then(async () => {
      try {
        const result = await dispatch(method, params);
        writeResponse(buildResultResponse(id, result));
      } catch (error) {
        if (method === 'tools/call') {
          // tools/call 的业务失败返回 isError 结果；工具名未知同样走 UNKNOWN_TOOL。
          const body = toCallFailure(error);
          writeResponse(buildResultResponse(id, body));
          return;
        }
        if (error instanceof McpError) {
          writeResponse(buildErrorResponse(id, PROTOCOL_ERROR.METHOD_NOT_FOUND, error.message));
          return;
        }
        stderr.write(`[mcp] 未处理错误: ${(error as Error).message}\n`);
        writeResponse(buildErrorResponse(id, -32603, '内部错误'));
      }
    });
  };

  rl.on('line', handleFrame);

  return new Promise<void>((resolve) => {
    rl.on('close', () => {
      void queue.then(() => resolve());
    });
  });
}

/** 把异常转换为 tools/call 失败结果。 */
function toCallFailure(error: unknown): CallFailure {
  if (error instanceof McpError) {
    return failureResult(error.code, error.message, error.details);
  }
  return failureResult('WRITE_FAILED', '工具执行内部错误', (error as Error).message);
}

/** tools/call 处理器：校验请求结构 → 查找工具 → Zod 校验参数 → 执行。 */
async function dispatchToolCall(context: McpContext, params: unknown): Promise<unknown> {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    throw new McpError('INVALID_INPUT', 'tools/call 参数必须是对象');
  }
  const record = params as Record<string, unknown>;
  if (typeof record.name !== 'string' || record.name.trim() === '') {
    throw new McpError('INVALID_INPUT', '缺少工具名 name');
  }
  const tool = findTool(record.name);
  if (tool === undefined) {
    return failureResult('UNKNOWN_TOOL', `未知工具 ${record.name}`);
  }

  const rawArguments = record.arguments === undefined ? {} : record.arguments;
  if (typeof rawArguments !== 'object' || rawArguments === null || Array.isArray(rawArguments)) {
    throw new McpError('INVALID_INPUT', 'arguments 必须是对象');
  }

  const parsed = tool.schema.safeParse(rawArguments);
  if (!parsed.success) {
    throw new McpError('INVALID_INPUT', '工具参数不合法', parsed.error.issues);
  }
  const structuredContent = await tool.run(context, parsed.data);
  return successResult(structuredContent);
}

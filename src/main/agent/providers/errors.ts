/** Provider 层请求错误：由 AgentRuntime 映射为统一 AppError 错误码与用户文案。 */
export type AgentRequestErrorCode =
  | 'AGENT_NOT_CONFIGURED'
  | 'AGENT_AUTH_FAILED'
  | 'AGENT_RATE_LIMITED'
  | 'AGENT_NETWORK_FAILED'
  | 'AGENT_REQUEST_TIMEOUT'
  | 'AGENT_PROVIDER_INVALID_RESPONSE';

export class AgentRequestError extends Error {
  readonly code: AgentRequestErrorCode;
  constructor(code: AgentRequestErrorCode, message: string) {
    super(message);
    this.name = 'AgentRequestError';
    this.code = code;
  }
}

/** 主动取消（AbortSignal）与超时的区分。 */
export function isAbortLikeError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.message.toLowerCase().includes('aborted'))
  );
}

export function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'TimeoutError' || error.message.toLowerCase().includes('timeout'))
  );
}
import { createAppError, isAppError } from '@application/errors';
import type { Logger } from '@application/ports/logger';
import {
  TOOLS,
  type ToolDefinition,
  type WorkspaceToolContext,
} from '@application/project-workspace/tool-catalog';
import type { ProjectWorkspace } from '@application/project-workspace/workspace-port';
import { WorkspaceError } from '@application/project-workspace/errors';
import type { PluginAgentExtensions } from '@application/plugins/plugin-contracts';
import {
  AGENT_PROMPT_VERSION,
  buildSystemPrompt,
  clipToolResultForModel,
  CONTEXT_LIMITS,
  describeToolAction,
  buildProposalDiff,
  resolveEffectiveRisk,
  requiresApproval,
  wrapToolResultForModel,
} from '@core/agent';
import type { ChatMessage, ChatModel, ChatToolDefinition } from '@application/agent/ports/chat-model';
import type {
  AgentActiveContext,
  AgentApprovalRequest,
  AgentConfigPatch,
  AgentConfigPublic,
  AgentConnectionTestResult,
  AgentDoubaoProbeResult,
  AgentEvent,
  AgentMessage,
  AgentRunEngine,
  AgentSession,
  AgentSessionSummary,
  AgentToolCallSummary,
} from '@shared/agent';
import type { AppError, ErrorCode } from '@shared/errors';
import type { FileStamp } from '@shared/types';
import type { AgentConfigStore } from './config-store';
import { isAgentConfigured, toPublicConfig, type AgentConfigStored } from './config-store';
import type {
  DoubaoRunInput,
  DoubaoRunMode,
  DoubaoRunResult,
} from './doubao-cli';
import type { AgentEventBus } from './event-bus';
import { testOpenAiCompatibleConnection, type FetchLike } from './providers/openai-compatible';
import { AgentRequestError } from './providers/errors';
import type { AgentSecretStore } from './secret-store';
import type { AgentSessionStore } from './session-store';
import { ToolCallAccumulator } from './sse';
import {
  executeApprovedTool,
  extractResultStamp,
  prepareToolProposal,
  stampsEqual,
  summarizeToolResultForModel,
  summarizeToolForSession,
} from './tool-execution';
import { USER_MESSAGES } from '@application/errors/user-messages';

export interface AgentRuntimeOptions {
  readonly configStore: AgentConfigStore;
  readonly secretStore: AgentSecretStore;
  readonly sessionStore: AgentSessionStore;
  readonly workspaceFactory: (dir: string) => Promise<ProjectWorkspace>;
  readonly provider: ChatModel;
  readonly fetchImpl: FetchLike;
  readonly logger: Logger;
  readonly events: AgentEventBus;
  readonly now: () => number;
  readonly newId: () => string;
  /** 插件技能 / 只读工具扩展；缺省即无插件贡献。 */
  readonly pluginExtensions?: PluginAgentExtensions;
  /** 豆包 CLI 受控集成：缺省即不提供该引擎；测试可注入 fake runner。 */
  readonly doubao?: {
    /** 插件是否有效启用（总开关关闭 / 插件停用返回 false）。 */
    readonly enabled: () => Promise<boolean>;
    /** 探测 CLI 可执行文件与登录状态（不缓存登录状态）。 */
    readonly probe: (configPath: string) => Promise<AgentDoubaoProbeResult>;
    /** 非交互执行一次 CLI 任务。 */
    readonly run: (input: DoubaoRunInput) => Promise<DoubaoRunResult>;
    /** 修改模式执行前快照；缺省即不备份。 */
    readonly backup?: (projectId: string, dir: string) => Promise<{ readonly snapshotName: string } | null>;
  };
  /** 单次模型请求超时，默认 60s。 */
  readonly requestTimeoutMs?: number;
  /** 单次运行总超时，默认 180s。 */
  readonly runTimeoutMs?: number;
}

type RunAbortReason = 'cancelled' | 'timeout';

class RunAbortError extends Error {
  readonly reason: RunAbortReason;
  constructor(reason: RunAbortReason) {
    super(reason);
    this.name = 'RunAbortError';
    this.reason = reason;
  }
}

interface PendingApproval {
  readonly request: AgentApprovalRequest;
  readonly tool: ToolDefinition;
  readonly parsedInput: unknown;
  readonly backupPlanned: boolean;
  readonly resolve: (decision: 'approve' | 'reject') => void;
}

interface ActiveRun {
  readonly runId: string;
  readonly sessionId: string;
  readonly projectId: string;
  readonly dir: string;
  readonly traceId: string;
  readonly startedAt: number;
  readonly abort: AbortController;
  readonly engine: AgentRunEngine;
  timedOut: boolean;
  pending: PendingApproval | null;
}

export interface StartRunInput {
  readonly projectId: string;
  readonly dir: string;
  readonly sessionId: string;
  readonly userMessage: string;
  readonly activeContext: AgentActiveContext | null;
  readonly engine?: AgentRunEngine;
  readonly traceId: string;
}

function stampsEqualNullable(a: FileStamp | null, b: FileStamp | null): boolean {
  if (a === null || b === null) return a === b;
  return stampsEqual(a, b);
}

function formatWorkspaceError(error: WorkspaceError): Record<string, unknown> {
  const base: Record<string, unknown> = {
    error: { code: error.code, message: error.message },
  };
  if (error.details !== undefined) {
    try {
      const serialized = JSON.stringify(error.details);
      const redacted = serialized
        .replace(/[A-Za-z]:\\\\[^\s:"'<>|]+/g, '<PATH>')
        .replace(/(^|[\s(])\/[^\s:"'<>|]+/g, '$1<PATH>');
      (base.error as Record<string, unknown>).details = JSON.parse(redacted) as unknown;
    } catch {
      // 忽略不可序列化明细。
    }
  }
  return base;
}

function workspaceCodeToAppCode(code: string): ErrorCode {
  switch (code) {
    case 'NOT_FOUND':
      return 'FS_NOT_FOUND';
    case 'CONFLICT':
      return 'AGENT_APPROVAL_STALE';
    case 'INVALID_INPUT':
      return 'SYSTEM_INVALID_INPUT';
    case 'PARSE_FAILED':
      return 'STORYBOARD_EXPORT_FAILED';
    case 'READ_ONLY':
      return 'FS_WRITE_FAILED';
    case 'FILE_EXISTS':
      return 'FS_ALREADY_EXISTS';
    default:
      return 'SYSTEM_UNEXPECTED';
  }
}

export interface AgentRuntime {
  readonly getPublicConfig: () => AgentConfigPublic;
  readonly updateConfig: (patch: AgentConfigPatch, traceId: string) => Promise<AgentConfigPublic>;
  readonly setApiKey: (apiKey: string, traceId: string) => Promise<AgentConfigPublic>;
  readonly clearApiKey: () => Promise<AgentConfigPublic>;
  readonly testConnection: (traceId: string) => Promise<AgentConnectionTestResult>;
  readonly listSessions: (projectId: string) => Promise<readonly AgentSessionSummary[]>;
  readonly getSession: (projectId: string, sessionId: string, traceId: string) => Promise<AgentSession>;
  readonly createSession: (projectId: string, title: string | null, traceId: string) => Promise<AgentSession>;
  readonly deleteSession: (projectId: string, sessionId: string, traceId: string) => Promise<void>;
  readonly startRun: (input: StartRunInput) => Promise<{ readonly runId: string; readonly sessionId: string }>;
  readonly probeDoubao: (traceId: string) => Promise<AgentDoubaoProbeResult>;
  readonly cancelRun: (runId: string) => Promise<{ readonly cancelled: boolean }>;
  readonly respondApproval: (input: {
    readonly runId: string;
    readonly toolCallId: string;
    readonly decision: 'approve' | 'reject';
  }) => Promise<{ readonly accepted: boolean }>;
  readonly subscribe: (listener: (event: AgentEvent) => void) => () => void;
  readonly dispose: () => void;
}

export function createAgentRuntime(options: AgentRuntimeOptions): AgentRuntime {
  const requestTimeoutMs = options.requestTimeoutMs ?? 60_000;
  const runTimeoutMs = options.runTimeoutMs ?? 180_000;
  let activeRun: ActiveRun | null = null;
  let runClaimLocked = false;

  function nextId(prefix: string): string {
    return `${prefix}_${options.newId()}`;
  }

  function getPublicConfig(): AgentConfigPublic {
    return toPublicConfig(options.configStore.get(), options.secretStore.hasApiKey());
  }

  async function updateConfig(
    patch: AgentConfigPatch,
    traceId: string,
  ): Promise<AgentConfigPublic> {
    const updated = await options.configStore.update(patch, traceId);
    options.logger.log({
      level: 'info',
      event: 'agent.config_updated',
      traceId,
      provider: updated.provider,
    });
    return toPublicConfig(updated, options.secretStore.hasApiKey());
  }

  async function setApiKey(apiKey: string, traceId: string): Promise<AgentConfigPublic> {
    await options.secretStore.setApiKey(apiKey, traceId);
    options.logger.log({
      level: 'info',
      event: 'agent.config_updated',
      traceId,
      provider: options.configStore.get().provider,
    });
    return getPublicConfig();
  }

  async function clearApiKey(): Promise<AgentConfigPublic> {
    await options.secretStore.clearApiKey();
    return getPublicConfig();
  }

  async function testConnection(
    traceId: string,
  ): Promise<AgentConnectionTestResult> {
    const config = options.configStore.get();
    const apiKey = options.secretStore.getApiKey();
    if (config.baseUrl.trim() === '' || config.model.trim() === '' || apiKey === null) {
      return {
        ok: false,
        message: USER_MESSAGES.AGENT_NOT_CONFIGURED.title,
        latencyMs: 0,
      };
    }
    const startedAt = options.now();
    try {
      const result = await testOpenAiCompatibleConnection({
        fetchImpl: options.fetchImpl,
        baseUrl: config.baseUrl,
        apiKey,
        model: config.model,
        timeoutMs: Math.min(requestTimeoutMs, 15_000),
      });
      const latencyMs = result.latencyMs;
      return { ok: true, message: '连接成功', latencyMs };
    } catch (error) {
      const code: ErrorCode =
        error instanceof AgentRequestError ? error.code : 'AGENT_PROVIDER_INVALID_RESPONSE';
      const durationMs = Math.max(0, options.now() - startedAt);
      options.logger.log({
        level: 'warn',
        event: 'agent.model_request_failed',
        traceId,
        errorCode: code,
        durationMs,
      });
      return { ok: false, message: USER_MESSAGES[code].title, latencyMs: durationMs };
    }
  }

  function emit(event: AgentEvent): void {
    options.events.emit(event);
  }

  async function probeDoubao(traceId: string): Promise<AgentDoubaoProbeResult> {
    const doubao = options.doubao;
    if (doubao === undefined) {
      options.logger.log({ level: 'info', event: 'agent.doubao_probe', traceId });
      return { state: 'unavailable', message: '豆包 CLI 集成未在宿主中启用。' };
    }
    try {
      const enabled = await doubao.enabled();
      if (!enabled) {
        options.logger.log({ level: 'info', event: 'agent.doubao_probe', traceId });
        return { state: 'unavailable', message: '插件「豆包 CLI」已在插件管理中停用，无法使用。' };
      }
      const result = await doubao.probe(options.configStore.get().doubaoCliPath);
      options.logger.log({ level: 'info', event: 'agent.doubao_probe', traceId, exposure: result.state });
      return result;
    } catch {
      options.logger.log({ level: 'warn', event: 'agent.doubao_probe', traceId });
      return { state: 'error', message: '豆包 CLI 状态检查失败，请稍后重试。' };
    }
  }

  async function saveSession(session: AgentSession): Promise<AgentSession> {
    const next: AgentSession = { ...session, updatedAtMs: options.now() };
    await options.sessionStore.save(next.projectId, next);
    emit({ type: 'session_updated', session: next });
    return next;
  }

  function mapToolCall(
    message: AgentMessage,
    toolCallId: string,
    updater: (call: AgentToolCallSummary) => AgentToolCallSummary,
  ): AgentMessage {
    if (message.toolCalls === undefined) return message;
    return {
      ...message,
      toolCalls: message.toolCalls.map((call) => (call.id === toolCallId ? updater(call) : call)),
    };
  }

  async function executeRun(
    run: ActiveRun,
    initialSession: AgentSession,
    activeContext: AgentActiveContext | null,
  ): Promise<void> {
    let session = initialSession;
    let stepMessage: AgentMessage | null = null;
    let currentStep = 0;
    let lastUsage: { inputTokens?: number; outputTokens?: number } | undefined;
    const historyMessages: ChatMessage[] = [];
    for (const message of session.messages) {
      if (message.status === 'pending') continue;
      if (message.role === 'user') {
        historyMessages.push({ role: 'user', content: message.text });
      } else if (message.text.trim() !== '') {
        historyMessages.push({ role: 'assistant', content: message.text });
      }
    }
    const pluginSkills = options.pluginExtensions
      ? await options.pluginExtensions.getAgentSkills().catch(() => [])
      : [];
    const pluginTools = options.pluginExtensions
      ? await options.pluginExtensions.getAgentTools().catch(() => [])
      : [];
    const knownNames = new Set(TOOLS.map((tool) => tool.name));
    const allTools: ToolDefinition[] = [
      ...TOOLS,
      ...pluginTools.filter((tool) => !knownNames.has(tool.name)),
    ];
    const systemPrompt = buildSystemPrompt(activeContext, pluginSkills);
    const configuration = options.configStore.get();
    const apiKey = options.secretStore.getApiKey() ?? '';
    let workspace!: ProjectWorkspace;

    const chatMessages: ChatMessage[] = [{ role: 'system', content: systemPrompt }, ...historyMessages];
    const tools: ChatToolDefinition[] = allTools.map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      },
    }));
    const toolContext: WorkspaceToolContext = {
      // workspace 在 workspaceFactory 成功后才赋值，使用 getter 延迟读取。
      get project() {
        return workspace;
      },
      readOnly: false,
      ...(activeContext !== null ? { activeContext } : {}),
    };

    const runTimer = setTimeout(() => {
      run.timedOut = true;
      run.abort.abort();
      if (run.pending !== null) {
        const pending = run.pending;
        run.pending = null;
        pending.resolve('reject');
      }
    }, runTimeoutMs);

    const throwIfAborted = (): void => {
      if (run.abort.signal.aborted) {
        throw new RunAbortError(run.timedOut ? 'timeout' : 'cancelled');
      }
    };

    async function failRun(error: AppError): Promise<void> {
      const pendingMessages = session.messages.filter((message) => message.status === 'pending');
      if (pendingMessages.length > 0) {
        session = await saveSession({
          ...session,
          status: 'idle',
          messages: session.messages.map((message) =>
            message.status === 'pending'
              ? { ...message, status: 'failed' as const, errorCode: error.code }
              : message,
          ),
        });
      } else {
        const message: AgentMessage = {
          id: nextId('msg'),
          role: 'assistant',
          text: '',
          createdAtMs: options.now(),
          status: 'failed',
          errorCode: error.code,
        };
        session = await saveSession({
          ...session,
          status: 'idle',
          messages: [...session.messages, message],
        });
      }
    }

    async function cancelRun(): Promise<void> {
      if (stepMessage !== null) {
        const cancelledMessage: AgentMessage = {
          id: stepMessage.id,
          role: stepMessage.role,
          text: stepMessage.text,
          createdAtMs: stepMessage.createdAtMs,
          status: 'cancelled',
          ...(stepMessage.errorCode !== undefined ? { errorCode: stepMessage.errorCode } : {}),
          ...(stepMessage.toolCalls !== undefined
            ? {
                toolCalls: stepMessage.toolCalls.map((call) =>
                  call.status === 'awaiting_approval' ||
                  call.status === 'proposed' ||
                  call.status === 'approved'
                    ? { ...call, status: 'cancelled' as const }
                    : call,
                ),
              }
            : {}),
        };
        session = {
          ...session,
          messages: session.messages.map((message) =>
            message.id === cancelledMessage.id ? cancelledMessage : message,
          ),
        };
        stepMessage = cancelledMessage;
      } else {
        const cancelledMessage: AgentMessage = {
          id: nextId('msg'),
          role: 'assistant',
          text: '',
          createdAtMs: options.now(),
          status: 'cancelled',
        };
        session = { ...session, messages: [...session.messages, cancelledMessage] };
        stepMessage = cancelledMessage;
      }
      session = await saveSession({ ...session, status: 'idle' });
      const cancelled = stepMessage ?? {
        id: nextId('msg'),
        role: 'assistant' as const,
        text: '',
        createdAtMs: options.now(),
        status: 'cancelled' as const,
      };
      emit({
        type: 'run_cancelled',
        runId: run.runId,
        sessionId: run.sessionId,
        message: cancelled,
      });
      options.logger.log({
        level: 'info',
        event: 'agent.run_cancelled',
        traceId: run.traceId,
        runId: run.runId,
        sessionId: run.sessionId,
        durationMs: Math.max(0, options.now() - run.startedAt),
      });
    }

    try {
      workspace = await options.workspaceFactory(run.dir);
    } catch {
      clearTimeout(runTimer);
      await failRun(createAppError({ code: 'FS_NOT_FOUND', traceId: run.traceId }));
      emit({
        type: 'run_failed',
        runId: run.runId,
        sessionId: run.sessionId,
        errorCode: 'FS_NOT_FOUND',
        message: USER_MESSAGES.FS_NOT_FOUND.title,
        retryable: USER_MESSAGES.FS_NOT_FOUND.retryable,
      });
      if (activeRun?.runId === run.runId) { activeRun = null; runClaimLocked = false; }
      return;
    }

    try {
      for (;;) {
        throwIfAborted();
        if (currentStep >= configuration.maxSteps) {
          throw createAppError({
            code: 'AGENT_LIMIT_EXCEEDED',
            traceId: run.traceId,
            message: '达到最大工具调用步数',
          });
        }
        currentStep += 1;
        const stepIndex = currentStep;

        // 1) 流式调用模型，累积文本与 tool_calls。
        let text = '';
        const accumulator = new ToolCallAccumulator();
        let finishReason: string | null = null;
        try {
          const stream = options.provider.streamChat({
            baseUrl: configuration.baseUrl,
            apiKey,
            model: configuration.model,
            messages: chatMessages,
            tools,
            signal: run.abort.signal,
            timeoutMs: requestTimeoutMs,
          });
          for await (const event of stream) {
            throwIfAborted();
            if (event.type === 'text-delta') {
              text += event.delta;
              emit({
                type: 'assistant_delta',
                runId: run.runId,
                sessionId: run.sessionId,
                delta: event.delta,
              });
            } else if (event.type === 'tool-call-delta') {
              accumulator.addDelta({
                index: event.index,
                ...(event.id !== undefined ? { id: event.id } : {}),
                ...(event.name !== undefined ? { name: event.name } : {}),
                ...(event.argumentsDelta !== undefined
                  ? { argumentsDelta: event.argumentsDelta }
                  : {}),
              });
            } else if (event.type === 'finish') {
              finishReason = event.finishReason;
              if (event.usage !== undefined) lastUsage = event.usage;
            }
          }
        } catch (error) {
          if (error instanceof RunAbortError) throw error;
          if (run.abort.signal.aborted) throwIfAborted();
          const appError = mapProviderError(error, run.traceId);
          options.logger.log({
            level: 'warn',
            event: 'agent.model_request_failed',
            traceId: run.traceId,
            runId: run.runId,
            errorCode: appError.code,
            durationMs: Math.max(0, options.now() - run.startedAt),
          });
          throw appError;
        }

        const drafts = accumulator.finish();
        const toolCalls: { id: string; name: string; arguments: string }[] = drafts.map(
          (draft, index) => ({
            id: draft.id !== '' ? draft.id : `call_${run.runId}_${stepIndex}_${index}`,
            name: draft.name,
            arguments: draft.arguments,
          }),
        );
        void finishReason;

        if (toolCalls.length === 0) {
          const finalMessage: AgentMessage = {
            id: nextId('msg'),
            role: 'assistant',
            text,
            createdAtMs: options.now(),
            status: 'completed',
          };
          session = await saveSession({
            ...session,
            status: 'idle',
            messages: [...session.messages, finalMessage],
          });
          emit({
            type: 'assistant_message',
            runId: run.runId,
            sessionId: run.sessionId,
            message: finalMessage,
          });
          emit({
            type: 'run_completed',
            runId: run.runId,
            sessionId: run.sessionId,
            message: finalMessage,
          });
          options.logger.log({
            level: 'info',
            event: 'agent.run_completed',
            traceId: run.traceId,
            runId: run.runId,
            sessionId: run.sessionId,
            durationMs: Math.max(0, options.now() - run.startedAt),
            steps: currentStep,
            ...(lastUsage?.inputTokens !== undefined ? { inputTokens: lastUsage.inputTokens } : {}),
            ...(lastUsage?.outputTokens !== undefined ? { outputTokens: lastUsage.outputTokens } : {}),
          });
          return;
        }

        // 2) 建立本步助手消息并记录工具调用摘要。
        const toolByName = new Map(allTools.map((tool) => [tool.name, tool]));
        const initialCalls: AgentToolCallSummary[] = toolCalls.map((call) => {
          const tool = toolByName.get(call.name);
          return {
            id: call.id,
            name: call.name,
            risk: tool?.risk ?? 'read',
            ...(tool?.source !== undefined ? { source: tool.source } : {}),
            status: 'proposed',
            summary: `调用 ${call.name}`,
          };
        });
        const assistantStep: AgentMessage = {
          id: nextId('msg'),
          role: 'assistant',
          text,
          createdAtMs: options.now(),
          status: 'pending',
          toolCalls: initialCalls,
        };
        stepMessage = assistantStep;
        session = await saveSession({
          ...session,
          status: 'running',
          messages: [...session.messages, assistantStep],
        });
        emit({
          type: 'assistant_message',
          runId: run.runId,
          sessionId: run.sessionId,
          message: assistantStep,
        });

        chatMessages.push({
          role: 'assistant',
          content: text.trim() === '' ? null : text,
          tool_calls: toolCalls.map((call) => ({
            id: call.id,
            type: 'function' as const,
            function: { name: call.name, arguments: call.arguments },
          })),
        });

        let invalidToolOutputs = 0;

        for (const call of toolCalls) {
          throwIfAborted();
          const tool = allTools.find((candidate) => candidate.name === call.name);

          const updateCall = (updater: (previous: AgentToolCallSummary) => AgentToolCallSummary): void => {
            if (stepMessage !== null) {
              const updated = mapToolCall(stepMessage, call.id, updater);
              stepMessage = updated;
              session = {
                ...session,
                messages: session.messages.map((message) =>
                  message.id === updated.id ? updated : message,
                ),
              };
            }
          };
          const emitToolCompleted = (toolCall: AgentToolCallSummary): void => {
            emit({
              type: 'tool_completed',
              runId: run.runId,
              sessionId: run.sessionId,
              toolCall,
            });
          };
          const pushToolResult = (content: string): void => {
            chatMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content,
            });
          };

          if (tool === undefined) {
            const summary: AgentToolCallSummary = {
              id: call.id,
              name: call.name,
              risk: 'read',
              status: 'failed',
              summary: '未知工具',
            };
            updateCall(() => summary);
            emitToolCompleted(summary);
            pushToolResult(JSON.stringify({ error: { code: 'UNKNOWN_TOOL', message: '未知工具' } }));
            continue;
          }

          let parsedInput: unknown;
          let parseError: string | null = null;
          try {
            const raw = JSON.parse(call.arguments.trim() === '' ? '{}' : call.arguments) as unknown;
            const parsed = tool.schema.safeParse(raw);
            if (!parsed.success) {
              parseError = `参数校验失败（${parsed.error.issues.length} 个问题）`;
            } else {
              parsedInput = parsed.data;
            }
          } catch {
            parseError = '参数不是合法 JSON';
          }
          if (parseError !== null) {
            invalidToolOutputs += 1;
            const summary: AgentToolCallSummary = {
              id: call.id,
              name: call.name,
              risk: tool.risk,
              status: 'failed',
              summary: parseError,
              errorCode: 'AGENT_TOOL_INPUT_INVALID',
            };
            updateCall(() => summary);
            emitToolCompleted(summary);
            options.logger.log({
              level: 'warn',
              event: 'agent.tool_failed',
              traceId: run.traceId,
              runId: run.runId,
              toolName: tool.name,
              errorCode: 'AGENT_TOOL_INPUT_INVALID',
            });
            if (invalidToolOutputs > 1) {
              throw createAppError({
                code: 'AGENT_TOOL_INPUT_INVALID',
                traceId: run.traceId,
              });
            }
            pushToolResult(
              JSON.stringify({
                error: {
                  code: 'AGENT_TOOL_INPUT_INVALID',
                  message: '工具参数不合法，请修正参数后重试一次',
                },
              }),
            );
            continue;
          }

          const risk = resolveEffectiveRisk(tool.name, tool.risk, parsedInput);
          options.logger.log({
            level: 'info',
            event: 'agent.tool_proposed',
            traceId: run.traceId,
            runId: run.runId,
            toolName: tool.name,
            risk,
            exposure: tool.exposure,
          });

          if (!requiresApproval(risk)) {
            // 只读工具自动执行。
            const startedAt = options.now();
            try {
              const result = await tool.run(toolContext, parsedInput);
              const summaryText = summarizeToolForSession(tool.name, parsedInput, result);
              const toolCall: AgentToolCallSummary = {
                id: call.id,
                name: call.name,
                risk,
                ...(tool.source !== undefined ? { source: tool.source } : {}),
                status: 'executed',
                summary: summaryText,
              };
              updateCall(() => toolCall);
              emitToolCompleted(toolCall);
              const modelResult = summarizeToolResultForModel(tool.name, result);
              const clipped = clipToolResultForModel(modelResult, CONTEXT_LIMITS.toolResultChars);
              pushToolResult(wrapToolResultForModel(tool.name, clipped.text));
              options.logger.log({
                level: 'info',
                event: 'agent.tool_executed',
                traceId: run.traceId,
                runId: run.runId,
                toolName: tool.name,
                durationMs: Math.max(0, options.now() - startedAt),
              });
            } catch (error) {
              const errorRecord = isAppError(error)
                ? { error: { code: error.code, message: error.message } }
                : error instanceof WorkspaceError
                  ? formatWorkspaceError(error)
                  : { error: { code: 'WRITE_FAILED', message: '工具执行失败' } };
              const code = isAppError(error)
                ? error.code
                : error instanceof WorkspaceError
                  ? workspaceCodeToAppCode(error.code)
                  : 'SYSTEM_UNEXPECTED';
              const toolCall: AgentToolCallSummary = {
                id: call.id,
                name: call.name,
                risk,
                ...(tool.source !== undefined ? { source: tool.source } : {}),
                status: 'failed',
                summary: '工具执行失败',
                errorCode: code,
              };
              updateCall(() => toolCall);
              emitToolCompleted(toolCall);
              options.logger.log({
                level: 'warn',
                event: 'agent.tool_failed',
                traceId: run.traceId,
                runId: run.runId,
                toolName: tool.name,
                errorCode: code,
              });
              pushToolResult(
                wrapToolResultForModel(tool.name, JSON.stringify(errorRecord)),
              );
            }
            continue;
          }

          // 写 / 破坏性 / 导出工具：干跑生成 Diff 并挂起审批（零写盘）。
          let proposal: Awaited<ReturnType<typeof prepareToolProposal>>;
          try {
            proposal = await prepareToolProposal({ workspace, tool, parsedInput });
          } catch (error) {
            const errorRecord =
              error instanceof WorkspaceError
                ? formatWorkspaceError(error)
                : { error: { code: 'WRITE_FAILED', message: '无法生成写入提议' } };
            const code =
              error instanceof WorkspaceError ? workspaceCodeToAppCode(error.code) : 'SYSTEM_UNEXPECTED';
            const toolCall: AgentToolCallSummary = {
              id: call.id,
              name: call.name,
              risk,
              status: 'failed',
              summary: '未生成写入提议',
              errorCode: code,
            };
            updateCall(() => toolCall);
            emitToolCompleted(toolCall);
            options.logger.log({
              level: 'warn',
              event: 'agent.tool_failed',
              traceId: run.traceId,
              runId: run.runId,
              toolName: tool.name,
              errorCode: code,
            });
            pushToolResult(wrapToolResultForModel(tool.name, JSON.stringify(errorRecord)));
            continue;
          }

          const action = describeToolAction(tool.name, parsedInput);
          const diff = buildProposalDiff({
            toolName: tool.name,
            action,
            scriptId: proposal.targetScriptId,
            fileName: proposal.scriptFileName,
            before: proposal.beforeStoryboard,
            after: proposal.saveProposal?.storyboard ?? null,
            backupPlanned: proposal.saveProposal !== null && proposal.beforeStoryboard !== null,
            warnings:
              risk === 'destructive'
                ? ['此操作会删除或整体替换现有分镜内容；写入前会自动备份旧分镜。']
                : [],
            ...(proposal.exportProposal !== null
              ? {
                  exportInfo: {
                    fileName: proposal.exportProposal.sanitizedName,
                    format:
                      typeof (parsedInput as { format?: unknown }).format === 'string'
                        ? String((parsedInput as { format?: unknown }).format)
                        : 'storyboard',
                    bytes: proposal.exportProposal.bytes,
                    overwrite: proposal.exportProposal.overwrite,
                  },
                }
              : {}),
          });
          const bindsStamp = proposal.saveProposal !== null || proposal.exportProposal !== null;
          const approvalStamp = bindsStamp ? proposal.currentStamp : null;
          const request: AgentApprovalRequest = {
            runId: run.runId,
            sessionId: run.sessionId,
            toolCallId: call.id,
            toolName: tool.name,
            risk,
            action,
            target: diff.target,
            diff,
            stamp: approvalStamp,
            createdAtMs: options.now(),
          };
          const awaiting: AgentToolCallSummary = {
            id: call.id,
            name: call.name,
            risk,
            ...(tool.source !== undefined ? { source: tool.source } : {}),
            status: 'awaiting_approval',
            summary: action,
            diff,
            newStamp: null,
          };
          updateCall(() => awaiting);
          session = await saveSession(session);

          const decision = await new Promise<'approve' | 'reject'>((resolve) => {
            run.pending = {
              request,
              tool,
              parsedInput,
              backupPlanned: diff.backupPlanned,
              resolve,
            };
            emit({
              type: 'approval_requested',
              runId: run.runId,
              sessionId: run.sessionId,
              request,
            });
            if (run.abort.signal.aborted) {
              run.pending = null;
              resolve('reject');
            }
          });
          run.pending = null;
          if (run.abort.signal.aborted) throwIfAborted();

          if (decision === 'reject') {
            const rejected: AgentToolCallSummary = {
              ...awaiting,
              status: 'rejected',
              summary: `${action}（已拒绝）`,
            };
            updateCall(() => rejected);
            emit({
              type: 'approval_resolved',
              runId: run.runId,
              sessionId: run.sessionId,
              toolCallId: call.id,
              decision: 'rejected',
              message: '已拒绝，未写入磁盘',
            });
            emitToolCompleted(rejected);
            options.logger.log({
              level: 'info',
              event: 'agent.tool_rejected',
              traceId: run.traceId,
              runId: run.runId,
              toolName: tool.name,
            });
            session = await saveSession(session);
            pushToolResult(JSON.stringify({ rejected: true }));
            continue;
          }

          // 批准：先复核 stamp（文件变化则 stale 不覆盖）。
          let currentFile;
          try {
            currentFile = await workspace.readStoryboard(proposal.targetScriptId);
          } catch (error) {
            const errorRecord =
              error instanceof WorkspaceError
                ? formatWorkspaceError(error)
                : { error: { code: 'WRITE_FAILED', message: '读取分镜失败' } };
            const failed: AgentToolCallSummary = {
              ...awaiting,
              status: 'failed',
              summary: '写入前读取分镜失败',
              errorCode: 'STORYBOARD_EXPORT_FAILED',
            };
            updateCall(() => failed);
            emit({
              type: 'approval_resolved',
              runId: run.runId,
              sessionId: run.sessionId,
              toolCallId: call.id,
              decision: 'stale',
              message: '当前分镜无法读取或已损坏，未写入',
            });
            emitToolCompleted(failed);
            session = await saveSession(session);
            pushToolResult(wrapToolResultForModel(tool.name, JSON.stringify(errorRecord)));
            continue;
          }
          const currentStamp = currentFile.exists ? currentFile.stamp : null;
          if (
            bindsStamp &&
            !stampsEqualNullable(currentStamp, request.stamp)
          ) {
            const stale: AgentToolCallSummary = {
              ...awaiting,
              status: 'stale',
              summary: `${action}（已过期）`,
              errorCode: 'AGENT_APPROVAL_STALE',
            };
            updateCall(() => stale);
            emit({
              type: 'approval_resolved',
              runId: run.runId,
              sessionId: run.sessionId,
              toolCallId: call.id,
              decision: 'stale',
              message: '文件已变化，变更已过期',
            });
            emitToolCompleted(stale);
            options.logger.log({
              level: 'warn',
              event: 'agent.tool_failed',
              traceId: run.traceId,
              runId: run.runId,
              toolName: tool.name,
              errorCode: 'AGENT_APPROVAL_STALE',
            });
            session = await saveSession(session);
            pushToolResult(
              wrapToolResultForModel(
                tool.name,
                JSON.stringify({
                  error: {
                    code: 'AGENT_APPROVAL_STALE',
                    message: '文件已变化，变更已过期；请重新读取分镜后再提议',
                  },
                }),
              ),
            );
            continue;
          }

          const startedAt = options.now();
          try {
            const result = await executeApprovedTool({ workspace, tool, parsedInput });
            const newStamp = extractResultStamp(result);
            const summaryText = summarizeToolForSession(tool.name, parsedInput, result);
            const executed: AgentToolCallSummary = {
              ...awaiting,
              status: 'executed',
              summary: summaryText,
              newStamp,
            };
            updateCall(() => executed);
            session = await saveSession(session);
            emit({
              type: 'approval_resolved',
              runId: run.runId,
              sessionId: run.sessionId,
              toolCallId: call.id,
              decision: 'approved',
              message: proposal.saveProposal !== null ? '已应用并写入磁盘' : '已批准并执行',
              newStamp,
            });
            emitToolCompleted(executed);
            options.logger.log({
              level: 'info',
              event: 'agent.tool_executed',
              traceId: run.traceId,
              runId: run.runId,
              toolName: tool.name,
              durationMs: Math.max(0, options.now() - startedAt),
            });
            if (proposal.saveProposal !== null) {
              emit({
                type: 'document-changed',
                runId: run.runId,
                projectId: run.projectId,
                scriptId: proposal.targetScriptId,
                stamp: newStamp,
              });
            }
            const modelResult = summarizeToolResultForModel(tool.name, result);
            const clipped = clipToolResultForModel(modelResult, CONTEXT_LIMITS.toolResultChars);
            pushToolResult(wrapToolResultForModel(tool.name, clipped.text));
          } catch (error) {
            const isStale = error instanceof WorkspaceError && error.code === 'CONFLICT';
            const errorRecord =
              error instanceof WorkspaceError
                ? formatWorkspaceError(error)
                : { error: { code: 'WRITE_FAILED', message: '工具执行失败' } };
            const code: ErrorCode =
              isStale
                ? 'AGENT_APPROVAL_STALE'
                : error instanceof WorkspaceError
                  ? workspaceCodeToAppCode(error.code)
                  : 'SYSTEM_UNEXPECTED';
            const failed: AgentToolCallSummary = {
              ...awaiting,
              status: isStale ? 'stale' : 'failed',
              summary: isStale ? `${action}（已过期）` : `${action}（失败）`,
              errorCode: code,
            };
            updateCall(() => failed);
            emit({
              type: 'approval_resolved',
              runId: run.runId,
              sessionId: run.sessionId,
              toolCallId: call.id,
              decision: isStale ? 'stale' : 'approved',
              message: isStale
                ? '文件已变化，变更已过期'
                : error instanceof WorkspaceError
                  ? error.message
                  : '工具执行失败',
            });
            emitToolCompleted(failed);
            options.logger.log({
              level: isStale ? 'warn' : 'error',
              event: 'agent.tool_failed',
              traceId: run.traceId,
              runId: run.runId,
              toolName: tool.name,
              errorCode: code,
            });
            session = await saveSession(session);
            pushToolResult(
              isStale
                ? wrapToolResultForModel(
                    tool.name,
                    JSON.stringify({
                      error: {
                        code: 'AGENT_APPROVAL_STALE',
                        message: '文件已变化，变更已过期；请重新读取分镜后再提议',
                      },
                    }),
                  )
                : wrapToolResultForModel(tool.name, JSON.stringify(errorRecord)),
            );
          }
        }

        if (stepMessage !== null) {
          const completedStep: AgentMessage = { ...stepMessage, status: 'completed' };
          session = {
            ...session,
            messages: session.messages.map((message) =>
              message.id === completedStep.id ? completedStep : message,
            ),
          };
          emit({
            type: 'assistant_message',
            runId: run.runId,
            sessionId: run.sessionId,
            message: completedStep,
          });
          stepMessage = completedStep;
        }
        stepMessage = null;
        session = await saveSession(session);
      }
    } catch (error) {
      clearTimeout(runTimer);
      if (error instanceof RunAbortError) {
        if (error.reason === 'timeout') {
          const appError = createAppError({ code: 'AGENT_REQUEST_TIMEOUT', traceId: run.traceId });
          await failRun(appError);
          emit({
            type: 'run_failed',
            runId: run.runId,
            sessionId: run.sessionId,
            errorCode: appError.code,
            message: appError.message,
            retryable: appError.retryable,
          });
        } else {
          await cancelRun();
        }
      } else {
        const appError: AppError = isAppError(error)
          ? error
          : createAppError({
              code: error instanceof AgentRequestError ? error.code : 'AGENT_PROVIDER_INVALID_RESPONSE',
              traceId: run.traceId,
            });
        await failRun(appError);
        emit({
          type: 'run_failed',
          runId: run.runId,
          sessionId: run.sessionId,
          errorCode: appError.code,
          message: appError.message,
          retryable: appError.retryable,
        });
      }
      return;
    } finally {
      clearTimeout(runTimer);
      if (activeRun?.runId === run.runId) { activeRun = null; runClaimLocked = false; }
    }
  }

  async function executeDoubaoRun(
    run: ActiveRun,
    initialSession: AgentSession,
    activeContext: AgentActiveContext | null,
    input: StartRunInput,
  ): Promise<void> {
    const doubao = options.doubao;
    const mode: DoubaoRunMode = run.engine === 'doubao-cli-modify' ? 'modify' : 'readonly';
    const startedAt = options.now();
    let session = initialSession;
    const assistant: AgentMessage = {
      id: nextId('msg'),
      role: 'assistant',
      text: '',
      createdAtMs: options.now(),
      status: 'pending',
    };
    session = await saveSession({ ...session, messages: [...session.messages, assistant] });
    emit({ type: 'assistant_message', runId: run.runId, sessionId: run.sessionId, message: assistant });

    let accumulated = '';

    const emitStage = (stage: 'preparing' | 'backing_up' | 'running' | 'finalizing', label: string): void => {
      emit({ type: 'run_stage', runId: run.runId, sessionId: run.sessionId, stage, label });
    };

    const emitChanged = (): void => {
      emit({
        type: 'document-changed',
        runId: run.runId,
        projectId: run.projectId,
        scriptId: activeContext?.scriptId ?? '',
        stamp: null,
      });
    };

    const replaceMessage = async (message: AgentMessage): Promise<void> => {
      session = await saveSession({
        ...session,
        status: 'idle',
        messages: session.messages.map((entry) => (entry.id === message.id ? message : entry)),
      });
      emit({ type: 'assistant_message', runId: run.runId, sessionId: run.sessionId, message });
    };

    const failStage = async (code: ErrorCode, message: string, text: string): Promise<void> => {
      // 失败消息始终带上可见文字（优先 CLI 错误输出，没有时退回错误说明），避免出现空白失败气泡。
      const failed: AgentMessage = { ...assistant, status: 'failed', errorCode: code, text: text.trim() !== '' ? text : message };
      await replaceMessage(failed);
      emit({
        type: 'run_failed',
        runId: run.runId,
        sessionId: run.sessionId,
        errorCode: code,
        message,
        retryable: USER_MESSAGES[code].retryable,
      });
    };

    try {
      if (doubao === undefined) {
        await failStage('AGENT_DOUBAO_CLI_UNAVAILABLE', USER_MESSAGES.AGENT_DOUBAO_CLI_UNAVAILABLE.title, '');
        return;
      }

      emitStage('preparing', '正在检查豆包 CLI…');

      if (mode === 'modify') {
        emitStage('backing_up', '正在创建执行前快照…');
        try {
          await doubao.backup?.(input.projectId, input.dir);
        } catch {
          await failStage('AGENT_DOUBAO_CLI_FAILED', '执行前快照创建失败，已中止本次修改任务。', accumulated);
          return;
        }
      }

      emitStage('running', '豆包 CLI 正在处理当前项目…');
      options.logger.log({ level: 'info', event: 'agent.doubao_cli_started', traceId: run.traceId, runId: run.runId, sessionId: run.sessionId, exposure: mode });

      const result = await doubao.run({
        mode,
        dir: input.dir,
        projectId: input.projectId,
        prompt: input.userMessage,
        signal: run.abort.signal,
        cliPath: options.configStore.get().doubaoCliPath,
        onOutput: (text) => {
          accumulated += text;
          const streamed: AgentMessage = { ...assistant, text: accumulated };
          session = {
            ...session,
            messages: session.messages.map((entry) => (entry.id === streamed.id ? streamed : entry)),
          };
          emit({ type: 'assistant_delta', runId: run.runId, sessionId: run.sessionId, delta: text });
        },
      });

      emitStage('finalizing', '正在整理结果…');
      options.logger.log({
        level: result.status === 'completed' || result.status === 'cancelled' ? 'info' : 'warn',
        event: 'agent.doubao_cli_finished',
        traceId: run.traceId,
        runId: run.runId,
        sessionId: run.sessionId,
        exposure: result.status,
        durationMs: options.now() - startedAt,
        ...(result.errorCode !== undefined ? { errorCode: result.errorCode } : {}),
      });

      if (result.status === 'completed') {
        const done: AgentMessage = { ...assistant, status: 'completed', text: result.output || accumulated };
        await replaceMessage(done);
        emit({ type: 'run_completed', runId: run.runId, sessionId: run.sessionId, message: done });
        if (mode === 'modify') emitChanged();
      } else if (result.status === 'cancelled') {
        const cancelled: AgentMessage = { ...assistant, status: 'cancelled', text: accumulated };
        await replaceMessage(cancelled);
        emit({ type: 'run_cancelled', runId: run.runId, sessionId: run.sessionId, message: cancelled });
        if (mode === 'modify') emitChanged();
      } else {
        const code: ErrorCode = result.errorCode ?? 'AGENT_DOUBAO_CLI_FAILED';
        await failStage(code, result.errorMessage ?? USER_MESSAGES[code].title, result.output || accumulated);
        if (mode === 'modify') emitChanged();
      }
    } catch (error) {
      const code: ErrorCode = 'AGENT_DOUBAO_CLI_FAILED';
      await failStage(code, USER_MESSAGES[code].title, accumulated).catch(() => undefined);
      if (mode === 'modify') {
        try {
          emitChanged();
        } catch {
          /* 刷新通知失败不影响错误收敛。 */
        }
      }
      options.logger.log({
        level: 'error',
        event: 'agent.doubao_cli_failed',
        traceId: run.traceId,
        runId: run.runId,
        errorCode: code,
        ...(error instanceof Error ? { err: { name: error.name, message: error.message } } : {}),
      });
    } finally {
      if (activeRun?.runId === run.runId) { activeRun = null; runClaimLocked = false; }
    }
  }

  function mapProviderError(error: unknown, traceId: string): AppError {
    if (isAppError(error)) return error;
    if (error instanceof AgentRequestError) {
      return createAppError({ code: error.code, traceId });
    }
    if (error instanceof Error && error.name === 'AbortError') {
      return createAppError({ code: 'AGENT_REQUEST_TIMEOUT', traceId });
    }
    return createAppError({ code: 'AGENT_PROVIDER_INVALID_RESPONSE', traceId });
  }

  return {
    getPublicConfig,
    updateConfig,
    setApiKey,
    clearApiKey,
    testConnection,
    async listSessions(projectId) {
      return options.sessionStore.list(projectId);
    },
    async getSession(projectId, sessionId, traceId) {
      const session = await options.sessionStore.get(projectId, sessionId);
      if (session === null) throw createAppError({ code: 'AGENT_SESSION_FAILED', traceId });
      return session;
    },
    async createSession(projectId, title, traceId) {
      try {
        return await options.sessionStore.create(projectId, title);
      } catch (error) {
        if (isAppError(error)) throw error;
        throw createAppError({ code: 'AGENT_SESSION_FAILED', traceId });
      }
    },
    async deleteSession(projectId, sessionId, _traceId) {
      await options.sessionStore.remove(projectId, sessionId);
    },
    probeDoubao,
    async startRun(input) {
      const traceId = input.traceId;
      const engine: AgentRunEngine = input.engine ?? 'builtin';
      if (activeRun !== null || runClaimLocked) {
        throw createAppError({
          code: engine === 'builtin' ? 'AGENT_LIMIT_EXCEEDED' : 'AGENT_DOUBAO_CLI_BUSY',
          traceId,
        });
      }
      runClaimLocked = true;
      try {
      const config: AgentConfigStored = options.configStore.get();
      const hasKey = options.secretStore.hasApiKey();
      if (!config.enabled) throw createAppError({ code: 'AGENT_DISABLED', traceId });
      if (!config.privacyAccepted) throw createAppError({ code: 'AGENT_NOT_CONFIGURED', traceId });
      if (engine === 'builtin') {
        if (!isAgentConfigured(config, hasKey)) {
          throw createAppError({ code: 'AGENT_NOT_CONFIGURED', traceId });
        }
      } else {
        const doubao = options.doubao;
        const doubaoEnabled = doubao !== undefined && (await doubao.enabled());
        if (!doubaoEnabled) {
          throw createAppError({ code: 'AGENT_DOUBAO_CLI_UNAVAILABLE', traceId });
        }
      }
      const messageText = input.userMessage.trim();
      if (messageText === '' || messageText.length > 8000) {
        throw createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId });
      }
      const existing = await options.sessionStore.get(input.projectId, input.sessionId);
      if (existing === null) {
        throw createAppError({ code: 'AGENT_SESSION_FAILED', traceId });
      }
      const runId = nextId('run');
      const userMessage: AgentMessage = {
        id: nextId('msg'),
        role: 'user',
        text: messageText,
        createdAtMs: options.now(),
        status: 'completed',
      };
      let session: AgentSession = {
        ...existing,
        status: 'running',
        messages: [...existing.messages, userMessage],
      };
      session = await saveSession(session);
      const run: ActiveRun = {
        runId,
        sessionId: input.sessionId,
        projectId: input.projectId,
        dir: input.dir,
        traceId,
        startedAt: options.now(),
        abort: new AbortController(),
        engine,
        timedOut: false,
        pending: null,
      };
      activeRun = run;
      emit({
        type: 'run_started',
        runId,
        sessionId: run.sessionId,
        userMessage,
      });
      options.logger.log({
        level: 'info',
        event: 'agent.run_started',
        traceId,
        runId,
        sessionId: run.sessionId,
        provider: config.provider,
        model: config.model,
        promptVersion: AGENT_PROMPT_VERSION,
      });
      if (engine === 'builtin') {
        void executeRun(run, session, input.activeContext).catch(() => {
          // executeRun 内部已收敛所有错误并清理 activeRun；此处兜底防止未处理 rejection。
        });
      } else {
        void executeDoubaoRun(run, session, input.activeContext, input).catch(() => {
          // executeDoubaoRun 内部已收敛所有错误并清理 activeRun；此处兜底。
        });
      }
      return { runId, sessionId: run.sessionId };
      } catch (error) {
        runClaimLocked = false;
        throw error;
      }
    },
    async cancelRun(runId) {
      if (activeRun === null || activeRun.runId !== runId) return { cancelled: false };
      const run = activeRun;
      run.abort.abort();
      if (run.pending !== null) {
        const pending = run.pending;
        run.pending = null;
        pending.resolve('reject');
      }
      return { cancelled: true };
    },
    async respondApproval(input) {
      if (activeRun === null || activeRun.runId !== input.runId) return { accepted: false };
      const pending = activeRun.pending;
      if (pending === null || pending.request.toolCallId !== input.toolCallId) {
        return { accepted: false };
      }
      activeRun.pending = null;
      pending.resolve(input.decision === 'approve' ? 'approve' : 'reject');
      return { accepted: true };
    },
    subscribe(listener) {
      return options.events.subscribe(listener);
    },
    dispose() {
      if (activeRun !== null) {
        activeRun.abort.abort();
        activeRun = null;
        runClaimLocked = false;
      }
    },
  };
}
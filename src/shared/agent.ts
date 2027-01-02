/**
 * 内置 Agent 线类型（主进程 ↔ preload ↔ 渲染层共用）：
 * 配置公开视图、会话/消息/事件、审批请求与结构化 Diff。
 * 注意：API Key 明文永不出现在这些类型中；配置读取只返回 `hasApiKey`。
 */
import type { ErrorCode } from './errors';
import type { FileStamp } from './types';
import type { PluginToolSource } from './plugins';

export const AGENT_PROVIDER_ID = 'openai-compatible' as const;
export type AgentProviderId = typeof AGENT_PROVIDER_ID;
export const AGENT_APPROVAL_MODE = 'always_confirm' as const;
export type AgentApprovalMode = typeof AGENT_APPROVAL_MODE;

/** 助手运行引擎：内置模型服务或受控的本地豆包 CLI。 */
export type AgentRunEngine = 'builtin' | 'doubao-cli-readonly' | 'doubao-cli-modify';

/** 豆包 CLI 探测状态（只返回状态与提示，不返回日志/密钥）。 */
export type AgentDoubaoProbeState =
  | 'ready'
  | 'not_found'
  | 'login_required'
  | 'unavailable'
  | 'error';

export interface AgentDoubaoProbeResult {
  readonly state: AgentDoubaoProbeState;
  readonly message: string;
  readonly cliKind?: 'classic' | 'desktop-sessions' | null;
}

export const AGENT_DEFAULTS = {
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  maxSteps: 8,
  maxStepsLimit: 24,
  sessionListLimit: 50,
} as const;

/** 工具风险等级：read 自动执行；write/destructive/export 逐次人工批准。 */
export type AgentToolRisk = 'read' | 'write' | 'destructive' | 'export';

/** 工具暴露范围：both = MCP 与内置 Agent 共用；in-app = 仅应用内。 */
export type AgentToolExposure = 'mcp' | 'in-app' | 'both';

/** 返回给渲染层的配置视图（不含密钥）。 */
export interface AgentConfigPublic {
  readonly schemaVersion: 1;
  readonly provider: AgentProviderId;
  readonly baseUrl: string;
  readonly model: string;
  readonly maxSteps: number;
  readonly enabled: boolean;
  readonly approvalMode: AgentApprovalMode;
  readonly hasApiKey: boolean;
  readonly privacyAccepted: boolean;
  /** 可选的豆包 CLI 可执行文件路径；空字符串表示自动探测。 */
  readonly doubaoCliPath: string;
}

/** 配置更新补丁（渲染层可写字段）。 */
export interface AgentConfigPatch {
  readonly enabled?: boolean;
  readonly baseUrl?: string;
  readonly model?: string;
  readonly maxSteps?: number;
  readonly privacyAccepted?: boolean;
  readonly doubaoCliPath?: string;
}

/** 渲染层当前活动上下文（发送给主进程注入系统提示与 get_active_context）。 */
export interface AgentActiveContext {
  readonly view: 'script' | 'storyboard';
  readonly scriptFileName: string | null;
  readonly scriptId: string | null;
  readonly scriptTitle: string | null;
  readonly sceneId: string | null;
  readonly sceneHeading: string | null;
  readonly storyboardTitle: string | null;
  readonly storyboardExists: boolean;
  readonly selectionText: string | null;
}

export interface AgentConnectionTestResult {
  readonly ok: boolean;
  readonly message: string;
  readonly latencyMs: number;
}

/** 结构化 Diff：字段 before → after。 */
export interface AgentDiffFieldChange {
  readonly field: string;
  readonly label: string;
  readonly before: string;
  readonly after: string;
}

export interface AgentDiffShotChange {
  readonly kind: 'added' | 'removed' | 'changed' | 'moved';
  readonly shotId: string | null;
  readonly shotNo: string;
  readonly title: string;
  readonly fields: readonly AgentDiffFieldChange[];
  readonly fromIndex?: number;
  readonly toIndex?: number;
}

export interface AgentDiffSummary {
  readonly added: number;
  readonly removed: number;
  readonly changed: number;
  readonly moved: number;
  readonly totalBefore: number;
  readonly totalAfter: number;
  readonly durationBeforeSec: number;
  readonly durationAfterSec: number;
}

export interface AgentDiffTarget {
  readonly kind: 'storyboard' | 'export' | 'none';
  readonly scriptId: string;
  readonly fileName?: string | null;
  readonly format?: string | null;
}

export interface AgentDiffExportInfo {
  readonly fileName: string;
  readonly format: string;
  readonly bytes: number;
  readonly overwrite: boolean;
}

export interface AgentDiff {
  readonly toolName: string;
  readonly action: string;
  readonly target: AgentDiffTarget;
  readonly summary: AgentDiffSummary;
  readonly titleChange: AgentDiffFieldChange | null;
  readonly changes: readonly AgentDiffShotChange[];
  readonly omittedChanges: number;
  readonly backupPlanned: boolean;
  readonly warnings: readonly string[];
  readonly exportInfo?: AgentDiffExportInfo;
}

/** 挂起审批请求（模型调用写工具后生成，等待人工批准/拒绝）。 */
export interface AgentApprovalRequest {
  readonly runId: string;
  readonly sessionId: string;
  readonly toolCallId: string;
  readonly toolName: string;
  readonly risk: AgentToolRisk;
  readonly action: string;
  readonly target: AgentDiffTarget;
  readonly diff: AgentDiff;
  readonly stamp: FileStamp | null;
  readonly createdAtMs: number;
}

/** 会话中保存的工具调用摘要（不存全文/绝对路径/堆栈）。 */
export interface AgentToolCallSummary {
  readonly id: string;
  readonly name: string;
  readonly risk: AgentToolRisk;
  /** 插件工具来源标识；内置工具缺省（undefined）。 */
  readonly source?: PluginToolSource;
  readonly status:
    | 'proposed'
    | 'awaiting_approval'
    | 'approved'
    | 'rejected'
    | 'executed'
    | 'failed'
    | 'stale'
    | 'cancelled'
    | 'interrupted';
  readonly summary: string;
  readonly errorCode?: string;
  readonly diff?: AgentDiff;
  readonly newStamp?: FileStamp | null;
}

export type AgentMessageStatus =
  | 'pending'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'interrupted';

export interface AgentMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly createdAtMs: number;
  readonly status: AgentMessageStatus;
  readonly errorCode?: string;
  readonly toolCalls?: readonly AgentToolCallSummary[];
}

export interface AgentSession {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly status: 'idle' | 'running' | 'interrupted';
  readonly messages: readonly AgentMessage[];
}

export interface AgentSessionSummary {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly messageCount: number;
  readonly status: 'idle' | 'running' | 'interrupted';
}

/** 主进程 → 渲染进程流式事件。 */
export type AgentEvent =
  | {
      readonly type: 'run_started';
      readonly runId: string;
      readonly sessionId: string;
      readonly userMessage: AgentMessage;
    }
  | {
      readonly type: 'assistant_delta';
      readonly runId: string;
      readonly sessionId: string;
      readonly delta: string;
    }
  | {
      readonly type: 'run_stage';
      readonly runId: string;
      readonly sessionId: string;
      readonly stage: 'preparing' | 'backing_up' | 'running' | 'finalizing';
      readonly label: string;
    }
  | {
      readonly type: 'assistant_message';
      readonly runId: string;
      readonly sessionId: string;
      readonly message: AgentMessage;
    }
  | {
      readonly type: 'approval_requested';
      readonly runId: string;
      readonly sessionId: string;
      readonly request: AgentApprovalRequest;
    }
  | {
      readonly type: 'approval_resolved';
      readonly runId: string;
      readonly sessionId: string;
      readonly toolCallId: string;
      readonly decision: 'approved' | 'rejected' | 'stale' | 'cancelled';
      readonly message: string;
      readonly newStamp?: FileStamp | null;
    }
  | {
      readonly type: 'tool_completed';
      readonly runId: string;
      readonly sessionId: string;
      readonly toolCall: AgentToolCallSummary;
    }
  | {
      readonly type: 'run_completed';
      readonly runId: string;
      readonly sessionId: string;
      readonly message: AgentMessage;
    }
  | {
      readonly type: 'run_failed';
      readonly runId: string;
      readonly sessionId: string;
      readonly errorCode: ErrorCode;
      readonly message: string;
      readonly retryable: boolean;
    }
  | {
      readonly type: 'run_cancelled';
      readonly runId: string;
      readonly sessionId: string;
      readonly message: AgentMessage;
    }
  | {
      readonly type: 'document-changed';
      readonly runId: string;
      readonly projectId: string;
      readonly scriptId: string;
      readonly stamp: FileStamp | null;
    }
  | {
      readonly type: 'session_updated';
      readonly session: AgentSession;
    };

/** agent:run-start 的请求载荷（除 traceId 外）。 */
export interface AgentRunStartInput {
  readonly projectId: string;
  readonly dir: string;
  readonly sessionId: string;
  readonly userMessage: string;
  readonly activeContext: AgentActiveContext | null;
  /** 运行引擎；缺省为内置模型服务（兼容既有调用）。 */
  readonly engine?: AgentRunEngine;
}

/** agent:run-start 的返回。 */
export interface AgentRunHandle {
  readonly runId: string;
  readonly sessionId: string;
}

/** agent:approval-respond 的返回。 */
export interface AgentApprovalResult {
  readonly accepted: boolean;
}
import { useState } from 'react';
import type { AgentApprovalRequest, AgentToolCallSummary } from '@shared/agent';
import type { AgentApprovalDecision } from './agent-context';
import { AgentDiffCard } from './agent-diff-card';

interface AgentToolCardProps {
  readonly toolCall: AgentToolCallSummary;
  readonly pendingApproval: AgentApprovalRequest | null;
  readonly decision: AgentApprovalDecision | null;
  readonly busy: boolean;
  readonly onApprove: (request: AgentApprovalRequest) => void;
  readonly onReject: (request: AgentApprovalRequest) => void;
  readonly onRegenerate: () => void;
}

function SourceBadge({ source }: { readonly source: AgentToolCallSummary['source'] }) {
  if (source === undefined) return null;
  return (
    <span
      className="agent-tool-source-badge"
      data-testid="agent-tool-source-badge"
      data-plugin-id={source.pluginId}
    >
      {source.pluginName}
    </span>
  );
}

/** 工具调用摘要卡片：read 工具可展开查看摘要；写工具渲染结构化 Diff 审批卡片。 */
export function AgentToolCard({
  toolCall,
  pendingApproval,
  decision,
  busy,
  onApprove,
  onReject,
  onRegenerate,
}: AgentToolCardProps) {
  const [expanded, setExpanded] = useState(false);
  const isRead = toolCall.risk === 'read';

  if (!isRead) {
    const request = pendingApproval?.toolCallId === toolCall.id ? pendingApproval : null;
    const fallbackRequest = buildFallbackRequest(toolCall);
    const activeRequest = request ?? fallbackRequest;
    if (activeRequest === null) {
      return (
        <div className="agent-tool-card" data-testid="agent-tool-card" data-risk={toolCall.risk}>
          <span className="agent-tool-name">{toolCall.name}</span>
          <SourceBadge source={toolCall.source} />
          <span className="agent-tool-summary">{toolCall.summary}</span>
        </div>
      );
    }
    return (
      <AgentDiffCard
        request={activeRequest}
        decision={request !== null ? decision : decisionFromStatus(toolCall.status)}
        busy={busy}
        onApprove={() => onApprove(activeRequest)}
        onReject={() => onReject(activeRequest)}
        onRegenerate={onRegenerate}
      />
    );
  }

  return (
    <div className="agent-tool-card" data-testid="agent-tool-card" data-risk="read">
      <button
        type="button"
        className="agent-tool-head"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <span className="agent-tool-name">{toolCall.name}</span>
        <SourceBadge source={toolCall.source} />
        <span className="agent-tool-summary">{toolCall.summary}</span>
        <span className="agent-tool-expand">{expanded ? '收起' : '展开'}</span>
      </button>
      {expanded ? (
        <div className="agent-tool-detail" data-testid="agent-tool-detail">
          {toolCall.errorCode !== undefined ? <div className="agent-tool-error">{toolCall.errorCode}</div> : null}
          <p>{toolCall.summary}</p>
        </div>
      ) : null}
    </div>
  );
}

function decisionFromStatus(status: AgentToolCallSummary['status']): AgentApprovalDecision | null {
  switch (status) {
    case 'approved':
    case 'executed':
      return 'approved';
    case 'rejected':
      return 'rejected';
    case 'stale':
      return 'stale';
    case 'cancelled':
    case 'interrupted':
      return 'cancelled';
    default:
      return null;
  }
}

/** 历史会话中已落盘的工具摘要：由 diff 重建只读审批卡片请求（无挂起 runId 时用占位值）。 */
function buildFallbackRequest(toolCall: AgentToolCallSummary): AgentApprovalRequest | null {
  if (toolCall.diff === undefined) return null;
  return {
    runId: '',
    sessionId: '',
    toolCallId: toolCall.id,
    toolName: toolCall.name,
    risk: toolCall.risk,
    action: toolCall.summary,
    target: toolCall.diff.target,
    diff: toolCall.diff,
    stamp: null,
    createdAtMs: 0,
  };
}

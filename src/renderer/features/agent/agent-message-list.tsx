import type { AgentApprovalRequest, AgentMessage } from '@shared/agent';
import { Markdown } from './markdown';
import { AgentToolCard } from './agent-tool-card';
import type { AgentApprovalDecision } from './agent-context';

interface AgentMessageListProps {
  readonly messages: readonly AgentMessage[];
  readonly pendingApproval: AgentApprovalRequest | null;
  readonly approvalDecisions: Readonly<Record<string, AgentApprovalDecision>>;
  readonly running: boolean;
  readonly approvalBusy: boolean;
  readonly onApprove: (request: AgentApprovalRequest) => void;
  readonly onReject: (request: AgentApprovalRequest) => void;
  readonly onRegenerate: () => void;
}

function statusLabel(message: AgentMessage): string | null {
  switch (message.status) {
    case 'failed':
      return '运行失败';
    case 'cancelled':
      return '已取消';
    case 'interrupted':
      return '已中断';
    default:
      return null;
  }
}

/** 消息流：用户 / 助手气泡 + 工具卡片；助手文本走安全基础 Markdown 渲染。 */
export function AgentMessageList({
  messages,
  pendingApproval,
  approvalDecisions,
  running,
  approvalBusy,
  onApprove,
  onReject,
  onRegenerate,
}: AgentMessageListProps) {
  if (messages.length === 0) return null;
  return (
    <div className="agent-messages" data-testid="agent-messages">
      {messages.map((message, index) => {
        const isUser = message.role === 'user';
        const label = statusLabel(message);
        const isStreaming = message.status === 'pending' && index === messages.length - 1 && running;
        return (
          <div
            key={message.id}
            className={`agent-message agent-message-${isUser ? 'user' : 'assistant'}`}
            data-role={message.role}
            data-status={message.status}
          >
            <div className="agent-bubble">
              {isUser ? (
                <span className="agent-bubble-text">{message.text}</span>
              ) : (
                <>
                  {message.text !== '' ? <Markdown text={message.text} testId="agent-message-markdown" /> : null}
                  {isStreaming ? <span className="agent-stream-cursor" data-testid="agent-stream-cursor" /> : null}
                </>
              )}
              {label !== null ? (
                <div className="agent-message-status" data-testid="agent-message-status">
                  {label}
                  {message.errorCode !== undefined ? `（${message.errorCode}）` : ''}
                </div>
              ) : null}
            </div>
            {message.toolCalls !== undefined && message.toolCalls.length > 0 ? (
              <div className="agent-tool-cards">
                {message.toolCalls.map((toolCall) => (
                  <AgentToolCard
                    key={toolCall.id}
                    toolCall={toolCall}
                    pendingApproval={pendingApproval}
                    decision={approvalDecisions[toolCall.id] ?? null}
                    busy={approvalBusy}
                    onApprove={onApprove}
                    onReject={onReject}
                    onRegenerate={onRegenerate}
                  />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

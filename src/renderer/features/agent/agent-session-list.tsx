import type { AgentSessionSummary } from '@shared/agent';

interface AgentSessionListProps {
  readonly sessions: readonly AgentSessionSummary[];
  readonly currentSessionId: string | null;
  readonly onSelect: (sessionId: string) => void;
  readonly onDelete: (sessionId: string) => void;
  readonly disabled: boolean;
}

function formatTime(updatedAtMs: number): string {
  if (updatedAtMs <= 0) return '';
  const diff = Date.now() - updatedAtMs;
  const minute = 60_000;
  if (diff < minute) return '刚刚';
  if (diff < 60 * minute) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))} 小时前`;
  const date = new Date(updatedAtMs);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** 历史会话列表：切换 / 删除；运行中禁用操作避免串会话。 */
export function AgentSessionList({
  sessions,
  currentSessionId,
  onSelect,
  onDelete,
  disabled,
}: AgentSessionListProps) {
  if (sessions.length === 0) {
    return (
      <div className="agent-session-list" data-testid="agent-session-list">
        <p className="agent-session-empty">暂无历史会话</p>
      </div>
    );
  }
  return (
    <div className="agent-session-list" data-testid="agent-session-list">
      {sessions.map((session) => {
        const isActive = session.id === currentSessionId;
        return (
          <div
            key={session.id}
            className="agent-session-item"
            data-active={isActive ? 'true' : 'false'}
            data-testid="agent-session-item"
          >
            <button
              type="button"
              className="agent-session-item-main"
              disabled={disabled}
              onClick={() => onSelect(session.id)}
              title={session.title}
            >
              <span className="agent-session-title">{session.title}</span>
              <span className="agent-session-meta">
                {formatTime(session.updatedAtMs)} · {session.messageCount} 条
              </span>
            </button>
            <button
              type="button"
              className="agent-session-delete"
              data-testid="agent-session-delete-button"
              aria-label="删除会话"
              disabled={disabled}
              onClick={() => onDelete(session.id)}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

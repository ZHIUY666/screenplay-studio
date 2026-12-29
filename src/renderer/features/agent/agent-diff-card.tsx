import type { AgentApprovalRequest, AgentDiffShotChange, AgentToolRisk } from '@shared/agent';
import { formatDurationHuman } from '@core/storyboard/stats';
import { Button } from '@renderer/ui/button';
import type { AgentApprovalDecision } from './agent-context';

const RISK_LABELS: Readonly<Record<AgentToolRisk, string>> = {
  read: '只读',
  write: '写入',
  destructive: '危险操作',
  export: '导出',
};

const SHOT_KIND_LABELS: Readonly<Record<AgentDiffShotChange['kind'], string>> = {
  added: '新增',
  removed: '删除',
  changed: '修改',
  moved: '移动',
};

interface AgentDiffCardProps {
  readonly request: AgentApprovalRequest;
  /** 已审批终态；null 表示仍在等待人工批准。 */
  readonly decision: AgentApprovalDecision | null;
  readonly busy: boolean;
  readonly onApprove: (request: AgentApprovalRequest) => void;
  readonly onReject: (request: AgentApprovalRequest) => void;
  readonly onRegenerate: () => void;
}

function shotTarget(change: AgentDiffShotChange): string {
  const parts = [change.shotNo, change.title].filter((part) => part.trim() !== '');
  return parts.length > 0 ? parts.join(' · ') : '未命名镜头';
}

/** 结构化 Diff 审批卡片：展示目标、风险、标题变化、逐镜头 before→after 与统计摘要。 */
export function AgentDiffCard({
  request,
  decision,
  busy,
  onApprove,
  onReject,
  onRegenerate,
}: AgentDiffCardProps) {
  const { diff, risk, action } = request;
  const { summary, titleChange, changes, warnings, exportInfo, target } = diff;
  const stale = decision === 'stale';
  const resolved = decision !== null && decision !== undefined;
  const highRisk = risk === 'destructive' || risk === 'export';

  const durationDelta = summary.durationAfterSec - summary.durationBeforeSec;
  const durationText = `${formatDurationHuman(summary.durationBeforeSec)} → ${formatDurationHuman(summary.durationAfterSec)}（${durationDelta >= 0 ? '+' : ''}${Math.round(durationDelta)} 秒）`;

  return (
    <div className={`agent-diff-card ${highRisk ? 'agent-diff-risk-high' : ''}`} data-testid="agent-diff-card">
      <div className="agent-diff-head">
        <span className="agent-risk-badge" data-risk={risk} data-testid="agent-risk-badge">
          {RISK_LABELS[risk]}
        </span>
        <span className="agent-diff-action">{action}</span>
        {target.fileName ? (
          <span className="agent-diff-target" title={target.fileName}>
            {target.fileName}
          </span>
        ) : (
          <span className="agent-diff-target">{target.scriptId}</span>
        )}
      </div>

      {titleChange !== null ? (
        <div className="agent-diff-row" data-testid="agent-diff-title-change">
          <span className="agent-diff-field-label">{titleChange.label}</span>
          <span className="agent-diff-values">
            <span className="agent-diff-before">{titleChange.before || '（空）'}</span>
            <span className="agent-diff-arrow">→</span>
            <span className="agent-diff-after">{titleChange.after || '（空）'}</span>
          </span>
        </div>
      ) : null}

      <div className="agent-diff-summary" data-testid="agent-diff-summary">
        <span>{`+${summary.added} 新增`}</span>
        <span>{`~${summary.changed} 修改`}</span>
        <span>{`-${summary.removed} 删除`}</span>
        {summary.moved > 0 ? <span>{`↔${summary.moved} 移动`}</span> : null}
        <span>{durationText}</span>
      </div>

      {changes.length > 0 ? (
        <ul className="agent-diff-changes">
          {changes.map((change, index) => (
            <li key={`${change.shotId ?? change.shotNo}-${index}`} className="agent-diff-shot">
              <div className="agent-diff-shot-head">
                <span className="agent-diff-shot-kind" data-kind={change.kind}>
                  {SHOT_KIND_LABELS[change.kind]}
                </span>
                <span className="agent-diff-shot-title">{shotTarget(change)}</span>
                {change.fromIndex !== undefined && change.toIndex !== undefined ? (
                  <span className="agent-diff-shot-move">{`#${change.fromIndex + 1} → #${change.toIndex + 1}`}</span>
                ) : null}
              </div>
              {change.fields.length > 0 ? (
                <ul className="agent-diff-fields">
                  {change.fields.map((field, fieldIndex) => (
                    <li key={`${field.field}-${fieldIndex}`} className="agent-diff-field">
                      <span className="agent-diff-field-label">{field.label}</span>
                      <span className="agent-diff-values">
                        <span className="agent-diff-before">{field.before || '（空）'}</span>
                        <span className="agent-diff-arrow">→</span>
                        <span className="agent-diff-after">{field.after || '（空）'}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {exportInfo !== undefined ? (
        <div className="agent-diff-export" data-testid="agent-diff-export">
          <span>{`导出文件：${exportInfo.fileName}（${exportInfo.format}，${exportInfo.bytes} 字节）`}</span>
          {exportInfo.overwrite ? <span className="agent-diff-warn-text">将覆盖已有文件</span> : null}
        </div>
      ) : null}

      {warnings.length > 0 ? (
        <ul className="agent-diff-warnings" data-testid="agent-diff-warnings">
          {warnings.map((warning, index) => (
            <li key={index}>{warning}</li>
          ))}
        </ul>
      ) : null}

      {resolved ? (
        <div className="agent-diff-footer" data-testid="agent-diff-status" data-decision={decision}>
          {decision === 'approved' ? <span>已应用</span> : null}
          {decision === 'rejected' ? <span>已拒绝，未写入磁盘</span> : null}
          {decision === 'cancelled' ? <span>已取消</span> : null}
          {stale ? (
            <>
              <span className="agent-diff-stale-text">文件已变化，变更已过期</span>
              <Button testId="agent-regenerate-button" size="sm" onClick={onRegenerate}>
                重新生成建议
              </Button>
            </>
          ) : null}
        </div>
      ) : (
        <div className="agent-diff-footer">
          <Button
            testId="agent-approve-button"
            kind="primary"
            size="sm"
            disabled={busy}
            onClick={() => onApprove(request)}
          >
            批准并应用
          </Button>
          <Button testId="agent-reject-button" kind="danger" size="sm" disabled={busy} onClick={() => onReject(request)}>
            拒绝
          </Button>
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentApprovalRequest } from '@shared/agent';
import { useAgentOptional, agentIsConfigured } from './use-agent';
import {
  PLUGINS_CHANGED_EVENT,
  refreshSharedPlugins,
  usePluginList,
} from '@renderer/features/plugins/plugin-context';
import { useServices } from '@renderer/services/services-context';
import { AgentMessageList } from './agent-message-list';
import { AgentDiffCard } from './agent-diff-card';
import { AgentSessionList } from './agent-session-list';
import { AgentSettingsDialog } from './agent-settings-dialog';
import { AgentPrivacyDialog } from './agent-privacy-dialog';
import './agent.css';

/** 右侧助手面板：头部、会话列表、消息流、底部输入与设置 / 隐私对话框。 */
export function AgentPanel() {
  const agent = useAgentOptional();
  const services = useServices();
  const { list: pluginList } = usePluginList();
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const messagesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void refreshSharedPlugins(services, { dispatch: false });
    const onChange = () => void refreshSharedPlugins(services, { dispatch: false });
    window.addEventListener(PLUGINS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(PLUGINS_CHANGED_EVENT, onChange);
  }, [services]);

  const pluginSkills = useMemo(() => {
    if (pluginList === null || pluginList.killSwitch || !pluginList.systemEnabled) return [];
    return pluginList.plugins
      .filter((plugin) => plugin.enabled)
      .flatMap((plugin) =>
        plugin.contributes.skills.map((skill) => ({
          pluginId: plugin.id,
          pluginName: plugin.name,
          skillId: skill.id,
          title: skill.title,
        })),
      );
  }, [pluginList]);

  const ctx = agent;
  useEffect(() => {
    if (ctx === null || !ctx.panelOpen) return;
    const container = messagesRef.current;
    if (container !== null) container.scrollTop = container.scrollHeight;
  }, [ctx?.messages, ctx?.running, ctx?.panelOpen]);

  if (ctx === null || !ctx.panelOpen) return null;

  const { config, loadError, messages, pendingApproval, resolvedApproval, approvalDecisions, running, approvalBusy } = ctx;
  const configured = agentIsConfigured(config);
  const disabled = config !== null && !config.enabled;
  const privacyPending = config !== null && config.privacyAccepted !== true;

  const handleApprove = (request: AgentApprovalRequest) => void ctx.respondApproval(request, 'approve');
  const handleReject = (request: AgentApprovalRequest) => void ctx.respondApproval(request, 'reject');

  const canSend = !running && !disabled && configured && loadError === null;

  const handleSend = () => {
    if (draft.trim() === '') return;
    void ctx.sendMessage(draft);
    setDraft('');
  };

  const contextLabel =
    ctx.activeContext?.scriptTitle ??
    ctx.activeContext?.storyboardTitle ??
    (ctx.activeContext !== null ? '活动上下文' : '未选择剧本');

  return (
    <aside className="agent-panel" data-testid="agent-panel" aria-label="助手面板">
      <header className="agent-panel-header">
        <div className="agent-panel-title-row">
          <h2 className="agent-panel-title">助手</h2>
          <span className="agent-context-label" data-testid="agent-context-label" title={contextLabel}>
            {contextLabel}
          </span>
        </div>
        <div className="agent-panel-actions">
          <button
            type="button"
            data-testid="agent-new-session-button"
            className="btn btn-default btn-sm"
            onClick={() => void ctx.startNewSession()}
          >
            新建会话
          </button>
          <button
            type="button"
            data-testid="agent-sessions-button"
            className="ui-icon-button"
            aria-label="历史会话"
            aria-expanded={sessionsOpen}
            onClick={() => setSessionsOpen((prev) => !prev)}
          >
            历史
          </button>
          <button
            type="button"
            data-testid="agent-settings-button"
            className="ui-icon-button"
            aria-label="助手设置"
            onClick={ctx.openSettings}
          >
            设置
          </button>
          <button
            type="button"
            data-testid="agent-close-button"
            className="ui-icon-button"
            aria-label="关闭助手面板"
            onClick={ctx.closePanel}
          >
            ×
          </button>
        </div>
      </header>

      {pluginSkills.length > 0 ? (
        <div className="agent-plugin-skills" data-testid="agent-plugin-skills">
          {pluginSkills.map((skill) => (
            <span
              key={`${skill.pluginId}:${skill.skillId}`}
              className="agent-plugin-skill-badge"
              data-testid="agent-plugin-skill-badge"
              data-plugin-id={skill.pluginId}
              data-skill-id={skill.skillId}
            >
              {skill.pluginName} · {skill.title}
            </span>
          ))}
        </div>
      ) : null}

      {sessionsOpen ? (
        <AgentSessionList
          sessions={ctx.sessions}
          currentSessionId={ctx.currentSession?.id ?? null}
          disabled={running}
          onSelect={(id) => void ctx.switchSession(id)}
          onDelete={(id) => void ctx.deleteSession(id)}
        />
      ) : null}

      <div className="agent-panel-body" ref={messagesRef}>
        {loadError !== null ? (
          <div className="agent-error-banner" data-testid="agent-error-banner">
            <p>助手不可用：{loadError}</p>
          </div>
        ) : config === null ? (
          <div className="agent-empty-state" data-testid="agent-loading-state">
            正在加载助手配置…
          </div>
        ) : messages.length === 0 && !running ? (
          <div className="agent-empty-state" data-testid="agent-empty-state">
            <h3>你好，我是写作助手</h3>
            <p>可以帮你分析剧本、梳理场次、提出拆镜建议、检查分镜格式。先在右侧设置中配置模型服务。</p>
          </div>
        ) : (
          <AgentMessageList
            messages={messages}
            pendingApproval={pendingApproval}
            approvalDecisions={approvalDecisions}
            running={running}
            approvalBusy={approvalBusy}
            onApprove={handleApprove}
            onReject={handleReject}
            onRegenerate={ctx.regenerateStaleSuggestion}
          />
        )}

        {pendingApproval !== null ? (
          <AgentDiffCard
            request={pendingApproval}
            decision={null}
            busy={approvalBusy}
            onApprove={handleApprove}
            onReject={handleReject}
            onRegenerate={ctx.regenerateStaleSuggestion}
          />
        ) : resolvedApproval !== null ? (
          <AgentDiffCard
            request={resolvedApproval.request}
            decision={resolvedApproval.decision}
            busy={approvalBusy}
            onApprove={handleApprove}
            onReject={handleReject}
            onRegenerate={ctx.regenerateStaleSuggestion}
          />
        ) : null}

        {ctx.lastError !== null && loadError === null ? (
          <div className="agent-error-banner" data-testid="agent-run-error">
            <p>
              {ctx.lastError.message}（{ctx.lastError.code}）
            </p>
          </div>
        ) : null}
      </div>

      <footer className="agent-panel-footer">
        {disabled ? (
          <p className="agent-footer-hint" data-testid="agent-disabled-hint">
            助手已在设置中关闭，可打开设置重新启用。
          </p>
        ) : !configured ? (
          <p className="agent-footer-hint" data-testid="agent-not-configured-hint">
            尚未配置模型服务：请在设置中填写 Base URL、模型并保存 API Key。
          </p>
        ) : privacyPending ? (
          <p className="agent-footer-hint" data-testid="agent-privacy-hint">
            发送前需先确认隐私说明。
          </p>
        ) : null}
        <div className="agent-input-row">
          <textarea
            data-testid="agent-input"
            className="agent-input"
            rows={3}
            placeholder="输入消息，Enter 发送，Shift+Enter 换行"
            value={draft}
            disabled={loadError !== null || disabled}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                handleSend();
              }
            }}
          />
          {running ? (
            <button
              type="button"
              data-testid="agent-stop-button"
              className="btn btn-danger btn-sm"
              onClick={() => void ctx.cancelRun()}
            >
              停止
            </button>
          ) : (
            <button
              type="button"
              data-testid="agent-send-button"
              className="btn btn-primary btn-sm"
              disabled={!canSend || draft.trim() === ''}
              onClick={handleSend}
            >
              发送
            </button>
          )}
        </div>
      </footer>

      {ctx.settingsOpen && config !== null ? (
        <AgentSettingsDialog
          config={config}
          onClose={ctx.closeSettings}
          onSave={ctx.updateConfig}
          onSaveSecret={ctx.saveSecret}
          onClearSecret={ctx.clearSecret}
          onTestConnection={ctx.testConnection}
        />
      ) : null}

      {ctx.privacyOpen ? (
        <AgentPrivacyDialog
          accepted={config?.privacyAccepted === true}
          onAccept={ctx.acceptPrivacy}
          onClose={ctx.closePrivacy}
        />
      ) : null}
    </aside>
  );
}

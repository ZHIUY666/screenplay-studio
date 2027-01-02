import { useEffect, useRef, useState } from 'react';
import type { AgentApprovalRequest, AgentDoubaoProbeResult, AgentRunEngine } from '@shared/agent';
import { useAgentOptional, agentIsConfigured, isDoubaoCliEngine } from './use-agent';
import { PLUGINS_CHANGED_EVENT, refreshSharedPlugins } from '@renderer/features/plugins/plugin-context';
import { useServices } from '@renderer/services/services-context';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { AgentMessageList } from './agent-message-list';
import { AgentDiffCard } from './agent-diff-card';
import { AgentSessionList } from './agent-session-list';
import { AgentSettingsDialog } from './agent-settings-dialog';
import { AgentPrivacyDialog } from './agent-privacy-dialog';
import './agent.css';

const ENGINE_OPTIONS: ReadonlyArray<{ value: AgentRunEngine; label: string }> = [
  { value: 'builtin', label: '内置助手（模型服务）' },
  { value: 'doubao-cli-readonly', label: '豆包 CLI · 只读分析/咨询' },
  { value: 'doubao-cli-modify', label: '豆包 CLI · 允许修改当前项目' },
];

/** 各探测状态下的补充可操作提示（主消息仍以后端返回的 message 为准）。 */
const PROBE_HINTS: Readonly<Record<AgentDoubaoProbeResult['state'], string | null>> = {
  ready: null,
  not_found: '未检测到豆包 CLI：可执行 npm install -g @bytedance/doubao-cli 安装，或在助手设置中填写本机 doubao.exe / 命令路径（留空自动探测，也支持环境变量 SCREENPLAY_DOUBAO_CLI_PATH）。',
  login_required: '尚未登录：请在终端运行 doubao login，按提示在豆包中确认后重试。',
  unavailable: '豆包 CLI 后端不可用，请确认应用插件总开关已开启后重试。',
  error: '检测失败，请重试或查看助手设置中的 CLI 路径配置。',
};

/** 右侧助手面板：头部、引擎选择、会话列表、消息流、底部输入与设置 / 隐私 / 修改确认对话框。 */
export function AgentPanel() {
  const agent = useAgentOptional();
  const services = useServices();
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const messagesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void refreshSharedPlugins(services, { dispatch: false });
    const onChange = () => void refreshSharedPlugins(services, { dispatch: false });
    window.addEventListener(PLUGINS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(PLUGINS_CHANGED_EVENT, onChange);
  }, [services]);

  const ctx = agent;
  useEffect(() => {
    if (ctx === null || !ctx.panelOpen) return;
    const container = messagesRef.current;
    if (container !== null) container.scrollTop = container.scrollHeight;
  }, [ctx?.messages, ctx?.running, ctx?.panelOpen, ctx?.runStageLabel]);

  if (ctx === null || !ctx.panelOpen) return null;

  const { config, loadError, messages, pendingApproval, resolvedApproval, approvalDecisions, running, approvalBusy } = ctx;
  const configured = agentIsConfigured(config);
  const disabled = config !== null && !config.enabled;
  const privacyPending = config !== null && config.privacyAccepted !== true;
  const cliMode = isDoubaoCliEngine(ctx.engine);
  const cliPluginDisabled = cliMode && !ctx.doubaoCliPluginEnabled;
  const probe = ctx.probe;
  const probeBlocked = cliMode && probe !== null && probe.state !== 'ready';

  const handleApprove = (request: AgentApprovalRequest) => void ctx.respondApproval(request, 'approve');
  const handleReject = (request: AgentApprovalRequest) => void ctx.respondApproval(request, 'reject');

  const canSend =
    !running &&
    !disabled &&
    loadError === null &&
    !cliPluginDisabled &&
    !probeBlocked &&
    (ctx.engine === 'builtin' ? configured : true);

  const handleSend = () => {
    if (draft.trim() === '') return;
    void ctx.sendMessage(draft);
  };

  const contextLabel =
    ctx.activeContext?.scriptTitle ??
    ctx.activeContext?.storyboardTitle ??
    (ctx.activeContext !== null ? '活动上下文' : '未选择剧本');

  const probeHint = probe !== null ? PROBE_HINTS[probe.state] : null;
  const noticeText =
    ctx.engine === 'doubao-cli-readonly'
      ? '由本机豆包 CLI 在当前项目目录内只读分析，不会修改项目文件。'
      : ctx.engine === 'doubao-cli-modify'
        ? '将由本机豆包 CLI 直接修改当前打开项目目录中的文件；执行前会再次确认，确认后 CLI 以「允许所有操作」权限运行（可能访问项目外文件与网络），并自动创建项目文件快照。'
        : null;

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

      <div className="agent-engine-row">
        <label className="agent-engine-label" htmlFor="agent-engine-select">
          使用方式
        </label>
        <select
          id="agent-engine-select"
          data-testid="agent-engine-select"
          className="agent-engine-select"
          value={ctx.engine}
          onChange={(event) => ctx.setEngine(event.target.value as AgentRunEngine)}
        >
          {ENGINE_OPTIONS.map((option) => {
            const optionCli = isDoubaoCliEngine(option.value);
            const optionDisabled = optionCli && !ctx.doubaoCliPluginEnabled;
            return (
              <option key={option.value} value={option.value} disabled={optionDisabled}>
                {option.label}
              </option>
            );
          })}
        </select>
      </div>

      {noticeText !== null ? (
        <div className="agent-doubao-notice" data-testid="agent-doubao-notice">
          {noticeText}
        </div>
      ) : null}

      {cliMode ? (
        <div className="agent-doubao-status" data-testid="agent-doubao-status">
          <span className="agent-doubao-status-text">
            {ctx.probeLoading ? '正在检测豆包 CLI…' : probe?.message ?? '尚未检测豆包 CLI'}
          </span>
          {probeHint !== null && !ctx.probeLoading ? (
            <span className="agent-doubao-status-hint">{probeHint}</span>
          ) : null}
          <Button
            testId="agent-doubao-probe-button"
            size="sm"
            disabled={ctx.probeLoading}
            onClick={ctx.probeDoubao}
          >
            重新检测
          </Button>
        </div>
      ) : null}

      {cliPluginDisabled ? (
        <p className="agent-footer-hint" data-testid="agent-doubao-disabled-hint">
          豆包 CLI 插件已在插件管理中停用，请先在插件管理中启用后再使用。
        </p>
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

        {running && ctx.runStageLabel !== null ? (
          <div className="agent-run-stage" data-testid="agent-run-stage">
            {ctx.runStageLabel}
          </div>
        ) : null}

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
        ) : ctx.engine === 'builtin' && !configured ? (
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
                // 与发送按钮保持同一可用性判断（如 CLI 探测未就绪 / 插件停用时不可发送）。
                if (!canSend) return;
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

      {ctx.pendingCliConfirm ? (
        <Dialog
          testId="agent-doubao-modify-confirm"
          title="确认由豆包 CLI 修改当前项目？"
          size="confirm"
          onClose={ctx.cancelCliModify}
          footer={
            <>
              <Button testId="agent-doubao-confirm-cancel" onClick={ctx.cancelCliModify}>
                取消
              </Button>
              <Button
                testId="agent-doubao-confirm-button"
                kind="primary"
                onClick={() => void ctx.confirmCliModify()}
              >
                确认并执行
              </Button>
            </>
          }
        >
          <p className="agent-confirm-text">
            本轮将由本机豆包 CLI 直接在当前项目目录中创建 / 修改 / 覆盖项目文件。确认后 CLI 将以「允许所有操作」权限运行（可能访问项目目录之外的文件或网络），请只对可信项目使用；
            执行前会自动创建项目内受支持文件的快照，可在版本管理中恢复，运行中也可随时停止。是否继续？
          </p>
        </Dialog>
      ) : null}
    </aside>
  );
}

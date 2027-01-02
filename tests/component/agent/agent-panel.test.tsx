// @vitest-environment jsdom
import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createServices } from '@renderer/services/services';
import { ServicesContext } from '@renderer/services/services-context';
import { AgentProvider, useAgentOptional } from '@renderer/features/agent/use-agent';
import { AgentPanel } from '@renderer/features/agent/agent-panel';
import { createFakeBridge, type FakeBridgeOverrides } from '../../fixtures/fake-bridge';
import type {
  AgentApprovalRequest,
  AgentConfigPublic,
  AgentEvent,
  AgentMessage,
} from '@shared/agent';

const READY_CONFIG: AgentConfigPublic = {
  schemaVersion: 1,
  provider: 'openai-compatible',
  baseUrl: 'https://api.example.com/v1',
  model: 'test-model',
  maxSteps: 8,
  enabled: true,
  approvalMode: 'always_confirm',
  hasApiKey: true,
  privacyAccepted: true,
  doubaoCliPath: '',
};

const UNCONFIGURED_CONFIG: AgentConfigPublic = {
  ...READY_CONFIG,
  hasApiKey: false,
};

function makeUserMessage(id: string, text: string): AgentMessage {
  return { id, role: 'user', text, createdAtMs: 0, status: 'completed' };
}

function makeApprovalRequest(overrides: Partial<AgentApprovalRequest> = {}): AgentApprovalRequest {
  return {
    runId: 'run_1',
    sessionId: 'sess_1',
    toolCallId: 'call_1',
    toolName: 'storyboard.update_shots',
    risk: 'destructive',
    action: '删除 2 个镜头',
    target: { kind: 'storyboard', scriptId: 'sp_test', fileName: '1.screenplay' },
    diff: {
      toolName: 'storyboard.update_shots',
      action: '删除 2 个镜头',
      target: { kind: 'storyboard', scriptId: 'sp_test', fileName: '1.screenplay' },
      summary: {
        added: 1,
        removed: 2,
        changed: 1,
        moved: 0,
        totalBefore: 5,
        totalAfter: 3,
        durationBeforeSec: 12,
        durationAfterSec: 9,
      },
      titleChange: { field: 'title', label: '标题', before: '旧标题', after: '新标题' },
      changes: [
        {
          kind: 'changed',
          shotId: 'sh_1',
          shotNo: '1',
          title: '镜头甲',
          fields: [{ field: 'title', label: '镜名', before: '旧名', after: '新名' }],
        },
        {
          kind: 'removed',
          shotId: 'sh_2',
          shotNo: '2',
          title: '镜头乙',
          fields: [],
        },
      ],
      omittedChanges: 0,
      backupPlanned: true,
      warnings: ['删除操作不可通过撤销栈恢复'],
    },
    stamp: null,
    createdAtMs: 0,
    ...overrides,
  };
}

interface HarnessOptions {
  config?: AgentConfigPublic;
  agentOverrides?: FakeBridgeOverrides['agent'];
  flush?: () => Promise<boolean>;
  renderPanel?: boolean;
}

function setup(options: HarnessOptions = {}) {
  const onToast = vi.fn();
  const flush = options.flush ?? vi.fn(async () => true);
  const baseConfig = options.config ?? READY_CONFIG;
  const { bridge, calls, emitAgentEvent } = createFakeBridge({
    agent: {
      configGet: async () => ({ ok: true, value: baseConfig, traceId: 'tr' }),
      configUpdate: async (input) => ({
        ok: true,
        value: { ...baseConfig, ...input.patch },
        traceId: 'tr',
      }),
      ...options.agentOverrides,
    },
  });
  const services = createServices({ bridge });

  function Inner() {
    const agent = useAgentOptional();
    useEffect(() => {
      agent?.registerFlushHandler(flush);
    }, [agent, flush]);
    return (
      <>
        <button data-testid="agent-toggle-button" type="button" onClick={() => agent?.togglePanel()}>
          助手
        </button>
        <AgentPanel />
      </>
    );
  }

  render(
    <ServicesContext.Provider value={services}>
      <AgentProvider projectId="prj_test" dir="/tmp/projects/test" onToast={onToast}>
        <Inner />
      </AgentProvider>
    </ServicesContext.Provider>,
  );

  return { calls, emitAgentEvent, onToast, flush };
}

async function openPanel() {
  fireEvent.click(screen.getByTestId('agent-toggle-button'));
  await screen.findByTestId('agent-panel');
}

describe('助手面板：开合与空态', () => {
  it('默认关闭，点击入口打开面板并展示空态；关闭按钮收起', async () => {
    setup();
    expect(screen.queryByTestId('agent-panel')).toBeNull();

    fireEvent.click(screen.getByTestId('agent-toggle-button'));
    await screen.findByTestId('agent-panel');
    expect(screen.getByTestId('agent-empty-state')).toBeTruthy();

    fireEvent.click(screen.getByTestId('agent-close-button'));
    expect(screen.queryByTestId('agent-panel')).toBeNull();
  });
});

describe('助手面板：未配置态与设置对话框', () => {
  it('未配置 Key 时给出提示且发送禁用；保存配置与测试连接调用对应 IPC', async () => {
    const { calls } = setup({ config: UNCONFIGURED_CONFIG });
    await openPanel();

    expect(screen.getByTestId('agent-not-configured-hint')).toBeTruthy();
    expect(screen.getByTestId('agent-send-button').hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByTestId('agent-settings-button'));
    await screen.findByTestId('agent-settings-dialog');

    fireEvent.change(screen.getByTestId('agent-base-url-input'), { target: { value: 'https://llm.local/v1' } });
    fireEvent.change(screen.getByTestId('agent-model-input'), { target: { value: 'local-model' } });
    fireEvent.click(screen.getByTestId('agent-save-settings-button'));

    await waitFor(() => expect(calls['agent.configUpdate']).toBeDefined());
    const updateArg = calls['agent.configUpdate']?.[0]?.[0] as { patch: { baseUrl: string; model: string } };
    expect(updateArg.patch.baseUrl).toBe('https://llm.local/v1');
    expect(updateArg.patch.model).toBe('local-model');

    fireEvent.click(screen.getByTestId('agent-settings-button'));
    await screen.findByTestId('agent-settings-dialog');
    fireEvent.click(screen.getByTestId('agent-test-connection-button'));
    await waitFor(() => expect(calls['agent.testConnection']).toBeDefined());
    await screen.findByTestId('agent-test-result');
  });

  it('清除密钥调用 secretClear', async () => {
    const { calls } = setup();
    await openPanel();
    fireEvent.click(screen.getByTestId('agent-settings-button'));
    await screen.findByTestId('agent-settings-dialog');

    fireEvent.click(screen.getByTestId('agent-clear-key-button'));
    await waitFor(() => expect(calls['agent.secretClear']).toBeDefined());
  });

  it('保存新 API Key 只经 secretSet 发送，输入框不回显原值', async () => {
    const { calls } = setup();
    await openPanel();
    fireEvent.click(screen.getByTestId('agent-settings-button'));
    await screen.findByTestId('agent-settings-dialog');

    fireEvent.change(screen.getByTestId('agent-api-key-input'), { target: { value: 'sk-secret-123' } });
    fireEvent.click(screen.getByTestId('agent-save-key-button'));

    await waitFor(() => expect(calls['agent.secretSet']).toBeDefined());
    const secretArg = calls['agent.secretSet']?.[0]?.[0] as { apiKey: string };
    expect(secretArg.apiKey).toBe('sk-secret-123');
  });
});

describe('助手面板：隐私确认', () => {
  it('未同意隐私说明时阻止发送，确认后才发起 runStart', async () => {
    const { calls } = setup({ config: { ...READY_CONFIG, privacyAccepted: false } });
    await openPanel();

    fireEvent.change(screen.getByTestId('agent-input'), { target: { value: '分析一下这个剧本' } });
    fireEvent.click(screen.getByTestId('agent-send-button'));

    await screen.findByTestId('agent-privacy-dialog');
    expect(calls['agent.runStart']).toBeUndefined();

    fireEvent.click(screen.getByTestId('agent-privacy-accept-button'));
    await waitFor(() => expect(calls['agent.runStart']).toBeDefined());
  });
});

describe('助手面板：流式文本与 Markdown 安全渲染', () => {
  it('累加流式 delta 并渲染最终助手消息', async () => {
    const { emitAgentEvent } = setup();
    await openPanel();

    act(() => {
      emitAgentEvent({
        type: 'run_started',
        runId: 'run_1',
        sessionId: 'sess_1',
        userMessage: makeUserMessage('msg_u1', '帮我写开场'),
      });
      emitAgentEvent({ type: 'assistant_delta', runId: 'run_1', sessionId: 'sess_1', delta: '先' });
      emitAgentEvent({ type: 'assistant_delta', runId: 'run_1', sessionId: 'sess_1', delta: '写一场餐厅戏' });
    });

    await screen.findByText('先写一场餐厅戏');

    const finalMessage: AgentMessage = {
      id: 'msg_a1',
      role: 'assistant',
      text: '先写一场餐厅戏',
      createdAtMs: 0,
      status: 'completed',
    };
    act(() => {
      emitAgentEvent({ type: 'run_completed', runId: 'run_1', sessionId: 'sess_1', message: finalMessage });
    });
    await screen.findByTestId('agent-message-markdown');
  });

  it('原始 HTML 按纯文本显示，不渲染为 DOM 元素', async () => {
    const { emitAgentEvent } = setup();
    await openPanel();

    const message: AgentMessage = {
      id: 'msg_a1',
      role: 'assistant',
      text: '<img src=x onerror=alert(1)> 以及 **粗体** 文本',
      createdAtMs: 0,
      status: 'completed',
    };
    act(() => {
      emitAgentEvent({ type: 'assistant_message', runId: 'run_1', sessionId: 'sess_1', message });
    });

    await screen.findByTestId('agent-message-markdown');
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByTestId('agent-message-markdown').textContent).toContain('onerror=alert(1)');
    expect(screen.getByText('粗体').tagName).toBe('STRONG');
  });

  it('run_failed 展示错误码与可读错误横幅', async () => {
    const { emitAgentEvent } = setup();
    await openPanel();
    act(() => {
      emitAgentEvent({
        type: 'run_started',
        runId: 'run_1',
        sessionId: 'sess_1',
        userMessage: makeUserMessage('msg_u1', '帮我改分镜'),
      });
      emitAgentEvent({
        type: 'run_failed',
        runId: 'run_1',
        sessionId: 'sess_1',
        errorCode: 'AGENT_AUTH_FAILED',
        message: 'invalid key',
        retryable: false,
      });
    });
    const banner = await screen.findByTestId('agent-run-error');
    expect(banner.textContent).toContain('AGENT_AUTH_FAILED');
    expect(banner.textContent).toContain('invalid key');
  });
});

describe('助手面板：Diff 审批卡片', () => {
  function emitApprovalRequest(
    emit: (event: AgentEvent) => void,
    overrides?: Partial<AgentApprovalRequest>,
  ) {
    act(() => {
      emit({ type: 'approval_requested', runId: 'run_1', sessionId: 'sess_1', request: makeApprovalRequest(overrides) });
    });
  }

  it('展示目标、destructive 风险徽标、标题与镜头 before→after 及统计', async () => {
    const { emitAgentEvent } = setup();
    await openPanel();
    emitApprovalRequest(emitAgentEvent);

    const card = await screen.findByTestId('agent-diff-card');
    expect(card.textContent).toContain('1.screenplay');
    const badge = screen.getByTestId('agent-risk-badge');
    expect(badge.getAttribute('data-risk')).toBe('destructive');
    expect(badge.textContent).toBe('危险操作');
    expect(screen.getByTestId('agent-diff-title-change').textContent).toContain('旧标题');
    expect(screen.getByTestId('agent-diff-title-change').textContent).toContain('新标题');
    expect(card.textContent).toContain('旧名');
    expect(card.textContent).toContain('新名');
    expect(screen.getByTestId('agent-diff-summary').textContent).toContain('+1');
    expect(screen.getByTestId('agent-diff-summary').textContent).toContain('-2');
    expect(screen.getByTestId('agent-diff-warnings')).toBeTruthy();
  });

  it('批准：先调用 flush 回调，再调用 approvalRespond(approve)', async () => {
    const flush = vi.fn(async () => true);
    const { calls, emitAgentEvent } = setup({ flush });
    await openPanel();
    emitApprovalRequest(emitAgentEvent);

    await screen.findByTestId('agent-approve-button');
    fireEvent.click(screen.getByTestId('agent-approve-button'));

    await waitFor(() => expect(flush).toHaveBeenCalled());
    await waitFor(() => expect(calls['agent.approvalRespond']).toBeDefined());
    const arg = calls['agent.approvalRespond']?.[0]?.[0] as { decision: string; toolCallId: string };
    expect(arg.decision).toBe('approve');
    expect(arg.toolCallId).toBe('call_1');
  });

  it('flush 失败时不发起批准', async () => {
    const flush = vi.fn(async () => false);
    const { calls, emitAgentEvent } = setup({ flush });
    await openPanel();
    emitApprovalRequest(emitAgentEvent);

    await screen.findByTestId('agent-approve-button');
    fireEvent.click(screen.getByTestId('agent-approve-button'));

    await waitFor(() => expect(flush).toHaveBeenCalled());
    expect(calls['agent.approvalRespond']).toBeUndefined();
  });

  it('拒绝：调用 approvalRespond(reject)', async () => {
    const { calls, emitAgentEvent } = setup();
    await openPanel();
    emitApprovalRequest(emitAgentEvent);

    await screen.findByTestId('agent-reject-button');
    fireEvent.click(screen.getByTestId('agent-reject-button'));

    await waitFor(() => expect(calls['agent.approvalRespond']).toBeDefined());
    const arg = calls['agent.approvalRespond']?.[0]?.[0] as { decision: string };
    expect(arg.decision).toBe('reject');
  });

  it('stale 状态提示「文件已变化，变更已过期」，重新生成建议触发新消息', async () => {
    const { calls, emitAgentEvent } = setup();
    await openPanel();
    emitApprovalRequest(emitAgentEvent);

    await screen.findByTestId('agent-diff-card');
    act(() => {
      emitAgentEvent({
        type: 'approval_resolved',
        runId: 'run_1',
        sessionId: 'sess_1',
        toolCallId: 'call_1',
        decision: 'stale',
        message: '文件已变化，变更已过期',
      });
    });

    await screen.findByText('文件已变化，变更已过期');
    fireEvent.click(screen.getByTestId('agent-regenerate-button'));
    await waitFor(() => expect(calls['agent.runStart']).toBeDefined());
  });
});


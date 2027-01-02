// @vitest-environment jsdom
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createServices } from '@renderer/services/services';
import { ServicesContext } from '@renderer/services/services-context';
import { AgentProvider, useAgentOptional } from '@renderer/features/agent/use-agent';
import { AgentPanel } from '@renderer/features/agent/agent-panel';
import { __resetPluginStore } from '@renderer/features/plugins/plugin-context';
import { createFakeBridge, type FakeBridgeOverrides } from '../../fixtures/fake-bridge';
import type {
  AgentConfigPublic,
  AgentMessage,
  AgentRunEngine,
} from '@shared/agent';
import type { PluginSummary } from '@shared/plugins';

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

function doubaoPlugin(enabled: boolean): PluginSummary {
  return {
    id: 'paper.doubao-cli',
    name: '豆包 CLI',
    version: '1.0.0',
    apiVersion: 1,
    description: '本机豆包 CLI 助手后端',
    author: '纸游官方',
    license: 'MIT',
    source: 'builtin',
    tier: 'builtin',
    builtin: true,
    enabled,
    canDisable: true,
    canUninstall: false,
    canRollback: false,
    previousVersion: null,
    status: enabled ? 'enabled' : 'disabled',
    errorCode: null,
    permissions: [],
    pendingPermissions: [],
    contributes: { reports: [], skills: [], tools: [] },
    installedAtMs: 0,
    updatedAtMs: 0,
  };
}

interface HarnessOptions {
  projectId?: string;
  config?: AgentConfigPublic;
  agentOverrides?: FakeBridgeOverrides['agent'];
  plugins?: PluginSummary[];
  flush?: () => Promise<boolean>;
}

function setup(options: HarnessOptions = {}) {
  const onToast = vi.fn();
  const flush = options.flush ?? vi.fn(async () => true);
  const baseConfig = options.config ?? READY_CONFIG;
  const pluginList = options.plugins ?? [doubaoPlugin(true)];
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
    plugins: {
      list: async () => ({
        ok: true,
        value: { systemEnabled: true, killSwitch: false, plugins: pluginList },
        traceId: 'tr',
      }),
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
      <AgentProvider projectId={options.projectId ?? 'prj_test'} dir="/tmp/projects/test" onToast={onToast}>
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

function selectEngine(value: AgentRunEngine) {
  fireEvent.change(screen.getByTestId('agent-engine-select'), { target: { value } });
}

function makeUserMessage(id: string, text: string): AgentMessage {
  return { id, role: 'user', text, createdAtMs: 0, status: 'completed' };
}

beforeEach(() => {
  __resetPluginStore();
  window.localStorage.clear();
});

describe('助手面板：引擎选择与持久化', () => {
  it('默认内置助手；发送 runStart 不带 engine', async () => {
    const { calls } = setup();
    await openPanel();

    fireEvent.change(screen.getByTestId('agent-input'), { target: { value: '总结剧本' } });
    fireEvent.click(screen.getByTestId('agent-send-button'));

    await waitFor(() => expect(calls['agent.runStart']).toBeDefined());
    const arg = calls['agent.runStart']?.[0]?.[0] as { engine?: AgentRunEngine };
    expect(arg.engine).toBeUndefined();
  });

  it('切到只读模式后发送，runStart 携带 doubao-cli-readonly，不弹修改确认', async () => {
    const { calls } = setup();
    await openPanel();
    selectEngine('doubao-cli-readonly');

    fireEvent.change(screen.getByTestId('agent-input'), { target: { value: '分析一下场次' } });
    fireEvent.click(screen.getByTestId('agent-send-button'));

    await waitFor(() => expect(calls['agent.runStart']).toBeDefined());
    const arg = calls['agent.runStart']?.[0]?.[0] as { engine?: AgentRunEngine };
    expect(arg.engine).toBe('doubao-cli-readonly');
    expect(screen.queryByTestId('agent-doubao-modify-confirm')).toBeNull();
  });

  it('按 projectId 持久化引擎选择：切换项目不串选择', async () => {
    // 项目 A 选择修改模式。
    setup({ projectId: 'prj_A' });
    await openPanel();
    selectEngine('doubao-cli-modify');
    expect(window.localStorage.getItem('screenplay:agent:engine:prj_A')).toBe('doubao-cli-modify');
    cleanup();

    // 新项目 B：读取各自选择，默认内置。
    setup({ projectId: 'prj_B' });
    await openPanel();
    expect((screen.getByTestId('agent-engine-select') as HTMLSelectElement).value).toBe('builtin');
    expect(window.localStorage.getItem('screenplay:agent:engine:prj_B')).toBeNull();
    cleanup();

    // 回到 A：恢复修改模式。
    setup({ projectId: 'prj_A' });
    await openPanel();
    expect((screen.getByTestId('agent-engine-select') as HTMLSelectElement).value).toBe('doubao-cli-modify');
  });
});

describe('助手面板：修改模式确认流程', () => {
  it('修改模式先弹确认框，不直接 runStart；取消不发送且保留输入', async () => {
    const { calls, flush } = setup();
    await openPanel();
    selectEngine('doubao-cli-modify');

    fireEvent.change(screen.getByTestId('agent-input'), { target: { value: '帮我改标题' } });
    fireEvent.click(screen.getByTestId('agent-send-button'));

    await screen.findByTestId('agent-doubao-modify-confirm');
    expect(calls['agent.runStart']).toBeUndefined();
    expect(flush).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('agent-doubao-confirm-cancel'));
    expect(screen.queryByTestId('agent-doubao-modify-confirm')).toBeNull();
    expect(calls['agent.runStart']).toBeUndefined();
    // 输入内容保留。
    expect((screen.getByTestId('agent-input') as HTMLTextAreaElement).value).toBe('帮我改标题');
  });

  it('确认后先 flush 再 runStart，engine 为 doubao-cli-modify', async () => {
    const { calls, flush } = setup();
    await openPanel();
    selectEngine('doubao-cli-modify');

    fireEvent.change(screen.getByTestId('agent-input'), { target: { value: '帮我改标题' } });
    fireEvent.click(screen.getByTestId('agent-send-button'));
    await screen.findByTestId('agent-doubao-modify-confirm');

    fireEvent.click(screen.getByTestId('agent-doubao-confirm-button'));

    await waitFor(() => expect(calls['agent.runStart']).toBeDefined());
    expect(flush).toHaveBeenCalled();
    const arg = calls['agent.runStart']?.[0]?.[0] as { engine?: AgentRunEngine };
    expect(arg.engine).toBe('doubao-cli-modify');
  });
});

describe('助手面板：豆包 CLI 状态探测', () => {
  it('展示探测结果与重新检测按钮，点击重新调用探测', async () => {
    const { calls } = setup({
      agentOverrides: {
        doubaoCliProbe: async () => ({
          ok: true,
          value: { state: 'ready', message: '豆包 CLI 已就绪（桌面会话后端）', cliKind: 'desktop-sessions' },
          traceId: 'tr',
        }),
      },
    });
    await openPanel();
    selectEngine('doubao-cli-readonly');
    await waitFor(() => expect(calls['agent.doubaoCliProbe']).toBeDefined());

    const status = await screen.findByTestId('agent-doubao-status');
    expect(status.textContent).toContain('桌面会话后端');

    fireEvent.click(screen.getByTestId('agent-doubao-probe-button'));
    await waitFor(() => expect(calls['agent.doubaoCliProbe']?.length).toBeGreaterThan(1));
  });

  it('未安装展示对应中文提示', async () => {
    setup({
      agentOverrides: {
        doubaoCliProbe: async () => ({
          ok: true,
          value: { state: 'not_found', message: '未检测到 doubao 命令', cliKind: null },
          traceId: 'tr',
        }),
      },
    });
    await openPanel();
    selectEngine('doubao-cli-readonly');
    const status = await screen.findByTestId('agent-doubao-status');
    expect(status.textContent).toContain('未检测到 doubao 命令');
    expect(status.textContent).toContain('@bytedance/doubao-cli');
  });

  it('未登录展示 doubao login 提示', async () => {
    setup({
      agentOverrides: {
        doubaoCliProbe: async () => ({
          ok: true,
          value: { state: 'login_required', message: 'CLI 返回未登录', cliKind: null },
          traceId: 'tr',
        }),
      },
    });
    await openPanel();
    selectEngine('doubao-cli-modify');
    const loginStatus = await screen.findByTestId('agent-doubao-status');
    expect(loginStatus.textContent).toContain('doubao login');
  });

  it('插件停用后 CLI 选项禁用且不可发送', async () => {
    setup({ plugins: [doubaoPlugin(false)] });
    await openPanel();

    const select = screen.getByTestId('agent-engine-select') as HTMLSelectElement;
    const readonlyOption = Array.from(select.options).find((o) => o.value === 'doubao-cli-readonly');
    const modifyOption = Array.from(select.options).find((o) => o.value === 'doubao-cli-modify');
    expect(readonlyOption?.disabled).toBe(true);
    expect(modifyOption?.disabled).toBe(true);

    // 即使强制切到 CLI，发送仍被阻止并提示插件停用。
    selectEngine('doubao-cli-readonly');
    await screen.findByTestId('agent-doubao-disabled-hint');
    expect(screen.getByTestId('agent-send-button').hasAttribute('disabled')).toBe(true);
  });
});

describe('助手面板：运行阶段 / 流式 / 取消 / 失败', () => {
  it('run_stage 阶段文案展示，assistant_delta 累加流式文本', async () => {
    const { emitAgentEvent } = setup();
    await openPanel();

    act(() => {
      emitAgentEvent({
        type: 'run_started',
        runId: 'run_1',
        sessionId: 'sess_1',
        userMessage: makeUserMessage('msg_u1', '帮我分析'),
      });
      emitAgentEvent({ type: 'run_stage', runId: 'run_1', sessionId: 'sess_1', stage: 'backing_up', label: '正在创建执行前快照' });
      emitAgentEvent({ type: 'assistant_delta', runId: 'run_1', sessionId: 'sess_1', delta: '先' });
      emitAgentEvent({ type: 'assistant_delta', runId: 'run_1', sessionId: 'sess_1', delta: '梳理场次' });
    });

    const stage = await screen.findByTestId('agent-run-stage');
    expect(stage.textContent).toBe('正在创建执行前快照');
    await screen.findByText('先梳理场次');
  });

  it('运行中点击停止调用 runCancel', async () => {
    const { calls } = setup();
    await openPanel();

    fireEvent.change(screen.getByTestId('agent-input'), { target: { value: '卡住的任务' } });
    fireEvent.click(screen.getByTestId('agent-send-button'));
    await waitFor(() => expect(calls['agent.runStart']).toBeDefined());

    fireEvent.click(screen.getByTestId('agent-stop-button'));
    await waitFor(() => expect(calls['agent.runCancel']).toBeDefined());
  });

  it('发送后展示阶段与流式文本，最终回复落在同一条助手消息中（不出现空白/重复气泡）', async () => {
    const { calls, emitAgentEvent } = setup();
    await openPanel();
    selectEngine('doubao-cli-readonly');

    fireEvent.change(screen.getByTestId('agent-input'), { target: { value: '分析当前剧本' } });
    fireEvent.click(screen.getByTestId('agent-send-button'));
    await waitFor(() => expect(calls['agent.runStart']).toBeDefined());

    const pendingAssistant: AgentMessage = {
      id: 'msg_a1',
      role: 'assistant',
      text: '',
      createdAtMs: 0,
      status: 'pending',
    };
    act(() => {
      emitAgentEvent({
        type: 'run_started',
        runId: 'run_fake',
        sessionId: 'sess_fake',
        userMessage: makeUserMessage('msg_u1', '分析当前剧本'),
      });
      emitAgentEvent({ type: 'run_stage', runId: 'run_fake', sessionId: 'sess_fake', stage: 'running', label: '豆包 CLI 正在处理当前项目…' });
      emitAgentEvent({ type: 'assistant_message', runId: 'run_fake', sessionId: 'sess_fake', message: pendingAssistant });
      emitAgentEvent({ type: 'assistant_delta', runId: 'run_fake', sessionId: 'sess_fake', delta: '场景一节奏偏慢，' });
      emitAgentEvent({ type: 'assistant_delta', runId: 'run_fake', sessionId: 'sess_fake', delta: '建议压缩对话。' });
    });

    expect((await screen.findByTestId('agent-run-stage')).textContent).toContain('正在处理当前项目');
    expect(screen.getByText('场景一节奏偏慢，建议压缩对话。')).toBeTruthy();
    // 流式阶段只有一条助手气泡（占位消息与增量合并）。
    expect(document.querySelectorAll('[data-role="assistant"]')).toHaveLength(1);

    const completed: AgentMessage = {
      ...pendingAssistant,
      status: 'completed',
      text: '分析结论：场景一节奏偏慢，建议压缩对话。',
    };
    act(() => {
      emitAgentEvent({ type: 'assistant_message', runId: 'run_fake', sessionId: 'sess_fake', message: completed });
      emitAgentEvent({ type: 'run_completed', runId: 'run_fake', sessionId: 'sess_fake', message: completed });
    });

    expect(await screen.findByText('分析结论：场景一节奏偏慢，建议压缩对话。')).toBeTruthy();
    expect(document.querySelectorAll('[data-role="assistant"]')).toHaveLength(1);
    expect(screen.queryByTestId('agent-run-stage')).toBeNull();
    expect(screen.queryByTestId('agent-run-error')).toBeNull();
  });

  it('失败时用户可见 CLI 错误详情与失败状态，而不是空白回复', async () => {
    const { emitAgentEvent } = setup();
    await openPanel();
    act(() => {
      emitAgentEvent({
        type: 'run_started',
        runId: 'run_fail',
        sessionId: 'sess_1',
        userMessage: makeUserMessage('msg_u1', '分析当前剧本'),
      });
      emitAgentEvent({
        type: 'assistant_message',
        runId: 'run_fail',
        sessionId: 'sess_1',
        message: { id: 'msg_a_fail', role: 'assistant', text: '', createdAtMs: 0, status: 'pending' },
      });
      emitAgentEvent({
        type: 'assistant_message',
        runId: 'run_fail',
        sessionId: 'sess_1',
        message: {
          id: 'msg_a_fail',
          role: 'assistant',
          text: 'login_required: 当前未登录，请运行 doubao login 登录',
          createdAtMs: 0,
          status: 'failed',
          errorCode: 'AGENT_DOUBAO_CLI_LOGIN_REQUIRED',
        },
      });
      emitAgentEvent({
        type: 'run_failed',
        runId: 'run_fail',
        sessionId: 'sess_1',
        errorCode: 'AGENT_DOUBAO_CLI_LOGIN_REQUIRED',
        message: '豆包 CLI 尚未登录，请在终端运行 doubao login 完成登录后重试。',
        retryable: false,
      });
    });

    expect(await screen.findByText('login_required: 当前未登录，请运行 doubao login 登录')).toBeTruthy();
    expect(screen.getByTestId('agent-message-status').textContent).toContain('运行失败');
    expect(screen.getByTestId('agent-message-status').textContent).toContain('AGENT_DOUBAO_CLI_LOGIN_REQUIRED');
    expect((await screen.findByTestId('agent-run-error')).textContent).toContain('doubao login');
  });

  it('探测未就绪时按 Enter 不会发起 runStart（与发送按钮可用性一致）', async () => {
    const { calls } = setup({
      agentOverrides: {
        doubaoCliProbe: async () => ({
          ok: true,
          value: { state: 'login_required', message: '豆包 CLI 尚未登录', cliKind: 'classic' },
          traceId: 'tr',
        }),
      },
    });
    await openPanel();
    selectEngine('doubao-cli-readonly');
    const status = await screen.findByTestId('agent-doubao-status');
    await waitFor(() => expect(status.textContent).toContain('尚未登录'));

    const input = screen.getByTestId('agent-input');
    fireEvent.change(input, { target: { value: '分析一下' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls['agent.runStart']).toBeUndefined();
  });

  it('豆包 CLI 失败错误码展示错误横幅与中文提示', async () => {
    const { emitAgentEvent, onToast } = setup();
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
        errorCode: 'AGENT_DOUBAO_CLI_FAILED',
        message: 'exit code 1',
        retryable: true,
      });
    });
    const banner = await screen.findByTestId('agent-run-error');
    expect(banner.textContent).toContain('AGENT_DOUBAO_CLI_FAILED');
    expect(banner.textContent).toContain('exit code 1');
    await waitFor(() =>
      expect(onToast).toHaveBeenCalledWith(expect.stringContaining('豆包 CLI 执行失败'), 'error'),
    );
  });
});

describe('助手面板：设置对话框 CLI 路径', () => {
  it('保存 doubaoCliPath 并触发探测', async () => {
    const { calls } = setup();
    await openPanel();

    fireEvent.click(screen.getByTestId('agent-settings-button'));
    await screen.findByTestId('agent-settings-dialog');

    fireEvent.change(screen.getByTestId('agent-settings-doubao-cli-path'), {
      target: { value: 'C:\\tools\\doubao.exe' },
    });
    fireEvent.click(screen.getByTestId('agent-save-settings-button'));

    await waitFor(() => expect(calls['agent.configUpdate']).toBeDefined());
    const patch = calls['agent.configUpdate']?.[0]?.[0] as { patch: { doubaoCliPath: string } };
    expect(patch.patch.doubaoCliPath).toBe('C:\\tools\\doubao.exe');
    await waitFor(() => expect(calls['agent.doubaoCliProbe']).toBeDefined());
  });
});

describe('助手面板：徽标移除', () => {
  it('不再渲染插件技能徽标', async () => {
    setup();
    await openPanel();
    expect(screen.queryByTestId('agent-plugin-skill-badge')).toBeNull();
    expect(screen.queryByTestId('agent-plugin-skills')).toBeNull();
  });
});

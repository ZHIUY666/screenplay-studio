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

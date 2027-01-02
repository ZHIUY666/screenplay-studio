import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AgentActiveContext,
  AgentApprovalRequest,
  AgentConfigPatch,
  AgentConfigPublic,
  AgentConnectionTestResult,
  AgentDoubaoProbeResult,
  AgentEvent,
  AgentMessage,
  AgentRunEngine,
  AgentSession,
  AgentSessionSummary,
  AgentToolCallSummary,
} from '@shared/agent';
import { useServices } from '@renderer/services/services-context';
import { usePluginList } from '@renderer/features/plugins/plugin-context';

/** 内置豆包 CLI 插件 id（后端随主进程注册；停用后 CLI 模式不可用）。 */
export const DOUBAO_CLI_PLUGIN_ID = 'paper.doubao-cli';

const ENGINE_STORAGE_PREFIX = 'screenplay:agent:engine:';

function engineStorageKey(projectId: string): string {
  return `${ENGINE_STORAGE_PREFIX}${projectId}`;
}

/** 按项目读取本地持久化的引擎选择；缺省回退内置模型服务。 */
function readStoredEngine(projectId: string): AgentRunEngine {
  try {
    const raw = window.localStorage.getItem(engineStorageKey(projectId));
    if (raw === 'doubao-cli-readonly' || raw === 'doubao-cli-modify') return raw;
  } catch {
    /* localStorage 不可用时回退内置。 */
  }
  return 'builtin';
}

function persistEngine(projectId: string, engine: AgentRunEngine): void {
  try {
    window.localStorage.setItem(engineStorageKey(projectId), engine);
  } catch {
    /* 持久化失败不阻塞当次会话。 */
  }
}

/** 判断是否为豆包 CLI 运行引擎。 */
export function isDoubaoCliEngine(engine: AgentRunEngine): boolean {
  return engine === 'doubao-cli-readonly' || engine === 'doubao-cli-modify';
}

/** 审批终态：与 `approval_resolved` 事件的 decision 对齐。 */
export type AgentApprovalDecision = 'approved' | 'rejected' | 'stale' | 'cancelled';

export interface AgentRunError {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
}

export interface AgentContextValue {
  readonly config: AgentConfigPublic | null;
  readonly loadError: string | null;
  readonly panelOpen: boolean;
  readonly settingsOpen: boolean;
  readonly privacyOpen: boolean;
  readonly sessions: readonly AgentSessionSummary[];
  readonly currentSession: AgentSession | null;
  /** 已落会话消息 + 当前流式助手消息（如有）。 */
  readonly messages: readonly AgentMessage[];
  readonly pendingApproval: AgentApprovalRequest | null;
  /** 最近一次审批的终态卡片（含 stale / 已拒绝 / 已应用），用于历史展示。 */
  readonly resolvedApproval: { readonly request: AgentApprovalRequest; readonly decision: AgentApprovalDecision } | null;
  readonly approvalDecisions: Readonly<Record<string, AgentApprovalDecision>>;
  readonly running: boolean;
  /** 文档锁定：写盘执行期间禁止分镜页交互。 */
  readonly locked: boolean;
  /** 文档变更计数：变化时壳层据此重载分镜页并重置撤销栈。 */
  readonly documentChangedNonce: number;
  readonly activeContext: AgentActiveContext | null;
  readonly approvalBusy: boolean;
  readonly lastError: AgentRunError | null;
  /** 当前选择的运行引擎（内置模型服务 / 豆包 CLI 只读 / 豆包 CLI 修改）。 */
  readonly engine: AgentRunEngine;
  /** 豆包 CLI 内置插件是否处于启用状态（总开关 / killSwitch 关闭视为不可用）。 */
  readonly doubaoCliPluginEnabled: boolean;
  /** 豆包 CLI 探测结果；null 表示尚未探测。 */
  readonly probe: AgentDoubaoProbeResult | null;
  readonly probeLoading: boolean;
  /** 修改模式待用户确认：确认后才真正启动运行。 */
  readonly pendingCliConfirm: boolean;
  /** 当前运行阶段说明（由 run_stage 事件填充），未开始 / 结束后为 null。 */
  readonly runStageLabel: string | null;

  readonly openPanel: () => void;
  readonly closePanel: () => void;
  readonly togglePanel: () => void;
  readonly openSettings: () => void;
  readonly closeSettings: () => void;
  readonly closePrivacy: () => void;
  readonly setEngine: (engine: AgentRunEngine) => void;
  readonly probeDoubao: () => void;
  readonly sendMessage: (text: string) => Promise<void>;
  readonly cancelRun: () => void;
  readonly confirmCliModify: () => Promise<void>;
  readonly cancelCliModify: () => void;
  readonly startNewSession: () => Promise<void>;
  readonly switchSession: (sessionId: string) => Promise<void>;
  readonly deleteSession: (sessionId: string) => Promise<void>;
  readonly respondApproval: (request: AgentApprovalRequest, decision: 'approve' | 'reject') => Promise<void>;
  readonly regenerateStaleSuggestion: () => void;
  readonly setActiveContext: (context: AgentActiveContext | null) => void;
  readonly registerFlushHandler: (handler: (() => Promise<boolean>) | null) => void;
  readonly updateConfig: (patch: AgentConfigPatch) => Promise<boolean>;
  readonly saveSecret: (apiKey: string) => Promise<boolean>;
  readonly clearSecret: () => Promise<boolean>;
  readonly testConnection: () => Promise<AgentConnectionTestResult | null>;
  readonly acceptPrivacy: () => Promise<void>;
  readonly refreshSessions: () => Promise<void>;
}

const AgentContext = createContext<AgentContextValue | null>(null);

export interface AgentProviderProps {
  readonly projectId: string;
  readonly dir: string;
  readonly children: ReactNode;
  readonly onToast?: (message: string, kind: 'info' | 'error') => void;
}

/** 判断是否已具备发起模型请求的最小配置（Key / Base URL / 模型）。 */
export function agentIsConfigured(config: AgentConfigPublic | null): boolean {
  if (config === null) return false;
  return config.hasApiKey && config.baseUrl.trim() !== '' && config.model.trim() !== '';
}

/** 错误码 → 渲染层可行动提示（主进程 USER_MESSAGES 不可在 renderer 直接引用，这里维护简明映射）。 */
const AGENT_ERROR_HINTS: Readonly<Record<string, string>> = {
  AGENT_DISABLED: '助手已在设置中关闭，可在设置里重新启用。',
  AGENT_NOT_CONFIGURED: '尚未配置模型服务，请先在设置中填写 Base URL、模型并保存 API Key。',
  AGENT_AUTH_FAILED: 'API Key 无效或无权限，请检查密钥与模型访问权限。',
  AGENT_RATE_LIMITED: '请求被限流，请稍后重试。',
  AGENT_NETWORK_FAILED: '网络连接失败，请检查网络、代理与 Base URL（本地服务地址）。',
  AGENT_REQUEST_TIMEOUT: '模型请求超时，请稍后重试。',
  AGENT_PROVIDER_INVALID_RESPONSE: '模型返回无法解析的响应，或模型不支持工具调用，请更换兼容模型后重试。',
  AGENT_TOOL_INPUT_INVALID: '工具参数校验失败，详见工具卡片中的诊断摘要。',
  AGENT_APPROVAL_STALE: '文件已变化，变更已过期。',
  AGENT_LIMIT_EXCEEDED: '已达到最大步数或上下文预算，请拆分任务或新开会话。',
  AGENT_SESSION_FAILED: '会话读写失败，可重试或新开会话（不影响项目文件）。',
  AGENT_DOUBAO_CLI_NOT_FOUND: '未检测到豆包 CLI：请安装 @bytedance/doubao-cli，或在助手设置中填写 CLI 路径。',
  AGENT_DOUBAO_CLI_LOGIN_REQUIRED: '豆包 CLI 尚未登录：请在终端运行 doubao login 后重试。',
  AGENT_DOUBAO_CLI_TIMEOUT: '豆包 CLI 执行超时：任务已终止，请拆分需求后重试。',
  AGENT_DOUBAO_CLI_FAILED: '豆包 CLI 执行失败：请查看错误信息，确认 CLI 状态与项目目录权限后重试。',
  AGENT_DOUBAO_CLI_BUSY: '豆包 CLI 正在执行其它任务，请等待当前任务结束或取消后再试。',
  AGENT_DOUBAO_CLI_DENIED: '豆包 CLI 未获得所需权限：请确认模式选择并在 CLI 中完成授权。',
  AGENT_DOUBAO_CLI_UNAVAILABLE: '豆包 CLI 插件不可用：请在插件管理中启用内置「豆包 CLI」插件。',
};

function hintFor(code: string): string {
  return AGENT_ERROR_HINTS[code] ?? '运行失败，请稍后重试。';
}

function upsertMessage(messages: readonly AgentMessage[], message: AgentMessage): AgentMessage[] {
  const index = messages.findIndex((item) => item.id === message.id);
  if (index === -1) return [...messages, message];
  const next = [...messages];
  next[index] = message;
  return next;
}

function updateToolCallInMessages(
  messages: readonly AgentMessage[],
  toolCall: AgentToolCallSummary,
): AgentMessage[] {
  return messages.map((message) => {
    if (message.toolCalls === undefined) return message;
    const toolCalls = message.toolCalls.map((call) => (call.id === toolCall.id ? toolCall : call));
    return { ...message, toolCalls };
  });
}

const APPROVAL_STATUS_MAP: Readonly<Record<AgentApprovalDecision, AgentToolCallSummary['status']>> = {
  approved: 'executed',
  rejected: 'rejected',
  stale: 'stale',
  cancelled: 'cancelled',
};

export function AgentProvider({ projectId, dir, children, onToast }: AgentProviderProps) {
  const services = useServices();
  const agentBridge = services.bridge?.agent ?? null;
  const { list: pluginList } = usePluginList();

  const [config, setConfig] = useState<AgentConfigPublic | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [sessions, setSessions] = useState<readonly AgentSessionSummary[]>([]);
  const [currentSession, setCurrentSession] = useState<AgentSession | null>(null);
  const [messageState, setMessages] = useState<readonly AgentMessage[]>([]);
  const [streaming, setStreaming] = useState<AgentMessage | null>(null);
  const [pendingApproval, setPendingApproval] = useState<AgentApprovalRequest | null>(null);
  const [resolvedApproval, setResolvedApproval] = useState<{
    request: AgentApprovalRequest;
    decision: AgentApprovalDecision;
  } | null>(null);
  const [decisions, setDecisions] = useState<Readonly<Record<string, AgentApprovalDecision>>>({});
  const [running, setRunning] = useState(false);
  const [locked, setLocked] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [activeContext, setActiveContextState] = useState<AgentActiveContext | null>(null);
  const [lastError, setLastError] = useState<AgentRunError | null>(null);
  const [engine, setEngineState] = useState<AgentRunEngine>(() => readStoredEngine(projectId));
  const [probe, setProbe] = useState<AgentDoubaoProbeResult | null>(null);
  const [probeLoading, setProbeLoading] = useState(false);
  const [pendingCliConfirm, setPendingCliConfirm] = useState(false);
  const [runStageLabel, setRunStageLabel] = useState<string | null>(null);

  const flushRef = useRef<(() => Promise<boolean>) | null>(null);
  const currentSessionIdRef = useRef<string | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const pendingDraftRef = useRef<string | null>(null);
  const onToastRef = useRef(onToast);
  const activeContextRef = useRef<AgentActiveContext | null>(null);
  const bridgeRef = useRef(agentBridge);
  const configRef = useRef(config);
  const engineRef = useRef(engine);
  const pendingCliConfirmRef = useRef(pendingCliConfirm);
  const probeRef = useRef(probe);

  useEffect(() => {
    bridgeRef.current = agentBridge;
  }, [agentBridge]);
  useEffect(() => {
    configRef.current = config;
  }, [config]);
  useEffect(() => {
    onToastRef.current = onToast;
  }, [onToast]);
  useEffect(() => {
    engineRef.current = engine;
  }, [engine]);
  useEffect(() => {
    pendingCliConfirmRef.current = pendingCliConfirm;
  }, [pendingCliConfirm]);
  useEffect(() => {
    probeRef.current = probe;
  }, [probe]);

  const doubaoCliPluginEnabled = useMemo(() => {
    if (pluginList === null || pluginList.killSwitch || !pluginList.systemEnabled) return false;
    const plugin = pluginList.plugins.find((item) => item.id === DOUBAO_CLI_PLUGIN_ID);
    return plugin !== undefined && plugin.enabled;
  }, [pluginList]);

  const setEngine = useCallback(
    (next: AgentRunEngine) => {
      persistEngine(projectId, next);
      setEngineState(next);
    },
    [projectId],
  );

  const probeDoubao = useCallback(() => {
    const bridge = bridgeRef.current;
    if (bridge === null) return;
    setProbeLoading(true);
    void (async () => {
      try {
        const resp = await bridge.doubaoCliProbe({ traceId: services.ids.nextTraceId() });
        if (resp.ok) setProbe(resp.value);
        else setProbe({ state: 'error', message: resp.error.message, cliKind: null });
      } catch {
        setProbe({ state: 'error', message: 'CLI 状态检测失败，请稍后重试。', cliKind: null });
      } finally {
        setProbeLoading(false);
      }
    })();
  }, [services.ids]);

  // 面板打开、切到 CLI 模式或配置的 CLI 路径变化时重新探测。
  useEffect(() => {
    if (panelOpen || isDoubaoCliEngine(engine)) void probeDoubao();
  }, [panelOpen, engine, probeDoubao, config?.doubaoCliPath]);

  const notify = useCallback((message: string, kind: 'info' | 'error') => {
    onToastRef.current?.(message, kind);
  }, []);

  const refreshSessions = useCallback(async () => {
    const bridge = bridgeRef.current;
    if (bridge === null) return;
    try {
      const resp = await bridge.sessionsList({ projectId, traceId: services.ids.nextTraceId() });
      if (resp.ok) setSessions(resp.value);
    } catch {
      /* 会话列表刷新失败不阻塞当前会话。 */
    }
  }, [projectId, services.ids]);

  const handleEvent = useCallback(
    (event: AgentEvent) => {
      if (
        'sessionId' in event &&
        currentSessionIdRef.current !== null &&
        event.sessionId !== undefined &&
        event.sessionId !== currentSessionIdRef.current
      )
        return;
      switch (event.type) {
        case 'run_started': {
          setRunning(true);
          setLastError(null);
          setStreaming(null);
          setRunStageLabel(null);
          setMessages((prev) => upsertMessage(prev, event.userMessage));
          currentSessionIdRef.current = event.sessionId;
          activeRunIdRef.current = event.runId;
          break;
        }
        case 'run_stage': {
          setRunStageLabel(event.label);
          break;
        }
        case 'assistant_delta': {
          setStreaming((prev) => {
            if (prev === null) {
              return {
                id: `stream-${event.runId}`,
                role: 'assistant',
                text: event.delta,
                createdAtMs: Date.now(),
                status: 'pending',
              };
            }
            return { ...prev, text: prev.text + event.delta };
          });
          break;
        }
        case 'assistant_message': {
          setStreaming(null);
          setMessages((prev) => upsertMessage(prev, event.message));
          break;
        }
        case 'tool_completed': {
          setMessages((prev) => updateToolCallInMessages(prev, event.toolCall));
          break;
        }
        case 'approval_requested': {
          setPendingApproval(event.request);
          setResolvedApproval({ request: event.request, decision: 'cancelled' });
          break;
        }
        case 'approval_resolved': {
          setDecisions((prev) => ({ ...prev, [event.toolCallId]: event.decision }));
          setPendingApproval((prev) => (prev?.toolCallId === event.toolCallId ? null : prev));
          setResolvedApproval((prev) =>
            prev !== null && prev.request.toolCallId === event.toolCallId
              ? { request: prev.request, decision: event.decision }
              : prev,
          );
          setLocked(false);
          setMessages((prev) =>
            prev.map((message) => {
              if (message.toolCalls === undefined) return message;
              const toolCalls = message.toolCalls.map((call) => {
                if (call.id !== event.toolCallId) return call;
                return { ...call, status: APPROVAL_STATUS_MAP[event.decision] };
              });
              return { ...message, toolCalls };
            }),
          );
          break;
        }
        case 'run_completed': {
          activeRunIdRef.current = null;
          setRunning(false);
          setLocked(false);
          setStreaming(null);
          setRunStageLabel(null);
          setMessages((prev) => upsertMessage(prev, event.message));
          void refreshSessions();
          break;
        }
        case 'run_failed': {
          activeRunIdRef.current = null;
          setRunning(false);
          setLocked(false);
          setStreaming(null);
          setRunStageLabel(null);
          setLastError({ code: event.errorCode, message: event.message, retryable: event.retryable });
          notify(`${hintFor(event.errorCode)}（${event.message}）`, 'error');
          break;
        }
        case 'run_cancelled': {
          activeRunIdRef.current = null;
          setRunning(false);
          setLocked(false);
          setStreaming(null);
          setRunStageLabel(null);
          setMessages((prev) => upsertMessage(prev, event.message));
          void refreshSessions();
          break;
        }
        case 'document-changed': {
          setNonce((n) => n + 1);
          break;
        }
        case 'session_updated': {
          if (event.session.id === currentSessionIdRef.current) {
            setCurrentSession(event.session);
            setMessages(event.session.messages);
          }
          break;
        }
        default:
          break;
      }
    },
    [notify, refreshSessions],
  );

  useEffect(() => {
    const bridge = bridgeRef.current;
    if (bridge === null) {
      setLoadError('当前环境不可用：未检测到桌面桥接。');
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const resp = await bridge.configGet({ traceId: services.ids.nextTraceId() });
        if (cancelled) return;
        if (resp.ok) setConfig(resp.value);
        else setLoadError(resp.error.message);
      } catch {
        if (!cancelled) setLoadError('配置读取失败，请重启应用后重试。');
      }
      await refreshSessions();
    })();
    const unsubscribe = bridge.onEvent(handleEvent);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [handleEvent, refreshSessions, services.ids]);

  const openPanel = useCallback(() => {
    setPanelOpen(true);
    const cfg = configRef.current;
    if (cfg !== null && cfg.privacyAccepted !== true) setPrivacyOpen(true);
  }, []);
  const closePanel = useCallback(() => setPanelOpen(false), []);
  const togglePanel = useCallback(() => {
    const next = !panelOpen;
    setPanelOpen(next);
    if (next) {
      const cfg = configRef.current;
      if (cfg !== null && cfg.privacyAccepted !== true) setPrivacyOpen(true);
    }
  }, [panelOpen]);

  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closePrivacy = useCallback(() => setPrivacyOpen(false), []);

  const setActiveContext = useCallback((context: AgentActiveContext | null) => {
    activeContextRef.current = context;
    setActiveContextState(context);
  }, []);

  const registerFlushHandler = useCallback((handler: (() => Promise<boolean>) | null) => {
    flushRef.current = handler;
  }, []);

  const ensureSession = useCallback(async (): Promise<AgentSession | null> => {
    const bridge = bridgeRef.current;
    if (bridge === null) return null;
    const resp = await bridge.sessionCreate({ projectId, title: null, traceId: services.ids.nextTraceId() });
    if (!resp.ok) {
      notify('新会话创建失败', 'error');
      return null;
    }
    const session = resp.value;
    currentSessionIdRef.current = session.id;
    setCurrentSession(session);
    setMessages(session.messages);
    setStreaming(null);
    setPendingApproval(null);
    setResolvedApproval(null);
    setDecisions({});
    void refreshSessions();
    return session;
  }, [projectId, services.ids, notify, refreshSessions]);

  /** 真正发起一轮运行：必要时先落盘当前文档，再按所选引擎调用 runStart。 */
  const startRun = useCallback(
    async (text: string, runEngine: AgentRunEngine) => {
      const bridge = bridgeRef.current;
      if (bridge === null) return;
      let session = currentSession;
      if (session === null) {
        session = await ensureSession();
        if (session === null) return;
      }
      // 修改模式：启动前先落盘当前剧本 / 分镜，避免 CLI 改磁盘时编辑器未保存内容被覆盖。
      if (runEngine === 'doubao-cli-modify') {
        const flush = flushRef.current;
        if (flush !== null) {
          const flushed = await flush();
          if (!flushed) {
            notify('当前内容尚未保存，已取消执行', 'error');
            return;
          }
        }
      }
      setRunning(true);
      setLastError(null);
      const resp = await bridge.runStart({
        projectId,
        dir,
        sessionId: session.id,
        userMessage: text,
        activeContext: activeContextRef.current,
        ...(runEngine === 'builtin' ? {} : { engine: runEngine }),
        traceId: services.ids.nextTraceId(),
      });
      if (!resp.ok) {
        setRunning(false);
        notify(resp.error.message, 'error');
        return;
      }
      activeRunIdRef.current = resp.value.runId;
    },
    [currentSession, dir, ensureSession, notify, projectId, services.ids],
  );

  const sendMessage = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (text === '' || running) return;
      const bridge = bridgeRef.current;
      const currentConfig = configRef.current;
      if (bridge === null || loadError !== null) return;
      if (currentConfig === null) return;
      if (!currentConfig.enabled) {
        notify('助手已在设置中关闭', 'error');
        return;
      }
      if (currentConfig.privacyAccepted !== true) {
        pendingDraftRef.current = text;
        setPrivacyOpen(true);
        return;
      }
      const runEngine = engineRef.current;
      const cliMode = isDoubaoCliEngine(runEngine);
      if (cliMode && !doubaoCliPluginEnabled) {
        notify('豆包 CLI 插件已在插件管理中停用，请先启用后再使用', 'error');
        return;
      }
      if (cliMode) {
        const currentProbe = probeRef.current;
        if (currentProbe !== null && currentProbe.state !== 'ready') {
          notify(currentProbe.message || '豆包 CLI 当前不可用，请先完成检测后再试', 'error');
          return;
        }
      }
      // 内置模型服务仍需模型配置；豆包 CLI 走本机命令行，不校验模型服务配置。
      if (!cliMode && !agentIsConfigured(currentConfig)) {
        notify('请先在设置中配置模型服务与 API Key', 'error');
        return;
      }
      if (runEngine === 'doubao-cli-modify' && !pendingCliConfirmRef.current) {
        pendingDraftRef.current = text;
        setPendingCliConfirm(true);
        return;
      }
      await startRun(text, runEngine);
    },
    [doubaoCliPluginEnabled, loadError, notify, running, startRun],
  );

  const confirmCliModify = useCallback(async () => {
    const text = pendingDraftRef.current ?? '';
    pendingDraftRef.current = null;
    setPendingCliConfirm(false);
    if (text.trim() === '') return;
    await startRun(text, 'doubao-cli-modify');
  }, [startRun]);

  const cancelCliModify = useCallback(() => {
    pendingDraftRef.current = null;
    setPendingCliConfirm(false);
  }, []);

  const cancelRun = useCallback(async () => {
    const bridge = bridgeRef.current;
    if (bridge === null || !running) return;
    const runId = activeRunIdRef.current;
    if (runId === null) return;
    await bridge.runCancel({ runId, traceId: services.ids.nextTraceId() });
  }, [running, services.ids]);

  const startNewSession = useCallback(async () => {
    await ensureSession();
  }, [ensureSession]);

  const switchSession = useCallback(
    async (sessionId: string) => {
      const bridge = bridgeRef.current;
      if (bridge === null || running) return;
      const resp = await bridge.sessionGet({ projectId, sessionId, traceId: services.ids.nextTraceId() });
      if (!resp.ok) {
        notify('会话读取失败', 'error');
        return;
      }
      currentSessionIdRef.current = sessionId;
      setCurrentSession(resp.value);
      setMessages(resp.value.messages);
      setStreaming(null);
      setPendingApproval(null);
      setResolvedApproval(null);
      setDecisions({});
      setLastError(null);
    },
    [notify, projectId, running, services.ids],
  );

  const deleteSession = useCallback(
    async (sessionId: string) => {
      const bridge = bridgeRef.current;
      if (bridge === null) return;
      const resp = await bridge.sessionDelete({ projectId, sessionId, traceId: services.ids.nextTraceId() });
      if (!resp.ok) {
        notify('会话删除失败', 'error');
        return;
      }
      if (currentSessionIdRef.current === sessionId) {
        currentSessionIdRef.current = null;
        setCurrentSession(null);
        setMessages([]);
        setStreaming(null);
        setPendingApproval(null);
        setResolvedApproval(null);
        setDecisions({});
      }
      void refreshSessions();
    },
    [notify, projectId, refreshSessions, services.ids],
  );

  const respondApproval = useCallback(
    async (request: AgentApprovalRequest, decision: 'approve' | 'reject') => {
      const bridge = bridgeRef.current;
      if (bridge === null || approvalBusy) return;
      if (decision === 'approve') {
        const flush = flushRef.current;
        if (flush !== null) {
          const flushed = await flush();
          if (!flushed) {
            notify('当前内容尚未保存，已取消批准', 'error');
            return;
          }
        }
      }
      setApprovalBusy(true);
      if (decision === 'approve') setLocked(true);
      const resp = await bridge.approvalRespond({
        runId: request.runId,
        toolCallId: request.toolCallId,
        decision,
        traceId: services.ids.nextTraceId(),
      });
      setApprovalBusy(false);
      if (!resp.ok) {
        setLocked(false);
        notify(resp.error.message, 'error');
      }
    },
    [approvalBusy, notify, services.ids],
  );

  const regenerateStaleSuggestion = useCallback(() => {
    void sendMessage('刚才的修改建议已过期（文件已变化）。请重新读取当前分镜，再基于最新内容提出修改建议。');
  }, [sendMessage]);

  const updateConfig = useCallback(
    async (patch: AgentConfigPatch): Promise<boolean> => {
      const bridge = bridgeRef.current;
      if (bridge === null) return false;
      const resp = await bridge.configUpdate({ patch, traceId: services.ids.nextTraceId() });
      if (resp.ok) {
        configRef.current = resp.value;
        setConfig(resp.value);
        return true;
      }
      notify(resp.error.message, 'error');
      return false;
    },
    [notify, services.ids],
  );

  const saveSecret = useCallback(
    async (apiKey: string): Promise<boolean> => {
      const bridge = bridgeRef.current;
      if (bridge === null) return false;
      const resp = await bridge.secretSet({ apiKey, traceId: services.ids.nextTraceId() });
      if (resp.ok) {
        configRef.current = resp.value;
        setConfig(resp.value);
        return true;
      }
      notify(resp.error.message, 'error');
      return false;
    },
    [notify, services.ids],
  );

  const clearSecret = useCallback(async (): Promise<boolean> => {
    const bridge = bridgeRef.current;
    if (bridge === null) return false;
    const resp = await bridge.secretClear({ traceId: services.ids.nextTraceId() });
    if (resp.ok) {
      configRef.current = resp.value;
      setConfig(resp.value);
      return true;
    }
    notify(resp.error.message, 'error');
    return false;
  }, [notify, services.ids]);

  const testConnection = useCallback(async (): Promise<AgentConnectionTestResult | null> => {
    const bridge = bridgeRef.current;
    if (bridge === null) return null;
    const resp = await bridge.testConnection({ traceId: services.ids.nextTraceId() });
    if (resp.ok) return resp.value;
    notify(resp.error.message, 'error');
    return null;
  }, [notify, services.ids]);

  const acceptPrivacy = useCallback(async () => {
    const ok = await updateConfig({ privacyAccepted: true });
    if (!ok) return;
    setPrivacyOpen(false);
    const draft = pendingDraftRef.current;
    pendingDraftRef.current = null;
    if (draft !== null) void sendMessage(draft);
  }, [sendMessage, updateConfig]);

  const messages = useMemo<readonly AgentMessage[]>(() => {
    if (streaming === null) return messageState;
    // 流式增量合并进最后一条待完成的助手占位消息，避免出现「空白气泡 + 流式气泡」两条。
    const last = messageState[messageState.length - 1];
    if (last !== undefined && last.role === 'assistant' && last.status === 'pending') {
      return [...messageState.slice(0, -1), { ...last, text: streaming.text }];
    }
    return [...messageState, streaming];
  }, [messageState, streaming]);

  const value = useMemo<AgentContextValue>(
    () => ({
      config,
      loadError,
      panelOpen,
      settingsOpen,
      privacyOpen,
      sessions,
      currentSession,
      messages,
      pendingApproval,
      resolvedApproval,
      approvalDecisions: decisions,
      running,
      locked,
      documentChangedNonce: nonce,
      activeContext,
      approvalBusy,
      lastError,
      engine,
      doubaoCliPluginEnabled,
      probe,
      probeLoading,
      pendingCliConfirm,
      runStageLabel,
      openPanel,
      closePanel,
      togglePanel,
      openSettings,
      closeSettings,
      closePrivacy,
      setEngine,
      probeDoubao,
      sendMessage,
      cancelRun,
      confirmCliModify,
      cancelCliModify,
      startNewSession,
      switchSession,
      deleteSession,
      respondApproval,
      regenerateStaleSuggestion,
      setActiveContext,
      registerFlushHandler,
      updateConfig,
      saveSecret,
      clearSecret,
      testConnection,
      acceptPrivacy,
      refreshSessions,
    }),
    [
      config, loadError, panelOpen, settingsOpen, privacyOpen, sessions, currentSession, messages,
      pendingApproval, resolvedApproval, decisions, running, locked, nonce, activeContext, approvalBusy, lastError,
      engine, doubaoCliPluginEnabled, probe, probeLoading, pendingCliConfirm, runStageLabel,
      openPanel, closePanel, togglePanel, openSettings, closeSettings, closePrivacy, setEngine, probeDoubao,
      sendMessage, cancelRun, confirmCliModify, cancelCliModify,
      startNewSession, switchSession, deleteSession, respondApproval, regenerateStaleSuggestion,
      setActiveContext, registerFlushHandler, updateConfig, saveSecret, clearSecret, testConnection,
      acceptPrivacy, refreshSessions,
    ],
  );

  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>;
}

/** 读取 Agent 上下文；Provider 缺失（旧组件测试直接渲染页面）时返回 null。 */
export function useAgentOptional(): AgentContextValue | null {
  return useContext(AgentContext);
}

# 内置 Agent 规范（Phase 0–2）

本文定义应用内置的本地助手（Agent）：在主进程内运行的模型编排运行时，通过 OpenAI 兼容 Chat Completions 协议接入外部模型，复用既有项目工作区工具读写项目内剧本与分镜。共享线类型在 `src/shared/agent.ts`，运行时与适配器在 `src/main/agent/**`，纯策略在 `src/core/agent/**`，工具目录复用 `src/application/project-workspace/tool-catalog.ts`。

## 1. 目标与非目标

### 1.1 目标

- 在当前打开的项目内，用自然语言查询剧本/分镜信息，或在人工批准后对分镜做受控写入。
- 接入任意 OpenAI 兼容端点（可自定义 Base URL，可接 DeepSeek / 豆包 / OpenAI / Ollama 等兼容服务）；不硬编码模型。
- 只读操作自动执行；写、破坏性、导出操作逐次人工批准；写前生成结构化 Diff 与备份；stamp 乐观锁防止覆盖外部修改。
- 会话按项目归属本地保存，可重启恢复；密钥仅由主进程加密持有，不回显到渲染层、不进日志、不落明文。

### 1.2 非目标

- 不实现 Anthropic 原生协议、不做工具市场 / 多模型路由 / 远程 Agent 服务。
- 不在首版做剧本正文的结构化编辑（场景/对白增删改属后续 Phase 3）；首版写入面限于分镜。
- 不提供「自动批准所有写入」开关；不做多轮自主后台任务、不做实时协作。
- 不把整份剧本/分镜正文、工具参数、API Key、绝对路径写入日志或会话文件。

## 2. 架构与模块边界

```text
renderer（助手入口、设置对话框、审批卡片、会话列表）
   │  IPC（agent:* 通道 + agent:event 事件）
   ▼
main/agent（运行时组合根）
  ├─ runtime.ts          运行状态机：会话 → 模型循环 → 工具执行 → 审批 → 收尾/失败/取消
  ├─ config-store.ts      非敏感配置（baseUrl/model/maxSteps/enabled/privacyAccepted），原子写
  ├─ secret-store.ts      API Key：safeStorage 加密落盘；不可用时仅内存、不落盘
  ├─ session-store.ts     会话 JSON 持久化、schema 校验、损坏跳过、中断归一化
  ├─ event-bus.ts         主进程内事件广播（事件再经 IPC 转发到渲染层）
  ├─ sse.ts               SSE 分块解析 + tool_calls 增量累积
  ├─ tool-execution.ts    干跑提议、批准执行、结果摘要与 stamp 提取
  └─ providers/           OpenAI 兼容 Provider + 错误分类
core/agent（纯函数，无 IO/网络/时间/随机数）
  ├─ approval-policy.ts   风险分级、有效风险升级、取消判定
  ├─ context-budget.ts    上下文文本裁剪、工具结果裁剪、短哈希
  ├─ diff.ts              结构化 Diff（新增/删除/修改/移动/标题/时长/省略计数/导出）
  └─ prompt.ts            系统提示词与版本
```

边界规则：

- `core/agent` 不导入 Electron、Node IO、网络；时间、随机数、ID 由运行时注入。
- 工具目录（`tool-catalog.ts`）同时被本地 MCP Server 与内置 Agent 复用；Agent 不另造一套工具契约。
- 渲染层只通过 `agent:*` IPC 与事件交互，不直接持有模型客户端、不直接读写用户数据目录。

## 3. Provider 协议与错误映射

### 3.1 协议

- 协议：OpenAI 兼容 Chat Completions 流式请求（`stream: true`，SSE 返回）；`tools` 以 function calling 描述既有工作区工具。
- 请求携带 `model`、`messages`、`tools`、`tool_choice: 'auto'`；鉴权头 `Authorization: Bearer <apiKey>`。
- 响应按 SSE 解析：`choices[0].delta.content` 累积为文本；`choices[0].delta.tool_calls` 按 `index` 分片累积 `id` / `name` / `arguments`；`[DONE]` 结束流；`choices[0].finish_reason` 与 `usage` 用于收尾与用量统计。
- 连接测试（非流式）发送最小请求，校验端点、密钥与模型可用，返回 `latencyMs`。

### 3.2 错误码映射

| 错误码 | 触发条件 | 可重试 |
| --- | --- | --- |
| `AGENT_DISABLED` | Agent 功能开关关闭，运行被拒绝 | 否 |
| `AGENT_NOT_CONFIGURED` | 未同意隐私说明，或缺少 Base URL / 模型 / API Key | 否 |
| `AGENT_AUTH_FAILED` | Provider 返回 401 / 403 | 是 |
| `AGENT_RATE_LIMITED` | Provider 返回 429 | 是 |
| `AGENT_NETWORK_FAILED` | 网络不可达、连接被拒绝、响应流读取失败 | 是 |
| `AGENT_REQUEST_TIMEOUT` | 单次模型请求超过超时上限；或运行被终止导致请求中断 | 是 |
| `AGENT_PROVIDER_INVALID_RESPONSE` | 响应不是合法 JSON、缺少 `choices` 或不符合兼容协议 | 否 |
| `AGENT_TOOL_INPUT_INVALID` | 模型返回的工具参数不通过 Zod 校验，或不是合法 JSON | 否（模型可在下一轮修正后重试一次） |
| `AGENT_APPROVAL_STALE` | 批准写入前文件 stamp 已变化，提议过期，未覆盖磁盘 | 否 |
| `AGENT_LIMIT_EXCEEDED` | 达到最大工具调用步数；或同一时刻已有一个内置模型运行在执行 | 否 |
| `AGENT_SESSION_FAILED` | Agent 会话不存在、损坏或读写失败 | 否 |
| `AGENT_DOUBAO_CLI_NOT_FOUND` | 配置路径或 PATH / 常见目录探测不到 CLI 可执行文件（ENOENT） | 否 |
| `AGENT_DOUBAO_CLI_LOGIN_REQUIRED` | CLI 返回未登录 / 401 / 登录态失效 | 是 |
| `AGENT_DOUBAO_CLI_TIMEOUT` | CLI 运行超过超时上限，子进程被终止 | 否 |
| `AGENT_DOUBAO_CLI_FAILED` | CLI 退出码非零且不属于登录 / 授权 / 超时分类；或执行前快照创建失败 | 否 |
| `AGENT_DOUBAO_CLI_BUSY` | 同一时刻已有一个豆包 CLI 运行在途 | 否 |
| `AGENT_DOUBAO_CLI_DENIED` | CLI 输出 / 退出码表明需要授权或权限被拒 | 否 |
| `AGENT_DOUBAO_CLI_UNAVAILABLE` | `paper.doubao-cli` 插件被停用 / 总开关关闭，或宿主未注入执行器 | 否 |

错误映射原则：HTTP 状态优先分类；网络层异常归入 `AGENT_NETWORK_FAILED`；超时与外部取消在运行时收敛为 `AGENT_REQUEST_TIMEOUT`（用户主动取消走 `run_cancelled`，不记错误）。面向用户的标题与可行动提示在 `application/errors/user-messages.ts` 穷尽映射。

## 4. 工具风险表

风险分级（`read` / `write` / `destructive` / `export`）：

| 风险 | 执行策略 | 工具 |
| --- | --- | --- |
| `read` | 自动执行，无需批准 | `project_info`、`list_scripts`、`read_script`、`list_storyboards`、`read_storyboard`、`get_active_context` |
| `write` | 逐次人工批准 | `create_storyboard`、`set_storyboard_title`、`add_shot`、`add_shots`、`update_shot`、`move_shots`、`renumber_shots`、`breakdown_scene`、`import_storyboard`（`append` 模式） |
| `destructive` | 逐次人工批准，写前强制备份 | `delete_shots`、`import_storyboard`（`replace` 模式，由 `write` 升级为 `destructive`） |
| `export` | 逐次人工批准 | `export_storyboard` |

补充规则：

- `import_storyboard` 的有效风险由参数升级：`mode: 'replace'` 升级为 `destructive`；`append` 保持 `write`；缺少 `mode` 保持基础风险。
- `breakdown_scene` 只产出候选镜头、不写盘，但按 `write` 风险进入审批；其结果是候选清单而非已落盘内容。
- 首版无自动批准开关：任何非 `read` 风险都必须经人工批准，不能由配置绕过。

## 5. 审批流程、Stamp、备份与恢复

### 5.1 运行循环

1. 载入会话与活动上下文，构造系统提示词与历史消息。
2. 调用模型；累积文本与工具调用。
3. 无工具调用 → 助手消息落会话，运行完成。
4. 有工具调用 → 逐个处理：
   - `read`：直接执行，回填裁剪后的结果给模型。
   - `write` / `destructive` / `export`：先干跑（dry-run）生成 Diff，不写盘；挂起审批并发出 `approval_requested`。
5. 批准后复核 stamp：一致才执行；不一致按 stale 处理。执行成功发出 `document-changed`，回填新 stamp 的裁剪结果。
6. 拒绝 → 回填 `{ rejected: true }`，模型可在下一轮调整。
7. 步数达到上限、模型请求失败或运行被取消时，按 §3.2 收敛状态。

### 5.2 Stamp 与冲突

- 每个分镜文件有 stamp（`mtimeMs` + `size`）。干跑提议记录当前 stamp 作为审批基准。
- 批准执行前重新读取分镜并比对 stamp：一致才覆盖；不一致判定 `AGENT_APPROVAL_STALE`，不覆盖磁盘，提示重新读取后再提议。
- 审批挂起期间，UI 侧或其他进程改写文件，不会被提议覆盖；模型收到 stale 结果后须重新读取。

### 5.3 备份与恢复

- 批准后的真实分镜保存复用既有工作区备份规则：覆盖前自动写入历史安全备份 `storyboard-v-*`，并刷新唯一自动快照 `autosave.storyboard`。
- 备份失败不覆盖原文件。
- 用户可在版本管理中查看历史安全备份 / 手动版本并恢复；Agent 写操作不绕过版本管理链路。

### 5.4 审批决议

- `approval-respond` 决议为 `approve` / `reject`；运行时事件 `approval_resolved` 的决策为 `approved` / `rejected` / `stale` / `cancelled`。
- 运行被取消时，挂起审批一并作废，不再回到待决状态。

## 6. 活动上下文与上下文预算

- 活动上下文（`AgentActiveContext`）由渲染层提供：当前视图、剧本文件名 / id / 标题、场次 id / 标题、分镜标题、分镜是否存在、选择文本；注入系统提示与 `get_active_context` 工具。
- 上下文预算：
  - 长文本按首尾保留 + 中间截断标记处理；保留头部前缀与尾部后缀，附短哈希与原始长度，便于变更去重与定位。
  - 回填模型的工具结果按字符上限裁剪；分镜完整正文不进入模型上下文，镜头只回填概要字段。
  - 循环引用或不可序列化对象回退为错误占位对象，不抛到运行循环。
- 最大步数（`maxSteps`）限制单次运行内的工具调用轮数；超过即 `AGENT_LIMIT_EXCEEDED`。

## 7. 配置、密钥与隐私

### 7.1 非敏感配置

存储于 `<userData>/agent-config.json`（`schemaVersion: 1`，原子写，不含密钥）：

| 字段 | 说明 | 默认 |
| --- | --- | --- |
| `enabled` | Agent 功能开关 | `true`（首版默认启用，可在设置中关闭） |
| `baseUrl` | OpenAI 兼容端点；仅接受 `http:` / `https:` | 内置默认端点 |
| `model` | 模型名 | 内置默认模型 |
| `maxSteps` | 最大工具调用步数（1–24） | 8 |
| `privacyAccepted` | 是否已确认隐私说明 | `false` |
| `approvalMode` | 审批模式（首版固定逐次确认） | `always_confirm` |
| `doubaoCliPath` | 本机豆包 CLI 可执行文件路径；空串表示自动探测（PATH 与常见安装目录）。仅接受绝对路径或命令名，不做 shell 展开；非法（含 NUL / 换行 / 超长）拒绝 | `''` |

非法 Base URL、空模型名、越界或非法 `maxSteps` 回退默认值；非法配置不导致运行时崩溃。

### 7.2 密钥

- API Key 由主进程 `safeStorage` 加密后落盘；渲染层只收到 `hasApiKey: boolean`，永不回显明文。
- 加密不可用时（如系统密钥环不可用）密钥仅保存在内存，不落盘；重新加载后需重新填写。
- 密钥不出现在会话文件、配置文件、日志、IPC 载荷与错误提示中。
- 首次使用前必须接受隐私说明；未接受时发起运行返回 `AGENT_NOT_CONFIGURED`。

### 7.3 隐私边界

- 日志、会话、错误提示、诊断包中不记录剧本/分镜正文、工具参数、Diff 文本、API Key、凭据与绝对路径。
- 会话只保存消息文本与工具调用摘要（工具名、风险、状态、概要、错误码、新 stamp），不保存整份剧本/分镜副本。

## 8. 会话存储

- 路径：`<userData>/agent/sessions/<projectId>/<sessionId>.json`；不写入项目目录，不污染 Git 仓库。
- `schemaVersion: 1`；Zod 严格校验，损坏会话跳过（读取返回 `null`），不影响其他会话。
- 加载归一化：`running` 会话归一化为 `interrupted`；`pending` 消息与 `proposed` / `awaiting_approval` / `approved` 状态的工具调用归一化为 `interrupted`；**绝不重放**挂起的写入或审批。
- 会话按项目归属；列表限制最近若干条，按更新时间倒序。
- 消息状态：`pending` / `completed` / `failed` / `cancelled` / `interrupted`；工具调用状态含 `proposed`、`awaiting_approval`、`approved`、`rejected`、`executed`、`failed`、`stale`、`cancelled`、`interrupted`。

## 9. IPC 通道表

### 9.1 调用通道（renderer → main）

| 通道 | 请求摘要 | 响应 |
| --- | --- | --- |
| `agent:config-get` | `traceId` | `AgentConfigPublic`（不含密钥） |
| `agent:config-update` | `patch: AgentConfigPatch`、`traceId` | `AgentConfigPublic` |
| `agent:secret-set` | `apiKey`、`traceId` | `AgentConfigPublic` |
| `agent:secret-clear` | `traceId` | `AgentConfigPublic` |
| `agent:test-connection` | `traceId` | `AgentConnectionTestResult`（`ok` / `message` / `latencyMs`） |
| `agent:sessions-list` | `projectId`、`traceId` | `readonly AgentSessionSummary[]` |
| `agent:session-get` | `projectId`、`sessionId`、`traceId` | `AgentSession` |
| `agent:session-create` | `projectId`、`title: string \| null`、`traceId` | `AgentSession` |
| `agent:session-delete` | `projectId`、`sessionId`、`traceId` | `null` |
| `agent:run-start` | `projectId`、`dir`、`sessionId`、`userMessage`、`activeContext: AgentActiveContext \| null`、`engine?: AgentRunEngine`、`traceId` | `AgentRunHandle`（`runId` / `sessionId`） |
| `agent:doubao-cli-probe` | `traceId` | `AgentDoubaoProbeResult`（`state` / `message` / `cliKind`） |
| `agent:run-cancel` | `runId`、`traceId` | `{ cancelled: boolean }` |
| `agent:approval-respond` | `runId`、`toolCallId`、`decision: 'approve' \| 'reject'`、`traceId` | `AgentApprovalResult`（`accepted: boolean`） |

### 9.2 事件通道（main → renderer）

| 事件 | 载荷 | 用途 |
| --- | --- | --- |
| `agent:event` | `AgentEvent` | 广播运行事件：`run_started`、`assistant_delta`、`assistant_message`、`approval_requested`、`approval_resolved`、`tool_completed`、`run_completed`、`run_failed`、`run_cancelled`、`document-changed`、`session_updated` |

所有入参经 Zod `strictObject` 校验；`agent:run-start` 的 `activeContext` 允许为 `null`。

## 10. 日志白名单

Agent 链路结构化日志事件（详见 `docs/ops/observability.md` §2.8）：

- `agent.config_updated`
- `agent.run_started`
- `agent.model_request_failed`
- `agent.tool_proposed`
- `agent.tool_executed`
- `agent.tool_rejected`
- `agent.tool_failed`
- `agent.run_completed`
- `agent.run_cancelled`
- `agent.doubao_probe`
- `agent.doubao_cli_started`
- `agent.doubao_cli_finished`
- `agent.doubao_cli_failed`

允许字段：`traceId`、`runId`、`sessionId`、`projectId`、`scriptId`、`provider`、`model`、`toolName`、`risk`、`exposure`、`durationMs`、`steps`、`inputTokens`、`outputTokens`、`errorCode`。禁止字段：正文、工具参数、Diff 文本、密钥、凭据、绝对路径。豆包 CLI 链路额外禁止记录 CLI 绝对路径、提示词与 CLI 输出正文。

## 11. 豆包 CLI 运行引擎（受控集成）

### 11.1 引擎与模式

`agent:run-start` 的 `engine` 字段选择运行引擎，缺省为 `builtin`（既有 OpenAI 兼容模型链路，行为完全不变）：

| `engine` | 模式 | 含义 |
| --- | --- | --- |
| `builtin` | — | 内置模型 + 工作区工具链，走 §3–§6 审批 / 快照 / Stamp 流程 |
| `doubao-cli-readonly` | 只读 | 在当前项目目录调用本机豆包 CLI 做分析咨询，不得创建 / 修改 / 删除文件 |
| `doubao-cli-modify` | 修改 | 在当前项目目录调用本机豆包 CLI，允许改动项目目录内必要文件；修改前生成安全快照 |

- 豆包 CLI 引擎只要求 `config.enabled` 与 `privacyAccepted`，**不要求** Base URL / 模型 / API Key；前置条件不满足分别返回 `AGENT_DISABLED` / `AGENT_NOT_CONFIGURED`。
- 是否执行修改、修改范围由宿主受控集成与 UI 确认；CLI 进程本身不开放给第三方插件（见 `docs/spec/plugins.md` §14）。
- 插件 `paper.doubao-cli` 停用或总开关关闭时，引擎分支返回 `AGENT_DOUBAO_CLI_UNAVAILABLE`；同一时刻已有在途运行返回 `AGENT_DOUBAO_CLI_BUSY`。

### 11.2 CLI 解析与能力探测

CLI 可执行文件解析优先级：配置 `doubaoCliPath` → 环境变量 `SCREENPLAY_DOUBAO_CLI_PATH`（兼容 `DOUBAO_CLI_PATH`）→ 自动探测 PATH 与常见安装目录（Windows 下 npm shim、`%USERPROFILE%\.doubao\bin`、`%LOCALAPPDATA%\Programs\doubao-cli` 等；POSIX 下 `/usr/local/bin`、`/opt/homebrew/bin`、`~/.local/bin`、`~/.doubao/bin`）。配置了路径但不存在 / 不可执行返回 `AGENT_DOUBAO_CLI_NOT_FOUND`；解析不到可执行入口时给出安装或填写路径的可操作提示，宿主不联网、不自动安装。

能力探测按 CLI `--help` 短超时结果缓存（按可执行路径缓存，不缓存登录态）：

- 帮助文本同时含 `--platform` 与 `sessions`（0.x 桌面版后端契约）→ `desktop-sessions`；否则按官方 `@bytedance/doubao-cli` `classic` 契约；同时从帮助文本识别是否支持 `--output-format` / `stream-json`（按可执行路径 + 前置参数缓存）。
- `classic`（非交互 `-p` 模式无法回答审批：任何需要审批的动作都会被 CLI 自动拒绝，并输出 `Automatically rejected ... (approvals are unavailable in non-interactive mode)`）：
  - 只读：`['-C', <dir>, '--permission-mode', 'ask_risky', '--output-format', 'stream-json', '-p', <prompt>]`（支持时含 `--output-format stream-json`；不再使用 `ask_always`，否则读取 / 命令类工具会被自动拒绝；写入等风险操作仍被 CLI 自动拒绝，再叠加只读提示词约束）。
  - 修改：`['-C', <dir>, '--permission-mode', 'always_allow', '--output-format', 'stream-json', '-p', <prompt>]` **仅在应用内用户显式确认修改模式后使用**，确认框明确提示将以「允许所有操作」权限运行并先创建快照；提示词仍约束只改当前项目目录内必要文件。未确认不会进入该分支。
- `desktop-sessions`：`['--platform', 'doubao', 'sessions', 'create', <prompt>, '--runtime', 'local', '--workspace', <dir>, '--permission', 'AskOnRisk', '--wait', '--json']`；两种模式都用 `AskOnRisk`，不用 `FullAccess`。
- 发送给 CLI 的提示词前先拼模式约束（只读：不得创建 / 修改 / 删除文件，只分析给建议；修改：仅改项目目录内必要文件，不访问目录之外，先读现有内容并保持原格式），再拼用户原文。
- Windows `.cmd` / `.bat` shim 优先解析 npm 包内 `scripts/run.cjs`，用 Node（Electron 下设 `ELECTRON_RUN_AS_NODE=1`）执行；解析不到入口返回清晰错误，提示填写 `.exe` 或原生二进制路径。

`agent:doubao-cli-probe` 调用主进程探测：存在则短超时跑登录态检查判断登录情况——`classic` 使用 `auth status`（**不传 `--json`**：官方 2.43.1 `auth status` 不接受 `--json`，传了会 exit 2 `invalid_arguments`；未登录时把 `login_required` 写到 stderr 并 exit 4），`desktop-sessions` 保留 `auth status --json`；返回 `ready` / `login_required` / `not_found` / `unavailable` / `error`；探测不抛异常。

### 11.3 运行、超时、取消与错误映射

- 进程以参数数组 `spawn`（`shell: false`、`windowsHide: true`）启动；env 仅保留白名单变量（含 `APPDATA` / `LOCALAPPDATA` / `USERPROFILE` / `USERNAME` / `HOMEDRIVE` / `HOMEPATH` 等，确保 CLI 能读取本机登录配置），命令行不传密钥。stdout / stderr 按 UTF-8 解码并设体积上限。
- classic `stream-json` 输出逐行解析 NDJSON：`stream_event` 的 `content_block_delta.text_delta` 只把正文经 `onOutput` → `assistant_delta` 流式转发（不把协议 JSON 当正文）；`assistant` 的 `content[type=text]` 作为完整快照；末尾 `result` 的 `result.content` 作为最终回复，`is_error/ok/errors/code` 决定失败；`result` 与 `assistant` 均不重复触发增量回调。非 JSON 行按纯文本兜底。旧版本不支持 `--output-format` 时退回默认 text 输出：stdout 作为最终回复，stdout 为空且退出码为 0 时从 stderr 过滤进度/会话握手行后兜底。
- 失败 / 超时 / 取消时，CLI 的 stderr 错误文本（含 `· Automatically rejected ...` 等非交互拒绝提示）与 `result.errors` 合并写入结果 `output`，前端失败助手气泡与错误横幅均展示可见错误说明，不再出现空白失败消息；`output` 为空且成功退出时按「未返回任何分析内容」失败处理。
- 超时默认 300 秒（可注入），超时终止子进程返回 `AGENT_DOUBAO_CLI_TIMEOUT`；取消经 `AbortSignal` 终止子进程，结果标记 `cancelled`（不记错误）。
- 错误分类：spawn ENOENT → `AGENT_DOUBAO_CLI_NOT_FOUND`；EACCES / EPERM → `AGENT_DOUBAO_CLI_UNAVAILABLE`；输出 / 退出码含未登录 / 401 / `signed_out` → `AGENT_DOUBAO_CLI_LOGIN_REQUIRED`；含权限拒绝 / `interaction_required` / `approvals ... unavailable` / `User input is required` → `AGENT_DOUBAO_CLI_DENIED`（提示改用只读模式或确认修改模式）；超时 → `AGENT_DOUBAO_CLI_TIMEOUT`；其余非零退出或 `result.is_error` → `AGENT_DOUBAO_CLI_FAILED`。
- 会话链路与内置引擎一致：记录用户消息、会话 running、`run_started`，运行中发 `run_stage`（preparing / backing_up / running / finalizing），结束落 assistant 消息并发 `run_completed` / `run_failed` / `run_cancelled`；`activeRun` 在 finally 释放，失败不留下 pending 消息。前端把 `assistant_delta` 合并进最后一条 pending 助手占位消息（只有一条气泡），`run_completed` / 失败的 `assistant_message` 落最终文本。

### 11.4 修改前快照与刷新

- 只读模式不备份；修改模式在调用 CLI 前先在 `<userDataDir>/doubao-cli-backups/<projectId>/<timestamp>/` 复制 `project.json`、`scripts/`、`storyboards/` 下的 `.screenplay` / `.storyboard` / `.json` / `.csv`，跳过 `.backup` / `.trash` / `.git` / `node_modules` 与符号链接，限制文件数与总体积。快照创建失败即中止本次修改，不调用 CLI。
- 成功、失败或取消（只要可能已产生部分改动）后发 `document-changed`（`runId` / `projectId` / `scriptId`，`stamp: null`）让界面刷新；主进程不向项目目录写入新增文件。
- 快照用于人工兜底恢复：如需回退，把对应时间戳目录内的文件拷回项目目录覆盖即可；宿主本身不提供一键恢复命令。

## 12. 测试与验收

- 单元：SSE 分块解析与工具调用增量累积；审批策略（风险分级、replace 升级、无自动批准）；上下文预算（首尾保留、裁剪标记、短哈希、结果裁剪）；结构化 Diff（新增/删除/修改/移动/标题/时长/省略/导出）；配置解析、会话解析与中断归一化、密钥存储（加密落盘、明文不落盘、清除、不可用仅内存）；豆包 CLI 路径解析优先级、`.cmd` 归一化、`--help` 能力探测（含 `stream-json`）、参数数组（只读 `ask_risky` / 确认后修改 `always_allow`）与提示词包装、NDJSON 增量解析（跨块 / 最终 result / 错误 result / 无正文失败）、`auth status` 探测、stderr 错误可见化、错误分类、超时 / 取消 / 流式回调 / 并发互斥。
- 集成：本地回环 OpenAI 兼容 mock 服务验证流式文本、tool_calls 增量拼接、401 / 403 / 429 / 500、超时、非法响应、外部取消与连接测试；真实运行时覆盖只读问答、写审批前后零写盘、批准落盘 + 备份 + `document-changed`、拒绝、stale、取消、步数上限、会话重启恢复与错误码映射。豆包 CLI 引擎以注入 fake runner 验证：无 API Key 可跑且不触发内置 provider、只读不备份且不发 `document-changed`、修改先备份并在收尾发 `document-changed` 与 `run_stage`、失败且无输出时失败消息以错误说明兜底、插件停用返回 `UNAVAILABLE`、失败 / 超时 / 取消收敛并释放 `activeRun`、并发 `BUSY`、`doubaoCliPath` 往返与非法值拒绝。
- 组件：`agent-doubao.test.tsx` 覆盖发送后 `run_stage` + `assistant_delta` 合并进同一条助手占位消息并展示最终分析结果、失败时错误详情与状态可见、探测未就绪按 Enter 不发送、引擎选择与确认 / 快照流程等。
- E2E：进程内 mock 服务驱动 UI 链路：配置保存 → 接受隐私 → 连接测试 → 只读问答流式回答 → 写提议审批卡片 → 拒绝无盘变化 → 批准后分镜页更新且有历史备份 → 取消与 stale 场景。豆包 CLI 另以注入临时 mock CLI 子进程验证：探测就绪 → 发送 → 运行阶段 / 流式文本 / 最终分析结果落在单条助手消息；失败时错误横幅与失败消息详情可见（不依赖真实登录或网络）。
- 不改变 `.screenplay` / `.storyboard` 格式、既有排版黄金值与本地 MCP 公共契约；不新增 npm 依赖。

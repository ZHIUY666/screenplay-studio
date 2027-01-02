# 插件系统规范（plugins）

状态：已落地（Phase 0–2，P0–P2）。公共契约类型以 `src/shared/plugins.ts` 为准，本文引用而非手抄第二份。

## 1. 范围与目标

插件系统向应用内能力做受控扩展：报告（只读检查 / 统计）、Agent 领域技能提示、Agent 只读工具。首版**不开放**剧本正文写操作、网络访问、密钥读取、后台守护进程。

分层：

```text
renderer（features/plugins）：管理对话框、安装预览 / 权限确认 / 卸载 / 详情 / 报告安全视图
   │  plugins:* IPC
   ▼
main（plugins/）：门面（PluginFacade）→ 管理器 / 进程宿主 / 报告服务 / 工具适配器
   │  受控只读快照（PluginReadSnapshot）
   ▼
core（plugins/）：清单校验、报告节点白名单、内置声明式规则（纯函数）
shared（plugins.ts）：线类型、权限文案、ID 与协议常量
```

## 2. 插件层级（Tier）

`PluginSummary.tier` 枚举为 `builtin` / `declarative` / `process`，与下表一一对应。

| tier | 形态 | 说明 | 首版示例 |
| --- | --- | --- | --- |
| `builtin` 内置声明式 | 随应用打包，纯规则函数 | 报告由宿主按内置规则计算；无外部代码 | `paper.storyboard-overview`、`paper.shot-check` |
| `declarative` 本地声明式 | 本地文件夹 / ZIP，清单 + 技能 Markdown + 内置规则 | 不含可执行入口；报告复用宿主声明式规则 | `example.scene-report` |
| `process` 进程型 | 本地文件夹 / ZIP，独立 Node 子进程（JSON-RPC NDJSON） | 提供报告与只读工具；宿主注入受控只读快照 | `example.process-pacing` |

> 后续版本可扩展远程 / 市场分发，首版不支持。

## 3. 清单（plugin.json）字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `schemaVersion` | `1` | 清单结构版本 |
| `apiVersion` | `1` | 宿主兼容版本；不兼容进入 `incompatible` |
| `id` | 字符串 | `^[a-z0-9][a-z0-9._-]{2,63}$`；保留前缀 `builtin.` / `paper.` 不可占用 |
| `name` | 字符串 | 展示名 |
| `version` | SemVer 字符串 | 展示与升级 / 回滚比对 |
| `engines.paperStudio` | SemVer 区间 | 宿主版本兼容区间 |
| `description` | 字符串 | 一句话描述 |
| `author` | 字符串 | 作者 |
| `license` | `string \| null` | 许可证 |
| `permissions` | 权限数组 | 首版仅允许 `project:read`（或空数组） |
| `entry` | `string \| null` | 进程型为相对入口（如 `dist/main.cjs`）；声明式为 `null` |
| `contributes.reports` | 报告贡献点 | `{ id, title, target, description, rule?, entry? }` |
| `contributes.skills` | 技能贡献点 | `{ id, title, description, path }`；`path` 为包内 Markdown 相对路径，不回传渲染层 |
| `contributes.tools` | 工具贡献点 | `{ name, title, description, risk: 'read', inputSchema, entry }`；首版风险固定 `read` |

## 4. 权限表

| 权限名 | 中文标签 | 首版状态 |
| --- | --- | --- |
| `project:read` | 读取当前项目内容（只读快照） | 允许 |
| `project:write` | 修改项目文件（首版不支持） | 拒绝 |
| `export:write` | 写入导出文件（首版不支持） | 拒绝 |
| `network:hosts` | 访问网络主机（首版不支持） | 拒绝 |
| `secrets:ref` | 读取应用密钥（首版不支持） | 拒绝 |

权限新增 / 收窄在安装预览中以「新增权限」高亮；启用待确认权限的插件必须经用户二次确认。

## 5. 贡献点与目标页面

| 贡献点 | 渲染层可见性 | 目标过滤 |
| --- | --- | --- |
| 报告 `reports` | 插件项内「运行报告」按钮 | `target: 'storyboard'` 分镜页可见；`script` 剧本编辑台可见；`project` 两页均可见 |
| 技能 `skills` | Agent 面板技能徽标 | 仅已启用插件的技能进入 Agent 系统提示与徽标 |
| 工具 `tools` | Agent 工具目录；工具卡片来源徽标 | 仅已启用插件、只读；与内置工具同名时忽略 |

## 6. 存储布局与状态

安装副本位于 `<userDataDir>/plugins/<id>/<version>/`；清单、技能 Markdown、进程入口随包暂存后落盘。状态快照（总开关、启用状态、待确认权限、历史版本）由主进程状态文件原子写入；卸载可选择保留或删除本地数据。

渲染层只拿到 `PluginSummary`（不含包内相对路径、进程方法名、绝对路径）：

- `systemEnabled`：用户总开关；`killSwitch`：环境变量硬开关（`SCREENPLAY_DISABLE_PLUGINS=1`）。
- `status`：`enabled` / `disabled` / `pending_confirmation` / `incompatible` / `error`。
- `canDisable` / `canUninstall` / `canRollback`：内置插件不可卸载；存在历史版本时可回滚。

## 7. 进程型插件协议（JSON-RPC 2.0 NDJSON）

子进程经 stdin 读请求、stdout 写响应，逐行 JSON；stderr 为诊断日志，不污染 stdout。

| 方法 | 入参 | 出参 |
| --- | --- | --- |
| `initialize` | `{ protocolVersion, capabilities: ['tools', 'reports'] }` | 协议版本与能力列表 |
| `invoke` | `{ callId, contributionType: 'tool' \| 'report', contributionId, input, context: PluginReadSnapshot }` | 工具：`{ summary, ... }`；报告：白名单节点 `blocks` |
| `cancel` | `{ callId }` | 进程收到后清理退出 |

- **超时**：初始化与调用分别有超时上限；超时记 `PLUGIN_TIMEOUT`。
- **熔断 / 崩溃**：宿主崩溃、被强杀或退出码异常记 `PLUGIN_CRASHED`；连续失败不自动重启宿主。
- **输出校验**：节点类型、字段、体积未过白名单校验记 `PLUGIN_INVALID_OUTPUT`；不把原始 HTML / 脚本字符串注入界面。
- **快照**：宿主构建受控只读快照 `PluginReadSnapshot`（项目元信息、剧本条目、活动剧本场次、分镜镜头摘要）；插件拿不到项目绝对路径，不允许直接文件 IO。

## 8. 报告安全视图

报告节点白名单（`PluginReportNode`）：

| 类型 | 渲染 testid | 说明 |
| --- | --- | --- |
| `heading` | `plugin-report-heading` | 纯文本标题 |
| `text` | `plugin-report-text` | 纯文本段落 |
| `kv` | `plugin-report-kv` | 键值列表 |
| `table` | `plugin-report-table` | 列 + 行二维表 |
| `list` | `plugin-report-list` | 有序 / 无序列表 |
| `badge` | `plugin-report-badge` | 徽章（neutral/info/success/warning/danger） |
| `alert` | `plugin-report-alert` | 告警（info/success/warning/danger） |

所有字符串作为 React 文本节点渲染（自动转义 `<` `>` `&`），**禁止** `dangerouslySetInnerHTML`；未知节点类型不渲染。

## 9. 安全限制

- killSwitch 环境变量开启时：隐藏入口、禁用安装 / 启用 / 报告 / 卸载等全部操作。
- 安装包做路径穿越、符号链接、体积 / 条目数校验；不通过记 `PLUGIN_PACKAGE_UNSAFE`。
- 渲染层不接触真实绝对路径；`installToken` 为一次性暂存令牌。
- 插件工具固定 `read`，不进入人工审批链路；技能内容作为不可信领域提示注入系统提示，不得覆盖既有系统规则（跳过审批 / 泄露密钥 / 访问路径 / 改变工具风险）。
- 日志事件：`plugin.installed`、`plugin.enabled`、`plugin.disabled`、`plugin.uninstalled`、`plugin.invoke_failed`、`plugin.output_rejected`、`plugin.crashed`、`plugin.permission_denied`、`plugin.tool_conflict`；字段白名单：`traceId`、`pluginId`、`pluginVersion`、`contributionType`、`contributionId`、`durationMs`、`errorCode`、`tier`；禁止记录包路径、清单原文、插件输出正文与用户数据目录。

## 10. 错误码

| 错误码 | 场景 |
| --- | --- |
| `PLUGIN_MANIFEST_INVALID` | 缺 `plugin.json`、非法 JSON、字段不合规或超限 |
| `PLUGIN_INCOMPATIBLE` | `apiVersion` / 引擎版本不兼容 |
| `PLUGIN_PACKAGE_UNSAFE` | 路径穿越、符号链接、条目越界 / 超限 |
| `PLUGIN_ALREADY_INSTALLED` | 同名已装且不允许覆盖升级 |
| `PLUGIN_PERMISSION_DENIED` | 权限未授予 / 被拒绝 / 待确认未确认 |
| `PLUGIN_TIMEOUT` | 初始化或调用超时 |
| `PLUGIN_CRASHED` | 宿主崩溃 / 强杀 / 退出码异常 |
| `PLUGIN_INVALID_OUTPUT` | 输出未过白名单结构校验 |
| `PLUGIN_DISABLED` | 总开关 / killSwitch 关闭下操作被拒 |
| `PLUGIN_IO_FAILED` | 插件数据目录读写、快照或回滚失败 |

## 11. UI 操作与 testid 约定

| 操作 | testid |
| --- | --- |
| 顶栏入口 | `plugins-button` |
| 管理对话框 | `plugins-dialog` / `plugins-close-button` |
| 总开关 | `plugins-master-toggle`；禁用横幅 `plugins-disabled-banner` |
| 插件项 | `plugin-item`（`data-plugin-id`）；状态徽章 `plugin-status-badge` |
| 启用 / 停用 | `plugin-toggle-button`（`data-plugin-id`） |
| 详情 | `plugin-detail-button`；详情对话框 `plugin-detail-dialog` / `plugin-detail-close-button` |
| 安装 | `plugin-install-zip-button` / `plugin-install-folder-button`；预览 `plugin-install-preview-dialog`；确认 `plugin-install-preview-confirm-button`；取消 `plugin-install-preview-cancel-button`；新增权限 `plugin-added-permissions` |
| 权限确认 | `plugin-permission-confirm-dialog`；待确认权限 `plugin-pending-permissions`；确认 `plugin-permission-confirm-button`；取消 `plugin-permission-cancel-button` |
| 卸载 | `plugin-uninstall-button`；对话框 `plugin-uninstall-dialog`；保留数据勾选 `plugin-uninstall-delete-data-checkbox`；确认 `plugin-uninstall-confirm-button` |
| 回滚 | `plugin-rollback-button` |
| 报告 | `plugin-report-run-button`（`data-plugin-id` / `data-report-id`）；对话框 `plugin-report-dialog`；标题 `plugin-report-title`；关闭 `plugin-report-close-button` |
| Agent 徽标 | 技能区 `agent-plugin-skills`；技能徽标 `agent-plugin-skill-badge`（`data-plugin-id` / `data-skill-id`）；工具来源 `agent-tool-source-badge`（`data-plugin-id`） |

## 12. 兼容策略

- 清单 `schemaVersion` / `apiVersion` 向前兼容：旧清单在新版本上可读取则降级展示，不兼容进入 `incompatible`。
- 内置插件 ID 保留前缀；外部插件不得占用。
- 同名插件工具被忽略并记 `plugin.tool_conflict`，不覆盖内置工具。
- Agent 会话历史中早期消息的工具摘要可能不含 `source`，按无来源徽标兼容展示。

## 13. 示例

- 声明式：`examples/plugins/declarative-scene-report/`（规则 `shot-completeness` + 技能提示）。
- 进程型：`examples/plugins/process-pacing/`（报告 `pacing-report` + 只读工具 `analyze_pacing`）。

## 14. 内置受控集成：豆包 CLI（`paper.doubao-cli`）

`paper.doubao-cli` 是随应用打包的内置受控集成，用于把本机豆包 CLI 接到当前项目目录的 Agent 链路；它不是一个对外提供进程执行能力的普通插件。

- **权限模型**：清单 `permissions: []`，不贡献报告 / 技能 / 工具；保持首版 `project:read` 权限模型，不新增插件权限类型。不可卸载，可在插件管理中停用。
- **不开放进程执行权限**：第三方插件（声明式 / 进程型）仍只拿到受控只读快照，不能执行项目外命令、不能调用本机 CLI；只有宿主主进程在本受控集成下 spawn 豆包 CLI。
- **启停联动**：插件停用或总开关 / killSwitch 关闭后，Agent 选择豆包 CLI 引擎被主进程拒绝，返回 `AGENT_DOUBAO_CLI_UNAVAILABLE`；有效启用状态由 `PluginFacade.isBuiltinPluginEnabled('paper.doubao-cli')` 查询。
- **单飞互斥**：同一时刻仅一个豆包 CLI 运行在途，第二个请求返回 `AGENT_DOUBAO_CLI_BUSY`；运行可被取消，子进程随信号终止。
- **工作目录限制**：CLI 以当前项目目录为工作目录；只读模式在提示词中约束不得创建 / 修改 / 删除文件；修改模式仅允许改动项目目录内的必要文件，不访问目录之外的路径。
- **参数与密钥**：进程一律以参数数组 `spawn`（`shell: false`）启动，不拼接 shell 字符串；命令行不传 API Key / 密钥；Windows `.cmd` / `.bat` 优先归一化到 Node 执行包内 `run.cjs`。
- **日志与隐私**：只记录 CLI 类别、退出码、耗时、运行模式与状态，不记录 CLI 绝对路径、提示词、输出正文与密钥（事件见 `docs/ops/observability.md` §2.8）。
- **修改前快照**：修改模式执行前在用户数据目录生成安全快照；快照创建失败即中止本次修改，不再调用 CLI。快照位置与恢复方式见 `docs/spec/agent.md` §11。

## 15. 测试矩阵

| 层级 | 覆盖 |
| --- | --- |
| 单元 | 清单校验、报告节点白名单、内置声明式规则、权限文案、错误码映射 |
| 集成 | 管理器安装 / 启停 / 卸载 / 回滚 / 状态快照；进程宿主 initialize/invoke/cancel/超时/崩溃；报告服务与工具适配器；Agent 运行时注入技能与只读工具、停用后移除 |
| 组件 | 列表分组 / 状态 / 总开关 / 安装预览 / 权限二次确认 / 卸载数据选项 / 回滚 / 报告按页面过滤 / 报告安全渲染（HTML 转义、无 `script`/`img`）/ 错误横幅 / killSwitch 隐藏入口 / Agent 技能徽标随启停变化 |
| E2E | 内置报告运行、声明式安装与卸载、进程工具注入 Agent 目录与停用后移除、killSwitch 隐藏入口且主界面可编辑 |

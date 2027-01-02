# 可观测性规范

本文描述日志格式、事件清单、错误码分类、`traceId` 关联、隐私边界、日志轮转与诊断包。事件名与错误码的权威定义在 `src/` 代码中，本文与代码由 `tests/unit/docs/` 下的一致性测试双向校验。

## 1. 日志记录

### 1.1 记录格式

生产环境为 JSON Lines（每行一条 `LogRecord`）；开发环境可回退 console。字段：

| 字段 | 必填 | 含义 |
| --- | --- | --- |
| `ts` | 是 | ISO-8601 时间戳（适配器补齐） |
| `level` | 是 | `debug` / `info` / `warn` / `error` |
| `event` | 是 | 稳定、可搜索的事件名（domain.action_result 形态，小写下划线） |
| `appVersion` | 是 | 应用版本（适配器补齐） |
| `traceId` | 是 | 本次动作的关联 ID，贯穿用例 / IPC / 日志 / 错误提示 |
| `projectId` | 否 | 不透明项目 ID |
| `scriptId` | 否 | 不透明剧本 ID |
| `durationMs` | 否 | 动作耗时（毫秒） |
| `errorCode` | 否 | 对应 `ErrorCode` |
| `err` | 否 | `{ name, message, stack? }`；仅本地日志，不跨 IPC 传输，不展示给用户 |

### 1.2 级别约定

- `info`：正常成功动作（可带 `durationMs`）。
- `warn`：可恢复的用户输入或环境问题（如解析失败）。
- `error`：失败与崩溃。
- `debug`：默认关闭；仅在设置中开启 `debugLoggingEnabled` 后落盘。

## 2. 事件清单

下列事件名按域分组；事件名以代码为准，测试保证文档与源码双向一致。

### 2.1 项目

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `project.created` | info | 项目创建成功 |
| `project.create_rejected` | warn | 项目创建被输入校验拒绝 |
| `project.create_failed` | error | 项目创建失败（文件系统等） |
| `project.opened` | info | 项目打开成功 |
| `project.open_failed` | error | 项目打开失败 |
| `project.list_failed` | error | 项目目录列表加载失败 |
| `project.renamed` | info | 项目重命名成功（带 `projectId`） |
| `project.rename_failed` | error | 项目重命名失败（含输入校验拒绝） |
| `project.trashed` | info | 项目移入父目录 `.trash/` |
| `project.trash_failed` | error | 项目删除（移入回收站）失败 |
| `project.restored` | info | 项目从回收站恢复成功（带 `projectId`（若可解析）、`durationMs`） |
| `project.restore_failed` | warn / error | 恢复项目失败，级别按 `levelForRepoError` 映射并带 `errorCode`；不含路径与项目名 |
| `project.trash_list_failed` | warn / error | 列出项目回收站失败，级别按 `levelForRepoError` 映射并带 `errorCode`；不含路径 |
| `project.reveal_failed` | error | 在系统文件管理器中显示项目失败 |
| `project.registry_failed` | warn | 项目目录注册表刷新失败（best-effort，不影响打开/创建成功结果） |

### 2.2 剧本

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `script.created` | info | 剧本文件创建成功 |
| `script.create_rejected` | warn | 新建剧本被输入校验拒绝 |
| `script.create_failed` | error | 新建剧本失败 |
| `script.deleted` | info | 剧本移入回收站 |
| `script.delete_rejected` | warn | 删除被输入校验拒绝 |
| `script.delete_failed` | error | 删除失败 |
| `script.restored` | info | 剧本从回收站恢复成功（带 `scriptId`（若可解析）、`durationMs`） |
| `script.restore_failed` | warn / error | 恢复剧本失败，级别按 `levelForRepoError` 映射并带 `errorCode`；不含回收条目名、原文件名与目录 |
| `script.trash_list_failed` | warn / error | 列出剧本回收站失败，级别按 `levelForRepoError` 映射并带 `errorCode`；不含目录与文件名 |
| `script.renamed` | info | 剧本重命名成功 |
| `script.rename_rejected` | warn | 重命名被输入校验拒绝 |
| `script.rename_failed` | error | 重命名失败 |
| `script.opened` | info | 剧本加载成功（可带 `durationMs`） |
| `script.open_failed` | error | 剧本读取/打开失败 |
| `script.saved` | info | 保存成功（可带 `durationMs`） |
| `script.save_conflict` | warn | 检测到外部修改冲突，未覆盖 |
| `script.save_failed` | error | 保存失败（权限、磁盘、写入等） |
| `script.backup_recovered` | info | 备份恢复成功 |
| `script.backup_failed` | error | 备份读取/恢复失败 |
| `script.list_failed` | error | 扫描剧本目录失败 |
| `script.version_created` | info | 创建手动版本成功（仅 `traceId` / `scriptId`） |
| `script.version_rejected` | warn | 版本创建/删除被输入校验拒绝，`errorCode: SYSTEM_INVALID_INPUT`；不含标签文本、文件名与目录 |
| `script.version_create_failed` | warn | 手动版本创建失败，`errorCode` 透传 |
| `script.version_deleted` | info | 删除版本成功（手动版本或唯一自动快照；仅 `traceId` / `scriptId`） |
| `script.version_delete_failed` | warn | 版本删除失败（手动版本或自动快照），`errorCode` 透传 |
| `script.import_rejected` | warn | 粗稿导入被输入校验拒绝（标题/元素/类型/长度不合法，`errorCode` 为 `SYSTEM_INVALID_INPUT`）；不产生文件 |
| `script.import_failed` | error / 按仓库错误级别 | 粗稿导入构造、校验或落盘失败；带 `scriptId` 与 `errorCode`，不变量校验失败为 `error`，文件系统失败按 `levelForRepoError` 映射 |
| `script.imported` | info | 粗稿导入成功（带 `scriptId`、`durationMs`） |

### 2.3 分镜

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `storyboard.opened` | info | 分镜加载成功（空分镜或已解析；带 `scriptId`、`durationMs`） |
| `storyboard.load_failed` | error | 分镜文件读取失败（带 `scriptId`、`errorCode`） |
| `storyboard.parse_failed` | warn | 分镜解析失败，进入损坏态（带 `scriptId`；诊断不含正文） |
| `storyboard.saved` | info | 分镜保存成功（带 `scriptId`、`durationMs`） |
| `storyboard.save_failed` | error | 分镜保存失败（带 `scriptId`、`errorCode`） |
| `storyboard.image_pick_failed` | warn | 镜头图片选择失败（带 `scriptId`、`errorCode`）；用户取消不记日志 |
| `storyboard.asset_read_failed` | warn | 镜头图片资产读取失败（带 `scriptId`、`errorCode`）；缺失图片按告警占位 |
| `storyboard.import_pick_failed` | warn | 外部导入文件选择/读取失败（带 `errorCode`）；用户取消不记日志 |
| `storyboard.imported` | info | 分镜导入成功（带 `scriptId`、`durationMs`） |
| `storyboard.import_failed` | error | 分镜导入失败（带 `scriptId`、`errorCode`、`err` 摘要） |
| `storyboard.export_cancelled` | info | 用户取消分镜导出（取消不是错误；仅 `traceId`） |
| `storyboard.exported` | info | 分镜导出成功（带 `durationMs`） |
| `storyboard.export_failed` | error | 分镜导出失败（带 `errorCode`、`err` 摘要） |
| `storyboard.version_rejected` | warn | 分镜版本操作被输入校验拒绝，`errorCode: SYSTEM_INVALID_INPUT`；不含标签文本、文件名与目录 |
| `storyboard.version_created` | info | 保存手动分镜版本成功（仅 `traceId` / `scriptId`） |
| `storyboard.version_create_failed` | warn | 保存手动分镜版本失败（带 `scriptId`、`errorCode`） |
| `storyboard.version_deleted` | info | 删除分镜版本成功（自动快照 / 历史安全备份 / 手动版本；仅 `traceId` / `scriptId`） |
| `storyboard.version_delete_failed` | warn | 删除分镜版本失败（带 `scriptId`、`errorCode`） |
| `storyboard.version_restored` | info | 切换分镜版本成功（仅 `traceId` / `scriptId`） |
| `storyboard.version_restore_failed` | warn | 切换分镜版本失败（带 `scriptId`、`errorCode`） |
| `storyboard.versions_failed` | warn | 列出分镜版本失败（带 `scriptId`、`errorCode`） |
| `storyboard.version_read_failed` | warn | 读取分镜版本预览失败（带 `scriptId`、`errorCode`） |

> 分镜链路隐私边界：事件字段仅允许 `scriptId`、`traceId`、`durationMs`、`errorCode`、`err`；不记录分镜标题、镜名、台词、画面描述、备注、资产文件名、版本标签、版本文件名与绝对路径。

### 2.4 粗稿导入

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `draft.pick_failed` | warn | 粗稿文件选择/读取失败（对话框外的端口错误、文件读取/解码/格式校验失败）；仅记 `traceId` 与 `errorCode`，不记文件名、路径与正文 |

> 粗稿导入链路的安全边界：用户取消选择不记错误日志；`draft.pick_failed` 不带文件名、路径、正文；`script.imported` 只带 `scriptId` 与 `durationMs`；导入失败/拒绝事件不带标题、文件名、目录与正文。

### 2.5 格式

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `format.parse_failed` | warn | 剧本解析失败（带 `errorCode`），进入只读修复视图 |
| `format.ids_assigned` | info | 缺失的 `id` 已由应用补齐 |

### 2.6 导出

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `export.pdf_completed` | info | PDF 导出成功 |
| `export.pdf_cancelled` | info | 用户取消 PDF 导出（取消不是错误） |
| `export.pdf_failed` | error | PDF 导出用例失败 |
| `export.pdf_host_failed` | error | PDF 宿主（隐藏窗口 / `printToPDF`）失败 |
| `export.diagnostics_completed` | info | 诊断包导出成功 |
| `export.diagnostics_cancelled` | info | 用户取消诊断包导出 |
| `export.diagnostics_failed` | error | 诊断包导出用例失败 |
| `export.diagnostics_host_failed` | error | 诊断包宿主打包失败 |

### 2.7 进程边界与界面

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `ipc.invalid_payload` | warn | IPC 入参未通过 Zod 校验 |
| `ipc.handler_failed` | error | IPC handler 处理失败 |
| `ui.error_boundary` | error | React 应用级或编辑器级错误边界捕获异常 |
| `renderer.crashed` | error | 渲染进程 `render-process-gone` |
| `main.uncaught_exception` | error | 主进程未捕获异常 |
| `main.unhandled_rejection` | error | 主进程未处理的 Promise 拒绝 |
| `error_report.queued` | error | 开启远程上报后，一条异常进入上报队列（白名单字段） |

### 2.8 内置 Agent

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `agent.config_updated` | info | Agent 配置或密钥状态更新；仅记 `provider` 标识，不含 Base URL、模型名之外的密钥与正文 |
| `agent.run_started` | info | 一次助手运行开始（`runId` / `sessionId` / `provider` / `model` / `promptVersion`） |
| `agent.model_request_failed` | warn | 模型请求失败（`errorCode` / `durationMs` / `runId` / `sessionId`）；不含请求正文、API Key 与绝对路径 |
| `agent.tool_proposed` | info | 模型提出一个工具调用（`toolName` / `risk` / `exposure`）；不含工具参数正文 |
| `agent.tool_executed` | info | 工具执行成功（`toolName` / `durationMs`）；回填模型的工具结果经裁剪，不进日志 |
| `agent.tool_rejected` | info | 待批准工具被人工拒绝（`toolName`）；不记录工具参数与 Diff 正文 |
| `agent.tool_failed` | warn / error | 工具执行、参数校验或审批失败（`toolName` / `errorCode`）；不含文件正文与绝对路径 |
| `agent.run_completed` | info | 运行正常收尾（`runId` / `sessionId` / `durationMs` / `steps` / `inputTokens` / `outputTokens`） |
| `agent.run_cancelled` | info | 运行被用户取消（`runId` / `sessionId` / `durationMs`）；取消不是错误 |
| `agent.doubao_probe` | info | 豆包 CLI 状态探测（插件停用 / 未接入 / 探测结果）；仅记 `traceId`，不含 CLI 路径与输出正文 |
| `agent.doubao_cli_started` | info | 一次豆包 CLI 运行开始（`runId` / `sessionId` / `exposure` 为 readonly / modify）；不含提示词、工作目录与输出 |
| `agent.doubao_cli_finished` | info / warn | 豆包 CLI 运行收尾（`runId` / `sessionId` / `exposure` 为 completed / cancelled / failed / timeout / `durationMs` / `errorCode`）；不含正文、路径与密钥 |
| `agent.doubao_cli_failed` | error | 豆包 CLI 执行抛出未归类异常（`runId` / `errorCode` / `err` 摘要）；不含正文、路径与密钥 |

> Agent 链路隐私边界：日志字段仅允许 `traceId`、`runId`、`sessionId`、`projectId`、`scriptId`、`provider`、`model`、`toolName`、`risk`、`exposure`、`durationMs`、`steps`、`inputTokens`、`outputTokens`、`errorCode`；禁止记录剧本/分镜正文、工具参数、API Key、Base URL 中的凭据与绝对路径。

### 2.9 插件

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `plugin.installed` | info | 插件安装成功（`pluginId` / `pluginVersion` / `tier`） |
| `plugin.enabled` | info | 插件启用成功（`pluginId` / `pluginVersion`） |
| `plugin.disabled` | info | 插件停用成功（`pluginId`）；被禁用 / 冲突自动停用同走此事件 |
| `plugin.uninstalled` | info | 插件卸载成功（`pluginId`） |
| `plugin.invoke_failed` | warn / error | 插件报告 / 工具调用失败（`pluginId` / `contributionType` / `contributionId` / `errorCode` / `durationMs`）；进程退出码非零、初始化失败、输出非法之外的失败 |
| `plugin.output_rejected` | warn | 插件输出未通过白名单 / 结构校验被拒绝（`pluginId` / `contributionType` / `contributionId` / `errorCode`） |
| `plugin.crashed` | error | 进程型插件宿主崩溃或被强杀（`pluginId` / `contributionType` / `contributionId` / `errorCode`） |
| `plugin.permission_denied` | warn | 插件请求的权限被用户拒绝或未授予（`pluginId` / `errorCode: PLUGIN_PERMISSION_DENIED`） |
| `plugin.tool_conflict` | warn | 插件工具与既有内置工具同名被忽略（`pluginId` / 被忽略的工具名） |

> 插件链路隐私边界：事件字段仅允许 `traceId`、`pluginId`、`pluginVersion`、`contributionType`（`report` / `skill` / `tool`）、`contributionId`、`durationMs`、`errorCode`、`tier`；禁止记录插件包绝对路径、清单原文、插件输出正文、用户数据目录与密钥。

## 3. 错误码与用户文案

错误码集中定义在 `src/shared/errors.ts`，按命名空间分组；面向用户的标题与可行动提示在 `application/errors/user-messages.ts` 穷尽映射。错误提示只展示错误码、短 `traceId` 与文案，不展示原始堆栈。

| 命名空间 | 错误码 |
| --- | --- |
| `FORMAT_*` | `FORMAT_MISSING_VERSION`、`FORMAT_UNSUPPORTED_VERSION`、`FORMAT_UNKNOWN_DIRECTIVE`、`FORMAT_INVALID_DIRECTIVE`、`FORMAT_UNKNOWN_TAG`、`FORMAT_INVALID_ATTRIBUTE`、`FORMAT_UNKNOWN_ATTRIBUTE`、`FORMAT_DUPLICATE_ID`、`FORMAT_MIGRATION_FAILED`、`FORMAT_INVALID_SCREENPLAY` |
| `FS_*` | `FS_NOT_FOUND`、`FS_PERMISSION_DENIED`、`FS_DISK_FULL`、`FS_ALREADY_EXISTS`、`FS_INVALID_PATH`、`FS_READ_FAILED`、`FS_WRITE_FAILED`、`FS_SCAN_FAILED` |
| `SAVE_*` | `SAVE_CONFLICT`、`SAVE_FAILED`、`SAVE_BACKUP_FAILED` |
| `EXPORT_*` | `EXPORT_PDF_FAILED`、`EXPORT_DIAGNOSTICS_FAILED` |
| `IPC_*` | `IPC_INVALID_PAYLOAD`、`IPC_HANDLER_FAILED`、`IPC_UNAVAILABLE` |
| `IMPORT_*` | `IMPORT_FILE_TOO_LARGE`、`IMPORT_UNSUPPORTED_FORMAT`、`IMPORT_EMPTY_FILE`、`IMPORT_INVALID_DOCX`、`IMPORT_READ_FAILED` |
| `STORYBOARD_*` | `STORYBOARD_IMPORT_UNSUPPORTED`、`STORYBOARD_IMPORT_TOO_LARGE`、`STORYBOARD_EXPORT_FAILED` |
| `AGENT_*` | `AGENT_DISABLED`、`AGENT_NOT_CONFIGURED`、`AGENT_AUTH_FAILED`、`AGENT_RATE_LIMITED`、`AGENT_NETWORK_FAILED`、`AGENT_REQUEST_TIMEOUT`、`AGENT_PROVIDER_INVALID_RESPONSE`、`AGENT_TOOL_INPUT_INVALID`、`AGENT_APPROVAL_STALE`、`AGENT_LIMIT_EXCEEDED`、`AGENT_SESSION_FAILED`、`AGENT_DOUBAO_CLI_NOT_FOUND`、`AGENT_DOUBAO_CLI_LOGIN_REQUIRED`、`AGENT_DOUBAO_CLI_TIMEOUT`、`AGENT_DOUBAO_CLI_FAILED`、`AGENT_DOUBAO_CLI_BUSY`、`AGENT_DOUBAO_CLI_DENIED`、`AGENT_DOUBAO_CLI_UNAVAILABLE` |
| `PLUGIN_*` | `PLUGIN_MANIFEST_INVALID`、`PLUGIN_INCOMPATIBLE`、`PLUGIN_PACKAGE_UNSAFE`、`PLUGIN_ALREADY_INSTALLED`、`PLUGIN_PERMISSION_DENIED`、`PLUGIN_TIMEOUT`、`PLUGIN_CRASHED`、`PLUGIN_INVALID_OUTPUT`、`PLUGIN_DISABLED`、`PLUGIN_IO_FAILED` |
| `SYSTEM_*` | `SYSTEM_INVALID_INPUT`、`SYSTEM_PROJECT_INVALID`、`SYSTEM_UNEXPECTED` |

`IMPORT_*` 触发场景：

- `IMPORT_FILE_TOO_LARGE`：文本类粗稿超过 2 MB，或 DOCX 超过 10 MB。
- `IMPORT_UNSUPPORTED_FORMAT`：扩展名不在 `.txt` / `.md` / `.markdown` / `.docx` 白名单。
- `IMPORT_EMPTY_FILE`：文件为空、解码后无有效文本，或 DOCX 未提取到任何正文。
- `IMPORT_INVALID_DOCX`：DOCX 解压失败、缺少 `word/document.xml` 或结构损坏无法识别。
- `IMPORT_READ_FAILED`：本地文件读取失败、编码解码均失败，或解码后文本含 NUL / 二进制特征。

`STORYBOARD_*` 触发场景：

- `STORYBOARD_IMPORT_UNSUPPORTED`：选择的分镜导入文件扩展名不在 `.storyboard` / `.csv` / `.xlsx` 白名单（`.xlsm` 等仍拒绝），或 `.xlsx` 无法解析/无工作表（Round 10 起 xlsx 解析失败复用此码，核心诊断码为文件级 `XLSX_PARSE_FAILED`），或选择的图片扩展名不在 png / jpg / jpeg / webp 白名单。
- `STORYBOARD_IMPORT_TOO_LARGE`：导入 `.storyboard` / CSV / `.xlsx` 文件超 2 MB；单张图片超 5 MB；图片超 40 张；图片累计超 30 MB；资产输入不合规。
- `STORYBOARD_EXPORT_FAILED`：导出 `.storyboard` / CSV / `.xlsx` / CSV 模板写入失败（目标位置不可写等）。

`AGENT_*` 触发场景：

- `AGENT_DISABLED`：Agent 功能开关处于关闭状态，运行被拒绝。
- `AGENT_NOT_CONFIGURED`：未同意隐私说明，或缺少 Base URL / 模型 / API Key，模型请求前被拒绝。
- `AGENT_AUTH_FAILED`：Provider 返回 401 / 403，凭据无效或无权限。
- `AGENT_RATE_LIMITED`：Provider 返回 429，请求被限流。
- `AGENT_NETWORK_FAILED`：无法连接 Provider（网络不可达、连接被拒绝等），或响应读取失败。
- `AGENT_REQUEST_TIMEOUT`：单次模型请求超过超时上限，或运行被终止导致的请求中断。
- `AGENT_PROVIDER_INVALID_RESPONSE`：Provider 响应不是合法 JSON、缺少 `choices` 或格式不符合 OpenAI 兼容协议。
- `AGENT_TOOL_INPUT_INVALID`：模型返回的工具参数不通过 Zod 校验，或不是合法 JSON。
- `AGENT_APPROVAL_STALE`：批准写入前分镜文件已被外部修改（stamp 不一致），提议过期，未覆盖磁盘。
- `AGENT_LIMIT_EXCEEDED`：达到最大工具调用步数，或同一时刻已有一个运行在执行。
- `AGENT_SESSION_FAILED`：Agent 会话不存在、损坏或读写失败。
- `AGENT_DOUBAO_CLI_NOT_FOUND`：配置的 CLI 路径或 PATH / 常见目录探测不到可执行文件（ENOENT），给出安装或填写路径的可操作提示。
- `AGENT_DOUBAO_CLI_LOGIN_REQUIRED`：CLI 返回未登录 / 401 / 登录态失效，提示运行 `doubao login`。
- `AGENT_DOUBAO_CLI_TIMEOUT`：CLI 运行超过注入的超时上限，子进程被终止。
- `AGENT_DOUBAO_CLI_FAILED`：CLI 退出码非零且不属于登录 / 授权 / 超时分类，或执行前快照创建失败；输出正文不入日志。
- `AGENT_DOUBAO_CLI_BUSY`：同一时刻已有一个豆包 CLI 运行在途，新请求被单飞互斥拒绝。
- `AGENT_DOUBAO_CLI_DENIED`：CLI 输出 / 退出码表明需要授权或权限被拒（permission denied）。
- `AGENT_DOUBAO_CLI_UNAVAILABLE`：`paper.doubao-cli` 插件被停用 / 总开关关闭，或宿主未注入豆包 CLI 执行器。

`PLUGIN_*` 触发场景：

- `PLUGIN_MANIFEST_INVALID`：插件包缺少 `plugin.json`、不是合法 JSON、清单字段不合规或超出大小上限。
- `PLUGIN_INCOMPATIBLE`：清单声明的 `apiVersion` / 引擎版本与当前应用不兼容。
- `PLUGIN_PACKAGE_UNSAFE`：包内路径穿越、条目越界或体积/条目数超限，安装被拒绝。
- `PLUGIN_ALREADY_INSTALLED`：同名插件已安装且版本不允许覆盖升级。
- `PLUGIN_PERMISSION_DENIED`：插件请求的权限未授予、被用户拒绝，或启用时待确认权限未确认。
- `PLUGIN_TIMEOUT`：进程型插件在超时上限内未返回 initialize / 调用结果。
- `PLUGIN_CRASHED`：进程型插件宿主崩溃、被强杀或退出码异常。
- `PLUGIN_INVALID_OUTPUT`：插件输出未通过白名单节点 / 结构 / 大小校验。
- `PLUGIN_DISABLED`：插件被总开关或 kill switch 关闭，操作被拒绝。
- `PLUGIN_IO_FAILED`：插件数据目录读写、快照或回滚失败。

## 4. `traceId` 关联

- `traceId` 由发起动作的渲染进程用 `IdGenerator.nextTraceId()` 生成，贯穿用例、IPC 封套、主进程日志与错误提示，中途不更换。
- 面向用户展示短编号：取 `traceId` 后 6 位；用户报障时可用该编号在两条本地日志之间定位。
- 主进程崩溃兜底日志的 `traceId` 固定为 `main`。

## 5. 隐私红线

日志、错误上报、诊断包与 UI 提示中：

- 禁止记录剧本正文、标题、作者、角色名汇总等可识别内容；粗稿导入的来源文件名、目录路径、粗稿正文与新剧本标题同样禁止记录；版本管理的标签文本、版本文件名与目录路径同样禁止记录；分镜标题、镜名、台词、画面描述、备注与资产文件名同样禁止记录；
- 禁止记录绝对路径、密钥、令牌；
- 原始堆栈只进本地日志，不跨 IPC 传输，不展示给用户；
- 错误码与不透明 ID（`projectId`、`scriptId`）可以记录。

## 6. 本地日志轮转

- 日志目录位于应用数据目录下的 `logs/`，文件按天命名 `main-YYYY-MM-DD.jsonl`。
- 单文件上限 5 MB，超出轮转；日志保留 7 天，超期清理。
- 渲染进程通过 `log:append` 批量上报，不阻塞输入；IPC 不可用时回退 console。

## 7. 诊断包

- 诊断信息页展示：应用版本、平台、系统版本、日志目录、最近 20 条错误码（仅错误码与时间，不含正文）、远程上报与 debug 日志开关。
- 一键导出诊断包（zip），内容为：`logs/*.jsonl`（脱敏后）、`environment.json`、`summary.json`。
- 打包前做路径脱敏：已知目录替换为 `<REDACTED>`，其余盘符路径与常见 Unix 绝对路径替换为 `<PATH>`。
- 诊断包不含剧本正文、标题、作者与绝对路径。

## 8. 远程上报

- 默认关闭；只有用户在诊断信息页显式开启 `remoteErrorReportingEnabled` 后才启用。
- 一期无真实后端：开启后异常写入本地 `error_report.queued` 事件，字段为白名单：指纹（错误码）、版本、平台、`traceId`。
- 不上报普通格式诊断；不上报正文、标题、路径与原始 message。

## 9. Round 10 补充

- **无新增错误码与日志事件**：分镜 PDF/Excel 导出复用 `storyboard.exported` / `storyboard.export_cancelled` / `storyboard.export_failed`（`durationMs` 等字段口径不变）；xlsx 导入复用 `storyboard.imported` / `storyboard.import_failed`（失败事件 `errorCode` 为 `STORYBOARD_IMPORT_UNSUPPORTED`）；剪贴板读取与粘贴为纯渲染层/主进程 IO，不写结构化日志、不记录剪贴板文本。`XLSX_PARSE_FAILED` 是导入文件级诊断码（`StoryboardImportDiagnostic`），不是 `AppError` 错误码。
- **`clipboard:read-text` IPC**：入参非法按既有 `IPC_INVALID_PAYLOAD`；主进程读取异常收敛为 `IPC_HANDLER_FAILED`；日志只含 `traceId` / `errorCode`，不记录剪贴板内容。
- **本地 MCP Server（`src/mcp`）**：不写用户数据目录、不写 `logs/*.jsonl`，所有启动错误、协议/工具错误与未处理异常只输出到 stderr；stdout 仅输出 JSON-RPC 帧。MCP 工具错误以业务错误码返回（`NOT_FOUND` / `CONFLICT` / `INVALID_INPUT` / `PARSE_FAILED` / `READ_ONLY` / `UNKNOWN_TOOL` / `FILE_EXISTS` / `WRITE_FAILED`），错误消息不得包含绝对路径或读写的文件正文（详见 `docs/spec/mcp-server.md`）。

## 10. Round 11 补充

- **分镜版本管理日志事件（无新增错误码）**：新增 `storyboard.version_rejected`、`storyboard.version_created`、`storyboard.version_create_failed`、`storyboard.version_deleted`、`storyboard.version_delete_failed`、`storyboard.version_restored`、`storyboard.version_restore_failed`、`storyboard.versions_failed`、`storyboard.version_read_failed`（均见 §2.3）。版本标签、版本文件名、目录与分镜正文一律不进入日志；成功事件仅含 `traceId` / `scriptId`，失败事件追加 `errorCode`。错误码复用 `SYSTEM_INVALID_INPUT`、`FS_NOT_FOUND`、`FS_READ_FAILED`、`FS_WRITE_FAILED`、`FS_INVALID_PATH`、`SAVE_BACKUP_FAILED`。
- **分镜版本 IPC**：新增 `storyboard:versions`、`storyboard:read-version`、`storyboard:version-create`、`storyboard:version-delete`、`storyboard:version-restore`；全部 Zod `strictObject` 入参，`versionFileName` 经版本文件名白名单 refine；主进程再次校验版本文件名 + `safeJoin` 防穿越。preload 仅最小桥接 5 个方法，不暴露路径或原始文件系统能力。
- **导出菜单收拢**：纯渲染层交互调整，不新增 IPC、错误码或日志事件；5 个菜单项复用既有导出用例与日志事件。

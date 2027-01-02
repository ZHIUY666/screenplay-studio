# 变更记录

本项目变更记录面向用户。格式参考 Keep a Changelog；版本号遵循语义化版本。

## [Unreleased] - 助手内置豆包 CLI 模式

### Added

- **助手三种使用方式**：面板顶部「使用方式」可在「内置助手（模型服务）」「豆包 CLI · 只读分析/咨询」「豆包 CLI · 允许修改当前项目」之间切换；选择按项目隔离持久化（`localStorage` 键 `screenplay:agent:engine:<projectId>`），切换项目不串用。
- **豆包 CLI 探测与状态**：面板打开 / 切到 CLI 模式 / 配置路径变化时自动探测本机 CLI 状态（就绪 / 未安装 / 未登录 / 不可用 / 错误），状态区展示后端类型与中文可操作提示，提供「重新检测」按钮。
- **修改模式执行前确认与快照**：选择修改模式发送时先弹出确认对话框（确认并执行 / 取消）；确认后先落盘当前剧本与分镜、自动创建执行前快照，再启动运行；运行阶段以阶段指示条展示，运行中可停止。
- **CLI 路径配置**：助手设置新增「豆包 CLI 路径」输入框，留空按 PATH 自动探测，支持环境变量 `SCREENPLAY_DOUBAO_CLI_PATH`。
- **插件停用联动**：内置插件 `paper.doubao-cli` 停用后，面板两个豆包 CLI 选项禁用并提示，不可发送。
- **文档变更后界面刷新**：助手（含豆包 CLI 修改模式）写入文件后，分镜页按既有计数重挂载；剧本模式重新拉取脚本列表并重开当前剧本，避免旧内容 / 未保存状态冲突。

### Changed

- 移除助手面板顶部的「分镜检查 · 分镜检查」插件技能徽标（插件管理与 `paper.shot-check` 技能逻辑保留）。
- 新增豆包 CLI 错误码（未找到 / 未登录 / 超时 / 执行失败 / 忙 / 拒绝 / 不可用）的中文提示映射。
- 豆包 CLI 只读模式改用 `ask_risky`（非交互 `-p` 下 `ask_always` 会让读取 / 工具调用被自动拒绝），修改模式在用户显式确认后使用 `always_allow` 以便实际落盘（确认框与文档已明确提示）。

### Fixed

- **豆包 CLI 发送后无回复 / 无分析结果**：
  - 探测命令修正：官方 classic CLI `auth status` 不接受 `--json`（会 exit 2 `invalid_arguments`），改用 `auth status` 并正确识别 stderr 的 `login_required` / exit 4；修复真实 CLI 永远无法就绪的问题。
  - 输出解析：classic 支持时改用 `--output-format stream-json` 并逐行解析 NDJSON（`stream_event` 增量、`assistant` 快照、`result` 最终正文与错误），只把正文流式转发给界面，不再把协议 JSON 当回复或等待整段结束才显示；旧版本 / desktop 分支保留 text / JSON 兼容并从 stderr 兜底提取可见内容。
  - 子进程输出捕获：修复真实子进程异步 `stdout` / `stderr` 因返回字符串值快照而丢失的问题（导致 `--help` 能力探测永远失配、最终正文为空并误报「未返回任何分析内容」、失败详情丢失）；改为等待子进程 `close`（stdio 全部关闭）后再结算，避免 `exit` 早于尾部 `result` / 错误行触发而截断输出。
  - 错误可见：CLI 失败时把 stderr 错误详情（含未登录、非交互自动拒绝）与 `result.errors` 写入失败助手消息；成功但无正文按失败提示「未返回任何分析内容」；运行时失败消息始终有兜底文本，不再出现空白失败气泡。
  - 前端展示：流式增量合并进最后一条 pending 助手占位消息（单条气泡），最终回复正确落位；探测未就绪时按 Enter 与发送按钮一致不再绕过探测发起运行；CLI 探测未就绪发送时给出明确提示。

### Tests

- 组件：新增 `tests/component/agent/agent-doubao.test.tsx`，覆盖引擎选择默认值与持久化（按项目隔离）、只读 / 修改模式 `runStart` engine 携带、修改模式确认框（取消不发 / 确认后先 flush 再发送）、CLI 探测结果与重新检测、未安装 / 未登录提示、插件停用禁用、`run_stage` 阶段展示、流式累加并合并为单条助手消息、最终分析结果展示、失败详情可见、探测未就绪按 Enter 不发送、取消调用 `runCancel`、新错误码失败提示、设置读写 `doubaoCliPath`、徽标移除；既有 Agent 组件测试夹具补齐 `doubaoCliPath` 与 `doubaoCliProbe`。
- 单元 / 集成：`tests/unit/main/doubao-cli.test.ts` 新增 NDJSON 跨块解析、错误 result、无正文、`auth status` 参数、stderr 错误可见化、异步到达的 stdout / stderr 捕获与尾部输出晚于 exit 等回归；`tests/integration/agent-doubao-runtime.test.ts` 新增无输出失败消息兜底用例。
- E2E：`tests/e2e/agent-doubao.spec.ts` 除 UI 层用例外，新增注入临时 mock CLI 子进程的回归用例——发送后展示运行阶段、流式文本与最终分析结果（单条助手消息），以及 CLI 返回未登录失败时错误横幅与失败消息详情可见（mock 对 `auth status --json` 返回 `invalid_arguments` 与真实 CLI 契约一致）；更新 `tests/e2e/plugins.spec.ts` 移除徽标消失断言、保留插件管理条目断言。

### Docs

- `README.md` 补充应用内助手与豆包 CLI 章节：三种模式、CLI 安装 / 登录 / 路径配置、只读 / 修改模式行为、执行前确认与快照刷新、Windows 平台限制。

## [Unreleased] - 剧本编辑器 Delete 删除显式块选择快捷键

### Added

- **剧本编辑器 Delete 删除快捷键**：存在显式块选择（`Shift+点击` 保存的元素 id 集合，含仅 1 块）时，按 `Delete` 删除全部已选元素块，复用既有 `deleteSelectedBlocks` 批量事务与 `dispatchBatchTr` 链路（自动保存 / 撤销重做不变，一步可 Ctrl+Z 撤销），删除后光标落到既有批量删除目标位置（下一块开头 / 上一块末尾 / 空文档）。
  - 守卫：只读 / 修复态不触发；焦点位于 `input/textarea/select/contentEditable`（查找替换栏、标题、弹窗输入等）不触发；模态对话框（`[role="dialog"]` / `[aria-modal="true"]`）打开时不触发；`Ctrl/Cmd/Alt/Shift + Delete` 修饰键组合不触发；输入法组合态（事件 `isComposing` 或视图 composing 状态）跳过；仅命中且可删时才 `preventDefault()`。
  - 路径与去重：编辑区聚焦由 `handleDOMEvents.keydown` 在 PM 原生 keymap 之前处理；工具条按钮 / body 聚焦由 window keydown 兜底；两条路径经 `defaultPrevented`、只读态、可编辑目标判定与显式集合清空避免二次触发。
  - 可发现性：批量工具条显示「Delete 删除所选」提示，删除按钮补充 title「删除所选（Delete）」。
  - 边界：跨块文本选区派生的多选不是显式选择，`Delete` 保持 ProseMirror 原生删字符行为，不整块删除；普通光标、块内选区、输入法组合态行为不变；不改 `.screenplay` 数据格式、MCP/Agent 契约与插件逻辑。

### Tests

- 单元：`tests/unit/editor/multiselect.test.ts` 新增显式选择判定与修饰键守卫用例（显式集合含 1/多块为 true、跨块派生为 false、clear 后 false、Ctrl/Cmd/Alt/Shift 组合不触发）。
- 组件：`tests/component/script-editor/editor-surface.test.tsx` 新增 8 例（单块显式选择 Delete 删除、多块批量删除、一步撤销恢复、普通光标不删整块、输入框聚焦不触发、模态对话框不触发、只读态不触发、修饰键组合不触发）；`tests/component/script-editor/batch-toolbar.test.tsx` 补充工具条提示文案与删除按钮 title 断言。
- E2E：`tests/e2e/multiselect.spec.ts` 新增 2 例（单块显式选择 Delete 删除 + Ctrl+Z 撤销恢复；多块批量删除 + Ctrl+Z 撤销恢复）。

### Docs

- 更新 `docs/spec/editor-and-shortcuts.md`（§5.3 Delete 快捷键、守卫、路径去重与可发现性）、`docs/development/round9-p0p1-design.md`（§2.4 键盘与 §2.7 快捷键汇总）、本文件。

## [Unreleased] - 分镜 Delete 删除快捷键

### Added

- **分镜表 Delete 删除快捷键**：非输入控件、无修饰键、无打开的模态对话框且分镜未锁定时，按 `Delete` 优先删除多选集合，否则删除当前单选镜头；无选中行不触发、不拦截原生行为。复用既有 `removeShots` / `deleteShots` 与统一 `persist`（撤销历史 / 重做 / 自动保存），删除后单选 / 多选 / 编辑态自动清理，可一步 Ctrl+Z 撤销。
  - 守卫：焦点在 `input/textarea/select/contentEditable` 内不触发；导入 / 版本 / 拆镜对话框、`locked` 锁定期间不触发；壳层插件对话框按 `[role="dialog"]` / `[aria-modal="true"]` 兜底拦截；`Ctrl/Cmd/Alt/Shift + Delete` 等修饰键组合不触发。
  - 可发现性：批量工具条提示「Delete 删除所选」，批量删除按钮与编辑面板删除按钮补充 `title` 快捷键说明；`StoryboardWorkbench` 新增可选 `locked` prop，由 `StoryboardPage` 传入。

### Tests

- 组件：`tests/component/app/storyboard-workbench.test.tsx` 新增 Delete 快捷键 9 例（单选删除、多选删除、多选优先于单选、输入框聚焦不触发、无选中不触发、模态对话框不触发、锁定不触发、修饰键组合不触发、撤销恢复）。
- E2E：`tests/e2e/storyboard.spec.ts` 新增 3 例（单选删除并落盘 + Ctrl+Z 撤销恢复、多选批量删除、输入框内不删除）。

### Docs

- 更新 `docs/spec/storyboard.md`（批量条提示与 Delete 快捷键守卫约定、测试覆盖）、`CHANGELOG.md`。

## [Unreleased] - 回收站恢复 + 原生 `.screenplay` 导入

### Added

- **应用内回收站（项目）**：首页标题区新增「回收站」入口（`trash-button`）与 `project-trash-dialog`，展示已删除项目名称、删除时间与可恢复状态，支持加载/错误重试/空态/禁用不可恢复项/恢复/关闭；恢复成功 toast「已恢复项目」并刷新回收站与首页项目列表（对话框保持打开）。
  - 删除项目保留现有移入父目录 `.trash/<文件夹名>-<stamp>[-counter]` 与移出 `projects.json` 的行为，同时在 `<userData>/trash-index.json`（`schemaVersion: 1`、原子写、串行队列、损坏回退空表）记录 `{id,parentDir,trashName,originalDir,name,deletedAtMs}`；不写项目内文件。兼容历史未索引 `.trash` 条目（按父目录扫描 + `project.json` 推断，`legacy_*` id），损坏/缺失条目显示不可恢复或忽略。
  - 恢复 `project:restore-trashed`：校验 `.trash` 内路径与 `originalDir` 为父目录直接子目录；原目录不存在直接移回，冲突自动生成 `<原文件夹名>-恢复` / `-恢复-2`… 不覆盖；移动回父目录后重新注册项目注册表、移除索引条目并返回摘要；失败回滚且不丢条目。
- **应用内回收站（剧本）**：剧本编辑台侧栏底部新增「回收站」按钮（`script-trash-button`）与 `script-trash-dialog`，列出当前项目 `.trash` 中安全 `.screenplay` 条目（原文件名、删除时间、大小、可恢复状态），支持加载/错误重试/空态/恢复/关闭；恢复成功 toast「已恢复剧本」，刷新回收站与侧栏列表，**不切换当前文档、不触发离开保护**，不干扰未保存编辑。
  - 仓库新增 `listTrashedScripts` / `restoreTrashedScript`：解析 `<stamp>[-counter]__<原文件名>`（stamp base36 可解码则用作删除时间，否则回退 mtime），忽略非法/越界/非 `.screenplay`/目录条目，按删除时间降序、原文件名升序、条目名升序排列；恢复回 `scripts/`，同名冲突自动 `<base>-恢复.screenplay` / `-恢复-2.screenplay`… 不覆盖，返回恢复后的 `ScriptSummary`。
- **回收站 IPC/用例/日志**：新增 `project:list-trashed`、`project:restore-trashed`、`script:list-trashed`、`script:restore-trashed` 4 个 Zod `strictObject` 通道、preload 命名方法、应用用例与 fake 同步；新增脱敏日志事件 `project.restored`、`project.restore_failed`、`project.trash_list_failed`、`script.restored`、`script.restore_failed`、`script.trash_list_failed`（不记录路径、回收目录名、原文件名、标题或正文）。
- **原生 `.screenplay` 导入**：导入文件对话框白名单加入 `.screenplay`（保留 `.txt` / `.md` / `.markdown` / `.docx`，大小写不敏感）；`parseDraftFile` 对 `.screenplay` 沿用编码探测与 2 MB 大小限制并回传 `format: 'screenplay'`；渲染层识别后经核心 `convertScreenplayToDraft`（`parseScreenplay`）解析并转换为现有 `ImportDraftDialog` 预览数据（保留标题、元素类型/文本/顺序、统计与文件信息，来源标签「纸游剧本（.screenplay）」）；解析失败弹出可读错误且不回退粗稿解析；确认仍走既有 `importDraft` 落盘为项目内唯一命名新剧本并打开，原粗稿路径不变。

### Tests

- 单元：`tests/unit/core/trash/trash-names.test.ts`（回收条目名解析）、`tests/unit/main/project-trash-index.test.ts`（索引原子写/串行/损坏回退/非法条目过滤）、`tests/unit/application/project/trash-recovery.test.ts`（回收站用例与脱敏日志）、`tests/unit/core/import/screenplay-draft.test.ts`（原生预览转换成功/失败）、`tests/unit/main/draft-file.test.ts`（`.screenplay` 大小写不敏感/编码/大小上限）。
- 集成：`tests/integration/project-trash.test.ts`（删项目→索引→列表→恢复/冲突改名/历史条目/损坏项/路径越界）、`tests/integration/fs-project-catalog.test.ts` 回归、`tests/integration/fs-project-repository.test.ts`（删剧本→列表→恢复/同名冲突/非法条目）、`tests/integration/ipc-contract.test.ts`（4 个新通道合法/非法载荷与端口路由）。
- 组件：`tests/component/app/project-trash.test.tsx`（首页回收站空态/列表/恢复/错误重试/不可恢复/关闭）、`tests/component/app/script-trash-dialog.test.tsx`（编辑台回收站空态/列表/恢复刷新且不切换文档/错误）、`tests/component/app/import-draft-dialog.test.tsx`、`workspace-import-draft.test.tsx`（原生标签与弹窗流程）。
- E2E：`tests/e2e/project-trash.spec.ts`（删除项目→首页回收站恢复→卡片可见可打开）、`tests/e2e/script-trash.spec.ts`（删除剧本→侧栏回收站恢复→回列表可打开且不切换当前文档）、`tests/e2e/import-draft.spec.ts`（新增 `.screenplay` 原生导入 + 原粗稿 3 例回归）。
- 全量 `npm run verify`：typecheck + lint + Vitest **153 文件 / 1407 用例**通过（lint 0 error，仅 2 条既存 `agent-panel` 告警）；`npm run build` 成功；全量 Playwright E2E **69 条**全部通过（3.7m，含新增项目回收站 1 条、剧本回收站 1 条、原生 `.screenplay` 导入 1 条及原粗稿 3 条回归）。

### Docs

- 新增 `docs/development/trash-recovery-design.md`、`docs/spec/trash.md`；更新 `docs/spec/draft-import.md`（§12 原生 `.screenplay` 导入）、`docs/architecture/overview.md`、`docs/ops/observability.md`（6 个事件与隐私边界）、`docs/product/scope-and-acceptance.md`（验收 26/27）、`docs/development/implementation-parts.md`（§N）、`README.md`、`CHANGELOG.md`。

> 验收：`npm run verify`（typecheck + eslint + Vitest 153 文件 / 1407 用例）全绿；`npm run build` 成功（renderer / main+preload / MCP 三产物）；全量 Playwright E2E 69 条全部通过（3.7m）。不执行 `git commit` 与 `npm run pack:win`；不新增 npm 依赖；不改 Gold 样例、`.screenplay`/`.storyboard` 数据格式、MCP/Agent 契约与插件逻辑。

## [Unreleased] - 分镜创作台侧栏：收起 / 展开与拖拽调宽

### Added

- **分镜创作台侧栏折叠与拖拽调宽**：顶栏左侧新增侧栏开关（`IconButton` + `PanelLeftIcon`，testId `sb-sidebar-toggle-button`），收起后侧栏宽 0、拖拽条隐藏、主工作区占满；展开恢复上次宽度；折叠偏好持久化到 `screenplay.sidebarCollapsed`（与剧本编辑台共享策略，重新挂载恢复）。
- **鼠标拖拽调整侧栏宽度**：侧栏右缘 4px 分隔条（`sb-sidebar-resizer`，`role="separator"`、`aria-orientation="vertical"`、`aria-valuemin/max/now`、可 Tab 聚焦），hover / focus-visible 显示 accent 竖线，`cursor: col-resize`；默认 248px，区间 200–420px 并夹取；拖拽时直接更新根节点 CSS 变量与 `aria-valuenow`，不逐帧触发 React 重渲染，锁定 `col-resize` 光标与禁止文本选中，松开后提交状态并持久化到 `screenplay.storyboardSidebarWidth`；支持 `ArrowLeft / ArrowRight`（8px）、`Home`（最小）、`End`（最大）键盘调整。
- **窄屏抽屉兼容**：窗口 `< 1180px` 默认收起，展开为左侧 fixed 浮层抽屉 + `--ui-color-overlay` 遮罩（`sb-sidebar-overlay`），点击遮罩或切换剧本后收起；窄屏不显示拖拽条，窗口跨阈值时通过 resize 监听同步抽屉状态。
- **共享侧栏偏好模块**：新增 `src/renderer/features/sidebar/sidebar-preferences.ts` 与 `use-sidebar-layout.ts`；剧本编辑台改为复用共享折叠偏好常量/读写（行为不变）。侧栏内剧本列表与场次列表在宽度变化/收起展开后保持滚动与单行省略布局。

### Tests

- 组件：`tests/component/app/storyboard-sidebar.test.tsx`（7 用例：宽屏收起展开与持久化 / 重挂载恢复、收起后分隔条移除、窄屏默认收起 + 抽屉遮罩 / 点击遮罩收起、列表存在、分隔条无障碍属性、拖拽夹取到 200/420 并持久化 / 重挂载恢复、键盘调整）。
- E2E：`tests/e2e/storyboard-sidebar.spec.ts`（2 条：收起 / 展开、宽度归零与主区占满、分隔条显隐、偏好写入 localStorage；拖拽调宽夹取到 200px 并持久化）；`tests/e2e/storyboard.spec.ts` 22 条回归通过。
- 全量 `npm run verify`：typecheck + lint + Vitest **146 文件 / 1334 用例**通过；`npm run build` 成功；全量 Playwright E2E **66 条**通过。

### Docs

- 更新 `docs/ui/ui-design-system.md`（§4.1 尺寸表、§4.3 侧栏折叠偏好、§4.3.1 分镜创作台侧栏规范、§4.8 响应式）、`docs/product/scope-and-acceptance.md`（验收 25）与 `CHANGELOG.md`。

> 验收：`npm run verify`（typecheck + eslint + Vitest 146 文件 / 1334 用例）全绿；`npm run build` 成功（renderer / main+preload / MCP 三产物）；全量 Playwright E2E 66 条全部通过（含新增分镜侧栏 2 条与既有分镜 22 条回归）。本轮不改 Gold 样例、`.screenplay`/`.storyboard` 数据格式、MCP/Agent 契约与插件逻辑；未新增 npm 依赖；未执行 `git commit` 与 `npm run pack:win`。

## [Unreleased] - 插件系统 Phase 0–2：本地受控扩展 + 报告安全视图 + Agent 技能/只读工具

### Added

- **主进程门面隔离的插件体系**：`PluginFacade` 组合管理器、进程宿主、报告服务与工具适配器；三类扩展——内置声明式（随应用打包）、本地声明式（清单 + 技能 Markdown + 内置规则，无可执行入口）、进程型（独立 Node 子进程 JSON-RPC 2.0 NDJSON）。首版权限仅 `project:read`，不开放写操作、联网与密钥读取。
- **插件管理 UI**：剧本编辑台与分镜页顶栏「插件」入口；管理对话框含总开关、内置 / 已安装分组、状态徽章、启用停用、详情、卸载（默认保留数据）、回滚、安装预览与权限二次确认；报告按页面目标过滤（`storyboard` / `script` / `project`）。
- **报告安全视图**：输出限 `heading / text / kv / table / list / badge / alert` 白名单节点，全部 React 文本节点渲染，不使用 HTML 注入；未知节点不渲染。
- **Agent 衔接**：运行开始实时取已启用插件技能与只读工具；技能作为不可信领域提示追加在系统规则之后；工具目录合并内置与插件工具（同名忽略），工具卡片带来源徽标；会话摘要写入工具来源，历史会话缺字段兼容展示。
- **插件 IPC 通道（8 个）**：`plugins:list`、`plugins:update-config`、`plugins:pick-package`、`plugins:install`、`plugins:set-enabled`、`plugins:uninstall`、`plugins:rollback`、`plugins:run-report`；类型来自 `@shared/plugins`，渲染层不接触真实绝对路径，安装令牌一次性。
- **安全与开关**：安装包路径穿越 / 符号链接 / 体积校验；`SCREENPLAY_DISABLE_PLUGINS=1` killSwitch 硬关闭全部插件能力（隐藏入口并禁用安装 / 启停 / 报告 / 卸载）；10 个 `PLUGIN_*` 错误码与 9 个插件日志事件纳入白名单，不记录包路径、清单原文与输出正文。

### Tests

- 组件：`tests/component/plugins/plugins-dialog.test.tsx`（18 用例：入口 / killSwitch 隐藏、分组、状态徽章、总开关、停用、待确认权限二次确认、预览权限与令牌、卸载数据选项、回滚、详情、报告按页面过滤、安全渲染转义、错误横幅）。
- 单元 / 集成：清单校验、报告节点白名单、内置声明式规则、进程宿主、报告服务、工具适配器与 Agent 运行时注入 / 停用移除由 `tests/unit/core/plugins/`、`tests/unit/plugins/`、`tests/integration/plugins-*.test.ts` 覆盖。
- E2E：`tests/e2e/plugins.spec.ts`（4 条：内置报告与技能徽标随启停、声明式安装卸载且项目文件未变、进程工具注入 Agent 目录与停用后移除、killSwitch 隐藏入口且主界面可读）；`tests/e2e/agent.spec.ts` 5 条回归通过。
- 全量 `npx vitest run`：145 文件 / 1327 用例通过；可观测性契约 `tests/unit/docs/observability.test.ts` 通过。

### Docs

- 新增 `docs/spec/plugins.md`、`docs/architecture/decisions/ADR-0007-plugin-system.md`；同步 `docs/ops/observability.md`、`docs/architecture/overview.md`、`docs/product/scope-and-acceptance.md`（验收 24）、`docs/development/implementation-parts.md`（§M）、`docs/development/plugin-system-design.md`（§16 实施结果）、`README.md`。

> 验收：`npm run verify`（typecheck + eslint + Vitest 145 文件 / 1327 用例）全绿；`npm run build` 成功（renderer / main+preload / MCP 三产物）；全量 Playwright E2E 64 条全部通过（含插件 4 条、Agent 5 条与既有分镜/版本回归）。本轮不修改 `.screenplay` / `.storyboard` 核心格式、既有排版黄金值与 MCP 16 工具契约；未新增 npm 依赖；未执行 `git commit` 与 `npm run pack:win`。

## [Unreleased] - Agent Phase 0–2：内置 Agent 运行时 + 审批闭环

### Added

- **内置 Agent 主进程运行时**：主进程编排的本地助手，经 OpenAI 兼容 Chat Completions 流式协议接入外部模型；复用本地 MCP 同一套 16 个工作区工具；配置（Base URL / 模型 / 步数上限 / 开关 / 隐私确认）存 `<userData>/agent-config.json`，API Key 经 safeStorage 加密落盘（不可用时仅内存）；会话存 `<userData>/agent/sessions/<projectId>/<sessionId>.json`，损坏跳过、中断运行归一化为 `interrupted` 不重放写入。
- **审批与冲突闭环**：`read` 自动执行；`write` / `destructive` / `export` 逐次人工批准；`import_storyboard` 的 `replace` 升级为 destructive；批准前 dry-run 产出结构化 Diff、零写盘；批准后复核 stamp，一致才落盘（复用既有 `.backup` 历史备份与 `autosave.storyboard` 自动快照），不一致按 `AGENT_APPROVAL_STALE` 拒绝覆盖；拒绝/过期回填对应结果给模型收尾。
- **Agent IPC 通道（12 个）**：`agent:config-get`、`agent:config-update`、`agent:secret-set`、`agent:secret-clear`、`agent:test-connection`、`agent:sessions-list`、`agent:session-get`、`agent:session-create`、`agent:session-delete`、`agent:run-start`、`agent:run-cancel`、`agent:approval-respond`；事件 `agent:event` 广播 AgentEvent；入参 Zod `strictObject`。
- **错误码**：`AGENT_DISABLED`、`AGENT_NOT_CONFIGURED`、`AGENT_AUTH_FAILED`、`AGENT_RATE_LIMITED`、`AGENT_NETWORK_FAILED`、`AGENT_REQUEST_TIMEOUT`、`AGENT_PROVIDER_INVALID_RESPONSE`、`AGENT_TOOL_INPUT_INVALID`、`AGENT_APPROVAL_STALE`、`AGENT_LIMIT_EXCEEDED`、`AGENT_SESSION_FAILED`；日志事件白名单 9 个（`agent.config_updated`、`agent.run_started`、`agent.model_request_failed`、`agent.tool_proposed`、`agent.tool_executed`、`agent.tool_rejected`、`agent.tool_failed`、`agent.run_completed`、`agent.run_cancelled`），不记录密钥、正文与绝对路径。

### Tests

- 共享层：`tests/integration/fs-project-workspace.test.ts`（12 用例：原子写、stamp 冲突、备份与自动快照、路径安全、只读、导出、与 MCP 同源等价）；`tests/unit/application/tool-catalog.test.ts`（8 用例：17 工具目录、risk/exposure、JSON Schema 快照、MCP 仅暴露 16 工具）。
- 单元：`tests/unit/agent/`（47 用例：SSE 解析与工具调用累积、审批策略、上下文预算、结构化 Diff、配置/会话/密钥存储、工具执行摘要与 stamp 提取）。
- 集成：`tests/integration/agent-mock-http.test.ts`（11 用例，本地回环 Provider mock：流式文本、tool_calls 增量拼接、鉴权/限流/网络/超时/非法响应/取消/连接测试）；`tests/integration/agent-runtime.test.ts`（10 用例，真实运行时 + 临时项目夹具：只读零写盘、审批前后写盘与备份、拒绝、stale、取消、步数上限、会话恢复、错误码映射与日志白名单）。
- 组件：`tests/component/agent/agent-panel.test.tsx`（13 用例：开关与空态、设置/密钥/连接测试、隐私阻止发送、流式累加、Diff 审批/stale/拒绝、批准前 flush、Markdown 转义、错误横幅）。
- E2E：`tests/e2e/agent.spec.ts`（5 条，本地回环 mock：只读问答、拒绝无写盘、运行中取消、批准落盘 + 备份 + document-changed 触发分镜 UI 重载、审批挂起期间外部改动判 stale 不覆盖）。
- 可观测性契约：`tests/unit/docs/observability.test.ts`（Agent 事件与错误码双向一致性）。

### Docs

- 新增 `docs/spec/agent.md`、`docs/architecture/decisions/ADR-0006-agent-runtime.md`；同步 `docs/ops/observability.md`、`docs/architecture/overview.md`、`docs/product/scope-and-acceptance.md`（验收 23）、`docs/development/implementation-parts.md`（§L）、`docs/development/agent-feature-design.md`（§16 实施结果与取舍）、`README.md`。

> 验收：`npm run verify`（typecheck + eslint + Vitest 137 文件 / 1209 用例）全绿；`npm run build` 成功（renderer / main+preload / MCP 三产物）；全量 Playwright E2E 60 条全部通过（含 Agent 5 条与既有分镜版本 22 条回归）。
> 本轮不修改 `.screenplay` / `.storyboard` 格式、既有排版黄金值与 MCP 公共契约；未新增 npm 依赖；未执行 `git commit` 与 `npm run pack:win`。

## [Unreleased] - Round 11：导出菜单收拢 + 分镜版本管理

### Added

- **分镜版本管理**：
  - 分镜页顶栏 / 独立模式工具栏新增「版本管理」按钮 `sb-versions-button`，打开对话框 `sb-versions-dialog`（紧凑列表 + 只读预览 + 内联二次确认）。
  - 保存当前版本：可选说明输入 `sb-version-label-input`（≤60 字，空白归一化为 `null`，缺省显示「手动版本」）+ `sb-version-create-button`；未加载 / 损坏态 / 空分镜（0 镜头）禁用；保存前先 `flush()`，成功后 toast「已保存版本」并刷新列表。
  - 版本列表：唯一自动快照 `autosave.storyboard`（标签「自动保存」）、历史安全备份 `storyboard-v-*`（标签「安全备份」）与手动版本 `sb-v-*.storyboard`（sidecar `sb-v-*.storyboard.meta.json`：`{schemaVersion:1,label,createdAtMs}`），按时间倒序展示标签 / 类型徽章 / 时间 / 大小（`sb-version-item*`、`sb-versions-list`、`sb-versions-empty`）。
  - 只读预览 `sb-version-preview`：展示标签、时间、统计（`N 镜 · M 场 · 总时长`）、分镜标题与按场次分组的镜头表格（镜号/镜名/景别/运镜/时长/画面内容/台词）；0 镜头版本显示「该版本为空分镜（0 个镜头）」；读取失败显示错误横幅；用序号丢弃过期响应。
  - 切换到此版本：`sb-version-restore-button` → 二次确认 `sb-version-restore-confirm-bar`（提示「切换后当前分镜将被此版本覆盖并写入磁盘，无法撤销（如需保留请先保存当前版本）。」）→ 确认后先 `flush()`（失败在对话框内报错且不切换）→ 主进程校验版本内容可解析后原子覆盖 `.storyboard` 并同步刷新 `autosave.storyboard` → 渲染层更新分镜/标题/文件戳/已保存基线，`autosave.reset()` 并重置撤销重做、单选/多选、筛选、拖拽、右键菜单、批量条与编辑态，重载图片资产，关闭对话框并 toast「已切换到该版本」。
  - 删除版本：`sb-version-delete-button` → 二次确认 `sb-version-delete-confirm-bar`（手动/自动文案区分，自动提示下次保存会重新生成）→ 删除后刷新列表并选中相邻版本；自动快照删除后下次真实保存重新生成，手动版本连带清理 `.meta.json`。
  - 存储布局 `.backup/<scriptId>/storyboards/`：`autosave.storyboard` 为唯一自动快照，每次真实保存（内容有变化）在写正文件前原子刷新（失败返回 `SAVE_BACKUP_FAILED` 且不动正文件；幂等 no-op 不刷新）；手动版本同毫秒重名追加 `-1`、`-2`…；meta 写失败回滚快照；历史安全备份 `storyboard-v-*` 与 `backupFileName` 语义保持兼容。
  - 路径安全：版本文件名白名单 `isStoryboardVersionFileName`（只接受 `autosave.storyboard` / `storyboard-v-*` / `sb-v-*`）+ `safeJoin`；读取/删除/恢复/创建均校验 `dir`、`scriptId`、标签与版本名，拒绝穿越与任意 `.storyboard` 名；损坏版本返回 `SYSTEM_INVALID_INPUT`（消息「版本内容已损坏，无法切换」）且不改当前文件。
- **分镜导出下拉菜单**：顶栏去掉并列的「导出 .storyboard / 导出 CSV / CSV 模板 / 导出 PDF / 导出 Excel」按钮，统一为单一「导出」下拉按钮 `sb-export-menu-button`（`src/renderer/features/storyboard/export-menu.tsx`，复用 `Menu` 原语）；菜单项保留原 testId：`sb-export-button`（分镜文件 .storyboard）、`sb-export-xlsx-button`（Excel .xlsx）、`sb-export-csv-button`（CSV）、`sb-export-pdf-button`（PDF）、`sb-template-button`（CSV 导入模板）；打开聚焦首项、方向键 / Home / End / Enter / Space 可操作、点击外部 / Esc 关闭并归还焦点、再次点击触发按钮仅关闭；导出取消不报错，原有导出行为 / toast 不回归。
- **新增 IPC 通道（5 个）**：`storyboard:versions`、`storyboard:read-version`、`storyboard:version-create`、`storyboard:version-delete`、`storyboard:version-restore`；全部 Zod `strictObject`（`versionFileName` 经版本名白名单 refine），preload 最小桥接 5 个方法；新增端口方法 `listVersions` / `readVersion` / `createVersion` / `deleteVersion` / `restoreVersion` 与对应用例 `listStoryboardVersions` / `readStoryboardVersion` / `createStoryboardVersion` / `deleteStoryboardVersion` / `restoreStoryboardVersion`；`StoryboardWorkbenchHandle` 追加 `openVersions`。
- **新增日志事件（9 个，无新增错误码）**：`storyboard.version_rejected`、`storyboard.version_created`、`storyboard.version_create_failed`、`storyboard.version_deleted`、`storyboard.version_delete_failed`、`storyboard.version_restored`、`storyboard.version_restore_failed`、`storyboard.versions_failed`、`storyboard.version_read_failed`；不记录标签、版本文件名、目录与正文。

### Tests

- 单元：`tests/unit/application/storyboard/versions.test.ts`；`tests/unit/shared/file-name.test.ts`（分镜版本文件名白名单）。
- 集成：`tests/integration/fs-storyboard-repository.test.ts`（自动快照刷新/删除重建、手动版本+sidecar、列表倒序、读取、切换覆盖与自动快照同步、损坏拒绝、穿越/非法名/非法标签、缺当前文件）；`tests/integration/ipc-contract.test.ts`（5 个版本通道合法路由与非法入参）。
- 组件：`tests/component/app/storyboard-versions.test.tsx`（导出菜单交互与取消；版本列表/预览/禁用态/保存/切换/flush 失败/删除/错误）；`tests/component/app/storyboard-workbench.test.tsx` 导出用例改为先开菜单再点项。
- E2E：`tests/e2e/storyboard.spec.ts` 既有导出用例改为经下拉菜单触发，替换备份断言改为匹配 `storyboard-v-*` 并校验 `autosave.storyboard`；新增导出菜单交互/键盘用例与版本管理全流程用例（共 22 条）。

### Docs

- `docs/spec/storyboard.md`（§7/§8/§9.4/§11.2/§12/§13 更新 + §15 Round 11 扩展）、`docs/ops/observability.md`（§2.3 事件表 + §10 Round 11 补充）、`docs/product/scope-and-acceptance.md`（范围与验收 21–22）、`docs/architecture/overview.md`（模块、端口、IPC、存储与测试）、`docs/development/implementation-parts.md`（§L Round 11）。

> 本轮不修改 `.screenplay` / `.storyboard` 正文件格式、CSV 列定义与既有安全备份兼容；未新增 npm 依赖；未执行 `git commit` 与 `npm run pack:win`。

## [Unreleased] - Round 10：分镜 P0 效率包 + P1 剧本联动 + 本地 MCP Server

### Added

- **分镜 P0 效率包**：
  - 撤销 / 重做：覆盖全部分镜编辑（新建/字段修改/删除/移动/拖拽/批量/拆镜/粘贴），历史深度 50，同一镜头同一文本字段 800ms 内连续修改合并为 1 条；首次加载/重载/损坏重建/导入后重置；`Ctrl/Cmd+Z`、`Ctrl/Cmd+Shift+Z`、`Ctrl/Cmd+Y` 与工具栏按钮 `sb-undo-button` / `sb-redo-button`；焦点在输入控件/可编辑区域时不劫持；冲突态允许本地编辑并继续提示冲突，不静默覆盖磁盘。
  - 表格内联编辑：镜号、镜名、景别、运镜、时长、画面内容、台词/声音、备注 8 字段；双击单元格进入（`sb-cell-<field>` / `sb-inline-<field>`），`Enter`/blur 提交、多行 `Ctrl/Cmd+Enter`、`Esc` 取消、景别/运镜 change 即提交；时长空→0、负数→0、>3600 截断、非数字不提交；右侧面板同步。
  - 搜索与筛选：`sb-search-input`（镜名/画面/台词/备注/镜号，大小写不敏感）+ 景别 `sb-filter-size` + 运镜 `sb-filter-move` + 图片 `sb-filter-image`；过滤态隐藏无匹配分组，显示 `sb-filter-summary`（`显示 X / Y 镜`）、空态 `sb-filter-empty` 与 `sb-filter-clear-button`；视图状态不写文件、不入撤销；左侧场次计数保持总数。
  - 时长统计：底栏 `sb-duration-summary`（`总时长 <human>`）、场次分组标题 `sb-scene-group-duration`（`N 镜 · <human>`）；核心 `formatDurationHuman` / `sumShotDuration` / `storyboardDurationStats`（`0 秒`、`45 秒`、`1 分 05 秒`、`1 小时 02 分 03 秒`）。
  - PDF 导出：`sb-export-pdf-button`（embedded 在分镜页顶栏、非 embedded 在工作台工具栏）；`buildStoryboardPrintHtml` 生成 A4 横向自包含打印 HTML（标题/统计/场次分组/镜头字段/可选缩略图，用户文本 HTML 转义），经既有 `export:pdf` 用例落盘；取消不报错。
- **分镜 P1 剧本-分镜联动**：
  - 右侧「剧本原文」折叠区 `sb-script-excerpt`（`sb-script-line`，最多 40 行省略、空态提示）与 `sb-script-jump-button`「定位到剧本」（`linked` 可用，`unlinked`/`missing` 禁用并说明）；跳转先 `flush`（失败留在分镜页并提示），通过后切回剧本页并滚动定位到对应场次。
  - 规则化剧本拆镜：`sb-breakdown-button` → `sb-breakdown-dialog`（场次下拉 `sb-breakdown-scene-select`、候选 `sb-breakdown-row`/`sb-breakdown-checkbox` 默认全选、行内可改镜名/景别/运镜/时长/画面/台词）；`breakdownScene` 按动作/对白规则生成候选（关键词推断景别与运镜、`N秒` 时长 1..60 默认 3、单场上限 50）；确认 `sb-breakdown-confirm-button` 按序插到所选场次末尾，一次撤销可回退，不改剧本。
  - `.xlsx` 导入 / 导出：核心 `serializeStoryboardXlsx` / `parseStoryboardXlsx`（`fflate` 实现最小 OOXML，工作表「分镜」，11 列表头与行序同 CSV，支持 sharedStrings/inlineStr/数值/公式缓存值，文件级诊断 `XLSX_PARSE_FAILED`）；导入沿用 pickImport（`.xlsx` 2 MB 上限、失败复用 `STORYBOARD_IMPORT_UNSUPPORTED`）→ 预览匹配 → 追加/替换；导出 `sb-export-xlsx-button` 走 `storyboard:export`（`format:'xlsx'`，渲染层 base64，主进程解码二进制原子写）。
  - 多选拖拽：拖拽集合携带 `JSON.stringify(ids)`，所有被拖行 `is-dragging`；drop 走核心 `moveShotsRelative`（整组跨场插入保持相对顺序、同步场次快照与冲突补号），一次撤销。
  - 剪贴板批量粘贴：`sb-paste-shots-button` 与 `Ctrl/Cmd+V`（输入控件内不拦截）；核心 `parseClipboardShots` 解析 TSV / CSV / 纯文本/部分表头列，上限 200 行，非法枚举/时长记诊断并规整；插入选中镜头之后（无选中则活动场次/未关联组末尾），一次撤销。
- **本地 stdio MCP Server（Round 10 · M5）**：新增 `src/mcp/**`（`main.ts`、`server.ts`、`protocol.ts`、`tools.ts`、`project.ts`、`errors.ts`、`ids.ts`）与构建脚本 `scripts/build-mcp.mjs`（esbuild → `dist/mcp/server.cjs`）；`npm run build` 串联 `build:mcp`，新增 `npm run mcp`，`scripts/pack-app.mjs` 断言收录 MCP 产物。支持 `--project <dir> [--read-only]` 与环境变量 `PAPER_STUDIO_PROJECT_DIR` / `PAPER_STUDIO_MCP_READ_ONLY=1`；16 个工具：`project_info`、`list_scripts`、`read_script`、`list_storyboards`、`read_storyboard`、`create_storyboard`、`set_storyboard_title`、`add_shot`、`add_shots`、`update_shot`、`delete_shots`、`move_shots`、`renumber_shots`、`breakdown_scene`、`import_storyboard`、`export_storyboard`；stamp 乐观锁冲突模型、原子写、替换导入前备份到 `.backup/<scriptId>/storyboards/`、导出固定写 `<project>/exports/`（默认不覆盖）、路径安全校验、stderr 诊断不污染 stdout；规范文档 `docs/spec/mcp-server.md`（含外部 Agent `mcpServers` 配置示例）。
- **新增 IPC 通道**：`clipboard:read-text`（主进程 Electron `clipboard.readText()`；E2E 经 `SCREENPLAY_E2E_CLIPBOARD_TEXT` 覆盖）；渲染层 `services.readClipboardText()`。
- **核心领域模块（`src/core/storyboard/`）**：`stats.ts`、`filter.ts`、`script-link.ts`、`breakdown.ts`、`xlsx.ts`、`clipboard.ts`、`print.ts`；`operations.ts` 追加 `moveShotsRelative`；`parseStoryboardImport` 接受 `'xlsx'`；`csv.ts` 抽出共享 `storyboardExportRows`。

### Changed

- `StoryboardExportFormat`（shared/ipc/bridge/application 端口/渲染服务）扩展为 `'storyboard' | 'csv' | 'xlsx'`；`StoryboardImportPayload.format` 同步；`storyboard:export` Zod 枚举增加 `'xlsx'`；主进程 `pickImport` 白名单增加 `.xlsx`（不接 `.xlsm`），`exportStoryboard` xlsx 写二进制；`sanitizeExportFileName` 支持 `.xlsx`。
- 分镜操作条常驻渲染撤销/重做、搜索、筛选、拆镜、粘贴等控件；embedded 模式与独立模式均可用且同一 testid 仅一处；`Button` 原语新增可选 `title`；导入对话框 `format` 支持 `xlsx`（标签「Excel」）。
- 分镜 P1 拆镜运镜关键词「移」映射为 `track`（`CAMERA_MOVES` 无 `dolly` 成员，设计稿说明见 `docs/spec/storyboard.md` §14.1）。
- `tsconfig.json` / `vitest.config.ts` 增加 `@mcp/*` 别名（测试与类型解析）；`package.json` 仅 scripts 字段变更。

### Tests

- 核心单测：`tests/unit/core/storyboard/{stats,filter,script-link,breakdown,xlsx,clipboard,print}.test.ts`，`operations.test.ts`（`moveShotsRelative`）、`import.test.ts`（xlsx）；渲染器 `tests/unit/renderer/use-storyboard-history.test.ts`；MCP `tests/unit/mcp/protocol.test.ts`。
- 组件：`tests/component/app/storyboard-workbench.test.tsx` 扩至 40 例（P0 28 + P1 12）。
- 集成：`fs-storyboard-repository.test.ts`（xlsx 识别/损坏拒绝/`.xlsm` 拒绝/xlsx 导出）、`ipc-contract.test.ts`（export xlsx、`clipboard:read-text` 路由与非法入参）、`mcp-server.test.ts`（30 例子进程 stdio 全链路）。
- E2E：`tests/e2e/storyboard.spec.ts` 扩至 20 条（新增 P0 5 条：撤销重做、内联编辑、搜索筛选、时长统计、PDF；P1 5 条：剧本联动跳转、拆镜、xlsx 往返、多选拖拽、剪贴板粘贴）。

### Docs

- 新增 `docs/spec/mcp-server.md`；同步 `docs/spec/storyboard.md`（§14 Round 10 扩展）、`docs/architecture/overview.md`（模块地图、IPC、主进程边界、MCP、测试分层）、`docs/product/scope-and-acceptance.md`（范围与验收项 18–20）、`docs/ops/observability.md`（§9 Round 10 补充）、`README.md`、`docs/development/implementation-parts.md`。

> 本轮不修改 `.screenplay` / `.storyboard` 文件格式、CSV 列定义、美式版式预设与分页/PDF 黄金值；未新增 npm 依赖（复用 zod、fflate、esbuild）；未执行 `git commit` 与 `npm run pack:win`。

## [Unreleased] - 分镜创作台与外部分镜导入

### Added

- **分镜创作台**：剧本编辑台顶栏「分镜」入口进入独立分镜页面（自带顶栏/侧栏/主区/底栏，与剧本编辑台互不嵌套、不共享壳层）；镜头由卡片墙改为按场次分组的语义化表格（吸顶表头、组标题行、空场占位、选中行浅底 + 朱砂竖线、拖拽插入线）；镜头字段覆盖镜名、镜号、场次归属、景别、运镜、时长、画面内容、台词/声音、备注与可选图片；支持新建、复制、删除、上移/下移、同组拖拽排序、跨场移动、多选批量删除/批量移动、镜号重排与分镜标题编辑；自动保存（防抖 + 单飞 + 冲突粘滞），切换剧本前 flush，损坏文件保护。
- **原生 `.storyboard` 格式**：UTF-8 JSON、确定性序列化（固定字段顺序、2 空格缩进、LF、末尾换行）；严格解析诊断覆盖非法 JSON、不支持版本、字段非法、未知字段、重复镜头 id、超镜头数；`src/core/storyboard/` 纯函数覆盖场次联动与视图派生、镜头操作、CSV 与导入匹配，无 IO/DOM/时间/随机数。
- **外部分镜导入**：支持原生 `.storyboard` 与 CSV 模板导入；场次按 `sceneRef` → 标题 → 场次序号自动匹配，预览可逐组改派；追加（append）与替换（replace）两种模式，替换前自动备份旧分镜到 `.backup/<scriptId>/storyboards/`；可选图片随镜头一并复制到资产目录，缺失时按告警跳过（镜头保留、无图）；导出 `.storyboard`、CSV 与 CSV 模板，文件名净化、取消不是错误。
- **端口 / IPC / 错误码 / 事件**：新增 `StoryboardRepository` 端口与 6 个 `storyboard:*` IPC 通道（`storyboard:read`、`storyboard:save`、`storyboard:read-asset`、`storyboard:pick-import`、`storyboard:pick-image`、`storyboard:export`）；新增错误码 `STORYBOARD_IMPORT_UNSUPPORTED`、`STORYBOARD_IMPORT_TOO_LARGE`、`STORYBOARD_EXPORT_FAILED`；新增分镜链路日志事件（加载/保存/图片资产/导入/导出）：`storyboard.opened`、`storyboard.load_failed`、`storyboard.parse_failed`、`storyboard.saved`、`storyboard.save_failed`、`storyboard.image_pick_failed`、`storyboard.asset_read_failed`、`storyboard.import_pick_failed`、`storyboard.imported`、`storyboard.import_failed`、`storyboard.export_cancelled`、`storyboard.exported`、`storyboard.export_failed`。
- **图片资产规则**：可选镜头图片由主进程复制到 `storyboards/assets/<scriptId>/`，文件名限定 `^[A-Za-z0-9_-]{1,80}\.(png|jpg|jpeg|webp)$`；单张 5 MB、最多 40 张、累计 30 MB 上限；移除图片引用不删除磁盘资产文件，孤儿资产保留。

### Fixed

- 分镜表相邻镜头之间新增朱砂横线；横线悬停显示「+」，右键横线弹出「新增分镜」、右键镜头行可「在此镜前 / 后新增分镜」，插入后自动选中新镜头。
- 分镜单选移动：只勾选 1 个镜头也显示批量操作条，可直接「移动到该场」；拖拽单个镜头到其他场的目标镜头前/后可跨场插入并更新场次归属与冲突镜号；拖拽放置位置在 drop 时按实际行位置计算，避免状态竞态。
- 分镜表头紧贴稿纸上沿（移除稿纸顶部内边距，保留横向内边距与圆角）。

### Docs

- 新增规范 `docs/spec/storyboard.md`；同步 `docs/architecture/overview.md`（模块地图、端口表、IPC 表、主进程特权边界、测试分层）、`docs/product/scope-and-acceptance.md`、`docs/ops/observability.md`、`README.md` 与 `docs/development/implementation-parts.md`。

> 本轮代码由并行实现落地；测试计数与最终全量验收由主控在集成阶段核对；未新增 npm 依赖，未改 `.screenplay` 语法语义、美式版式预设与分页/PDF 黄金值。

## [Unreleased] - 修复多选批量上移/下移后选区丢失

### Fixed

- 跨块拖选派生的多选执行上移 / 下移 / 批量转换后写回显式元素 id 集合，避免选区被折叠为单个块导致工具条消失、后续上移 / 下移只剩一个元素。
- 批量操作触发场景标题自动补号等 `appendTransaction` 时保留仍有效的显式多选集合，确保整组元素保持选中；上移 / 下移后焦点落回首个选中块。

## [Unreleased] - 品牌更名：应用名称改为「纸游的工作站」

### Changed

- 桌面应用展示名称统一为「纸游的工作站」：窗口标题、应用菜单、欢迎页品牌（头像字改为「纸」）、编辑页面包屑根节点、`index.html` 标题同步更新；`APP_NAME` 常量改为新名称。
- Windows 便携版产物更名为 `release/纸游的工作站-win32-x64/纸游的工作站.exe`、压缩包 `纸游的工作站-0.1.0-win32-x64.zip`，启动说明与桌面快捷方式同步更名为「纸游的工作站」。
- 内部 `APP_ID`、`package.json` 包名与用户数据目录保持 `screenplay-studio`（`%APPDATA%/screenplay-studio`），主进程显式固定用户数据路径并设置展示用 app 名，已有项目注册表、设置与日志不丢失。

## [Unreleased] - Round 9（Phase 0 + Phase 1）：编辑器行间距微调 + P0 编辑器写作效率（查找替换 / 场景导航与整场操作 / 多选批量 / 粘贴智能识别 / 写作统计·专注模式·字号缩放）

### Added

- **设计文档**：新增 `docs/development/round9-p0p1-design.md`，覆盖 ①编辑器体验 ②导出互通（FDX/Fountain/DOCX、导出选项、按版本导出）③版本与数据（版本差异、旧版本另存、切换前另存手动版本、项目级备份/恢复、回收站恢复/清理、会话恢复、窗口标题保存状态）④快捷键自定义与发布（快捷键自定义/冲突提示、安装版发布流程、CI verify+E2E、import-draft E2E 抗抖动、百页长剧本性能基准）四大块，逐项冻结用户流程与测试 ID、数据/存储/`.screenplay` 兼容、IPC 契约（本轮无新增 IPC）、分层、边界错误、撤销语义、日志脱敏、测试计划与文件所有权矩阵；导出互通与 P1 项仅冻结设计，后续阶段实施。
- **查找替换（P0）**：`Ctrl+F`/视图菜单/编辑器命令 `view.find` 打开编辑区浮层（`find-replace-bar`）；输入即时高亮匹配（ProseMirror `Decoration`，`.sp-find-match` / `.sp-find-match-current`，不进入模型与复制文本）、计数 `当前 / 总数`、0 匹配提示、区分大小写开关；`Enter`/`Shift+Enter` 或按钮上下循环跳转并选中匹配、滚动居中；「替换」「全部替换」保留元素类型/id/文本结构与不变量，整次替换一步撤销；`Esc` 关闭并恢复编辑器焦点；只读仅可查找；无真实变化不标脏、不触发自动保存。核心纯函数：`src/core/editor-text/find-replace.ts`（`findTextMatches` / `replaceAllInText` / `countTextMatches`，字面子串、不跨块）；适配层：`src/renderer/features/script-editor/search/{matches.ts,find-plugin.ts}`、`components/FindReplaceBar.tsx`。
- **场景导航 / 大纲与整场操作（P0）**：顶栏「场景导航」按钮（`scene-nav-toggle-button`）、「更多」菜单项（`scene-nav-menu-item`）、视图菜单 `view.toggleSceneNavigator` 开关右侧停靠面板（窄窗口为浮层）；按文档顺序列出场景（场号、标题、字数，复用 `src/core/editor-text/scene-ranges.ts` 的 `computeSceneRanges`），支持空态文案、当前光标所在场高亮跟随、点击定位到场景标题并聚焦编辑器；每场支持上移 / 下移 / 复制 / 删除与 HTML5 拖拽排序（`application/x-screenplay-scene-index`，`before|after` 落点与 `is-dragging` / `is-drop-target` 反馈）。整场操作保持手写场号、复制生成全新唯一 id 且副本标题场号置空后交由自动补号，前言块不参与场序，每个动作单事务一步撤销。新增 `operations/block-ops.ts`（`collectDocElementIds` / `createUniqueElementIdFactory` / `blockStartPos` / `reorderTopLevelBlocks` / `cloneBlockWithFreshIds` / `buildTextSelectionInBlock`）与 `scene-nav/scene-ops.ts`；`ScriptEditorHandle` 新增 `moveScene` / `duplicateScene` / `deleteScene` / `moveSceneTo` / `scrollToElement`。
- **多选与批量操作（P0）**：`Shift+点击` 顶层块或跨 ≥2 顶层块文本选区派生多选（`sp-block-multi-selected` 高亮），显示批量工具条 `batch-toolbar`（「已选 N 个元素块」、上移 / 下移 / 删除 / 六类批量转换 / 取消选择）；`Esc` 清除多选；首/尾上移下移禁用；删除可到空文档；转换保留 id 与文本、离场清场号、转场标题置空后自动补号；每项单事务一步撤销；只读不显示工具条。核心：`src/renderer/features/script-editor/multiselect/{selection.ts,plugin.ts,batch-ops.ts}`、`multiselect/components/BatchToolbar.tsx`。
- **粘贴智能识别（P0）**：编辑器多行纯文本粘贴读取 `text/plain`（净化 Word/网页富文本），经 `src/core/import/paste-recognition.ts`（`recognizePastedText`，复用粗稿解析器 `parseRoughDraft`）识别为六类元素并插入当前块之后 / 替换空块或选中块；无结构多段文本按动作拆分；单行与空粘贴走默认内联粘贴；新元素全部使用唯一 id、`sceneHeading` 场号置空由自动补号填充；单事务一步撤销；成功后 toast「已识别粘贴 N 个元素」；不弹预览、不联网。适配层：`paste/{smart-paste.ts,paste-plugin.ts}`；`ScriptEditorProps` 新增 `onNotify`。
- **写作统计 / 每日目标 / 专注模式 / 字号缩放（P0）**：状态栏「写作统计」按钮（`writing-stats-button`）/ 视图菜单 `view.writingStats` /「更多」菜单项打开轻量面板（`writing-stats-panel`）：当前剧本总字数、场数、页数（`paginate` 同口径）、元素数、今日字数与每日目标进度条、目标输入与校验（50–5000 整数）、各场字数列表与空态；每日目标与今日字数基线按 `localStorage` 持久化（`src/core/stats/daily-writing.ts`：`localDateKey` / `normalizeDailyWriting` / `recordDailyWords` / `normalizeDailyGoal`；今日字数 = `max(0, 当前总字数 − 当日基线)`，打开旧文件不计入、撤销回退不低于 0、跨日重置）。专注模式（`view.toggleFocusMode`，`Ctrl+Shift+F`，「更多」菜单 `focus-mode-button`）：`data-focus-mode="true"` 隐藏侧栏、面包屑、非必要顶栏按钮、底部状态栏、分页预览与场景导航面板（保留其状态），仅保留「退出专注模式」、当前标题与保存状态，`Esc`/按钮/快捷键退出并恢复原布局。字号缩放（`view.zoomIn` / `view.zoomOut` / `view.zoomReset` 与状态栏 `editor-zoom-button` 循环）：档位 90 / 100 / 110 / 120%，`typography.ts` 的 `editorFontStyle(fontScale)` 只缩放编辑区字号与行高，不改变 `US_FEATURE_PRESET`、分页预览与 PDF；持久化于 `localStorage`。
- **命令目录**：`src/shared/command-catalog.ts` 新增 `view.find`（`editor`，`Ctrl+F`）、`view.toggleSceneNavigator`、`view.toggleFocusMode`（`Ctrl+Shift+F`）、`view.zoomIn`（`Ctrl+Alt+=`）、`view.zoomOut`（`Ctrl+Alt+-`）、`view.zoomReset`（`Ctrl+Alt+0`）、`view.writingStats`（均 `app`）；`src/main/menu/app-menu.ts`「视图」子菜单加入以上命令项；`docs/spec/editor-and-shortcuts.md` §2 快捷键表与新增 §5 Round 9 编辑器写作效率规范同步。

### Changed

- **编辑器行间距（Round 9）**：根因是 `EditorSurface` 用 `US_FEATURE_PRESET.font.lineHeightIn`（`1/6 in ≈ 16px`）直接注入行内 `--sp-line-height`，12pt 中文字形实际高度约 18.4px > 16px，多行上下重叠（真机实测行间距 −2.4px）。现新增 `src/renderer/features/script-editor/typography.ts`（`EDITOR_LINE_HEIGHT_RATIO = 1.5`、`editorFontStyle(fontScale)`），编辑区行高按「预设行高 × 1.5」取 **24px**（`editor.css :root --sp-line-height` 兜底同步 24px），常规间隙随之为 30px，角色名/表演提示/对白紧凑间隙由 8px 微调为 **10px**；真机实测中文多行动作/对白最小行间距 +5.6px，不重叠且不过度松散。**未改** `US_FEATURE_PRESET`、分页测量、分页预览与 PDF 黄金值。

### Tests

- 新增单测/组件/E2E：`tests/unit/editor/typography.test.ts`、`tests/unit/core/editor-text/{find-replace.test.ts,scene-ranges.test.ts}`、`tests/unit/editor/{find-replace.test.ts,scene-ops.test.ts,multiselect.test.ts,smart-paste.test.ts}`、`tests/unit/core/import/paste-recognition.test.ts`、`tests/unit/core/stats/daily-writing.test.ts`、`tests/component/script-editor/{find-replace.test.tsx,scene-navigator.test.tsx,batch-toolbar.test.tsx,smart-paste.test.tsx}`、`tests/component/app/{workspace-scene-nav.test.tsx,writing-stats.test.tsx,workspace-focus-zoom.test.tsx}`、E2E `tests/e2e/{find-replace.spec.ts,scene-navigator.spec.ts,multiselect.spec.ts,smart-paste.spec.ts,writing-stats.spec.ts}`（共新增 10 条 E2E）；更新 `tests/component/script-editor/editor-surface.test.tsx`（行内 `--sp-line-height`=24px 断言）与 `tests/e2e/editor-convert.spec.ts`（间隙高度断言 30px / 10px）。
- `npm run verify`：101 文件 / 791 用例全部通过；`npm run test:e2e`：32 passed（原 22 条全过 + 新增 10 条）。

### Docs

- 新增 `docs/development/round9-p0p1-design.md`；同步 `docs/spec/editor-and-shortcuts.md`（快捷键表、§1.8 行高、§3.1 间隙高度、新增 §5）、`docs/development/implementation-parts.md`（Part I）、`README.md`、本文件。

## [Unreleased] - Round 8：修复含空格标题被叠加引号与重命名后标题回退

### Fixed

- **含空格/特殊字符标题每次保存被叠加引号与反斜杠**：`%title` / `%author` 序列化按属性值引号规则写为 `%title "第1集 前情轮回·天台篇"`，但解析端此前直接取整行不还原引号，导致首次解析标题带外层引号、再次保存继续转义，逐次叠加成 `"\"\\\"第1集 前情轮回·天台篇\\\"\""`。现在 `src/core/screenplay-format/escape.ts` 新增 `unquoteAttributeValue`（完整合法双引号值按逆规则还原 `\"`→`"`、`\\`→`\`，其他反斜杠序列字面保留；未闭合/不完整引号值原样返回）与 `unquoteHeaderValue`（对纯引号包裹值递归解码至稳定，上限 16 层，兼容历史重复转义损坏）；`parser.ts` 的 `%title` / `%author` 使用解码后的值（`%title ""` 为空串，`%author ""` 视为未提供），`%id` 与错误诊断规则不变。序列化保持 `quoteAttributeValue`，往返稳定；黄金样例 `%title 夜班` / `%author 林默` 保持原样。
- **重命名剧本后继续编辑导致标题回退旧标题**：`workspace-page.tsx` 的 `handleRenameScript` 成功分支此前只更新 active 的 `fileName/title/stamp`，未同步 `initialScreenplay`、`latestScreenplayRef` 与 `screenplay`，且 `EditorSurface` 仅在 `documentKey` 变化时才写入 `baseRef.meta`，后续自动保存仍用旧 `meta.title` 序列化并把旧标题写回新文件。现在重命名成功时用 `renameScript` 返回的 `screenplay`（含新 `meta.title`，保留 author）同步 `initialScreenplay`、`latestScreenplayRef.current`、`screenplay` 状态与 active；`EditorSurface` 新增文档级元数据同步 effect（`documentKey` 不变时只更新 `id/meta/schemaVersion`，不重建视图、不清撤销历史）；重命名后编辑按新标题、新文件名保存，侧边栏/面包屑/顶栏状态不再回退旧标题。

### Tests

- 新增/更新：`tests/unit/core/screenplay-format/parser.test.ts`（含空格标题往返稳定、引号/反斜杠/等号/花括号/逗号往返可逆、历史多重转义恢复干净标题、裸写/不完整引号/空引号边界）、`serializer.test.ts`（title/author 引号规则）；`tests/unit/application/project/rename-script.test.ts`（含空格新标题）；`tests/component/script-editor/editor-surface.test.tsx`（meta 更新不重建视图、保留元素/撤销历史）；`tests/component/app/workspace-navigation.test.tsx`（重命名后 props.screenplay 与自动保存 meta 为新标题、UI 标题不回退）；`tests/integration/fs-project-repository.test.ts`（含空格标题写盘/读取/摘要闭环）；新增 E2E `tests/e2e/rename-title.spec.ts`（新建、重命名后编辑、历史损坏种子文件归一三个场景）。

### Docs

- 同步 `docs/spec/screenplay-format.md`（§2 头部指令引号与转义、历史兼容与往返稳定；§3.2、§5）、`docs/development/implementation-parts.md`、`docs/product/scope-and-acceptance.md`、`README.md`。

## [Unreleased] - Round 7：自动保存优化

### Added

- **唯一自动快照**：新增共享常量 `AUTO_VERSION_FILE_NAME = 'autosave.screenplay'`（`src/shared/constants.ts`）；移除不再使用的 `BACKUP_RETENTION_COUNT` / `BACKUP_RETENTION_DAYS`。`src/main/persistence/backup-rotator.ts` 重写为 `writeAutoVersion`（确保 `.backup/<scriptId>/` 存在，原子写入**当前修改后的最新文本**，覆盖旧单份快照）与 `pruneAutoVersions`（只删除非手动旧自动 `.screenplay` 文件、只保留唯一一份；手动 `v-*.screenplay` 与 `.meta.json` sidecar 永不触碰；删除失败 best-effort）。
- **自动版本可删除**：`script:version-delete` IPC Zod refine、`deleteScriptVersion` 用例与仓库 `deleteVersion` 放开至 `isSafeBackupFileName`——允许删除唯一自动快照 `autosave.screenplay`（含兼容读取的历史自动备份名）与手动版本；仍拒绝穿越、sidecar `.meta.json` 等非法名（`SYSTEM_INVALID_INPUT`）；删除手动版本连带 sidecar，删除自动版本只删快照，目标不存在仍 `FS_NOT_FOUND`。

### Changed

- **仅真实修改才触发自动保存**：打开旧文件补齐内存 id（`idAssigned: true`）不再标脏、不写盘，状态保持 `saved`（下次真实编辑随保存写回）；打开/查看/切换预览/打开关闭对话框/删除版本均不触发自动保存；「切换到此版本」时比较恢复文本与当前文档文本：相同 → 不标脏、不自动保存，toast「已切换到该版本」；不同 → `reset()` + `markDirty` 自动保存，toast 保持「已切换到该版本，将自动保存」。
- **保存流程与幂等兜底**：`saveScript` 冲突校验并读取旧字节后，若与 `Buffer.from(text, 'utf8')` 完全相同则不写主文件、不更新自动快照、不改 stamp / mtime，返回 `stamp` = 当前文件戳、`backupFileName: null`（不记 `SAVE_BACKUP_FAILED`）；正常保存先原子写唯一自动快照（内容 = 新文本，失败 → `SAVE_BACKUP_FAILED` 且不覆盖原文件），再原子写主文件，随后清理历史多份自动快照，返回 `backupFileName: 'autosave.screenplay'`。
- **`listBackups` 迁移清理**：读取前清理旧数据——已有 `autosave.screenplay` 则以它为准删除其余自动文件；只有历史时间戳自动备份时按 mtime 保留最新一份、删除其余；手动版本与 sidecar 全保留；清理失败不使列表失败。版本管理列表最多出现 1 条 `kind: 'auto'`。
- **版本管理 UI**：自动版本也显示「删除此版本」；删除确认条文案区分：手动「删除后不可恢复。」、自动「删除后不可恢复，下次编辑保存时会重新生成自动保存。」；切换确认提示改为「切换后当前内容将被此版本覆盖，无法撤销（如需保留请先保存当前版本）。」；空态文案改为「还没有历史版本。编辑并保存后会生成一份自动保存，也可以保存当前版本。」；删除自动版本本身不触发自动保存（下次真实编辑保存时重建）。
- `SAVE_BACKUP_FAILED` 用户提示更新为「写入自动保存副本失败 / 自动保存副本写入失败，本次没有覆盖原文件。请检查 .backup 目录权限后重试。」（错误码、日志事件不变，无新错误码）。

### Docs

- 同步 `docs/spec/version-management.md`、`docs/architecture/overview.md`、`docs/product/scope-and-acceptance.md`、`docs/spec/us-feature-layout.md`、`docs/ui/ui-design-system.md`、`docs/spec/screenplay-format.md`、`docs/architecture/decisions/ADR-0003-*.md`、`docs/剧本管理工具架构设计.md`、`AGENT.md`、`README.md` 与 `docs/development/implementation-parts.md`；全部「20 份 / 7 天轮转」「覆盖前备份」「仅手动可删」表述改为唯一自动快照新契约。

## [Unreleased] - Round 5：版本管理与长剧本稿纸自动增高修复

### Added

- **版本管理后端竖切**：`.backup/<scriptId>/` 下除自动版本 `<timestamp>.screenplay` 外，新增手动里程碑版本 `v-<timestamp>.screenplay` 与 `.meta.json` sidecar（`{ schemaVersion: 1, label, createdAtMs }`，2 空格缩进）；共享常量 `MANUAL_VERSION_PREFIX`、`MANUAL_VERSION_META_SUFFIX`、`MAX_VERSION_LABEL_LENGTH`（60）。
- **IPC 与端口**：新增 `script:version-create`（请求 `{ dir, scriptId, fileName, label, traceId }`，响应 `BackupInfo`）与 `script:version-delete`（请求 `{ dir, scriptId, versionFileName, traceId }`，响应 `null`）；Zod strictObject 校验，`versionFileName` 经手动版本文件名规则 refine；仓库端口新增 `createVersion` / `deleteVersion`，`listBackups` 返回自动/手动混合时间线。
- **应用用例**：`createScriptVersion` / `deleteScriptVersion`，标签归一化（省略 / null / 空白 → null，超长拒绝 `SYSTEM_INVALID_INPUT`）；不新增错误码，快照/meta 写错误复用 `FS_*`，快照缺失 `FS_NOT_FOUND`。
- **轮转隔离**：`rotateBackups` 只回收自动版本（跳过非 `.screenplay` 与 `v-` 前缀），手动版本及其 sidecar 永不被 20 份 / 7 天策略删除。
- **版本管理对话框（P2 并行实施）**：`VersionsDialog` 宽弹窗，左栏版本列表（手动/自动徽标、时间、大小、选中高亮、空态）+ 右栏只读预览（场景标题粗体、字数与场数统计、加载/错误/空态）；保存当前版本、预览、内联确认恢复、内联确认删除手动版本；顶栏「版本管理」按钮与「更多」菜单「版本管理…」入口。
- **新日志事件**：`script.version_created`（info）、`script.version_rejected`（warn，`SYSTEM_INVALID_INPUT`）、`script.version_create_failed`（warn）、`script.version_deleted`（info）、`script.version_delete_failed`（warn）；字段仅 `traceId` / `scriptId` / `errorCode`，不含标签文本、文件名、目录与正文。

### Fixed

- **长剧本稿纸溢出**：`.sp-editor-host` 增加 `flex: 0 0 auto;` 与 `height: auto;`，保留 `min-height: 11in` 与四周 1in 留白；稿纸高度随内容自动增高（`max(11in, 内容高度 + 上下 1in)`），纵向滚动由 `.ws-editor-area` 承担，60 场长剧本文字不再溢出稿纸外；短剧本仍至少一页 11in。不改宽度、缩进、行高、当前块竖线与高亮、打印与分页测量。
- **版本管理无法切换版本（验收后修复 R6.1）**：预览区改为固定头部 + 固定操作栏（「切换到此版本」/「删除此版本」/内联确认栏）+ 仅内容块区内部滚动的结构（`.versions-preview-body` flex 列容器、`.versions-preview-blocks` 真正 `flex: 1; min-height: 0; overflow-y: auto`、预览面板不滚动），列表栏与预览区共用固定可用高度 `clamp(320px, 50vh, 440px)`；长剧本预览时切换按钮不再被推到内容末尾，始终在预览面板可视区内可见；切换选中版本时预览内容区滚动位置归零、不沿用上一版本确认栏。

### Changed

- `Dialog` 新增 `wide` 宽度档位（`--ui-size-dialog-wide-width: 760px`，`.dialog[data-size="wide"]`），用于双栏列表/预览类弹窗。
- 旧「历史备份」入口与备份对话框升级为「版本管理」；应用状态内对话框类型由 `backups` 更名为 `versions`。
- 版本管理操作文案明确为「切换」：主按钮「切换到此版本」、二次确认提示「切换后当前内容将被此版本覆盖（覆盖前会自动备份）。」、确认按钮「确认切换」、成功 toast「已切换到该版本，将自动保存」；左侧版本项改为原生 `<button type="button">` 整行可点、可 Tab 聚焦、Enter / 空格激活（保留 `data-testid="version-item"`、`data-version-file`、`data-version-kind`、`data-selected`、`aria-current`）。

### Docs

- 新增规范 `docs/spec/version-management.md`；同步版式规范、UI 设计规范、架构总览、可观测性、产品验收清单、格式规范、README 与实施记录。验收结果见 `docs/development/implementation-parts.md`。

> 本轮组件/E2E 测试计数与最终全量验收由主控在集成阶段统一核对；未新增错误码与 npm 依赖。

## [Unreleased] - Round 4：编辑页观感、场号自动排列与粗稿导入

### Added

- **当前元素选择框**：光标所在顶层块浅色高亮 + 块外左侧 2px 朱砂竖线（`sp-block-current`）；编辑区根节点不再套全局焦点环，焦点态由当前块高亮与竖线承担；竖线跟随光标、右键菜单、IME 输入、撤销/重做与只读状态，同时只标记一个块，不引起布局跳动。
- **场景标题粗体**：场景标题在编辑区、分页预览与打印/PDF 渲染层均为粗体（`font-weight: 700`）；纯渲染层样式，不改排版测量、分页规则与黄金样例数值。
- **场号自动排列（N3）**：空号按场景标题出现顺序补齐 1..N 并保留手写编号；标题块写 `data-scene-number`，编辑区左侧悬挂显示 `1.` 且不进入正文与复制；新增命令 `element.renumberScenes`（「重排场号」）按出现顺序覆盖为 1..N、整次重排一步可撤销；入口为编辑页「更多」菜单（`renumber-scenes-button`）与应用菜单「元素」子菜单；该命令为 `editor` 作用域、无默认快捷键、`toolbarVisible: false`、`menuVisible: true`。
- **粗稿解析器（core 纯函数）**：`src/core/import/**` 提供 `parseRoughDraft` 与 `DraftSourceFormat` / `DraftElement` / `DraftParseIssue` / `DraftParseStats` / `DraftParseResult` 类型；支持 txt / md / docx 提取出的纯文本，启发式识别六类元素并输出置信度、issues 与统计；纯函数、离线、无 IO、无时间与随机数、无新依赖；预留可选 `DraftEnhancer` 扩展点（默认离线链路不调用）。
- **粗稿选择与导入链路**：`DraftFilePayload` 共享类型；IPC 通道 `draft:pick`（请求 `{ traceId }`，响应 `DraftFilePayload | null`，用户取消返回 `null`，不回传绝对路径；E2E 经环境变量 `SCREENPLAY_E2E_PICK_DRAFT` 注入路径绕过原生对话框）；`DraftPicker` 端口、渲染进程 `IpcDraftPicker` 与主进程 `MainDraftPicker`（`src/main/import/`）；用例 `pickDraft` 与 `importDraft`：标题/元素/类型/长度校验、场景标题按出现顺序自动编号 1..N、重名自动追加 -2 / -3 不覆盖、并发 `FS_ALREADY_EXISTS` 重新列表并重算文件名重试一次、不变量校验后序列化落盘。
- **粗稿导入预览对话框**：入口为编辑页侧栏「导入剧本…」按钮（`import-draft-button`）与顶栏「更多」菜单项（`import-draft-menu-item`）；预览展示来源文件名/格式/统计、剧本标题输入、目标文件名预览与可滚动元素列表（序号、六类类型下拉可改、文本、置信度高/中/低、低置信高亮、删除按钮）与 issues 提示；流程：选择文件 → 取消无动作 → 解析无元素时 toast 报错 → 确认导入前先 flush 当前文档并做冲突/错误保护 → 落盘成功后刷新列表并自动打开新剧本、提示「已导入剧本」；失败保留对话框可重试、不切走当前文档；取消不产生文件。
- 新错误码：`IMPORT_FILE_TOO_LARGE`、`IMPORT_UNSUPPORTED_FORMAT`、`IMPORT_EMPTY_FILE`、`IMPORT_INVALID_DOCX`、`IMPORT_READ_FAILED`（含触发场景与面向用户文案映射）。
- 新日志事件：`draft.pick_failed`（warn，仅 `traceId` / `errorCode`）、`script.import_rejected`（warn，`SYSTEM_INVALID_INPUT`）、`script.import_failed`（级别按仓库错误映射，`scriptId` / `errorCode`）、`script.imported`（info，`scriptId` / `durationMs`）；日志不记录粗稿正文、标题、文件名、目录与绝对路径。

### Changed

- **当前块指示调整（验收后 UI 调整 R5.1）**：竖线由块内 inset `box-shadow` 改为块左缘外侧 8px 的 `::after` 绝对定位 2px 朱砂竖线（`left: -8px; top: 0; bottom: 0; width: 2px; pointer-events: none`），并叠加一层新 token `--ui-color-current-block-bg`（`rgba(168, 68, 46, 0.06)`）浅色高亮；不改变文字位置、行高、盒宽与布局，不遮挡首字与场景标题悬挂场号。
- `uniqueScriptFileName` 文件名重名规则下沉到 `src/shared/file-name.ts`（renderer `file-name-utils.ts` 保留 re-export），主进程校验与 application 用例共用同一规则。
- 粗稿文件层：扩展名白名单 `.txt` / `.md` / `.markdown` / `.docx`；文本上限 2 MB、DOCX 上限 10 MB；编码 BOM 优先 → UTF-8 fatal → GB18030 回退（UTF-16LE / UTF-16BE BOM 识别）；含 NUL / 二进制特征拦截；DOCX 经 `fflate` 解压读取 `word/document.xml`，`<w:br/>` 换行、`<w:tab/>` 转制表符，忽略表格/批注/修订/图片。

### Tests

- core 粗稿解析器单元测试 `tests/unit/core/import/`（39 用例）；粗稿选择/导入用例测试 `tests/unit/application/project/`（`pick-draft`、`import-draft`）；组件测试 `tests/component/app/import-draft-dialog.test.tsx`、`workspace-import-draft.test.tsx`；E2E `tests/e2e/import-draft.spec.ts`；文档一致性测试 `tests/unit/docs/`。
- 最终全量验证（typecheck / lint / Vitest / E2E）与打包由主控在集成验收阶段执行；本轮未执行 `pack:win`，E2E 用例未在本轮跑通。

### Docs

- 新增规范 `docs/spec/draft-import.md`；同步架构总览、可观测性、产品验收清单、README 与实施记录。

> 本轮未改动 `tests/剧本/测试1`，未引入新的 npm 依赖；预览对话框的组件/E2E 测试计数以最终集成验收记录为准。

## [Unreleased] - Round 3：编辑页体验优化

### Added

- 右键元素转换菜单：右键任意元素块（非只读）拦截默认菜单并弹出「转换元素」菜单；六项固定顺序（场景标题、动作、角色名、表演提示、对白、转场）与中文标签，当前类型带选中标识。转换保留 `id` 与文本、清空 `number`，独立一步可撤销，触发自动保存，落盘重开类型保持；菜单支持 `Esc`、方向键 + `Enter`/`Space` 键盘操作，与间隙插入菜单互斥。
- 行间真实留白与居中插入线：间隙挂件在流内占据真实留白（常规约 1.25 倍行高 ≈20px，下一块为表演提示/对白时压缩为 8px），朱砂横线与 `+` 手柄垂直居中于间隙；空态引导新增「右键元素 更改元素类型」提示。
- E2E 规格 `tests/e2e/editor-convert.spec.ts`：编辑页无工具栏断言、间隙布局实测（块数 +1、上下沿贴合、常规/紧凑高度、手柄居中）、右键块转换落盘与重开保持、Esc / 键盘方向键 + Enter / 两菜单互斥。

### Changed

- 编辑页不再显示顶部转换工具栏；类型转换改由右键元素菜单、快捷键（`Ctrl+Alt+1–6`、`Tab` 循环）与应用菜单/帮助入口完成；命令目录中的 `toolbarVisible` 仅作为元数据保留，不在界面生成按钮。
- 旧行为「文字内部右键不拦截浏览器默认菜单」废止：右键元素块改为打开转换菜单；右键间隙仍只打开插入菜单。

### Removed

- 删除 `EditorToolbar` / `EditorToolbarProps` 导出与 `Toolbar.tsx`；移除 `.sp-toolbar*` / `.editor-toolbar*` 样式与对应工具栏组件测试。

### Tests

- 组件/单元覆盖转换菜单当前态、键盘操作、两菜单互斥、只读不拦截；E2E 覆盖间隙布局实测与右键转换全链路。

### Docs

- 同步交互与快捷键规范、架构总览、产品验收清单、README 与 Round 3 实施记录。

> 本轮未改动 `tests/剧本/测试1`，未引入新的 npm 依赖。

## [Unreleased] - Round 2（项目数据管理竖切）

### Added

- 项目目录注册表：`ProjectCatalog` 端口与主进程 `FsProjectCatalog`；`<userData>/projects.json` 原子写、串行落盘、路径规范化去重、缺失/损坏回退空表；支持列出、注册、重命名、移入 `.trash/`、在系统文件管理器中显示项目。
- IPC 通道 `project:list / project:register / project:rename / project:trash / project:reveal`，preload 桥接与渲染进程 `IpcProjectCatalog` 同步落地。
- 剧本字数统计：`countTextChars` / `countScreenplayWords`，`ScriptSummary.wordCount` 在扫描与仓库摘要中填充。
- 用例：`listProjects` / `renameProject` / `trashProject` / `revealProject`；创建 / 打开项目成功后 best-effort 刷新注册表，注册失败仅记 `project.registry_failed` warn，不影响主操作结果。
- ADR-0005：项目目录注册表采用本地 JSON 缓存，目录扫描为唯一真相源。
- UI 基础设施（`docs/ui/ui-design-system.md` v1.1）：`tokens.css` 全套 light 设计 token、`base.css` 全局基础样式，以及 `Button`（支持 `size`）、`IconButton`、`Kbd`、`Menu`、线性图标集与 `Dialog`/`Toast`/`ErrorBanner` 视觉升级。
- 项目首页（「我的项目」）：项目卡片网格（≥1280px 三列 / 1024–1279px 两列）、选中项目剧本文件区（剧本名 / 字数 / 相对时间 / 打开）、空态、>300ms 骨架、失败横幅重试；卡片菜单支持打开、重命名、在文件夹中显示、删除（移入父目录 `.trash`，可恢复）。
- 编辑页新壳层：44px 顶栏（面包屑、保存状态、导出 PDF、更多菜单）、248px 可折叠侧栏（项目切换菜单、剧本菜单、新建剧本）、稿纸化编辑区（8.5in × 11in、1in/1.5in 留白、聚焦朱砂竖线、间隙悬停 `+` 手柄）、224px 间隙插入菜单（01–06 编号）、28px 底部状态栏（元素类型 · 场次 · 总字数 · 排版规格 · 快捷键）。
- 首页「打开剧本 / 新建剧本」进入编辑页时自动打开目标剧本或弹出新建剧本对话框（`pendingScriptFileName` / `pendingDialog`）。

### Changed

- `project.json` 解析规则抽到共用 `parseProjectManifest`，仓库适配器与项目目录注册表共用；项目名校验抽到 core 层 `validateProjectName`（trim、1..80 字、拒绝 `.`/`..`/前导点与路径非法字符）。
- **规则偏离记录**：早期规划把数据库列为一期非目标；本轮按当前指令新增本地项目目录注册表，采用单文件 JSON + 原子写，不引入 SQLite 等数据库、不新增 npm 依赖，`project.json` 与 `scripts/*.screenplay` 仍是各自唯一真相源（详见 ADR-0005 与 `docs/product/scope-and-acceptance.md` §1）。

### Fixed

- 自动化与 E2E 启动支持 `SCREENPLAY_USER_DATA_DIR` 隔离用户数据目录，测试用临时项目不再写入真实 `%APPDATA%/screenplay-studio/projects.json` 注册表。

## [0.1.0] - 2026-12-26

首个 MVP 纵向切片：本地优先的桌面剧本管理工具。

### Added

- 项目与剧本管理：创建项目、打开项目、扫描 `scripts/*.screenplay`、新建/打开/重命名/删除剧本（删除进入 `.trash/`，可恢复）。
- `.screenplay` 格式：显式标签的六类元素、头部指令、属性与行首转义；解析失败返回带行列号的诊断，不抛异常。
- 编辑器：六类元素转换、类型循环切换、智能 Enter、块内软换行、上下移动、撤销/重做、右键间隙插入菜单。
- 快捷键体系：命令目录为单一来源，应用菜单、工具栏、快捷键提示与帮助页共用同一注册表。
- 美式排版：`us-feature` 预设、分页与防孤行规则、分页预览、PDF 导出（预览与 PDF 共用同一份 `LayoutDocument`）。
- 持久化：自动保存防抖、手动保存、主进程原子写、覆盖前备份（按剧本保留最近 20 份或 7 天；Round 7 起改为唯一自动快照 `autosave.screenplay`）、外部修改冲突三选一处理。
- 可观测性：结构化 JSONL 本地日志、`traceId` 贯穿用例/IPC/日志/错误提示、React 与编辑器错误边界、诊断包一键导出（脱敏）。
- 诊断信息页：应用版本、平台、最近错误码、远程上报与 debug 日志开关。

### Changed

- 首个版本，无历史变更。

### Fixed

- 首个版本，无历史修复。

### Security

- 渲染进程 `contextIsolation` 开启、`nodeIntegration` 关闭、最小 preload 桥接；IPC 入参经 Zod 校验。
- 日志、错误提示与诊断包不记录剧本正文、标题、作者与绝对路径；远程错误上报默认关闭。

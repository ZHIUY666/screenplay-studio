# 插件系统设计与维护方案（草案）

> 状态：设计草案，未进入实施。本文不改变现有 `.screenplay` / `.storyboard` 格式、现有 IPC、MCP 16 工具契约与 Agent 运行时契约。
>
> 假设：本文的「插件系统」指**纸游的工作站桌面端插件体系**，用于让第一方与本地受信任第三方以统一包格式扩展：Agent 技能/工作流与工具、导入/导出格式、检查/报告规则，以及只读报告面板；不是浏览器扩展、VSCode 插件或在线插件市场。插件系统在时间上排在 Agent Phase 0–2 之后实施，并复用 Agent 的工具目录、权限/审批与无头项目能力层。
>
> 规则关键词：`必须` / `禁止` 为强制，`应当` 为默认执行，`可以` 为可选，`建议` 为非强制（遵循 `AGENT.md §0`）。

---

## 1. 目标与非目标

### 1.1 目标

1. **不侵入核心即可扩展**：新增导出格式、检查规则、报告视图、Agent 技能/工作流或本地工具时，不需要修改 `core` 领域模型、`.screenplay` 格式或主界面核心流程。
2. **安全默认**：首版不允许插件向渲染进程注入任意 JavaScript/CSS，不允许插件直接读写项目文件或访问网络；所有能力通过宿主提供的受控接口与权限声明获得。
3. **与 Agent 统一治理**：插件提供的工具进入统一的 `tool-catalog`，带来源标记（内置 / 插件 id）、风险等级与权限；写入类工具必须经用户逐次审批，复用 Agent 的 Diff、stamp 复核、原子写与备份。
4. **可安装、可停用、可回滚**：本地安装可从文件夹或 zip 导入，校验清单与权限后启用；升级/降级有版本兼容检查；卸载不破坏项目文件和既有数据。
5. **可维护、可测试**：版本化扩展 API、清单 schema、错误码、日志白名单与离线契约夹具；一个坏插件不能拖垮主进程或阻塞应用启动。

### 1.2 非目标（首版）

- 不做在线插件市场、自动更新、云端分发、评分/评论体系。
- 不允许插件在渲染进程执行任意 React/CSS/HTML，也不允许主进程动态 `import` 未受信任插件代码。
- 不提供系统级 Shell、任意路径文件访问、无限制网络访问或环境变量/密钥透传。
- 不把 `.screenplay` / `.storyboard` 的解析、序列化、排版与保存主链路交给插件；这些核心不变量始终由 `core` 与宿主拥有。
- 不支持插件修改应用菜单结构或劫持全局快捷键（后续可按声明式命令槽评估）。
- 不引入 npm install / 原生二进制安装流程；进程插件只以单文件入口（或自包含目录）由宿主 `node`/Electron `utilityProcess` 启动。

---

## 2. 现状与可扩展锚点

| 现有基础 | 位置 | 对插件系统的意义 |
| --- | --- | --- |
| 分层架构与 ESLint 边界 | `core ← application ← renderer`，`main` 只做特权与 IO | 插件宿主必须落在 `main`，插件注册/权限/契约在 `application`，纯逻辑在 `core` |
| 统一无头项目能力层（Agent Phase 0 抽取） | `application/project-workspace` + `main/project-workspace` | 插件不直接碰 fs；通过宿主能力层执行读/写/导出，继承 stamp、备份与路径安全 |
| 统一工具目录 | `application/project-workspace/tool-catalog.ts` | 插件工具作为来源为 `plugin:<id>` 的条目合并进目录，复用风险分级与 Agent 审批 |
| 本地 MCP Server（stdio JSON-RPC） | `src/mcp/**` | 已有成熟 JSON-RPC/stdio/错误体/进程管理经验；进程插件可参考其协议风格，但默认不对外暴露 MCP |
| 现有导入/导出 | Storyboard CSV/XLSX/PDF、剧本 PDF、诊断包 | 明确的导入/导出扩展点；内置插件先走同一契约可验证扩展 API |
| 现有版本/备份/冲突 | 剧本与分镜版本管理、stamp | 插件写入不绕过这些规则；写前备份与冲突不覆盖是硬要求 |
| 现有 IPC/preload/Zod 契约 | `shared/ipc.ts`、`main/ipc/contract.ts`、`preload/preload.ts` | 插件管理 UI 走严格 IPC，不暴露插件文件路径或原始错误 |
| Agent 功能（设计已确认） | `docs/development/agent-feature-design.md` | 插件贡献的 Agent 技能/工具直接进入助手面板与工具目录 |

**关键判断**：插件系统不是第二套存储/领域层，而是**能力注册与隔离执行层**。任何插件贡献都必须落到现有能力层与 UI 宿主组件，禁止插件自建 `.screenplay`/`.storyboard` 读写逻辑。

---

## 3. 插件类型与信任分层

按风险从低到高分三层；首版优先实现前两层，第三层可选。

### 3.1 Tier A：声明式资源包（默认，无代码执行）

插件只包含清单与数据文件，由宿主内置解释器执行：

- **Agent 技能包（skills）**：提示词模板、适用场景、示例输入输出、允许调用的内建工具白名单、工作流步骤（引用内建工具与宿主提供的变量，不执行任意表达式）。
- **报告/检查模板（reports / checks）**：声明式规则（如「统计各场镜头数、总时长、缺失字段」「检查是否存在无关联场次」「检查空对白」），由宿主内置的检查原语组合，不接受任意 JS 表达式。
- **导出/导入预设**：在宿主现有导出器上声明预设参数（例如导出哪些字段、是否含缩略图、纸张方向），不新增执行代码。
- **文案/提示词本地化**：中英文标题、说明、空态文案。

特点：无代码执行，权限仅限于当前项目只读或用户触发的导出保存；安装即可被静态校验与沙箱化解释；最容易维护与审计。

### 3.2 Tier B：进程外插件（可选，需用户显式授权）

插件为独立子进程（stdio newline-delimited JSON-RPC），由宿主启动与监管；用于需要真实算法或外部格式转换的扩展：

- 自定义导入/导出适配器（如未来 FDX/Fountain/DOCX）。
- 计算型检查/统计规则（如进度预测、镜头时长分析）。
- 扩展 Agent 工具（只读分析或生成标准 `ToolResult`；写入仍必须映射到宿主能力层的标准写操作，不能直接写盘）。
- 可在宿主授权的导出保存回调中返回字节，由宿主写盘。

进程插件必须通过 `plugin.json` 声明入口、权限、贡献点与协议版本；宿主使用 `child_process.spawn`（或 Electron `utilityProcess`，需评估 Windows 打包兼容性）隔离运行，**禁止**在主进程内 `eval` / 动态 `import` 插件代码。

### 3.3 Tier C：内置插件（自举，随应用打包）

第一方能力（如内置分镜统计报告、PDF 预设）以相同清单格式随应用分发，标记 `source: 'builtin'`：

- 默认启用、不可卸载，可在设置中关闭可关闭项。
- 代码随主程序构建，不经过 zip 安装；用于验证扩展 API，避免「扩展 API 从未被真实使用」。
- 不把核心编辑/保存/排版主链路迁成插件，避免主流程依赖插件加载成功。

### 3.4 明确不在首版支持

- 渲染进程 UI 插件（任意 JSX/CSS 注入）、主题任意 CSS 注入。
- 下载安装远程插件、自动升级、依赖自动安装。
- 插件直接调用 Electron IPC / 访问 `window.screenplay` / 读取 API Key。

---

## 4. 插件包格式与清单

### 4.1 目录结构

```text
<plugin-id>/
  plugin.json            # 清单（必须）
  README.md              # 说明（可选，展示在详情页；禁止 HTML）
  icon.png               # 可选，建议 256x256，≤512 KB，仅 PNG/SVG（SVG 需净化且不内联脚本）
  skills/                # Tier A：技能/工作流模板
    shot-breakdown.md
    workflow-continuity.json
  reports/
    scene-overview.json
  prompts/               # 可选：提示词片段
  dist/
    main.cjs             # Tier B：单文件入口（必须自包含，不加载外部依赖）
```

- 插件 id：`^[a-z0-9][a-z0-9._-]{2,63}$`，全局唯一，安装后不可变；manifest 内 id 与目录名必须一致（zip 内根目录可有一层同名目录）。
- 安装包大小上限：zip ≤ 5 MB，解压后 ≤ 20 MB，文件数 ≤ 200；禁止符号链接、硬链接、路径穿越（`..`、绝对路径、Windows 盘符）、可执行位与设备文件。
- 插件数据目录：`<userData>/plugin-data/<pluginId>/`；插件安装副本：`<userData>/plugins/<pluginId>/<version>/`；不写入项目目录，不进入项目 Git。

### 4.2 `plugin.json` 清单（示例）

```json
{
  "schemaVersion": 1,
  "id": "example.scene-report",
  "name": "场次概览报告",
  "version": "1.0.0",
  "apiVersion": 1,
  "engines": { "paperStudio": ">=0.1.0 <1.0.0" },
  "description": "按场次统计镜头数量与时长，生成只读报告。",
  "author": "纸游官方 / 第三方作者",
  "license": "MIT",
  "permissions": ["project:read"],
  "contributes": {
    "reports": [
      { "id": "scene-overview", "title": "场次概览", "target": "storyboard" }
    ],
    "skills": [
      { "id": "shot-check", "title": "分镜检查", "path": "skills/shot-check.md" }
    ],
    "tools": [
      {
        "name": "analyze_pacing",
        "title": "节奏分析",
        "description": "统计每场镜头数与总时长，给出节奏偏慢/偏快场次。",
        "risk": "read",
        "inputSchema": { "type": "object", "additionalProperties": false, "properties": {} },
        "entry": "analyze_pacing"
      }
    ],
    "importers": [],
    "exporters": [],
    "checks": []
  },
  "entry": "dist/main.cjs"
}
```

规则：

- `schemaVersion`：清单结构版本，宿主按版本校验；未知高版本拒绝加载并给出 `PLUGIN_INCOMPATIBLE`。
- `apiVersion`：扩展 API 主版本（整数）；宿主只接受受支持范围，拒绝时不得部分加载。
- `engines.paperStudio`：SemVer 范围检查，避免旧应用加载需要新能力的插件。
- `permissions`：最小权限声明；未声明的能力在运行时被拒绝，且在 UI 权限列表可见。
- `contributes.tools[].name` 必须全局唯一，建议前缀插件命名空间但非强制；与内建工具/其他插件冲突时安装时拒绝并提示。
- `risk` 只能由清单声明候选值，宿主按工具实际能力复核：默认不低于 `write`；涉及删除/覆盖的标为 `destructive`；声明与实际不符时以宿主判定为准并拒绝启用（防止插件自我降级）。
- Tier A 插件不得声明 `entry` 或 `tools[].entry`；Tier B 插件必须在清单中声明对应 `entry` 与协议能力。

### 4.3 安装与启用流程

1. 用户选择插件目录或 zip；主进程读取并安全解压到临时目录，校验大小/文件数/路径。
2. 校验 `plugin.json`（Zod schema + SemVer + id 唯一性 + 与已安装版本关系）。
3. 展示详情：名称、版本、作者、权限、贡献点、入口文件（Tier B）、兼容性检查结果；用户确认安装并启用。
4. 原子移入 `<userData>/plugins/<id>/<version>/`；写入 `plugins-state.json`（启用状态、安装时间、授权快照）。
5. 安装失败清理临时目录；已安装旧版本保留直到新版本启用成功（支持回滚到上一版本，仅保留最近 1 个旧版本）。
6. 插件升级若扩大权限：必须把新版本置为「未启用/待确认」，重新展示权限差异并由用户确认，不得静默继承授权。

---

## 5. 扩展点与宿主契约

| 扩展点 | Tier | 摘要 | 宿主执行方式 |
| --- | --- | --- | --- |
| `skills` | A | Agent 提示技能：模板 + 工具白名单 + 示例 | 注入 Agent 可用技能列表；用户选择或 Agent 匹配后作为系统提示/用户消息模板；只能调用白名单内的内建工具 |
| `workflows` | A | 固定步骤工作流（读取 → 检查 → 生成报告/建议） | 宿主解释步骤 DSL（只引用内建工具与变量），每步沿用风险分级与审批 |
| `reports` | A/B | 只读报告：结构化数据 + 声明式视图 | 宿主用固定安全组件渲染（`heading/text/kv/table/list/badge/alert`），不接受原始 HTML/脚本 |
| `checks` | A/B | 项目/分镜检查项 | 返回 `{severity, code, message, target?}` 列表，宿主聚合到报告；默认不自动修改 |
| `importers` | B | 外部格式 → 宿主中间结果 | 宿主选文件并限制大小 → 传入字节/文本 → 插件返回标准中间 JSON → 宿主用 core 校验 → 走既有导入预览/替换流程 |
| `exporters` | B | 结构化数据 → 目标格式字节 | 宿主提供当前剧本/分镜的受控导出快照 → 插件返回字节与默认文件名/扩展名 → 宿主用保存对话框原子写 |
| `tools` | B | Agent 扩展工具 | 宿主工具目录注册；handler 通过 JSON-RPC 调用插件；写操作只能调用宿主提供的标准能力（如 `project.apply_storyboard_patch`）而非直接写盘 |
| `commands`（后续） | A | 命令面板/菜单中的声明式动作 | 引用内建命令或工作流；快捷键不进插件 |

**契约原则**：

- 所有输入输出必须有 JSON Schema 或 Zod 等价校验；宿主永远不信任插件返回值。
- 报告视图只允许固定组件与纯文本字段；文本长度、表格行列数设上限（例如 500 行、50 列），防止内存膨胀。
- 导入中间结果必须转换为宿主已有的 `StoryboardImportPayload` / 剧本元素结构，并经过 core `parse/validate` 与预览确认；不允许插件直接返回 `.storyboard` / `.screenplay` 原始文本绕过校验。
- 插件工具返回写入建议时，只返回**标准能力调用**（例如 `storyboard.applyPatch` 的结构化参数），由宿主生成 Diff、要求用户批准并执行原子写；插件进程本身不持有项目写权限。

---

## 6. 架构与模块规划（建议）

```text
src/core/plugins/
  manifest.ts                # 清单纯类型、id/版本/权限枚举、SemVer 范围校验纯函数（或复用轻量纯实现）
  report-view.ts             # 报告视图节点白名单类型与校验纯函数
  workflow.ts                # 声明式工作流 DSL 解析与步骤校验（纯函数）

src/application/plugins/
  ports/plugin-repository.ts # 已安装插件索引、启用状态、权限授权快照端口
  ports/plugin-host.ts       # Tier B 进程宿主端口（启动、调用、取消、关闭）
  plugin-catalog.ts          # 合并内置/已安装插件贡献；导出查询接口
  permissions.ts             # 权限判定与风险复核（纯逻辑）
  use-cases/                 # installPlugin、enablePlugin、disablePlugin、uninstallPlugin、invokeContribution

src/main/plugins/
  package-reader.ts          # zip/目录读取、大小/路径/文件数校验、安全解压
  installed-store.ts         # <userData>/plugins 与 plugins-state.json 原子读写
  builtin-plugins.ts         # 内置清单注册（只读）
  process-host.ts            # Tier B 子进程 JSON-RPC：spawn、握手、超时、取消、kill、stderr 日志脱敏
  plugin-tool-adapter.ts     # 将插件工具合并进统一 tool-catalog（带 source/risk/approval）
  report-service.ts          # 运行声明式/进程报告并校验输出
  import-export-bridge.ts    # 将插件 importer/exporter 对接到既有导入导出流程与保存对话框

src/renderer/features/plugins/
  plugins-settings.tsx       # 设置页「插件」：列表、详情、安装/启用/停用/卸载、权限确认
  plugin-report-panel.tsx    # 安全报告渲染器
  plugin-skill-picker.tsx    # Agent 面板中的技能选择/提示
  use-plugins.ts

src/shared/plugins.ts        # IPC 线类型与插件公开摘要（不暴露真实绝对路径）
```

- 工具目录扩展：`AgentToolSpec` 增加 `source: 'builtin' | { pluginId: string; version: string }`；UI 工具卡片显示来源与权限；审计日志记录插件 id，不记录参数正文。
- 导入/导出：现有主进程 `dialog` 与原子写仍在宿主；插件只处理数据转换，不弹窗、不落盘。
- 不使用 `require` 加载插件目录中的 JS 到 Electron 主进程/渲染进程；Tier B 只在独立子进程运行并限制入口文件必须在插件目录内。

---

## 7. 权限与安全模型

### 7.1 权限清单

| 权限 | 含义 | 默认 | 说明 |
| --- | --- | --- | --- |
| `project:read` | 经宿主读取当前项目剧本/分镜/统计 | 允许（安装时声明） | 只读，仍受当前项目范围限制；不读用户数据目录与其他项目 |
| `project:write` | 通过宿主标准写能力修改分镜 | 需声明 + 用户审批 | 每次写操作仍由宿主 Diff/审批闸门控制；插件不能直接调用 fs |
| `export:write` | 经宿主保存对话框/导出目录写文件 | 需声明 + 用户操作 | 默认不覆盖已有文件；只能写用户授权路径 |
| `plugin-data` | 读写本插件专属目录 `<userData>/plugin-data/<id>/` | 自动 | 限制大小（建议 20 MB）与路径在目录内 |
| `network:hosts` | 由宿主代理访问声明的主机名 | 默认拒绝 | 首版建议不支持；如未来支持，需域名白名单、HTTPS 强制与每次可见连接日志 |
| `agent:tool` | 向 Agent 注册工具/技能 | 声明即生效（Tier A/受控 Tier B） | 工具风险与审批由宿主判定；`destructive` 必须二次确认 |
| `secrets:ref` | 获取宿主提供的密钥引用 | 默认拒绝 | 禁止把 Agent API Key 暴露给插件；未来只提供插件专属密钥槽 |

### 7.2 进程隔离与资源限制（Tier B）

- 启动：宿主以 `node`（打包时优先复用 Electron `ELECTRON_RUN_AS_NODE` 或 `utilityProcess`；具体方案需在实施前做 Windows 打包验证）启动入口，工作目录为插件目录，环境变量仅保留最小集合（`PATH`、临时目录、插件数据目录；禁止继承 API Key、代理凭据与其他环境变量）。
- 协议：stdio newline-delimited JSON-RPC 2.0；`initialize` 握手返回插件版本、协议版本、能力列表；`ping` 健康检查；`invoke` 调用贡献点；`cancel` 通知取消；stdout 只允许协议帧，诊断写 stderr（宿主回收并截断/脱敏）。
- 超时：单次调用默认 10 秒（导入导出可配置至 60 秒），初始化 5 秒；超时发送 `cancel`，2 秒内未退出则强制终止进程树。
- 故障隔离：连续 3 次调用失败/崩溃则自动停用该插件并提示；插件崩溃不得影响主进程/项目文件；写操作未完成时不产生半成品（宿主收到完整返回值并校验后才原子写）。
- 内存/输出上限：单次响应正文 ≤ 10 MB；宿主校验 JSON 结构深度与字段大小；防止递归/超长文本撑爆 UI。

### 7.3 文件与打包安全

- zip 解压必须逐条校验条目路径归一化后仍位于目标目录内；拒绝符号链接/硬链接/绝对路径/`..`；流式解压并限制总大小与条目数，防 zip bomb。
- 清单与资源文件 UTF-8；拒绝二进制伪装为 JSON；`README.md` 只按纯文本/Markdown 安全子集渲染，不渲染 HTML。
- 插件 id 不可冒用内置前缀（如 `builtin.` / `paper.` 保留给官方）；安装时拒绝重复 id 或替换不同作者/来源的同名插件（除非用户确认卸载旧版）。
- 打包验收：`scripts/pack-app.mjs` 确认内置插件资源被收录；用户插件不进入安装包。

### 7.4 Agent 联动审批

- 插件工具进入 Agent 工具目录时，`risk` 由宿主能力推导：调用 `project:write` 的插件工具至少 `write`；无法自动判定的保守标 `write`。
- 写操作与用户数据变更仍必须逐次批准，Diff 由宿主生成；插件的返回文本只能作为说明，不作为变更依据。
- 插件报告/检查默认只读，不自动修改项目；需要修复时生成建议列表，由用户点击「应用」逐项审批。

---

## 8. 错误码、日志与可观测性

新增 `PLUGIN_*` 错误码（集中定义 + 用户文案测试）：

| 错误码 | 场景 | 可重试 |
| --- | --- | --- |
| `PLUGIN_MANIFEST_INVALID` | 清单 schema/字段/贡献点不合法 | 否 |
| `PLUGIN_INCOMPATIBLE` | `schemaVersion` / `apiVersion` / `engines` 不兼容 | 否 |
| `PLUGIN_PACKAGE_UNSAFE` | 路径穿越、符号链接、超限、非法压缩包 | 否 |
| `PLUGIN_ALREADY_INSTALLED` | 同 id 同版本已安装，或保留 id 冲突 | 否 |
| `PLUGIN_PERMISSION_DENIED` | 未声明权限或用户未授权 | 否 |
| `PLUGIN_TIMEOUT` | 子进程调用超时 | 是 |
| `PLUGIN_CRASHED` | 子进程异常退出/握手失败 | 是 |
| `PLUGIN_INVALID_OUTPUT` | 返回结构不符合契约/超出上限 | 否 |
| `PLUGIN_DISABLED` | 插件已停用或自动熔断 | 视情况 |
| `PLUGIN_IO_FAILED` | 安装副本/状态/数据目录读写失败 | 是 |

日志事件（白名单）：`plugin.installed`、`plugin.enabled`、`plugin.disabled`、`plugin.uninstalled`、`plugin.invoke_failed`、`plugin.output_rejected`、`plugin.crashed`、`plugin.permission_denied`；字段只允许 `traceId`、`pluginId`、`pluginVersion`、`contributionType`、`contributionId`、`durationMs`、`errorCode`。**禁止**记录插件说明正文、脚本内容、项目文本、绝对路径、环境变量与网络凭据。stderr 回收内容仅本地临时排障可读，写入诊断包前必须截断并脱敏，默认不落结构化日志。

---

## 9. UI / UX

### 9.1 设置页「插件」

- 列表按来源分组：内置插件、已安装插件；每项显示名称、版本、作者、启用开关、状态徽标（启用/停用/待确认权限/错误）。
- 操作：安装插件（选择 zip 或文件夹）、查看详情、启用/停用、卸载（二次确认；提示是否同时删除插件数据，默认保留数据并可再次清理）、回滚到上一版本（升级失败或用户主动）。
- 安装/升级确认弹窗：名称、版本、作者、权限列表（人类可读说明）、贡献点摘要、兼容性结果；扩大权限时用高亮列出新增权限并要求重新确认。
- 错误态：清单不合法/不兼容/不可信压缩包/进程崩溃，展示面向用户的可行动提示与短 traceId，不显示绝对路径与原始堆栈。

### 9.2 插件能力在界面中的呈现

- **Agent 面板**：插件技能出现在「技能/快捷指令」选择区，带插件来源徽标；调用插件工具时工具卡片显示来源与风险；插件不可用时自动隐藏相关技能并提示。
- **报告面板**：从分镜/剧本页「报告」入口或 Agent 工具结果打开；只读，使用宿主固定组件渲染声明式报告，支持复制纯文本/导出报告为 Markdown（通过宿主保存流程）。
- **导入/导出**：现有导入/导出菜单动态增加插件提供的格式项；导入仍先进入既有预览/确认流程，导出仍走保存对话框与原子写。
- 插件停用/卸载后：相关菜单项/技能立即移除；已生成报告仍可作为普通历史内容查看（不依赖插件运行时）。

---

## 10. 失败处理与兼容策略

| 场景 | 处理 |
| --- | --- |
| 清单/版本不兼容 | 安装或启用阶段拒绝，不写入已安装索引；保留原始包路径提示用户升级应用或插件 |
| 插件启动/握手失败 | 标记 `error`，禁用该插件并提示重试；应用启动不阻塞 |
| 调用超时/崩溃 | 终止子进程，返回可重试错误；连续失败自动熔断停用 |
| 非法输出/超限 | 丢弃结果并返回 `PLUGIN_INVALID_OUTPUT`；不落盘、不更新 UI 数据 |
| 权限不足/用户拒绝 | 返回 `PLUGIN_PERMISSION_DENIED`；插件不可绕过宿主直接读取 |
| 安装中断/磁盘满 | 临时目录清理，已安装旧版本与状态文件保持原状（原子替换索引） |
| 卸载正在运行的插件 | 先停用并终止进程，再删除安装副本；数据目录按用户选择保留/清理 |
| 升级失败/回滚 | 新版本启用失败时恢复旧版本为启用；保留最近一个旧版本目录供回滚 |
| 应用升级后旧插件不兼容 | 启动时按 `engines`/`apiVersion` 标记不兼容并停用，不删除数据；提示更新/卸载 |
| 同 id 冲突/伪造 | 拒绝覆盖；展示已有插件来源与版本，需先卸载 |

**存储迁移**：`plugins-state.json` 带 `schemaVersion`；纯函数迁移链；未知更高版本时只读加载已识别部分或禁用插件系统并提示，禁止清空用户数据。插件数据目录不自动迁移到项目目录。

---

## 11. 扩展 API 版本与后续维护

### 11.1 版本策略

- **清单 `schemaVersion`**：宿主解析清单结构的版本；升级只在必要时增加，旧版本至少保留一个应用大版本的兼容解析。
- **扩展 API `apiVersion`**：整数主版本；每次发布公开新贡献点/字段/错误码时评审是否升主版本；破坏性变更必须升 `apiVersion`，旧主版本至少保留两个应用 minor 版本的兼容窗口（或明确公告下线版本），不静默改变字段语义。
- **插件 SemVer**：插件作者负责；宿主只做格式与范围校验，不自动升级。安装/升级记录来源摘要（SHA-256）便于审计。
- **能力协商**：Tier B 初始化握手返回 `{ protocolVersion, apiVersion, capabilities }`；宿主只调用插件声明且宿主支持的交集；未知贡献点忽略并给警告，不崩溃。
- **弃用流程**：先文档标记 deprecated 并在加载时给一次性提示/日志（不中断使用）→ 经过一个 minor 周期 → 下一主版本移除并在安装/启用时返回 `PLUGIN_INCOMPATIBLE`。

### 11.2 测试与夹具

| 层级 | 内容 |
| --- | --- |
| 单元 | 清单 Zod 校验、SemVer 范围、id/路径/贡献点唯一性、权限-风险推导、报告视图白名单、工作流 DSL 校验、zip 安全校验（穿越/符号链接/超限） |
| 集成 | 临时 userData + 临时项目：安装 fixture zip、启用、报告输出、进程插件握手/调用/超时/崩溃/取消/非法输出、权限拒绝、升级扩权待确认、卸载清理、回滚、状态 schema 迁移 |
| 契约 | 内置 `examples/plugins/` 示例插件（声明式 + 进程最小示例）；更新贡献点 schema 时加旧版 fixture 仍可通过；错误码文案覆盖测试；日志脱敏测试 |
| 组件 | 插件设置列表/详情/安装确认/权限差异弹窗/错误态；报告面板安全渲染；Agent 面板技能来源徽标与插件停用隐藏 |
| E2E | 通过设置页安装 fixture 插件 → 生成报告；启用进程 fixture 插件作为 Agent 只读工具调用；停用后菜单/技能消失；插件写工具仍触发审批且未批准不写盘；卸载后项目文件不受影响 |

- CI 不下载外部插件、不访问外网；全部使用仓库内 fixture 插件。
- 每次修改 `tool-catalog` / 导入导出 / 报告契约，必须同步跑 MCP 集成测试与 Agent 集成测试，防止共享层回归。

### 11.3 安全与运维维护清单

发布前检查：

- [ ] 插件资源/进程不能触碰渲染进程 DOM、Node、Electron 主进程对象、任意路径或未声明网络。
- [ ] zip 解压、manifest 校验、入口路径确认限制在插件目录内；Windows 绝对路径/UNC/盘符用例覆盖。
- [ ] 子进程环境变量已最小化，API Key/代理凭据不泄漏；超时/退出/取消不会遗留孤儿进程（Windows 需验证进程树）。
- [ ] 插件写入只能经宿主能力层并触发 Agent 同类审批/备份/stamp 冲突保护。
- [ ] 插件日志、诊断包与错误提示无正文、无绝对路径、无密钥、无原始堆栈。
- [ ] 内置插件资源已纳入 `pack:win` 断言；用户插件目录不进入打包产物。
- [ ] 新依赖按 `AGENT.md §4.3` 评估（首选现有 `zod`/`fflate`/Node 标准库，不引入代码沙箱库或远程更新框架）。

运维/升级关注点：

- Electron/Node 升级回归：`utilityProcess`/spawn 行为、stdio 缓冲、Windows 进程终止、zip 解压兼容性。
- `examples/plugins` 示例与 `docs/spec/plugins.md` 开发者文档随契约同步；每新增扩展点同时提供最小示例与 fixture 测试。
- 诊断信息增加「插件状态摘要」（id/version/启用状态/最近错误码），不包含插件内容。
- 收集用户反馈时优先将坏插件包脱敏后转为回归 fixture；不把用户项目内容带进测试。

### 11.4 变更联动清单

| 变更 | 必须同步 |
| --- | --- |
| 新增扩展点 | `application/plugins` 契约 + 权限表 + 宿主执行器 + manifest schema + 清单/JSON Schema fixture + UI 展示 + 文档 |
| 修改清单字段 | 纯函数迁移/兼容解析 + 旧 fixture 测试 + `schemaVersion` 评审 + 文档 |
| 修改 `apiVersion` | 兼容矩阵、迁移/弃用说明、旧版 fixture 仍通过（或正式下线公告） |
| 修改插件工具风险/审批 | `tool-catalog` 适配 + Agent 审批单测/E2E + 安全审查 |
| 修改存储布局 | `schemaVersion` 迁移 + 回滚/卸载测试 + 文档 |
| 新增错误码/日志事件 | `error-codes.ts`、用户文案、`docs/ops/observability.md`、脱敏测试 |
| 新增依赖/平台能力 | ADR 或方案对比、打包验证、安全评审（依据 `AGENT.md §4.3`） |

---

## 12. 实施阶段与验收

> 前置：Agent Phase 0（共享能力层与工具目录）完成；插件系统通常排在 Agent Phase 2 之后，先做声明式能力，再做进程扩展。

### Phase P0：内置声明式插件与目录地基

范围：清单 schema、贡献点类型、内置插件加载（如一个官方分镜概览报告 + 一个 Agent 技能包）、统一工具目录合并来源标记、报告安全渲染组件。

验收：内置插件随应用加载；关闭开关后报告/技能消失；报告只读且使用安全组件；单元/组件/E2E 通过；不新增运行时依赖。

### Phase P1：本地插件安装与管理

范围：zip/文件夹安装、安全校验、权限确认、启用/停用/卸载/回滚、状态存储与迁移、设置页完整交互。

验收：fixture 插件安装/升级扩权/停用/回滚/卸载集成与 E2E 全绿；zip 安全用例（穿越、符号链接、超限、坏 manifest、不兼容版本）全部拒绝且无残留；应用启动不被坏插件阻塞。

### Phase P2：进程外插件（Tier B · 首版只读）

范围：进程宿主（`child_process.spawn` + `ELECTRON_RUN_AS_NODE=1` / 测试 `node`）、JSON-RPC 协议、超时/取消/熔断、只读工具与声明式报告贡献、权限执行；宿主向插件传入受控的只读项目快照（大小受限），插件不得直接访问项目文件系统或网络。

验收：fixture 进程插件完成握手/调用/取消/崩溃/超时/非法输出测试；插件不得直接写盘；插件只读工具进入 Agent 工具目录并显示来源；不破坏 MCP 与项目文件格式；Windows 便携版形态可启动/调用/终止。

### Phase P3（本轮不实现，后续扩展）

范围：插件写操作（只能通过宿主能力层并走 Agent 审批）、插件导入/导出适配器接入既有对话框与预览流程、按需评估网络权限、诊断摘要、开发者文档与兼容 fixture 库。

验收：插件导出默认不覆盖、原子写、取消无残留；导入必须经宿主 core 校验与预览确认；兼容测试矩阵覆盖当前 `apiVersion`；`npm run verify`、`npm run build` 与全部相关 E2E 通过。

### 回滚

- 插件功能由插件设置中的总开关与环境变量 kill switch（如 `SCREENPLAY_DISABLE_PLUGINS=1`）控制；默认启用并显示入口，关闭后插件入口与贡献隐藏，不影响主编辑流程、既有项目文件、MCP 与 Agent 基础功能。
- 安装索引原子写；升级先保留旧版本副本；运行失败自动回退启用旧版本或停用，不删除用户数据。

---

## 13. 风险与权衡

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 插件越权读写/执行代码 | 项目或系统安全 | Tier A 无代码；Tier B 进程隔离 + 权限最小化 + 宿主中介 IO；默认不放开网络与任意 fs |
| 插件崩溃/死循环拖垮应用 | 应用不可用 | 子进程 + 超时 + 熔断 + 失败隔离 + 应用启动不依赖插件 |
| 插件与内建工具/其他插件命名冲突 | 行为不可预测 | 安装时全局校验工具/贡献 id 唯一；冲突拒绝；运行时再校验 |
| 扩展 API 频繁破坏兼容 | 第三方插件失效 | `apiVersion` 主版本 + 兼容窗口 + 弃用流程 + 旧 fixture 契约测试 |
| 插件质量参差/UI 风格割裂 | 用户体验下降 | 报告只允许宿主固定组件；声明式清单限制；详情页权限与作者透明；首版不开放市场 |
| Agent 被插件工具提示注入/诱导 | 错误修改或数据外泄 | 插件工具仍走宿主风险分级与逐次审批；插件输出不可信校验；插件不能自行降级 risk |
| 实现过度复杂/新增重依赖 | 维护成本高于收益 | 首版只做声明式 + 本地 zip 安装；进程宿主复用现有 fflate/zod/Node 标准库；不引入沙箱框架或 npm 安装器 |
| 写操作绕过版本/冲突保护 | 数据丢失风险 | 插件写操作只能经宿主能力层；严禁插件直接打开 `.storyboard`/`.screenplay` 写入；测试断言审批前零写盘 |

---

## 14. 决策记录与冻结范围

用户已确认「继续实现插件系统，设计完成后交由 subagent 分模块制作」。本轮冻结决策如下（2026-12-29）：

1. **首版实现范围**：实现 P0、P1、P2 核心能力——Tier C 内置声明式插件、本地插件安装/启用/停用/卸载/回滚管理、Tier A 声明式报告与 Agent 技能，以及 Tier B 进程外**只读**工具/报告贡献；插件直接写项目、插件自定义导入/导出适配器（P3）本轮不实现，后续按需扩展。
2. **安装来源**：仅本地 zip 或文件夹安装；不做在线市场、自动更新与远程下载。插件安装副本与状态仅存用户数据目录，不写入项目目录。
3. **内置插件自举**：首批内置 1–2 个官方插件（如分镜场次概览报告、分镜检查 Agent 技能）随应用打包，验证扩展契约；核心编辑/保存/排版/PDF 主链路不迁移为插件。
4. **进程运行时选型**：Tier B 使用 `child_process.spawn` 以当前可执行文件运行（Electron 主进程传 `ELECTRON_RUN_AS_NODE=1` 启动独立 Node 模式；开发/测试时可用 `node`），入口文件限制在插件目录内；标准输入输出走 newline-delimited JSON-RPC 2.0；超时/取消/崩溃熔断按 §7.2 执行。需在 Windows 便携版上通过构建与测试验证该形态可用。
5. **权限边界**：首版完全禁用 `network:hosts` 与密钥访问；Tier B 插件工具只允许 `risk: 'read'`，宿主按需向插件传入受控的项目读取快照（当前剧本/分镜/统计等，有限大小），插件进程不得直接访问项目文件系统；清单声明写工具、网络或密钥权限时安装/启用阶段拒绝或拒绝该贡献，不静默降级。
6. **功能开关与默认值**：插件系统默认启用并显示入口（用户可停用/卸载插件，也可在设置中关闭插件功能）；提供环境变量/配置级 kill switch 以便回滚；关闭后不影响主编辑流程、既有项目文件、MCP 与 Agent 基础功能。
7. **Agent 集成**：插件报告/技能进入现有助手与页面；Tier B 只读工具合并进统一工具目录并带来源标记，调用时显示在 Agent 工具卡片中；因其风险固定为 `read`，无需写入审批，但必须遵守插件权限与输出校验。

---

## 15. DoD（实施时）

- [ ] 清单、权限、贡献点、错误码、日志事件有单一来源与 Zod/JSON Schema 校验；旧版 fixture 契约测试通过。
- [ ] 安装/启用/停用/卸载/升级/回滚路径全部有集成测试；安全负面用例（路径穿越、符号链接、超限、权限不足、非法输出）覆盖。
- [ ] 插件只读/报告/技能贡献遵守「宿主中介 + 输出校验 + 审计」；首版不允许插件写项目或访问网络/密钥；若未来扩展写操作必须继续走 Agent 审批与宿主原子写。
- [ ] 不修改 `.screenplay` / `.storyboard` 核心格式与既有排版黄金值；不破坏现有 MCP 16 工具与 Agent 契约。
- [ ] 新依赖须先确认；`npm run verify`、`npm run build`、相关 E2E 实际通过并如实报告。
- [ ] `docs/spec/plugins.md`、`docs/architecture/decisions/ADR-0007-plugin-system.md`、`docs/architecture/overview.md`、`docs/ops/observability.md`、README、CHANGELOG 与 `examples/plugins/` 示例同步更新。
- [ ] 功能开关可回滚；卸载/禁用不影响项目数据与已有会话；进程插件在 Windows 便携版形态下可启动/调用/终止。

---

## 16. 实施结果（2026-12-29）

> 本节为落地回填，仅记录已验证事实；未跑通的部分在「遗留问题」中如实标注。

### 16.1 已完成（P0–P2）

- **P0 内置声明式**：内置分镜场次概览报告（`paper.storyboard-overview`，报告 `scene-overview`）与分镜检查技能（`paper.shot-check`，技能 `shot-check`）随应用加载；总开关 / 停用后报告与技能徽标同步消失。
- **P1 本地声明式管理**：文件夹 / ZIP 安装，清单与权限预览，新增权限高亮；待确认权限二次确认；启用 / 停用 / 卸载（默认保留数据）/ 回滚 / 详情；内置插件不可卸载；报告按页面目标过滤（`storyboard` 分镜页、`script` 编辑台、`project` 两页）。
- **P2 进程型只读扩展**：独立 Node 子进程 JSON-RPC 2.0 NDJSON（initialize / invoke / cancel）；进程插件贡献报告与 `read` 工具；只读工具合并进 Agent 目录（同名忽略），工具卡片带来源徽标；停用后技能 / 工具 / 报告按钮同步移除。
- **安全视图**：报告输出限 `heading / text / kv / table / list / badge / alert` 节点，全部 React 文本节点渲染，不使用 HTML 注入；未知节点不渲染。
- **Agent 衔接**：运行开始实时取已启用插件技能与工具；技能作为不可信领域提示追加在系统规则之后；工具来源写入会话摘要，历史会话缺字段兼容展示。
- **killSwitch**：`SCREENPLAY_DISABLE_PLUGINS=1` 硬关闭全部插件能力，隐藏入口并禁用安装 / 启停 / 报告 / 卸载。

### 16.2 未做（P3）

- 插件写操作（经宿主能力层 + Agent 审批）、插件导入 / 导出适配器接入既有对话框与预览流程、网络权限、诊断摘要面板、开发者文档与兼容 fixture 库。

### 16.3 测试与验收命令

- `npx tsc --noEmit`：0 报错。
- `npx vitest run tests/component/plugins tests/component/agent tests/component/app --reporter=dot`：24 文件 / 195 用例通过（其中插件组件 18 例）。
- `npm run verify`：typecheck + eslint + 全量 Vitest 145 文件 / 1327 用例全部通过。
- `npm run build`：renderer / main+preload / MCP 三产物构建成功（main 1.2MB）。
- 全量 Playwright E2E：64 passed（含 `tests/e2e/plugins.spec.ts` 4 条、`tests/e2e/agent.spec.ts` 5 条与既有分镜/版本回归）；插件 4 条覆盖内置报告与技能徽标随启停、声明式安装卸载且项目文件未变、进程工具注入 Agent 目录与停用后移除、killSwitch 隐藏入口且主界面可读。

### 16.4 遗留问题

- 插件管理器经内部 `emitLog(level, 'event', fields)` 位置参数写日志；可观测性测试的静态采集器已补充识别该包装器与进程宿主 `logFailure` 位置参数（与既有 `guard('event')` 特殊处理一致），运行时日志记录的 `event` 字段正确。
- 进程宿主在 Windows 便携版形态下的启动 / 调用 / 终止链路，以及进程插件超时 / 崩溃 / 非法输出的 E2E 表现，待打包后复核。

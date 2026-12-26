# 变更记录

本项目变更记录面向用户。格式参考 Keep a Changelog；版本号遵循语义化版本。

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
- 持久化：自动保存防抖、手动保存、主进程原子写、覆盖前备份（按剧本保留最近 20 份或 7 天）、外部修改冲突三选一处理。
- 可观测性：结构化 JSONL 本地日志、`traceId` 贯穿用例/IPC/日志/错误提示、React 与编辑器错误边界、诊断包一键导出（脱敏）。
- 诊断信息页：应用版本、平台、最近错误码、远程上报与 debug 日志开关。

### Changed

- 首个版本，无历史变更。

### Fixed

- 首个版本，无历史修复。

### Security

- 渲染进程 `contextIsolation` 开启、`nodeIntegration` 关闭、最小 preload 桥接；IPC 入参经 Zod 校验。
- 日志、错误提示与诊断包不记录剧本正文、标题、作者与绝对路径；远程错误上报默认关闭。

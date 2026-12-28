# 纸游的工作站（screenplay-studio）

本地优先的桌面剧本写作工作站：用显式标签的纯文本 `.screenplay` 文件管理六类元素（场景标题、动作、角色名、表演提示、对白、转场），按美式电影剧本排版，支持自由增删改、基础快捷键、两元素之间右键插入、右键元素更改类型、自动保存与可观测性。

- **技术形态**：Electron + React + TypeScript（strict）+ Vite；编辑内核 ProseMirror；测试 Vitest + Playwright。
- **真相源**：项目目录里的 `.screenplay` 文件；正文是一条扁平元素流；场次、对白组、分页均为只读派生，不写回文件。
- **一期范围**：单用户、本地、桌面优先。交付“建项目 → 写六类元素 → 快捷键与右键插入 → 保存重开 → 美式排版预览/PDF → 日志与错误兜底”的完整纵向切片。

## 功能特性

- 项目包含多个剧本；项目即文件夹 + `project.json`，不引入数据库。
- **项目数据管理（Round 2）**：本地项目注册表 `<userData>/projects.json`（原子写、按规范化路径去重，目录扫描派生剧本数/字数/修改时间）；首页「我的项目」卡片网格与剧本文件区，支持新建/打开/重命名项目、在文件夹中显示、移入父目录 `.trash`（非破坏，可恢复）。
- **UI 设计系统（Round 2）**：按 `docs/ui/ui-design-system.md` v1.1（纸墨编辑台 × 极简稿纸）落地暖纸墨 token 与公共原语；编辑页含顶栏（保存状态/面包屑/导出/更多菜单）、可折叠左侧栏（项目切换菜单、剧本菜单）、稿纸、右键间隙插入与元素转换菜单、底部状态栏（元素类型 · 场次 · 字数）。编辑页不提供顶部转换按钮，类型转换通过右键菜单、快捷键（`Ctrl+Alt+1–6`、`Tab` 循环）与应用菜单完成。
- 六类元素的新增、修改、删除、类型转换、上下移动、撤销/重做。
- 美式电影剧本排版：编辑区按预设缩进与字体显示；分页预览与 PDF 导出消费同一份排版结果。
- 基础快捷键；任意两个元素块之间（含首块前、末块后）右键插入新元素；右键元素块可转换为任意其他类型（保留 id/文本、一步撤销）。
- **编辑页观感与场号（Round 4）**：当前元素块浅色高亮与块外左侧 2px 朱砂竖线指示；场景标题在编辑区/预览/PDF 为粗体；场号按出现顺序自动排列并保留手写编号，支持「重排场号」一步撤销，编辑区左侧悬挂显示场号。
- **粗稿导入（Round 4）**：从 txt / md / docx 粗稿文件解析六类元素，预览核对类型、删行、改标题后落盘；重名自动追加 -2 / -3 不覆盖，导入成功后自动打开新剧本；默认离线，不发起网络请求。
- **版本管理与自动保存优化（Round 5 / Round 7）**：仅真实修改才触发自动保存（打开/查看/切换预览不写盘）；每次保存只保留唯一一份自动快照 `autosave.screenplay`（内容 = 当前修改后的最新版本），手动里程碑版本 `v-*.screenplay` + `.meta.json` 长期保留；两者在同一时间线列出，可预览并切换（预览区操作栏固定可见、版本项支持点击与键盘操作）；可保存带可选说明的手动版本，自动版本与手动版本均可删除。
- **编辑器写作效率（Round 9 Phase 1）**：编辑区行高按预设行高 × 1.5（12pt → 24px）显示，中文多行不重叠且不影响分页预览/PDF；查找替换（`Ctrl+F` 浮层：即时高亮、计数、上下跳转、替换当前/全部替换一步撤销、`Esc` 关闭）；场景导航/大纲（顶栏按钮/更多菜单/视图菜单开关，列出场号、标题与字数，点击定位并高亮当前场；整场上移/下移/复制/删除与拖拽排序，均一步撤销）；多选批量（`Shift+点击` 或跨块文本选区派生，批量上移/下移/删除/六类转换）；粘贴智能识别（多行纯文本按粗稿规则识别为六类元素插入或替换选中块，toast 提示「已识别粘贴 N 个元素」，一步撤销）；写作统计面板（总字数/场数/页数/元素数/各场字数/今日字数与每日目标，设置存于渲染层 `localStorage`）；专注模式（`Ctrl+Shift+F`，隐藏侧栏与非必要 chrome，仅保留退出按钮、标题与保存状态，`Esc` 退出并恢复布局）；字号缩放（90/100/110/120%，仅编辑区观感）。全部纯 renderer/core 实现，无新增 IPC 与依赖，不改变 `.screenplay` 格式。
- 自动保存、手动保存、原子写入、唯一自动快照副本（`autosave.screenplay`）；格式解析失败或版本不兼容时不覆盖原文件。
- 本地 JSONL 日志、错误边界、诊断包导出；远程错误上报默认关闭，用户显式开启后才启用。

## 5 分钟启动

前置要求：Node.js ≥ 22，npm 可用。

```bash
# 1. 安装依赖（首次克隆后；本仓库已锁定 package-lock.json）
npm install

# 2. 开发模式（先构建主进程/preload，再启动 Vite 开发服务器）
npm run dev

# 3. 生产构建（renderer + main/preload）
npm run build

# 4. 启动桌面应用（依赖已构建产物）
npm start

# 5. 运行测试
npm test            # Vitest 单元 / 集成 / 组件测试
npm run test:e2e   # Playwright _electron 全链路（先自动执行 build）
```

## 便携版打包与启动（Windows）

```bash
npm run pack:win   # 先构建，再组装便携版到 release/纸游的工作站-win32-x64/
```

- 免安装：整体复制 `release/纸游的工作站-win32-x64/` 即可使用，双击其中的 `纸游的工作站.exe` 启动。
- 桌面快捷方式 `纸游的工作站.lnk` 指向同一可执行文件。
- 项目数据保存在用户选择的项目文件夹（`project.json` + `scripts/*.screenplay`）；日志、设置与项目注册表 `projects.json` 仍在 `%APPDATA%/screenplay-studio`（内部目录名保持兼容，已有数据不会因显示名称变更而丢失）。

## 常用脚本

| 命令                       | 作用                                                                         |
| -------------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`              | 构建主进程/preload 后启动 Vite 开发服务器                                    |
| `npm run build`            | 构建 renderer 与 main/preload 到 `dist/`                                     |
| `npm run build:renderer`   | 仅构建 renderer（Vite）                                                      |
| `npm run build:main`       | 仅构建 main/preload（esbuild）                                               |
| `npm start`                | 以 Electron 启动已构建应用                                                   |
| `npm run pack:win`         | 构建并打包 Windows 免安装便携版（`release/纸游的工作站-win32-x64/纸游的工作站.exe`） |
| `npm run typecheck`        | `tsc --noEmit` 全仓库类型检查                                                |
| `npm run lint`             | ESLint 全仓库检查                                                            |
| `npm test`                 | Vitest 运行 `tests/unit`、`tests/integration`、`tests/component`             |
| `npm run test:unit`        | 仅运行单元测试                                                               |
| `npm run test:integration` | 仅运行集成测试                                                               |
| `npm run test:component`   | 仅运行组件测试                                                               |
| `npm run test:e2e`         | 先 `build`，再用 Playwright 启动 Electron 跑 E2E（串行，`workers: 1`）       |
| `npm run verify`           | 依次执行 `typecheck → lint → test`                                           |

## 目录结构概览

```text
├─ docs/                         # 规范、架构、ADR、运维与开发文档
├─ examples/
│  └─ night-shift.screenplay     # 黄金样例，与测试共用
├─ src/
│  ├─ core/                      # 纯 TS：模型 / 格式 / 排版，不依赖 React / Electron / Node / IO
│  ├─ application/               # 用例编排与端口接口、错误码与用户文案
│  ├─ main/                     # Electron 主进程：特权 IO、原子写、备份、日志、菜单
│  ├─ preload/                   # 最小 contextBridge 桥接
│  ├─ renderer/                 # React 页面、特性组件、编辑器适配、组合根
│  └─ shared/                   # IPC 线类型、Result 形状、纯常量
├─ tests/
│  ├─ fixtures/                  # 测试替身与固定夹具
│  ├─ unit/ integration/ component/
│  └─ e2e/                       # Playwright _electron 全链路
└─ scripts/                      # 主进程/preload 构建脚本
```

## 当前状态（MVP 0.1.0）

已完成：

- 六类元素的领域模型、`.screenplay` 解析/序列化/迁移/不变量校验；
- 美式 `us-feature` 预设、分页与 keep 规则、分页预览与 PDF 导出；
- 项目/剧本的创建、打开、列表、新建、删除、重命名、保存、备份恢复；
- 编辑器命令注册表、快捷键、右键间隙插入、右键元素转换、智能 Enter、撤销/重做；
- 自动保存状态机、外部修改冲突处理、解析失败只读修复视图；
- 结构化日志、错误边界、诊断包导出、远程上报开关；
- Round 2 项目数据管理：`ProjectCatalog` 端口/用例/IPC（`project:list/register/rename/trash/reveal`）、项目注册表与 `.trash` 回收、剧本字数统计；
- Round 2 UI：项目首页（我的项目 / 剧本文件区 / 空态 / 骨架 / 错误重试）、编辑页新壳层（顶栏、可折叠侧栏、项目切换菜单、稿纸、间隙插入菜单、底部状态栏）与统一 UI 原语；
- Round 4 编辑页观感：当前块浅色高亮与块外左侧 2px 朱砂竖线、场景标题粗体、场号自动排列与「重排场号」命令；
- Round 4 粗稿导入：core 粗稿解析器、`draft:pick` IPC、`DraftPicker` 端口、`pickDraft` / `importDraft` 用例与预览对话框入口（DOCX 提取、编码回退、大小上限、脱敏日志）。
- Round 5 版本管理：`script:version-create` / `script:version-delete` IPC、`createVersion` / `deleteVersion` 仓库端口、`createScriptVersion` / `deleteScriptVersion` 用例；手动版本 `v-*.screenplay` + `.meta.json` sidecar，与自动版本混合时间线；手动版本永久保留。
- Round 5 稿纸修复：长剧本稿纸随内容自动增高（`flex: 0 0 auto; height: auto; min-height: 11in`），纵向滚动由编辑区容器承担，文字不再溢出稿纸外。
- Round 7 自动保存优化：打开旧文件 `idAssigned` 不标脏；保存幂等 no-op；每次真实保存先原子写唯一自动快照 `autosave.screenplay`（内容 = 当前修改后的最新版本，不再 20 份 / 7 天轮转），`listBackups` 读取前迁移清理历史多余自动备份；自动版本可删除；切换版本内容相同不写盘、不同才自动保存。
- Round 8 标题稳定性修复：`%title` / `%author` 引号与转义序列化/解析互逆，含空格等特殊字符的标题反复保存不再叠加引号/反斜杠；兼容历史重复转义损坏文件（打开即恢复干净标题）；重命名剧本后继续编辑保存按新标题写盘，侧边栏/顶栏/状态栏标题不回退。

未纳入一期（非目标）：实时协作、云同步、账号体系、修订模式、批注、行内富文本、插件系统、`.fdx` / `.fountain` 直编、严格分页的可编辑富文本、SQLite 等数据库（项目数据管理采用 JSON 注册表，见 ADR-0005）。

## 文档索引

- 产品范围与验收：[`docs/product/scope-and-acceptance.md`](docs/product/scope-and-acceptance.md)
- UI 设计规范（v1.1）：[`docs/ui/ui-design-system.md`](docs/ui/ui-design-system.md)
- Round 2 实施单：[`docs/development/round2-ui-and-project-data.md`](docs/development/round2-ui-and-project-data.md)
- 架构总览：[`docs/architecture/overview.md`](docs/architecture/overview.md)
- 架构决策记录：[`docs/architecture/decisions/`](docs/architecture/decisions/)
- 格式规范：[`docs/spec/screenplay-format.md`](docs/spec/screenplay-format.md)
- 版式规范：[`docs/spec/us-feature-layout.md`](docs/spec/us-feature-layout.md)
- 交互与快捷键规范：[`docs/spec/editor-and-shortcuts.md`](docs/spec/editor-and-shortcuts.md)
- 粗稿导入规范：[`docs/spec/draft-import.md`](docs/spec/draft-import.md)
- Round 9（Phase 0 + Phase 1）编辑器写作效率：行间距 24px 修正；查找替换、场景导航/大纲与整场操作、多选批量、粘贴智能识别、写作统计/每日目标/专注模式/字号缩放（设计文档 [`docs/development/round9-p0p1-design.md`](docs/development/round9-p0p1-design.md)，含后续阶段导出互通与版本数据/快捷键发布冻结设计）。
- 版本管理规范：[`docs/spec/version-management.md`](docs/spec/version-management.md)
- 可观测性：[`docs/ops/observability.md`](docs/ops/observability.md)
- 开发指南：[`docs/development/contributing.md`](docs/development/contributing.md)
- 变更记录：[`CHANGELOG.md`](CHANGELOG.md)

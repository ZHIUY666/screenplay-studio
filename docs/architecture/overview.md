# 架构总览

本文描述一期 MVP 的分层、依赖方向、数据流、端口与适配器、IPC 契约与测试分层。公共契约的权威定义在 `src/shared/` 与 `src/application/ports/`，本文引用而非手抄第二份。

## 1. 分层与依赖方向

依赖方向单向向下：

```text
renderer（React + ProseMirror）
   │  只调用用例或命令；不直接碰 fs / ipcRenderer
   ▼
application（用例编排 + 端口接口）
   │  依赖 core 与 shared；不导入具体适配器，不写 JSX
   ▼
core（模型 / 格式 / 排版，纯 TypeScript）

main（Electron 主进程）：特权 IO、原子写、备份、日志落盘、应用菜单
preload：最小 contextBridge 桥接
shared：IPC 线类型、Result 形状、纯常量
```

边界规则由 ESLint `no-restricted-imports` 强制（见 `eslint.config.js`）：

- `core` 禁止导入 React、Electron、Node 内置模块、IO 与上层；`Date.now()`、随机数经 `Clock`、`IdGenerator` 注入。
- `application` 禁止导入 renderer / main / preload / electron / Node 文件系统等具体适配器。
- `renderer` 禁止直接使用 `electron`、`node:fs`、`child_process`，只能经 `services` 网关。
- `main` 只做特权与 IO，不依赖 renderer，不承载剧本业务规则。
- `preload` 只做通道固定绑定与事件订阅转发，不承载业务逻辑。
- `shared` 只放线类型、`Result` 形状与纯常量，可对 core 做类型导入。

## 2. 模块地图

| 层 / 目录 | 职责 | 关键入口 |
| --- | --- | --- |
| `src/core/model` | 领域模型：`Screenplay`、`ScriptElement`、`Project`；场次/对白组派生；不变量校验 | `element.ts`、`screenplay.ts`、`project.ts`、`derive-scenes.ts`、`invariants.ts` |
| `src/core/screenplay-format` | `.screenplay` 语法、解析、序列化、属性/转义、自动 id、迁移链 | `parser.ts`、`serializer.ts`、`grammar.ts`、`migrations/index.ts` |
| `src/core/layout` | 排版预设、文本换行、对白组、分页与 keep 规则 | `presets/us-feature.ts`、`paginate.ts`、`speech-groups.ts`、`wrap-text.ts` |
| `src/core/import` | 粗稿纯文本启发式解析：格式推断、Markdown 清理、六类元素识别、置信度分级、issues 与统计；纯函数、无 IO、无网络 | `index.ts`、`draft-types.ts`、`heuristic-parser.ts`、`normalize.ts`、`build-result.ts` |
| `src/application/ports` | 端口接口（只建在会替换的边界） | 见 §4 |
| `src/application/use-cases` | 用例编排：项目、剧本、备份与版本管理、导出、粗稿选择与导入；返回 `Result`，不抛异常 | `project/`（含 `pick-draft.ts`、`import-draft.ts`）、`script/`（含 `create-version.ts`、`delete-version.ts`）、`export/` |
| `src/application/errors` | `AppError`、错误码、面向用户文案映射 | `errors.ts`、`user-messages.ts` |
| `src/main` | 主进程组合根、IPC handler、仓库适配器、项目目录注册表、原子写、备份轮转、日志、菜单、崩溃兜底 | `main.ts`、`ipc/`、`persistence/`、`project-registry/`、`logging/`、`export/`、`import/` |
| `src/main/import` | 粗稿文件解码与 DOCX 提取：扩展名白名单、大小上限、编码探测、NUL/二进制拦截、DOCX 解压取正文；`MainDraftPicker` 系统对话框适配 | `draft-file.ts`、`main-draft-picker.ts` |
| `src/preload` | `contextBridge` 暴露 `window.screenplay` 命名 API | `preload.ts` |
| `src/renderer` | 页面、特性组件、编辑器适配、组合根、状态与 UI 原语 | `app/`、`pages/`、`features/`、`services/`、`stores/`、`ui/` |
| `src/shared` | IPC 通道与载荷类型、命令目录、快捷键模型、错误码、文件名规则、纯常量 | `ipc.ts`、`command-catalog.ts`、`shortcut.ts`、`errors.ts`、`file-name.ts`、`constants.ts` |

## 3. 编辑与保存数据流

编辑只有一个方向，所有入口共用同一个命令 ID：

```text
快捷键 / 应用菜单 / 右键菜单（间隙插入、元素转换）
        ↓ 同一个 commandId
命令注册表（单一命令来源）
        ↓
ProseMirror command → transaction（一步可撤销）
        ↓
doc → mapping.ts 互转领域 Screenplay → serializer 规范化文本
        ↓
dirty → 自动保存 / 手动保存用例 → IPC → 主进程原子写盘 → 保存状态 → 结构化日志
```

要点：

- ProseMirror 文档是编辑运行时，领域 `Screenplay` 是模型；两者只在 `editor/mapping.ts` 互转。序列化与落盘基于领域模型，不把 ProseMirror JSON 写进文件。
- 结构性编辑（插入、转换、拆分、移动）是 ProseMirror 命令，可在 Node 中无头测试；领域层只保留派生、排版、不变量等纯函数。
- 保存经自动保存控制器单飞队列：防抖期间合并；保存进行中又有编辑，则在当前保存结束后补存最新快照一次；冲突（`SAVE_CONFLICT`）粘滞等待用户处理，失败保留脏状态不清脏。

## 4. 端口与适配器

端口只建在真的会替换实现的边界；测试替身见 `tests/fixtures/`。

| 端口 | 职责 | 生产适配器 | 测试替身 |
| --- | --- | --- | --- |
| `ProjectRepository` | 项目/剧本的创建、读取、保存、删除、重命名、备份列表与读取；手动版本（里程碑）的创建与删除 | 渲染进程 `IpcProjectRepository` → IPC → 主进程 `FsProjectRepository` | 内存仓库 / 临时目录仓库 |
| `ProjectCatalog` | 项目目录注册表：列出、注册、重命名、移入回收站、在文件管理器中显示 | 主进程 `FsProjectCatalog`（JSON 注册表 + 目录扫描）；渲染进程 `IpcProjectCatalog` → IPC | 内存替身 `FakeProjectCatalog` |
| `DraftPicker` | 选择并读取粗稿文件（txt/md/docx），返回不含绝对路径的内容载荷；用户取消返回 `null`（取消不是错误） | 主进程 `MainDraftPicker`（系统对话框 + 本地读取 + 文件层解析）；渲染进程 `IpcDraftPicker` → IPC `draft:pick` | 内存假端口 |
| `Logger` | 提交结构化日志事件（不携带正文、标题、作者、绝对路径） | 渲染进程 `IpcLogger` → IPC `log:append` → 主进程 `FileLogger` | 内存 logger |
| `ErrorReporter` | 未捕获异常/崩溃/重试后仍失败的上报；一期无真实后端 | 渲染进程 `RendererErrorReporter`（开启后写本地 `error_report.queued`） | 记录型 reporter |
| `PdfExporter` | 由打印 HTML 生成 PDF 文件 | 主进程 `PrintPdfExporter`（隐藏窗口加载 HTML → `printToPDF`） | 假导出器 |
| `DiagnosticsExporter` | 收集脱敏日志与环境信息打包为 zip | 主进程 `DiagnosticsExporter` | 测试纯函数层 `buildDiagnosticsZip` |
| `Clock` | 当前时间（毫秒 / ISO） | 主进程系统时钟 | 固定时间、可推进假时钟 |
| `IdGenerator` | 项目/剧本/元素/traceId 生成 | 主进程顺序 ID 生成器 | 固定序列 ID |

> `MeasureText` 是 `core/layout` 的函数型接口（非 application 端口）：生产由渲染进程 `CanvasTextMeasurer` 实现，测试用固定字符宽度表。

`DiagnosticsExporter` 是设计端口清单之外的最小扩展：诊断包需要主进程收集脱敏日志、环境信息并打包，属于特权 IO 边界，因此单独成端口，不混入 `ProjectRepository`。

## 5. IPC 契约

通道名 `domain:action`，定义在 `src/shared/ipc.ts`；请求/响应类型映射同源；主进程 handler 用 Zod 校验入参。统一响应封套 `IpcResponse<T>`：成功带 `value`，失败带不含 `cause` 的结构化错误体。

### 5.1 调用通道（renderer → main）

| 通道 | 请求摘要 | 响应 |
| --- | --- | --- |
| `project:create` | 父目录、项目名、`traceId` | `OpenedProject` |
| `project:open` | 项目目录、`traceId` | `OpenedProject` |
| `project:list` | `traceId` | `readonly ManagedProjectSummary[]` |
| `project:register` | 项目目录、`traceId` | `ManagedProjectSummary` |
| `project:rename` | 项目目录、项目名、`traceId` | `ManagedProjectSummary` |
| `project:trash` | 项目目录、`traceId` | `TrashProjectPayload` |
| `project:reveal` | 项目目录、`traceId` | `null` |
| `script:list` | 项目目录、`traceId` | `readonly ScriptSummary[]` |
| `script:create` | 目录、文件名、文本、`traceId` | `ScriptSummary` |
| `script:delete` | 目录、文件名、`traceId` | `null` |
| `script:rename` | 目录、旧文件名、新文件名、文本、`expectedStamp`、`traceId` | `RenameScriptPayload` |
| `script:read` | 目录、文件名、`traceId` | `ScriptFilePayload` |
| `script:save` | 目录、文件名、`scriptId`、文本、`expectedStamp`、`allowOverwrite`、`traceId` | `SaveScriptPayload` |
| `script:backups` | 目录、`scriptId`、`traceId` | `readonly BackupInfo[]` |
| `script:read-backup` | 目录、`scriptId`、备份文件名、`traceId` | `ScriptFilePayload` |
| `script:version-create` | 目录、`scriptId`、剧本文件名、`label`（`string \| null`）、`traceId` | `BackupInfo` |
| `script:version-delete` | 目录、`scriptId`、手动版本文件名、`traceId` | `null` |
| `log:append` | 批量 `LogRecord[]` | `null` |
| `export:pdf` | 打印 HTML、建议文件名、`traceId` | `PdfExportPayload` |
| `export:diagnostics` | `traceId` | `DiagnosticsExportPayload` |
| `app:info` | 空对象 | `AppInfo` |
| `settings:get` | 空对象 | `AppSettings` |
| `settings:update` | 设置补丁、`traceId` | `AppSettings` |
| `dialog:choose-directory` | 对话框标题、`traceId` | `{ path: string \| null }` |
| `draft:pick` | `{ traceId }` | `DraftFilePayload \| null`；用户取消为 `null`；仅回传基础文件名/格式/文本/字节数/编码，不回传绝对路径；E2E 经环境变量 `SCREENPLAY_E2E_PICK_DRAFT` 注入文件路径绕过原生对话框 |

### 5.2 事件通道（main → renderer）

| 通道 | 载荷 | 用途 |
| --- | --- | --- |
| `menu:command` | `CommandId` 字符串 | 应用菜单 / 全局快捷键触发的命令，渲染壳层分发到编辑器或应用级命令 |

### 5.3 预加载桥

`preload` 通过 `contextBridge` 在 `window.screenplay` 暴露命名方法（`project`、`script`、`log`、`export`、`app`、`dialog`、`events`），禁止暴露通用 `invoke(channel, payload)`。桥接方法签名与 `src/shared/bridge.ts` 同源。

## 6. 主进程特权边界

主进程收口所有特权 IO：

- 项目/剧本读写经 `FsProjectRepository`；原子写流程为同目录临时文件 → `fsync` → `rename`。
- 项目目录注册表经 `FsProjectCatalog`：`<userData>/projects.json` 原子写，仅缓存 `dir / name / createdAtMs / lastOpenedAtMs`；剧本数、字数、修改时间每次列出时扫描派生，不回写 `project.json`；删除项目为非破坏性移入父目录 `.trash/`。
- 每次**真实修改**后的保存：先把当前修改后的新文本原子写入唯一自动快照 `.backup/<scriptId>/autosave.screenplay`（只保留这一份自动版本，覆盖旧单份；新旧内容完全相同时保存为 no-op 不写盘）；自动快照失败则不覆盖原文件。同一目录下还存放手动里程碑版本 `v-<timestamp>.screenplay` 及其 `.meta.json` sidecar（标签、创建时间），手动版本及其 sidecar 永久保留；`listBackups` 读取前迁移清理历史多余自动备份（只留 1 份）；自动快照与手动版本都可由用户删除（自动快照下次真实保存时重新生成）。
- 应用菜单由 `buildAppMenu` 生成，菜单项与命令 ID 从命令目录读取；菜单命令经 `menu:command` 下发。
- 崩溃兜底：主进程 `uncaughtException` / `unhandledRejection`、渲染进程 `render-process-gone` 均记录结构化 error 日志；不退出进程。
- 粗稿文件选择/读取收口在主进程 `MainDraftPicker`：弹系统对话框（或 E2E 环境变量 `SCREENPLAY_E2E_PICK_DRAFT` 注入路径），读取字节后经纯函数 `parseDraftFile` 做扩展名白名单、大小上限、编码探测、NUL/二进制拦截与 DOCX 提取；只回传基础文件名与文本内容，不暴露绝对路径。
- 窗口关闭保护：有待保存内容或保存失败/冲突时，`beforeunload` 阻止卸载并弹出确认。

## 7. 测试分层

| 层级 | 工具 | 重点 | 位置 |
| --- | --- | --- | --- |
| 单元：core | Vitest | 格式黄金样例、错误样例、随机往返；迁移；派生场景/对白组；固定测量表分页快照与 keep 规则；粗稿启发式解析与置信度分级 | `tests/unit/core/`（含 `import/`） |
| 命令：无头编辑器 | Vitest + ProseMirror `EditorState` | 类型转换保留 id/文本、一步撤销；Enter 下一类型表；块内拆分；上下移动；索引 0/中间/末尾插入 | `tests/unit/editor/` |
| 单元：application / shared | Vitest | 用例编排、错误码文案、命令目录、快捷键模型、文件名校验；粗稿选择/导入用例与重名副本 | `tests/unit/application/`、`tests/unit/shared/` |
| 集成 | Vitest + 临时目录 | 项目创建与扫描、原子写、备份轮转、读写失败映射、冲突、IPC 契约、日志与诊断包 | `tests/integration/` |
| 组件 | React Testing Library | 保存状态机、间隙右键插入、块右键转换元素、两菜单互斥、只读不拦截、快捷键提示来自注册表、错误边界与对话框 | `tests/component/` |
| E2E | Playwright `_electron` | 建项目 → 建剧本 → 输入六类元素 → 转换 → 间隙插入 → 撤销/移动 → 保存重开一致 → 导出 PDF | `tests/e2e/` |

# agent.md — 剧本管理项目 AI 设计前置注入文档

> 用途：在 AI 参与本项目的设计、评审、编码或文档维护前注入上下文，约束其产出符合项目原则与长期可维护性。
> 当前阶段：设计阶段（尚无生产代码）｜配套总设计：`剧本管理工具架构设计.md`
> 本文件只放**跨模块、长期有效的规则**；具体格式、版式、交互细节放在对应规范文档中，不在多处重复。

## 0. 规则用法与优先级

**关键词约定**：`必须` / `禁止` = 强制；`应当` = 默认执行，偏离需说明理由；`可以` = 可选；`建议` = 非强制。

**冲突时优先级**：

1. 用户当前明确指令（不得违反数据安全与隐私红线）
2. 本文件 `agent.md`
3. 具体规范（目标位置 `docs/spec/*`；落地前为总设计对应章节）
4. 架构总览与已接受的 ADR
5. 历史对话、示例与旧实现

处理冲突时，**必须显式指出冲突点、影响面和推荐选择**，禁止静默择一执行。用户决定偏离本文件时，必须在交付中标注“规则偏离”以及需要补的测试或文档。

**AI 开始任何设计或修改前必须**：

1. 阅读本文件、总设计，以及任务相关的规范和 ADR。
2. 检查仓库现状，复用已有结构，不重复造内容，不覆盖用户文件。
3. 标出本次会影响的“公共契约”（见 §2.1）和必须同步的文档（见 §4.2）。
4. 信息缺失且会改变核心方案时，先提最少必要问题；不阻塞时采用显式、可逆的默认值，并在输出开头列出假设。

---

## 1. 项目定位与边界

**一句话**：本地优先的桌面剧本管理工具，用显式标签的纯文本 `.screenplay` 管理六类元素（场景标题、动作、角色名、表演提示、对白、转场），按美式电影剧本排版，支持自由增删改、基础快捷键、两行之间右键插入、自动保存与可观测性。

- **技术形态**：Electron + React + TypeScript（strict）+ Vite；编辑内核 ProseMirror；测试 Vitest + Playwright。
- **单一真相源**：项目目录里的 `.screenplay` 文件；正文是一条扁平元素流；场次、对白组、分页均为只读派生，不写回文件。
- **一期范围**：单用户、本地、桌面优先。交付“建项目 → 写六类元素 → 快捷键与右键插入 → 保存重开 → 美式排版预览/PDF → 日志与错误兜底”的完整纵向切片。
- **一期非目标**：实时协作、云同步、账号、修订模式、批注、行内富文本、`.fdx` / `.fountain` 直编、严格分页的可编辑富文本、数据库、多包仓库、插件系统、通用 DI 框架。
- 扩大范围、引入新重型依赖或改变架构分层，必须获得用户明确同意；禁止用“以后可能用得上”为现在增加抽象。

---

## 2. 项目设计原则（强制）

| 原则 | 必须做到 | 禁止 |
| --- | --- | --- |
| **单一职责** | 模型、格式、排版、用例、持久化、UI 各自独立；`core` 只管领域逻辑，`main` 只做特权与 IO，组件只管渲染与交互 | 组件直接读写文件或拼业务规则；`core` 导入 React / Electron / Node；一个模块同时解析、排版、落盘 |
| **显式优于隐式** | 元素类型、格式版本、保存状态、错误码、选项和默认值都显式表达；未知内容报错；派生数据不持久化 | 用大写、缩进、`INT.` 特征猜类型；静默回退、静默丢弃、静默覆盖；隐式全局状态；用 `null` 同时表示“无值”和“失败” |
| **最小可运行 + 可测试** | 先交付最小纵向切片；核心为纯函数；编辑命令可无头测试；每个行为在最低合适层有测试 | 提前做微服务、多包、插件化、通用框架；把不可测的 IO 和随机性塞进核心逻辑 |
| **文档及代码** | 文档与代码同仓库、同变更维护；格式样例即黄金测试夹具；规则可检查、可验证 | 代码已改文档不动；文档示例从未运行/解析；写“适当处理”“尽量保证”这类不可验收的规则 |
| **隔离变化** | 格式变化限于解析/序列化器；外部能力走端口；版式走 `preset`；ProseMirror 与 Electron 被适配层包住 | 为内部小函数造接口；让库类型泄漏到 `core` / `application`；在 UI 散落魔法数字和格式规则 |
| **解耦、适度抽象、可复用** | 一个动作一个命令 ID、所有入口共用注册表；端口只建在会替换的边界；公共能力至少有真实复用场景再抽取 | 过度抽象、层层转发；复制粘贴多份快捷键/标签/错误码；把“复用”做成万能工具库 |

**架构依赖方向**：`core ← application ← renderer`；`main` 只做特权与 IO；`preload` 只做最小桥接；`shared` 只放线类型和纯常量。依赖方向由 ESLint 边界规则在 CI 强制。

---

## 3. API 设计规则

本项目没有 HTTP 后端。这里的 **API** 指：模块公共导出、用例接口、端口接口、preload/IPC 接口、命令注册表、`.screenplay` 格式、错误码与日志事件等所有对外契约。

### 3.1 公共契约清单

以下内容一旦存在，即视为公共契约，修改必须走 §3.6：

- `src/core`、`src/application`、`src/shared` 公开入口导出的类型与函数
- preload 暴露的方法、IPC 通道名、请求/响应结构
- `.screenplay` 语法、标签、属性、转义规则、标准写回格式
- 命令 ID、默认快捷键、右键插入菜单顺序、Enter 下一类型表
- 错误码、日志事件名与字段、诊断包结构
- `LayoutDocument` 与排版 `preset` 字段
- 项目磁盘结构：`project.json`、`scripts/`、`exports/`、`.backup/`、`.trash/`

内部私有辅助函数不是公共契约，不要求写冗长文档，但不得跨层深层导入。

### 3.2 TypeScript 公共 API 通用规则

- **导出与类型**：用具名导出；公共函数显式标注参数和返回类型；领域数据字段用 `readonly`；不修改入参。
- **类型安全**：禁止 `any`；外部输入先用 `unknown`，经 Zod 校验后进入系统；多形态数据用可辨识联合 + 穷尽 `switch`（`assertNever` 收尾）。
- **命名**：函数用动词（`parseScreenplay`、`serializeScreenplay`、`paginate`、`createProject`、`saveScript`）；类型用名词；谓词用 `is` / `has` / `can`；布尔字段用正向语义（`enabled`，不用 `disabled`）；避免自创缩写。
- **参数**：超过两个可选参数必须用命名 `options` 对象；禁止位置布尔参数（如 `save(file, true)`）；时间字段带 `Ms` 后缀；排版坐标/尺寸必须明确单位（字段名或 TSDoc 写明）。
- **空值**：缺失用可选字段 `?`，不同时混用 `null` 与 `undefined`；区分“缺失”和“空字符串/空数组”。
- **纯函数核心**：`core` 禁止 IO、全局可变状态、直接调用 `Date.now()`、`Math.random()`、DOM/Canvas；需要时通过 `Clock`、`IdGenerator`、`measureText` 参数注入。
- **错误模型**：预期失败（格式错误、校验失败、权限不足、冲突）必须返回 `Result<T, E>` 或 `Diagnostic[]`，禁止用异常或返回 `null` 表示；异常只留给 bug 和意外，在边界统一转成 `AppError`。
- **异步边界**：`core` 函数保持同步；异步只出现在用例、端口和 UI 事件处理。耗时外部操作应当支持取消，取消不记为错误。
- **公共文档**：公共 API 必须有 TSDoc，写明用途、关键参数与单位、返回/错误、不变量和副作用；不写复述代码的无意义注释。

### 3.3 分层 API 边界

| 层 | API 形态与规则 |
| --- | --- |
| `core/model` | 只导出只读数据类型、派生函数（`deriveScenes`、`deriveSpeechGroups`）和不变量校验（`assertValidScreenplay`） |
| `core/screenplay-format` | `parseScreenplay(text)` 返回 `ParseResult`，不抛异常；`serializeScreenplay(screenplay)` 输出确定性标准文本；迁移是纯函数链 |
| `core/layout` | `paginate(screenplay, preset, measureText)` 返回 `LayoutDocument`；不依赖 DOM / PDF；所有单位明确 |
| `application/use-cases` | 一个用例只做一件事；依赖端口注入，不导入具体适配器；返回 `Promise<Result<...>>`；不写 JSX、不直接碰 Electron |
| `application/ports` | 接口按领域意图设计（如 `openProject`、`saveScript`），不暴露 `readFile` 这类底层原语；签名里不出现 Node / Electron 类型；每个端口有测试替身 |
| `renderer` | 组件只能调用用例或命令；不直接导入 `fs`、`ipcRenderer`；ProseMirror 类型只存在于 `features/script-editor/editor` 内，经 `mapping.ts` 与领域模型互转 |
| `preload` / IPC | `contextBridge` 只暴露最小命名方法，禁止暴露通用 `invoke(channel, payload)`；入参由主进程用 Zod 校验；禁止传输 Node/Electron 对象和原始堆栈 |
| 命令注册表 | 命令 ID 用 `domain.action`（如 `element.insertBetween`、`element.convert`、`element.moveUp`、`script.save`、`project.open`）；注册表保存 ID、标题、快捷键、菜单可见性和执行函数；快捷键、工具栏、应用菜单、帮助页全部从注册表读取 |

**用例签名示例**：

```ts
interface SaveScriptInput {
  readonly projectId: string;
  readonly scriptId: string;
  readonly text: string;
  readonly expectedStamp: FileStamp;
  readonly traceId: string;
}

function saveScript(
  input: SaveScriptInput,
  deps: { readonly projects: ProjectRepository; readonly logger: Logger },
): Promise<Result<SaveScriptResult, AppError>>;
```

**IPC 通道与响应约定**：

- 通道名用 `domain:action`：`project:open`、`project:create`、`script:save`、`script:list`、`log:append`、`export:pdf`。
- 响应统一为：

```ts
type IpcResponse<T> =
  | { readonly ok: true; readonly value: T; readonly traceId: string }
  | {
      readonly ok: false;
      readonly traceId: string;
      readonly error: {
        readonly code: ErrorCode;
        readonly message: string;
        readonly traceId: string;
        readonly retryable: boolean;
      };
    };
```

- `traceId` 由发起动作的渲染进程生成，贯穿用例、IPC、主进程日志和错误提示，不允许在中途更换。
- 类型和运行时校验同源：合约类型与 Zod schema 放在一起，或由 schema 推导类型，禁止两处各写一份。

### 3.4 持久化与格式 API 规则

- `.screenplay` 是唯一真相源；解析禁止启发式猜类型，未知指令、未知标签、未声明属性、重复 `id` 都返回带行列号的 `Diagnostic`。
- 空元素合法且必须原样保留；禁止自动清理或折叠。
- 标准写回必须确定性：固定头部顺序、固定属性顺序、元素间空一行、UTF-8 无 BOM、LF、末尾换行；转义规则必须可逆。
- 修改语法或属性属于格式变更：必须同时更新解析器、序列化器、诊断、迁移、黄金样例和规范。破坏性变更必须提升 `%screenplay N` 并提供纯函数迁移链；迁移前先备份，不备份不写回。
- 项目磁盘布局中的 `project.json` 只存项目元数据，不缓存剧本列表；剧本列表由扫描 `scripts/*.screenplay` 得到。
- 所有写盘必须经主进程原子写：同目录临时文件 → `fsync` → `rename`。剧本保存时先把**当前修改后的新文本**原子写入唯一自动快照 `.backup/<scriptId>/autosave.screenplay`（覆盖旧单份），再写主文件；自动快照写入失败则 `SAVE_BACKUP_FAILED` 且不覆盖原文件；新旧内容完全相同时保存为 no-op（不写主文件、不更新快照）。手动里程碑版本 `v-*.screenplay` + `.meta.json` sidecar 长期保留，不被自动快照清理。保存结果返回新的 `FileStamp`（`mtimeMs`、`size`，必要时哈希）。
- 预览与 PDF 必须消费同一个 `LayoutDocument`，禁止为导出另写一套缩进或分页规则。

### 3.5 错误、日志与事件 API 规则

- **错误码**：`FORMAT_*`、`FS_*`、`SAVE_*`、`EXPORT_*`、`IPC_*`、`SYSTEM_*` 命名空间 + 大写下划线；唯一、稳定、集中定义在 `application/errors/error-codes.ts`；每个码都有面向用户的可行动文案，并有测试保证无遗漏。
- **AppError / Diagnostic**：`AppError` 包含 `code`、`message`、`traceId`、`retryable`、`cause?`；`Diagnostic` 包含 `severity`、`code`、`message`、`line`、`column`。原始堆栈只进本地日志，不进 UI。
- **日志事件**：用 `domain.action_result` 小写下划线命名，如 `script.save_failed`、`format.parse_failed`、`export.pdf_failed`。标准字段：`ts`、`level`、`event`、`appVersion`、`traceId`、`projectId?`、`scriptId?`、`durationMs?`、`errorCode?`、`err?`。
- **隐私红线**：日志、错误上报、诊断包禁止包含剧本正文、标题、作者、角色名汇总等可识别内容，禁止包含绝对路径、密钥、令牌。
- **远程上报**：默认关闭；仅用户明确开启后，通过 `ErrorReporter` 端口上报未捕获异常、崩溃、重试后仍失败的保存/导出；只允许白名单字段。

### 3.6 API 变更规则

- 变更前必须列出：受影响契约、是否破坏兼容、迁移方案、需要更新的测试和文档。
- 优先增量变更：新增可选字段、新版接口或新版格式；禁止复用旧字段表达新含义，禁止悄悄收紧可接受输入。
- 删除或重命名公共契约必须经用户明确同意，并提供迁移或版本升级方案，更新 ADR 规范与 CHANGELOG。
- 禁止跨层深层导入另一层私有文件；禁止循环依赖；避免会制造循环的“大而全” barrel 文件。
- 任何标签、错误码、命令 ID、快捷键文案、事件名、schema 只能有一个权威定义；其他位置必须引用或由测试校验，不得手抄第二份。

---

## 4. 项目维护规则

### 4.1 目录职责红线

| 路径 | 职责 | 禁止 |
| --- | --- | --- |
| `src/core/**` | 领域模型、格式解析/序列化、排版、派生函数 | 导入 React / Electron / Node / `application`；IO；直接取时间或随机数 |
| `src/application/**` | 用例编排、端口定义、错误与错误码、用户文案映射 | 具体适配器、JSX、直接读文件 |
| `src/main/**` | 主进程入口、IPC、文件系统、原子写、备份、日志落盘、应用菜单 | 剧本业务规则、排版逻辑 |
| `src/preload/**` | 最小 `contextBridge` 暴露 | 业务逻辑、通用 `invoke` 透传 |
| `src/renderer/**` | 页面、特性组件、编辑器适配、组合根、UI 原语 | 直接 `fs` / `ipcRenderer`；在组件里拼业务规则 |
| `src/shared/**` | IPC 线类型、Result 形状、纯常量 | 领域逻辑、导入 `core` 以外的运行时模块 |
| `docs/`、`examples/`、`tests/**` | 规范、ADR、黄金样例、集成与 E2E 测试 | 存放密钥、真实用户剧本、过时规范 |

目录的完整展开见 `剧本管理工具架构设计.md` §5.2；实现阶段按该结构落地。新增顶层目录或移动层边界必须经用户确认并更新架构文档/ADR。

### 4.2 变更流程（AI 必须遵循）

1. **读**：读 `agent.md`、总设计、相关规范/ADR 和现有代码测试。
2. **定界**：说明目标、非目标、受影响层、契约变化、文档联动；多文件或契约变更先给简短计划。
3. **最小改动**：只做与任务相关的修改；不顺手重构无关代码、不全文件重排；大重构与行为变更分开。
4. **同步配套**：同一变更内补齐测试、规范/ADR、黄金样例和 CHANGELOG（用户可见变更）。
5. **验证**：实际运行相关检查并如实报告；没运行的检查必须说明原因，禁止声称“已通过”。
6. **交付**：写明改了什么、契约/文档更新、验证结果、假设、遗留风险。

其他硬性要求：

- 不覆盖、不删除、不重命名用户文件，除非用户明确要求。
- 不复制已有工具函数或组件；先搜索再新增。
- 禁止无理由的 `eslint-disable`；局部禁用必须写原因，禁止整文件关闭规则。
- 不提交被注释掉的代码、调试输出和临时的 `console.log`。

### 4.3 依赖与技术选型

- 引入新依赖前，必须先评估：是否标准库或现有依赖已能完成；维护活跃度、包体、安全性和许可证；是否有更小替代。
- 禁止为几行代码引入整套库，禁止同一职责并存两个库。
- 新运行时依赖、新构建工具、新状态管理/DI/测试框架属于架构变更，必须写清取舍（ADR 草稿或方案对比）并获得用户确认。
- 锁文件必须提交；依赖升级与功能变更分开提交。

### 4.4 代码风格与质量门禁

- TypeScript 开启 `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`；禁止 `any`。
- 命名与格式：文件/目录 kebab-case，React 组件 PascalCase，类型 PascalCase，函数/变量 camelCase；Prettier 统一格式（单引号、分号、尾逗号、printWidth 100）；ESLint 管正确性与边界。
- 注释只解释“为什么、约束、不变量、格式语法”；不复述代码；`core` 公开函数写 TSDoc。
- CI 门禁顺序：`typecheck → lint → unit → integration → e2e`；pre-commit 用 lint-staged 检查暂存文件。
- 禁止跳过或删除失败测试来“变绿”；修复 bug 必须先在能复现它的最低层补回归测试。
- 测试分层：
  - 格式：黄金样例、错误诊断、随机文本往返测试；
  - 排版：固定测量表下的分页与 keep 规则快照；
  - 编辑命令：ProseMirror `EditorState` 无头测试；
  - 持久化：临时目录下的原子写、备份、冲突和失败场景；
  - 全链路：Playwright 覆盖“建项目 → 编辑 → 右键插入 → 保存 → 重开 → 导出 PDF”。
- 性能预算（不提前优化，但改动不得明显破坏）：100 页剧本打开 < 2s；输入响应 P95 < 50ms；自动保存不阻塞输入。

### 4.5 高频变更清单

**新增或修改元素类型**（未来出现第七种类型时）必须逐项完成：

1. `core/model`：`ElementKind` 联合、元素类型、不变量；
2. `core/screenplay-format`：标签映射、解析、序列化、转义与诊断；
3. `core/layout`：缩进/宽高、分页与 keep 规则；
4. `renderer/features/script-editor/editor`：ProseMirror schema 与 `mapping.ts`；
5. `commands` / `shortcuts`：转换命令、插入菜单顺序、Enter 下一类型表、快捷键标签与冲突检查；
6. `tests`：解析往返、排版快照、命令无头测试、E2E 和右键插入用例；
7. 文档：格式、版式、交互规范与黄金样例同步更新。

**修改快捷键或命令**：只改命令注册表与 `keymap.ts`；同步更新菜单、工具栏、帮助页和快捷键文档；测试 `Mod` 的平台映射、冲突和 `Esc` 退出路径；右键插入的键盘等价入口必须保持可用。

**新增端口、IPC、错误码或日志事件**：先定义契约和 Zod schema，再写适配器与测试替身；补契约测试、错误文案测试和可观测性文档；检查不泄露剧本内容、路径和堆栈。

**修改格式、排版或持久化**：必须同时检查迁移、备份、冲突处理、解析失败不覆盖、PDF 字体嵌入和黄金样例；不得只改预览或只改导出其中一端。

### 4.6 数据安全与隐私红线

- 解析失败、版本高于当前应用、外部修改冲突、保存失败时，**禁止静默覆盖或自动写回**；保存失败不得清 dirty 状态。
- 所有写盘只在主进程原子执行；只有真实修改才触发保存（打开、查看、切换预览、关闭对话框不标脏、不写盘；恢复版本内容与当前相同时也不写盘）；每次真实保存前必须先把新文本原子写入唯一自动快照 `.backup/<scriptId>/autosave.screenplay`（只保留这一份自动版本，失败则不覆盖主文件）；所有版本/备份文件必须仍是可直接打开的 `.screenplay` 文件；手动版本 `v-*.screenplay` 与 sidecar 永久保留。
- 禁止自动清理空元素、自动纠正用户内容或把未知标签替换为空。
- 日志与诊断包禁止出现剧本内容、标题、作者、绝对路径；远程错误上报默认关闭，只能显式开启。
- 面向用户的错误不得展示原始堆栈和底层系统错误；必须给出错误码、可行动提示和短 `traceId`。
- Electron 安全基线不可关闭：`contextIsolation: true`、`nodeIntegration: false`、最小 preload、所有 IPC 入参经 Zod 校验；不加载未声明的远程内容。

---

## 5. 文档维护规则

### 5.1 现行与目标文档

**当前已存在**：

- `agent.md`：本文件，AI 前置注入的跨模块规则。
- `剧本管理工具架构设计.md`：设计基线 v0.1，包含格式、模型、目录、交互、排版、持久化、可观测性与测试策略。

**进入实现后按目标结构落地**（`docs/` 是最终规范位置，未创建前不得假定其存在）：

| 文档 | 负责内容 |
| --- | --- |
| `README.md` | 项目是什么、5 分钟启动、常用命令、当前状态 |
| `docs/product/scope-and-acceptance.md` | 一期范围、非目标、验收标准 |
| `docs/architecture/overview.md` | 分层、依赖方向、数据流、端口与适配器 |
| `docs/architecture/decisions/ADR-*.md` | 有取舍的架构决策 |
| `docs/spec/screenplay-format.md` | `.screenplay` 语法、属性、转义、错误、迁移 |
| `docs/spec/us-feature-layout.md` | 美式版式预设、分页与 keep 规则、PDF |
| `docs/spec/editor-and-shortcuts.md` | 元素操作语义、Enter 表、快捷键、右键插入 |
| `docs/ops/observability.md` | 日志事件、字段、错误分类、上报与隐私边界 |
| `docs/development/contributing.md` | 目录约定、代码风格、测试要求、评审清单 |
| `CHANGELOG.md` | 面向用户的版本变更（Added / Changed / Fixed / Security） |

### 5.2 变更联动矩阵（同一次变更内完成）

| 如果改了…… | 必须同步更新 | 必须同步验证 |
| --- | --- | --- |
| 元素类型、格式语法、属性、转义 | `screenplay-format` 规范、`examples/` 黄金样例、架构总设计对应章节（若仍是现行规范） | 解析/序列化往返、错误诊断、迁移测试 |
| 命令、快捷键、右键插入、Enter 行为 | `editor-and-shortcuts` 规范、命令注册表、应用菜单/帮助文案 | 无头命令测试、快捷键冲突测试、相关 E2E |
| 排版预设、分页规则、PDF | `us-feature-layout` 规范 | 固定测量表排版快照、预览/PDF 一致性、字体嵌入冒烟 |
| 分层、目录、端口、IPC 通道或响应结构 | `architecture/overview.md`；有取舍时新增 ADR | 契约测试、边界 lint、集成测试 |
| 错误码、日志事件、字段、诊断包、上报 | `observability` 规范 | 错误码文案覆盖测试、事件字段与脱敏测试 |
| 范围、非目标、验收标准 | `scope-and-acceptance.md` | 对照更新 E2E/MVP 验收清单 |
| 依赖、构建、测试或开发流程 | `contributing.md`；必要时 ADR 与 `agent.md` | CI 配置与本地命令验证 |
| 用户可见行为或安全修复 | `CHANGELOG.md` | 对应层测试 |

### 5.3 文档写作与维护规则

- **语言**：正文用中文；代码标识、格式标签、错误码、命令 ID 用英文；固定使用 §0 的规范关键词。
- **可验证**：规则必须能检查或测试；不能验收的表述标为“建议”，不混进强制条款。禁止“适当处理”“尽量保证”“视情况而定”这类模糊要求。
- **单一来源**：标签、属性、错误码、命令 ID、快捷键文案、事件名在代码或注册表中定义一次；文档优先引用，必须展示时用测试校验一致性，禁止手抄后各自演化。
- **示例可运行**：格式示例必须是能被测试解析的黄金样例（`examples/night-shift.screenplay`）；不能运行的伪代码必须明确标注“伪代码”。
- **同变更更新**：文档更新是 DoD 的一部分，不接受“先合代码，文档以后补”；修改规则后必须清理冲突的旧表述，禁止在同一文档里保留两套互相矛盾的说法。
- **ADR**：一页以内，写清背景、决定、备选方案、后果；已接受的 ADR 不改写历史，被推翻时新建 ADR 并把旧文标为 Superseded。
- **长度控制**：`agent.md` 保持可一次注入的体量，只留跨模块长期规则；细节下沉到 `docs/` 并链接，新增规则优先合并进现有条款，不重复堆叠。
- **安全**：文档和示例禁止出现密钥、真实个人信息、真实用户剧本全文、绝对路径。

---

## 6. AI 协作与设计输出规则

- **设计先行**：涉及契约、格式、分层、依赖或数据安全的改动，先给设计再动手；用户只要设计时，不擅自开始大规模编码。
- **不编需求**：区分“用户要求”“现有规范要求”“合理默认”“待确认问题”；不把推断写成既定事实。
- **最小可逆默认**：信息不足且不阻塞时，选择显式、最小、可逆的方案，并在输出开头列出假设。
- **有取舍就留痕**：影响格式、存储、公共 API、依赖或分层的变化，提供简短取舍说明或 ADR 草稿。
- **设计输出必须覆盖**：
  1. 目标与非目标
  2. 受影响层、文件与数据流
  3. 契约变化（TS API / IPC / 格式 / 命令 / 错误码 / 日志事件）
  4. 边界情况与失败处理（解析失败、保存冲突、权限、崩溃、取消）
  5. 测试与验收方法
  6. 文档 / ADR / 黄金样例更新点
  7. 风险、迁移与回滚
- **诚实报告**：不得虚构测试、构建、性能或兼容性结果；未验证的结论标注“待验证”。

---

## 7. Definition of Done（完成定义）

- [ ] 在 MVP 范围内，或范围扩大已获用户明确同意
- [ ] 遵守分层与依赖方向，未破坏公共契约；如有契约变化，已说明兼容与迁移
- [ ] 在最低合适层补/改了测试；缺陷修复有回归测试；相关门禁实际运行并通过（例外已说明）
- [ ] 对应文档 / 规范 / ADR / 黄金样例 / CHANGELOG 已同步
- [ ] 错误码、日志、`traceId` 与隐私红线已检查，无敏感信息泄漏
- [ ] 无无关重构、无隐藏回退、无未说明的新依赖
- [ ] 交付说明包含：改动摘要、验证证据、假设、遗留风险

---

## 8. 速查红线（不可违反）

1. 不猜元素类型，不静默丢弃或覆盖用户内容。
2. 解析错误、高版本、冲突、保存失败时绝不自动写回。
3. `core` 不碰 React / Electron / Node / IO / 时间 / 随机数。
4. 渲染进程不直接读写文件，不直接使用 `ipcRenderer`。
5. 所有外部输入必须校验；禁止 `any`；禁止跨边界抛原始堆栈。
6. 日志与上报绝不包含剧本正文、标题、作者、绝对路径。
7. 一个命令只注册一次；快捷键、菜单、工具栏不各写一套。
8. 公共契约变更必须同时有兼容/迁移方案、测试和文档。
9. 文档示例必须可验证；禁止文档与实现两套真相。
10. 不提前做协作、云同步、插件化、多包仓库或通用框架。
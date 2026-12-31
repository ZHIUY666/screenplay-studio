# 回收站与恢复规范

本文冻结「应用内回收站」的范围、存储约定、IPC 契约、安全边界与 UI 行为；设计讨论与分阶段记录见 [`docs/development/trash-recovery-design.md`](../development/trash-recovery-design.md)。事件清单见 [`docs/ops/observability.md`](../ops/observability.md)。

## 1. 范围

- 应用内「回收站」可查看并**恢复**被删除的**剧本**与**项目**。
- **只做恢复**，不提供永久清空、自动清理或过期策略；`.trash` 磁盘文件始终保留，由用户手工管理。
- 兼容历史已有的 `.trash` 条目（不要求旧条目迁移）；无法归属、损坏、越界条目在列表中忽略或标记不可恢复。
- 不改变现有删除流程、确认文案与 `.trash` 目录/命名兼容：
  - 剧本删除：`<项目目录>/.trash/<stamp>[-counter]__<原文件名>`（`stamp` 为 base36 毫秒时间戳）；
  - 项目删除：`<父目录>/.trash/<文件夹名>-<stamp>[-counter]`，并从 `projects.json` 注册表移除。

## 2. 项目回收站

### 2.1 回收索引

- 位置：`<userData>/trash-index.json`；**不写项目内文件**。
- 结构：`{ schemaVersion: 1, entries: ProjectTrashIndexEntry[] }`，条目字段：
  - `id`：`trp_<hex>` 不透明 ID；
  - `parentDir`：项目父目录（绝对路径，仅主进程使用）；
  - `trashName`：`<父目录>/.trash` 下的回收目录名；
  - `originalDir`：删除前的项目目录（必须是 `parentDir` 的直接子目录）；
  - `name`：删除时的项目展示名；
  - `deletedAtMs`：删除时间（毫秒）。
- 原子写（临时文件 + rename）、串行写队列；文件缺失或损坏时回退为空表，不阻断删除与列表。
- 日志**不记录**任何路径、回收目录名与项目名。

### 2.2 列表 `project:list-trashed`

- 请求 `{ traceId }` → 响应 `readonly TrashedProjectSummary[]`：
  `{ id, name, deletedAtMs, recoverable }`。
- 合并两类来源：
  1. 索引条目：回收目录仍存在于对应父目录 `.trash` 内，读取 `project.json` 校验；
  2. 历史扫描：对注册表中出现的各项目父目录的 `.trash` 做尽力扫描，用目录名 `<folder>-<stamp>[-counter]` 与 `project.json` 推断名称/时间，生成 `legacy_<sha256(parentDir + '\0' + trashName) 前 24 位>` 作为 `id`。
- 条目缺失/`project.json` 损坏/无法解析：按设计忽略或返回 `recoverable: false`；绝不返回绝对路径。
- 排序：`deletedAtMs` 降序，其次 `name` 升序。

### 2.3 恢复 `project:restore-trashed`

- 请求 `{ trashedId, traceId }` → 响应 `ManagedProjectSummary`（恢复后的项目摘要）。
- 约束：
  - `trashedId` 必须通过 `isSafeTrashedProjectId`；
  - 源路径必须位于记录的父目录 `.trash` 内，拒绝路径穿越/越界；
  - `originalDir` 必须是 `parentDir` 的直接子目录；
  - 原目录不存在：移回原目录；原目录已存在：自动生成不冲突目录名（`<原文件夹名>-恢复`、`<原文件夹名>-恢复-2`…），**绝不覆盖**；
  - 移回后注册回项目注册表、移除索引条目（历史条目恢复后同样注册，最新索引若存在对应条目则移除）；
  - 失败返回明确错误且不丢条目、不留下半恢复状态（移动失败回滚）。
- 恢复后首页项目列表刷新可见并可直接打开。

## 3. 剧本回收站

### 3.1 列表 `script:list-trashed`

- 请求 `{ dir, traceId }` → 响应 `readonly TrashedScriptSummary[]`：
  `{ trashName, originalFileName, deletedAtMs, sizeBytes, recoverable }`。
- 扫描 `<项目目录>/.trash`（目录不存在返回空列表）；条目名解析规则 `<stamp>[-counter]__<originalFileName>`：
  - 仅接受安全 `.screenplay` 文件名（`isSafeScriptFileName`），单层、不含 `..`、不以 `.` 开头；
  - `deletedAtMs` 优先使用 base36 可解码的 `stamp`，否则取文件 `mtimeMs`；
  - 非法、越界、非 `.screenplay`、目录条目忽略；
  - 排序：`deletedAtMs` 降序、`originalFileName` 升序、`trashName` 升序。
- 不含绝对路径。

### 3.2 恢复 `script:restore-trashed`

- 请求 `{ dir, trashName, traceId }` → 响应 `ScriptSummary`（恢复后的剧本条目信息）。
- 约束：
  - `trashName` 必须通过 `isSafeScriptTrashFileName` 且可解析；源文件必须存在且位于项目 `.trash` 内；
  - 目标目录为 `<项目目录>/scripts/`；若同名已存在，自动生成不冲突文件名（`<base>-恢复.screenplay`、`<base>-恢复-2.screenplay`…，受 `MAX_SCRIPT_FILE_NAME_LENGTH` 限制并保持 `.screenplay` 后缀），**绝不覆盖**；
  - 源缺失/非法返回明确错误，不破坏现状；
  - 恢复后剧本可被正常读取/扫描，返回 `ScriptSummary`。
- 恢复动作**不切换当前文档**、不调用离开保护，不干扰未保存编辑；成功后仅刷新剧本列表与回收站。

## 4. 分层与 IPC 契约

- 遵循 `core / application / renderer` 分层：`core/trash/trash-names.ts` 为纯解析；主进程只做 IO；用例层负责校验、错误映射与脱敏日志；渲染层只消费结果与可读文案。
- IPC 通道（全部 Zod `strictObject`，preload 命名桥接，fake bridge/services 同步）：

| 通道 | 请求 | 响应 | preload 方法 |
| --- | --- | --- | --- |
| `project:list-trashed` | `{ traceId }` | `readonly TrashedProjectSummary[]` | `project.listTrashed` |
| `project:restore-trashed` | `{ trashedId, traceId }` | `ManagedProjectSummary` | `project.restoreTrashed` |
| `script:list-trashed` | `{ dir, traceId }` | `readonly TrashedScriptSummary[]` | `script.listTrashed` |
| `script:restore-trashed` | `{ dir, trashName, traceId }` | `ScriptSummary` | `script.restoreTrashed` |

- 输入校验：`trashedId` 用 `isSafeTrashedProjectId`；`trashName` 用 `isSafeScriptTrashFileName`；非法载荷由 IPC 契约拒绝为 `IPC_INVALID_PAYLOAD`。
- 错误复用现有 `FS_*` / `SYSTEM_INVALID_INPUT` / `IPC_UNAVAILABLE` 等并映射可读文案；不向渲染层暴露堆栈或绝对路径。

## 5. 日志事件与隐私

新增事件（级别与字段见 observability 文档）：

- `project.restored`（info，可带 `projectId`、`durationMs`）
- `project.restore_failed`（按 `levelForRepoError`，带 `errorCode`）
- `project.trash_list_failed`（按 `levelForRepoError`，带 `errorCode`）
- `script.restored`（info，可带 `scriptId`、`durationMs`）
- `script.restore_failed`（按 `levelForRepoError`，带 `errorCode`）
- `script.trash_list_failed`（按 `levelForRepoError`，带 `errorCode`）

**绝不记录**路径、父目录、回收目录名、回收条目名、原文件名、项目名、标题或正文。

## 6. UI 行为与可访问性

- 首页（WelcomePage）：
  - 入口按钮 `trash-button`；对话框 `project-trash-dialog`；
  - 加载 `project-trash-loading`、错误 `project-trash-error` + 重试 `project-trash-retry-button`、空态 `project-trash-empty`、列表项 `project-trash-item`、恢复按钮 `project-trash-restore-button`、动作错误 `project-trash-action-error`、关闭 `project-trash-close-button`；
  - 列表展示名称、删除时间、可恢复状态；不可恢复项禁用恢复并说明；
  - 恢复成功：toast「已恢复项目」，刷新回收站列表与首页项目列表；回收站对话框保持打开。
- 剧本编辑台：
  - 侧栏底部入口按钮 `script-trash-button`；对话框 `script-trash-dialog`；
  - 加载 `script-trash-loading`、错误 `script-trash-error` + 重试 `script-trash-retry-button`、空态 `script-trash-empty`、列表项 `script-trash-item`、恢复按钮 `script-trash-restore-button`、动作错误 `script-trash-action-error`、关闭 `script-trash-close-button`；
  - 列表展示原文件名、删除时间、大小/可恢复状态；
  - 恢复成功：toast「已恢复剧本」，刷新回收站与剧本列表，不切换当前文档。
- 对话框沿用现有安全 `Dialog` 样式：`max-height` 限制、`.dialog-body` 滚动、footer 固定，长列表不溢出。

## 7. 测试与验收

- 单元：回收条目名解析（base36 stamp、counter、非法/非剧本/路径穿越）、索引原子写/串行/损坏回退、路径安全校验。
- 集成：临时项目 + 临时祖先目录覆盖删剧本→列回收→恢复/同名冲突自动重命名；删项目→索引→恢复→重新注册；旧 `.trash` 条目兼容；非法/缺失条目忽略或标记不可恢复；失败不丢条目。
- 组件：回收站空态/列表/恢复回调/错误态/不可恢复项/关闭；不切换当前文档。
- E2E：删剧本→回收站恢复→剧本回列表并可打开；首页删项目→回收站恢复→首页可见可打开；同时回归现有删除/导入路径。
- 门禁：`npm run verify`、`npm run build`、全量 Playwright E2E。

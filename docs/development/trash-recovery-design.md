# 回收站恢复功能设计（冻结）

> 状态：已冻结（实现与测试必须遵循本文件的接口、命名与验收边界）。
> 范围：应用内「回收站」查看并恢复被删除的剧本与项目；只做恢复，不做永久清空、自动清理或旧 `.trash` 条目迁移。

## 1. 目标与边界

- 删除行为完全保留现状：
  - 删除剧本：`fs-project-repository.deleteScript` 将 `scripts/<fileName>` 移入 `<project>/.trash/<stamp>[-counter]__<originalFileName>`。
  - 删除项目：`fs-project-catalog.trashProject` 将项目目录移入 `<parentDir>/.trash/<folderName>-<stamp>[-counter]`，并从 `projects.json` 移除注册。
- 回收站只负责**列出**与**恢复**；不删除 `.trash` 内文件，不做定时清理，不改变已有删除确认文案与现有 `.trash` 命名规则。
- 兼容历史已有 `.trash` 条目：通过扫描与推断恢复，不要求预先迁移或建立索引。
- 分层：`core`（纯解析/校验）→ `application`（端口 + 用例 + 日志）→ `main`（文件系统适配器 / 索引 / IPC handler）→ `renderer`（IPC 适配器 / UI）。主进程只做 IO，业务规则不散落到 UI。
- 不新增 npm 依赖，不修改 `.screenplay` / `.storyboard` 数据格式、Gold 样例、MCP/Agent 契约与插件逻辑。

## 2. 数据契约（`src/shared/types.ts`）

```ts
/** 回收站中的项目摘要（由 trash-index.json 与父目录 .trash 扫描派生，只回传本地 UI）。 */
export interface TrashedProjectSummary {
  /** 不透明标识：索引条目 id（`trp_*`）或历史条目推断 id（`legacy_*`）。 */
  readonly id: string;
  readonly name: string;
  readonly deletedAtMs: number;
  /** 回收目录存在且可解析 project.json 时为 true；损坏项为 false（列表可见但禁止恢复）。 */
  readonly recoverable: boolean;
}

/** 回收站中的剧本摘要（由项目 .trash 扫描派生）。 */
export interface TrashedScriptSummary {
  /** `.trash` 中的实际文件名（`<stamp>[-counter]__<originalFileName>`），恢复时作为定位键。 */
  readonly trashName: string;
  readonly originalFileName: string;
  readonly deletedAtMs: number;
  readonly sizeBytes: number;
  readonly recoverable: boolean;
}
```

- 新增 `src/shared/file-name.ts` 校验：
  - `isSafeTrashedProjectId(id)`：`/^(?:trp|legacy)_[A-Za-z0-9_-]{1,80}$/`。
  - `isSafeScriptTrashFileName(trashName)`：单层文件名（不含 `/`、`\`、`..`、不以 `.` 开头），匹配
    `/^[A-Za-z0-9]+(?:-\d+)?__.+$/`，且 `__` 之后部分通过 `isSafeScriptFileName`。
- 新增纯解析 `src/core/trash/trash-names.ts`：
  - `parseScriptTrashName(trashName): { originalFileName: string; deletedAtMs: number | null } | null`
    - 以第一个 `__` 切分；前缀匹配 `^([A-Za-z0-9]+)(?:-(\d+))?$`；后缀必须通过 `isSafeScriptFileName`。
    - 前缀按 base36 解码为 `deletedAtMs`（`Number.isFinite` 且 > 0 才有效，否则 `null`，调用方回退 `mtimeMs`）。
  - `parseProjectTrashName(trashName): { folderName: string; deletedAtMs: number | null } | null`
    - 从末尾解析 `-<stamp>` 与可选 `-<counter>`（stamp 为 `[A-Za-z0-9]+`，counter 为纯数字），剩余前缀作为 `folderName`（非空且无路径分隔符）；无法归属返回 `null`；stamp 同样尽力 base36 解码为 `deletedAtMs`，否则 `null`。
  - 纯函数、无 IO，供主进程适配器与单测共用。

## 3. 项目回收站

### 3.1 回收索引（`<userData>/trash-index.json`）

新增 `src/main/project-registry/project-trash-index.ts`：

```ts
export const TRASH_INDEX_SCHEMA_VERSION = 1 as const;

export interface TrashedProjectEntry {
  readonly id: string;          // `trp_*`，创建时生成
  readonly parentDir: string;   // 项目父目录绝对路径
  readonly trashName: string;   // `<parentDir>/.trash` 下的目录名（单层 basename）
  readonly originalDir: string; // 删除前的项目绝对路径
  readonly name: string;        // 删除前展示名称（project.json 的 name，缺失回退文件夹名）
  readonly deletedAtMs: number;
}

export interface ProjectTrashIndexStore {
  list(): readonly TrashedProjectEntry[];
  add(entry: TrashedProjectEntry): void;
  remove(id: string): void;
  /** 等待串行落盘链完成；写失败内部吞掉不 reject（与 ProjectRegistryStore 一致）。 */
  flush(): Promise<void>;
}

export function createProjectTrashIndexStore(filePath: string): ProjectTrashIndexStore;
```

- 文件结构 `{ schemaVersion: 1, entries: TrashedProjectEntry[] }`，经 `atomicWriteFile` 串行原子写（内存缓存为权威值，读写失败/JSON 损坏/版本不符回退空表，不抛异常）。
- 加载时过滤字段类型非法、`id` 非法、`trashName` 含路径分隔符/为 `.`/`..` 的条目；`parentDir`/`originalDir` 非空字符串。
- `fs-project-catalog` 依赖新增（均向后兼容可选，现有测试可不传）：
  - `trashIndex?: ProjectTrashIndexStore`
  - `newTrashId?: () => string`（默认生成 `trp_<hex>`；测试可注入确定性 id）。
- `main.ts` 创建 `createProjectTrashIndexStore(path.join(userDataDir, 'trash-index.json'))` 并注入 catalog。不得在日志中记录索引路径或项目绝对路径。

### 3.2 `trashProject` 扩展

- 保持现有移动逻辑与返回值 `TrashProjectPayload` / 命名规则不变。
- 目录确实被移入 `.trash` 后：读取移动后目录 `project.json` 的 `name`（失败回退原文件夹名），向索引追加
  `{ id, parentDir: root, trashName, originalDir: resolved, name, deletedAtMs }`，再 `registry.remove`。
- 目录本就不存在 / 非目录：仅移除注册记录，返回 `{ trashed: false }`，不写索引。
- 索引写入失败不撤销已完成的移动，也不影响返回成功。

### 3.3 `listTrashedProjects`

请求 `{ traceId }` → 响应 `readonly TrashedProjectSummary[]`。

1. **索引条目**：校验 `parentDir` 绝对且非根目录、`trashName` 为单层 basename；拼接 `resolve(parentDir, '.trash', trashName)` 并再次确认位于 `<parentDir>/.trash` 内（防穿越）。目录不存在则忽略；存在则读 `project.json`：
   - 合法：`recoverable: true`，`name` 取 manifest.name，`deletedAtMs` 取条目值（非法回退目录 mtime）；
   - 损坏/缺失 `project.json`：`recoverable: false`，`name` 取条目记录名或文件夹名，仍列出。
2. **历史未索引条目**：收集父目录集合 = 注册表所有项目目录的 `dirname` + 索引条目的 `parentDir`（去重、规范化）。逐一读取 `<parent>/.trash` 中目录项，跳过已由索引覆盖的目录名；用 `parseProjectTrashName` 推断 `folderName`/删除时间，`originalDir = join(parentDir, folderName)`；读内部 `project.json`，合法则 `recoverable: true`（name 取 manifest.name），损坏则 `false`（name 取 folderName）；无法解析名称的条目忽略。无法从任何已注册父目录归属的 `.trash` 不扫描。
   - 历史条目 id：`legacy_<sha256(parentDir + '\0' + trashName) 前 24 位 hex>`（确定性，保留稳定即可）。
   - `deletedAtMs`：解析值非空用解析值，否则用目录 `mtimeMs`。
3. 结果按 `deletedAtMs` 降序、`name` 升序；同路径按索引优先去重。读取 `.trash` 失败（ENOENT）返回空列表；其它整体读取错误返回 `FS_READ_FAILED`。

### 3.4 `restoreTrashedProject`

请求 `{ trashedId, traceId }` → 响应 `ManagedProjectSummary`。

1. 通过上述索引 + 历史扫描解析出对应 `trashedId` 的候选；找不到返回 `FS_NOT_FOUND`。
2. 校验：
   - `trashName` 为安全单层名；源目录必须位于 `<parentDir>/.trash` 内且仍存在为目录；否则 `FS_INVALID_PATH` / `FS_NOT_FOUND`。
   - `originalDir` 必须为 `parentDir` 的直接子目录且不等于 `parentDir`（规范化后比较）；否则 `FS_INVALID_PATH`。
   - 源目录 `project.json` 合法（`parseProjectManifest`）；非法返回 `SYSTEM_PROJECT_INVALID`，不移动、不删索引。
3. 目标目录：若 `originalDir` 不存在则直接用；若已存在则在同一 `parentDir` 下依次尝试 `<原文件夹名>-恢复`、`<原文件夹名>-恢复-2`、`-3`…（不覆盖任何已有路径）。目标路径必须在 `parentDir` 内。
4. 将源目录 `rename` 到目标目录；失败映射 `mapWriteError` 并保留索引条目。
5. 以目标目录注册回项目注册表（`inspectProject` 成功、`registry.register`，保留/刷新名称与时间），返回 `ManagedProjectSummary`；若注册失败则将目录移回原 `.trash` 位置并保留索引，返回明确错误。
6. 成功后从回收索引移除该条目（若为索引条目；历史无索引则无需移除）。任何失败不得丢失索引条目或磁盘目录（已移动失败时回滚）。

## 4. 剧本回收站

`ProjectRepository` 端口新增：

```ts
export interface ListTrashedScriptsRepoInput { readonly dir: string; readonly traceId: string; }
export interface RestoreTrashedScriptRepoInput {
  readonly dir: string;
  readonly trashName: string;
  readonly traceId: string;
}
listTrashedScripts(input: ListTrashedScriptsRepoInput): Promise<Result<readonly TrashedScriptSummary[]>>;
restoreTrashedScript(input: RestoreTrashedScriptRepoInput): Promise<Result<ScriptSummary>>;
```

### 4.1 `listTrashedScripts`

- 读取 `<project>/.trash`；不存在返回空列表；非目录/读取失败按 `mapReadError`。
- 仅处理普通文件条目（目录跳过）：`parseScriptTrashName(name)` 失败或 `isSafeScriptTrashFileName(name)` 不通过一律忽略（非法/越界/非 `.screenplay` 条目不出现在列表）。
- `stat` 条目：`deletedAtMs` 先用解析值，否则用 `mtimeMs`；`sizeBytes = size`；`recoverable = info.isFile()`（非常规文件跳过）。
- 按 `deletedAtMs` 降序，其次 `originalFileName` 升序、`trashName` 升序。

### 4.2 `restoreTrashedScript`

1. 校验 `isSafeScriptTrashFileName(trashName)`，失败 `FS_INVALID_PATH`；`safeJoin(trashDir, trashName)` 必须位于项目 `.trash` 内；源必须存在且为普通文件，否则 `FS_NOT_FOUND`。
2. 解析原文件名（`parseScriptTrashName`；解析失败但安全名时回退截取 `__` 后部分）；确保 `isSafeScriptFileName`。
3. 目标文件名：`scripts/<originalFileName>` 不存在则直接用；同名已存在则生成 `<base>-恢复.screenplay`、`<base>-恢复-2.screenplay`…（`base` 为去 `.screenplay` 的原文件名，保持合法长度/字符；使用不冲突命名，不覆盖）。
4. `rename` 到目标文件；失败映射 `mapWriteError`，源与 `.trash` 不变。
5. 读取目标文件内容（`utf8`）生成 `ScriptSummary`（复用现有 `summarize`/`ensureScriptSummary` 口径：`fileName` 为恢复后的实际文件名，解析 `scriptId`/`title`/`wordCount`），返回该 `ScriptSummary`；确保随后的 `listScripts` 可正常扫描到。
6. 源缺失、非法、rename 失败均返回明确错误，不删除/破坏 `.trash` 其它文件。

## 5. IPC 与端口契约

### 5.1 IPC 通道（`src/shared/ipc.ts` / `contract.ts` / `preload.ts` / `bridge.ts`）

| 通道 | 请求 | 响应 |
| --- | --- | --- |
| `project:list-trashed` | `{ traceId }` | `readonly TrashedProjectSummary[]` |
| `project:restore-trashed` | `{ trashedId, traceId }` | `ManagedProjectSummary` |
| `script:list-trashed` | `{ dir, traceId }` | `readonly TrashedScriptSummary[]` |
| `script:restore-trashed` | `{ dir, trashName, traceId }` | `ScriptSummary` |

- 全部使用 `z.strictObject`；`trashedId` 用 `isSafeTrashedProjectId` 校验，`trashName` 用 `isSafeScriptTrashFileName` 校验，`dir` 为现有 `dirString`，`traceId` 为现有 `traceId`。
- preload 命名桥接：
  - `project.listTrashed({ traceId })` → `project:list-trashed`
  - `project.restoreTrashed({ trashedId, traceId })` → `project:restore-trashed`
  - `script.listTrashed({ dir, traceId })` → `script:list-trashed`
  - `script.restoreTrashed({ dir, trashName, traceId })` → `script:restore-trashed`
- `IpcDispatcherDeps` 继续复用 `projects` / `catalog`，新增 `project:list-trashed`/`project:restore-trashed` 路由到 `catalog`，`script:list-trashed`/`script:restore-trashed` 路由到 `projects`。
- 同步更新 `tests/fixtures/fake-bridge.ts`（override 类型与默认实现）、`tests/fixtures/fake-services.ts`、`tests/fixtures/application-fakes.ts`（FakeProjectRepository / FakeProjectCatalog）。
- renderer 适配器 `IpcProjectCatalog` / `IpcProjectRepository` 与 `UseCases`（`use-cases.ts` + `bindUseCases`）新增方法：
  - `listTrashedProjects()` → `Promise<Result<readonly TrashedProjectSummary[]>>`
  - `restoreTrashedProject({ trashedId })` → `Promise<Result<ManagedProjectSummary>>`
  - `listTrashedScripts(dir)` → `Promise<Result<readonly TrashedScriptSummary[]>>`
  - `restoreTrashedScript({ dir, trashName })` → `Promise<Result<ScriptSummary>>`

### 5.2 应用端口签名

`ProjectCatalog` 新增：

```ts
listTrashedProjects(input: { traceId: string }): Promise<Result<readonly TrashedProjectSummary[]>>;
restoreTrashedProject(input: { trashedId: string; traceId: string }): Promise<Result<ManagedProjectSummary>>;
```

`ProjectRepository` 新增第 4 节两个方法。错误码全部复用既有 `FS_*` / `SYSTEM_*`，不新增错误码；UI 直接展示 `AppError.message`（经既有 `user-messages` 映射）。

### 5.3 日志事件（`docs/ops/observability.md` 同步）

新增白名单事件（只允许 `traceId`、`projectId`、`scriptId`、`durationMs`、`errorCode`、`err`）：

| 事件名 | 级别 | 说明 |
| --- | --- | --- |
| `project.restored` | info | 项目从回收站恢复并重新注册成功（带 `projectId`、`durationMs`） |
| `project.restore_failed` | warn / error | 项目恢复失败（`levelForRepoError`），带 `errorCode` |
| `project.trash_list_failed` | warn / error | 列出回收站项目失败，带 `errorCode` |
| `script.restored` | info | 剧本从回收站恢复成功（带 `scriptId`、`durationMs`） |
| `script.restore_failed` | warn / error | 剧本恢复失败（`levelForRepoError`），带 `errorCode` |
| `script.trash_list_failed` | warn / error | 列出回收站剧本失败，带 `errorCode` |

严禁记录项目绝对路径、回收目录名、原文件名、剧本标题、正文、索引路径或 `.trash` 路径。恢复用例在成功/失败时记录对应事件；校验拒绝（如非法 trashedId / trashName）映射为 `SYSTEM_INVALID_INPUT` 或 `FS_INVALID_PATH`，同样不记录原始参数。

## 6. UI 与交互

### 6.1 首页项目回收站（`WelcomePage`）

- 标题区「打开项目…」旁新增 `Button`：`testId="trash-button"`，文案「回收站」，与现有按钮同尺寸风格。
- 点击打开 `Dialog`：`testId="project-trash-dialog"`，标题「回收站」，`size="form"`，`onClose` 关闭；footer 固定含 `Button testId="project-trash-close-button"`（文案「关闭」）。body 长列表滚动（沿用 `.dialog-body { overflow-y: auto }` 与 `.dialog` `max-height`，可加局部 `max-height` 样式，不溢出）。
- 打开时调用 `services.useCases.listTrashedProjects()`：
  - 加载态：`data-testid="project-trash-loading"`（「正在加载回收站…」）；
  - 失败态：`ErrorBanner` 或 `role="alert"` 文本，`data-testid="project-trash-error"`，带「重试」`testId="project-trash-retry-button"`；
  - 空态：`data-testid="project-trash-empty"`（「回收站中没有项目」）；
  - 列表：每项 `data-testid="project-trash-item"`、`data-trashed-id={id}`，展示项目名、删除时间（`toLocaleString()`）、状态「可恢复」/「不可恢复」；恢复按钮 `data-testid="project-trash-restore-button"`，`disabled={busy || !recoverable}`。
- 点击恢复：置忙，调用 `restoreTrashedProject({ trashedId })`；成功 → 关闭忙碌、从列表移除/重新拉取回收站列表、调用首页 `reload()` 刷新项目卡片、toast「已恢复项目」；失败 → 对话框内显示 `data-testid="project-trash-action-error"`（或 toast error），保留条目。恢复后首页项目列表可见并可打开（对话框保持打开，用户关闭后或刷新后可见）。
- 对话框打开/关闭不改变当前选中项目与加载状态。

### 6.2 编辑台剧本回收站（`WorkspacePage`）

- 侧栏底部 `.ws-sidebar-footer` 在「新建剧本 / 导入剧本…」旁/下方新增 `Button size="sm"`：`testId="script-trash-button"`，文案「回收站」；禁用条件：`bridge` 缺失、busy？不因当前活跃文档未保存而禁用（只读/恢复不触发离开文档）。
- 点击打开 `Dialog`：`testId="script-trash-dialog"`，标题「剧本回收站」，`size="form"`，footer 固定 `Button testId="script-trash-close-button"`（「关闭」）；body 内列表滚动。
- 打开时调用 `listTrashedScripts(dir)`：
  - 加载态 `script-trash-loading`；
  - 失败态 `script-trash-error` + `script-trash-retry-button`；
  - 空态 `script-trash-empty`（「当前项目没有已删除的剧本」）；
  - 列表项 `data-testid="script-trash-item"`、`data-trash-name={trashName}`，展示原文件名、删除时间、大小（`B`/`KB`）与状态；恢复按钮 `data-testid="script-trash-restore-button"`。
- 点击恢复：置忙，调用 `restoreTrashedScript({ dir, trashName })`；成功 → 刷新回收站列表 + `refreshScripts()` 刷新侧栏剧本列表 + toast「已恢复剧本」；**不切换当前文档、不调用 `prepareToLeaveCurrent`、不重置未保存编辑内容**；若当前没有激活剧本保持空态或仅刷新列表（不自动打开恢复项）。恢复后侧栏出现恢复后的文件名（同名冲突时为 `-恢复` / `-恢复-2` 等），可点击打开。失败 → 对话框内 `script-trash-action-error`，条目保留。
- 窄屏/抽屉模式与现有侧栏布局兼容，新增按钮不破坏滚动与底部布局；不显示绝对路径。

## 7. 测试与验收

### 7.1 单元

- `tests/unit/core/trash/trash-names.test.ts`：剧本条目解析（正常 / 计数器 / 多 `__` 名称 / 非法前缀 / 非 `.screenplay` / 路径穿越）、项目条目解析（普通 / 计数器 / 名称含 `-` / 无法归属）、base36 时间解码与无效回退。
- `tests/unit/main/project-trash-index.test.ts`（或 integration）：原子读写、`add/remove/flush`、损坏 JSON / schemaVersion 不符 / 非法条目回退空表。

### 7.2 集成（临时目录 + 临时祖先目录）

- 剧本仓库：删剧本 → `listTrashedScripts` 返回原名/删除时间/大小/可恢复；恢复回 `scripts/` 并返回正确 `ScriptSummary`，随后 `listScripts` 可见；同名已存在 → 自动恢复名（`-恢复` / `-恢复-2`）且原文件不被覆盖；非法条目/子目录/非 `.screenplay` 被忽略；源缺失恢复错误且不破坏其它条目。
- 项目目录：`trashProject` 移动并写入 `trash-index.json`；`listTrashedProjects` 返回名称/时间/可恢复；`restoreTrashedProject` 移回原路径、注册回 `projects.json`、移除索引并返回摘要，`listProjects` 可见；原路径已存在 → 自动 `-恢复` 目录且不覆盖；历史未索引 `.trash/<folder>-<stamp>` 可通过已注册父目录扫描列出并恢复；损坏 `project.json` 显示不可恢复；缺失目录忽略；篡改/越界 `trashName` 或 `originalDir` 被拒绝且不移动；`trash-index.json` 损坏回退空表。
- IPC 契约：4 个新通道合法 payload 通过 Zod、非法 `trashedId`/`trashName` / 未知字段被拒绝、dispatcher 路由到对应端口；preload/fake bridge 方法存在。

### 7.3 组件

- 首页项目回收站：空态、加载态、列表（名称/时间/状态/按钮禁用）、恢复回调与刷新、错误态与重试。
- 编辑台剧本回收站：空态、加载/错误态、列表（文件名/时间/大小）、恢复回调刷新剧本列表且不改变当前活动文档/未保存内容、恢复失败错误展示。

### 7.4 E2E（Playwright）

- 项目回收站：创建/打开项目后从首页删除项目（移入 `.trash`）→ 首页打开回收站 → 可见条目 → 点击恢复 → 关闭对话框后项目卡片重新可见且可打开（项目 `scripts` 内容仍在）。
- 剧本回收站：打开含剧本项目 → 删除一个剧本 → 侧栏打开回收站 → 可见条目 → 恢复 → 侧栏出现剧本并可打开；若另一剧本处于编辑中，恢复不切换当前文档。
- 全量 `npm run verify`（typecheck + lint + Vitest）、`npm run build`、全量 Playwright E2E 均通过；不 `git commit`、不 `pack:win`。

## 8. 文档同步

- 新增 `docs/spec/trash.md`（用户可见行为、命名、边界、错误）。
- 更新 `docs/architecture/overview.md`（回收站/trash-index 存储与端口）、`docs/ops/observability.md`（6 个事件与隐私边界）、`docs/product/scope-and-acceptance.md`（验收项）、`docs/development/implementation-parts.md`、`README.md`、`CHANGELOG.md`，以及本设计文档末尾「实施结果」。

## 9. 实施结果（2026-12-31）

- **已按冻结设计落盘**：`src/core/trash/trash-names.ts`；`src/shared/file-name.ts`（`isSafeScriptTrashFileName` / `isSafeTrashedProjectId`）；4 个 IPC 通道（`project:list-trashed` / `project:restore-trashed` / `script:list-trashed` / `script:restore-trashed`）贯通 shared ipc/bridge、main contract/handlers、preload、application ports/use-cases、renderer 适配器与 `use-cases` 绑定；6 个日志事件（`project.restored` / `project.restore_failed` / `project.trash_list_failed` / `script.restored` / `script.restore_failed` / `script.trash_list_failed`）。
- **项目回收站**：`project-trash-index.ts`（`<userData>/trash-index.json`、`schemaVersion: 1`、原子写/串行/损坏回退空表）；`FsProjectCatalog.trashProject` 保留既有移动/命名并写索引；`listTrashedProjects` 合并索引与注册表父目录 `.trash` 历史扫描（`legacy_*` id，兼容旧条目）；`restoreTrashedProject` 校验 `.trash` 内路径与父目录直接子目录，冲突自动 `-恢复` / `-恢复-2` 不覆盖，回滚保护、重新注册、移除索引；`main.ts` 创建并注入索引。首页 `trash-button` + `project-trash-dialog`（加载/错误重试/空态/列表/恢复/动作错误/关闭，恢复成功保持对话框打开并 toast + `reload()`）。
- **剧本回收站**：`FsProjectRepository.listTrashedScripts` / `restoreTrashedScript`（扫描 `.trash`、双重安全名校验、base36 stamp 或 mtime、排序按设计、同名冲突 `-恢复` / `-恢复-2`、不覆盖、不切换当前文档）；编辑台侧栏底部 `script-trash-button` + 独立 `ScriptTrashDialog`（`script-trash-dialog`，加载/错误重试/空态/列表/恢复/动作错误/关闭，恢复成功 toast + 刷新回收站与侧栏列表）。
- **未变更项**：现有删除流程/确认文案、`.trash` 命名兼容、Gold 样例、`.screenplay`/`.storyboard` 数据格式、MCP/Agent 契约与插件逻辑均未改动；不永久清空/自动清理 `trash`。
- **测试**：单元/集成/组件/E2E 均按 §7 落盘（另补 `tests/unit/application/project/trash-recovery.test.ts` 覆盖 4 个用例与脱敏日志）。`npm run verify`：typecheck + eslint + Vitest **153 文件 / 1407 用例**通过（lint 0 error，仅 2 条既存 `agent-panel` 告警）；`npm run build` 成功；全量 Playwright E2E **69 条**全部通过（3.7m）。

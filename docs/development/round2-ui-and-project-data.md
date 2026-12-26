# Round 2 实施单：UI 优化 + 项目数据管理系统

> 状态：本轮执行单（用户明确指令驱动）｜日期：2026-12-26
> 依据：`docs/ui/ui-design-system.md`（v1.1）、`docs/ui/美式电影剧本管理项目设计.png`、`docs/ui/美式电影剧本管理项目设计2.png`

## 1. 范围与默认假设

**用户要求**：继续用 subagent 优化 UI，并新增一套用于管理剧本项目的数据管理系统。

**采用的最小可逆方案（不引入新依赖）**：

- 数据管理系统 = 主进程本地项目目录注册表（`<userData>/projects.json`，原子写）+ 项目管理用例 / IPC / 渲染端首页「我的项目」+ 编辑页侧栏项目切换。
- 不引入 SQLite 等数据库依赖；`project.json` 与 `scripts/*.screenplay` 仍是各自唯一真相源，注册表只保存 `dir / name / createdAtMs / lastOpenedAtMs`，剧本数、字数、修改时间在 `listProjects` 时由目录扫描派生，不缓存进 `project.json`。
- 删除项目采用非破坏方式：把项目文件夹移动到**父目录**的 `.trash/<文件夹名>-<时间戳>/`，再从注册表移除；磁盘目录已不存在时仅移除注册表记录。日志不记录绝对路径。
- UI 按 `docs/ui/ui-design-system.md` 落地：暖纸墨 token、项目首页、编辑页顶栏/侧栏/状态栏/稿纸/间隙菜单、弹窗与菜单原语。受现有测试与功能约束，保留所有既有业务功能（历史备份、诊断、分页预览、冲突/修复视图等），仅调整其入口与视觉。
- 不新增 npm 依赖：图标使用内置单色线性 SVG（`stroke="currentColor"`，线宽 1.75）；字体沿用本地字体栈回退（不打包新字体文件）。

**规则偏离记录**：`AGENT.md` §1 把数据库列为一期非目标；本轮由用户当前指令扩展为「本地项目数据管理（JSON 注册表，非数据库）」，需在 `scope-and-acceptance.md` 与 ADR 记录。UI 规范建议 CSS Modules，本轮沿用现有全局 CSS + `--ui-*` token 与页面级 CSS 文件，避免一次性改造所有测试与构建配置。

## 2. 数据层契约（Part A）

### 2.1 词数

- 新增 `src/core/model/word-count.ts`：
  - `countTextChars(text: string): number`：去掉所有空白后按 Unicode code point 计数。
  - `countScreenplayWords(screenplay: Screenplay): number`：所有元素 `countTextChars(e.text)` 之和。
- `ScriptSummary`（`src/shared/types.ts`）新增可选字段 `readonly wordCount?: number`；`project-scanner.ts` 与 `fs-project-repository.ts` 的 `summarize` 填充（解析成功时计算，失败为 0 或不填）。

### 2.2 项目管理类型（`src/shared/types.ts`）

```ts
export type ManagedProjectStatus = 'ok' | 'missing' | 'invalid';

export interface ManagedProjectSummary {
  /** 规范化绝对路径，仅本地 UI 与主进程使用；禁止写入日志。 */
  readonly dir: string;
  readonly projectId: string | null;
  readonly name: string;
  readonly status: ManagedProjectStatus;
  readonly scriptCount: number;
  readonly modifiedAtMs: number;
  readonly createdAtMs: number;
  readonly lastOpenedAtMs: number;
  readonly scripts: readonly ScriptSummary[];
}

export interface TrashProjectPayload {
  /** true=项目文件夹已移入父目录 .trash；false=目录本就不存在，仅移除了注册记录。 */
  readonly trashed: boolean;
}
```

### 2.3 端口（`src/application/ports/project-catalog.ts`，并加入 `ports/index.ts`）

```ts
export interface ProjectCatalog {
  listProjects(input: { readonly traceId: string }): Promise<Result<readonly ManagedProjectSummary[]>>;
  registerProject(input: { readonly dir: string; readonly traceId: string }): Promise<Result<ManagedProjectSummary>>;
  renameProject(input: { readonly dir: string; readonly name: string; readonly traceId: string }): Promise<Result<ManagedProjectSummary>>;
  trashProject(input: { readonly dir: string; readonly traceId: string }): Promise<Result<TrashProjectPayload>>;
  revealProject(input: { readonly dir: string; readonly traceId: string }): Promise<Result<null>>;
}
```

- `parseProjectManifest(raw: string): Result<Project, AppError>` 从 `fs-project-repository.ts` 抽到 `src/main/persistence/project-manifest.ts`，仓库与 catalog 共用，避免两份校验。
- `src/core/model/project.ts` 增加 `validateProjectName(raw: string): { readonly ok: true; readonly name: string } | { readonly ok: false }`，`create-project` 用例与 `renameProject` 共用同一规则（trim、1..80 字、拒绝 `.`/`..`/前导点、路径非法字符）。

### 2.4 用例（`src/application/use-cases/project/`，并在 `use-cases/index.ts` 导出）

- `list-projects.ts`：调用 `catalog.listProjects`；失败记录 `project.list_failed`（无路径）。
- `rename-project.ts`：校验项目名；调用 `catalog.renameProject`；成功记录 `project.renamed`（`projectId`），失败记录 `project.rename_failed`。
- `trash-project.ts`：调用 `catalog.trashProject`；成功记录 `project.trashed`，失败 `project.trash_failed`。
- `reveal-project.ts`：调用 `catalog.revealProject`；失败记录 `project.reveal_failed`。
- `create-project.ts` / `open-project.ts`：`ProjectUseCaseDeps` 增加可选 `catalog?: ProjectCatalog`。成功打开/创建后 best-effort 调用 `catalog.registerProject({ dir: result.value.dir, traceId })` 更新 `lastOpenedAtMs`；注册失败只记录 `project.registry_failed`（warn），**不影响**打开/创建成功结果。
- `UseCases`（`src/renderer/services/use-cases.ts`）新增：
  - `listProjects(): Promise<Result<readonly ManagedProjectSummary[]>>`
  - `renameProject(input: { dir: string; name: string }): Promise<Result<ManagedProjectSummary>>`
  - `trashProject(input: { dir: string }): Promise<Result<TrashProjectPayload>>`
  - `revealProject(input: { dir: string }): Promise<Result<null>>`
  - `UseCaseDeps` 增加 `catalog?: ProjectCatalog`；`bindUseCases` 传给上述用例；`openProject`/`createProject` 自动注册。
- 新增 `src/renderer/services/project-catalog.ts`：`IpcProjectCatalog implements ProjectCatalog`，转发 `bridge.project.list/register/rename/trash/reveal`；`services.ts` 增加 `catalog` 字段并传入 `bindUseCases`。

### 2.5 IPC / preload / bridge

`src/shared/ipc.ts` 增加通道与映射：

| 通道 | 请求 | 响应 |
| --- | --- | --- |
| `project:list` | `{ traceId }` | `readonly ManagedProjectSummary[]` |
| `project:register` | `{ dir, traceId }` | `ManagedProjectSummary` |
| `project:rename` | `{ dir, name, traceId }` | `ManagedProjectSummary` |
| `project:trash` | `{ dir, traceId }` | `TrashProjectPayload` |
| `project:reveal` | `{ dir, traceId }` | `null` |

- `src/main/ipc/contract.ts`：严格 Zod 对象；`dir` 用 `dirString`，`name` 用 `nameString`。
- `src/main/ipc/handlers.ts`：`IpcDispatcherDeps` 增加 `catalog: ProjectCatalog`，新通道全部路由到 `deps.catalog.*`，`traceIdFor` 对 `project:register/list/rename/trash/reveal` 正常读取请求 `traceId`。
- `src/shared/bridge.ts` 的 `ScreenplayBridge.project` 增加 `list / register / rename / trash / reveal`；`src/preload/preload.ts` 对应绑定。
- `src/main/main.ts`：创建 `createProjectRegistryStore(path.join(userDataDir, 'projects.json'))` 与 `createFsProjectCatalog(...)`，`revealDirectory` 用 Electron `shell.openPath(dir)`；注入 dispatcher。

### 2.6 主进程实现（`src/main/project-registry/`）

- `project-registry-store.ts`：`<userData>/projects.json`，结构 `{ schemaVersion: 1, projects: [{ dir, name, createdAtMs, lastOpenedAtMs }] }`；缺失/损坏回退空表不抛异常；写盘用 `atomicWriteFile` 并串行化；`flush()` 等待尾部写入；按规范化路径（Windows 大小写不敏感）去重。
- `fs-project-catalog.ts`：
  - `listProjects`：读注册表逐项检查 `project.json`（`parseProjectManifest`）与 `scanScripts`：目录/项目文件缺失 → `missing`；项目文件损坏或扫描失败 → `invalid`；否则 `ok`。`name` 优先有效 `project.json`，其次注册表缓存，再回退 `basename(dir)`；`modifiedAtMs` 取 `project.json.updatedAt` 与剧本 `modifiedAtMs` 最大值（回退 `createdAtMs`）；按 `lastOpenedAtMs` 降序、`modifiedAtMs` 降序、名称升序排序。单条读取失败不抛异常，不影响其它项目。
  - `registerProject`：解析目录并校验有效项目；更新/插入注册表（保留原 `createdAtMs`，更新 `lastOpenedAtMs = clock.nowMs()` 与 `name`），原子写注册表后返回摘要。
  - `renameProject`：校验名称；读取 `project.json`；覆盖前把旧 `project.json` 复制到 `<project>/.backup/project-<时间戳>.json`（备份失败则中止，不覆盖）；原子写入新 `name` 与 `updatedAt`；同步注册表；不修改文件夹名。
  - `trashProject`：规范化并确认不是文件系统根目录；目录不存在 → 移除注册记录并返回 `{ trashed: false }`；存在 → 在父目录创建 `.trash`，以 `<文件夹名>-<时间戳>`（冲突时追加序号）为目标 `rename` 移动，成功移除注册记录并返回 `{ trashed: true }`；移动失败保留注册记录并返回错误。禁止日志/返回值携带绝对路径。
  - `revealProject`：确认目录存在后调用注入的 `revealDirectory(absoluteDir)`（返回错误字符串或 null），失败映射 `FS_READ_FAILED`。

### 2.7 日志与错误

- 不新增错误码；复用 `SYSTEM_INVALID_INPUT`、`SYSTEM_PROJECT_INVALID`、`FS_NOT_FOUND`、`FS_WRITE_FAILED`、`FS_READ_FAILED`、`IPC_*`。
- 新日志事件仅使用 `projectId` 等允许字段，**禁止** `dir`、项目名、绝对路径：`project.list_failed`、`project.rename_failed`、`project.renamed`、`project.trash_failed`、`project.trashed`、`project.reveal_failed`、`project.registry_failed`。

### 2.8 测试与文档（Part A）

- 更新 `tests/fixtures/fake-bridge.ts` / `fake-services.ts`：补齐新 bridge 方法与 `UseCases` 默认实现（`listProjects` 默认 `ok([])`，`renameProject` 返回摘要，`trashProject` 默认 `{ trashed: true }`，`revealProject` 默认 `ok(null)`）。
- 新增：`tests/unit/core/word-count.test.ts`；`tests/unit/application/project/{list,rename,trash}-project.test.ts` 及 open/create 注册副作用测试；`tests/integration/project-registry-store.test.ts`；`tests/integration/fs-project-catalog.test.ts`（含 `.trash` 移动、missing/invalid、重命名备份）。
- 更新 `tests/integration/ipc-contract.test.ts`（新通道、非法 payload、dispatcher 路由）。
- 文档：`docs/architecture/overview.md`、`docs/ops/observability.md`、`docs/product/scope-and-acceptance.md`、新增 `docs/architecture/decisions/ADR-0005-project-catalog-json-registry.md`、`CHANGELOG.md`（Added/Changed 条目）。

## 3. UI 基础设施契约（Part B）

**所有权**：`src/renderer/ui/tokens.css`、`src/renderer/ui/base.css`、`src/renderer/app/styles.css`、`src/renderer/ui/button.tsx`、`icon-button.tsx`、`kbd.tsx`、`icons.tsx`、`menu.tsx`、`dialog.tsx`、`toast.tsx`、`error-banner.tsx`。**不要修改** `status-bar.tsx`（Part D 所有）与任何页面/特性文件。

- `tokens.css`：实现 `docs/ui/ui-design-system.md` §3 全部 light token（颜色、字体栈、字号阶梯、间距、固定尺寸、圆角、阴影、z-index、时长/缓动）；`:root { color-scheme: light; }`；`@media (prefers-reduced-motion: reduce)` 清零 transition/animation 时长。
- `base.css`：reset、`html/body/#root`、全局字体/背景、滚动条、`:focus-visible` 2px focus 外环、`::selection` 使用 selection token；`.form-field / .form-label / .form-row / .form-hint` 输入样式；`.btn` 变体（保留 `kind` 类名 `btn-default/btn-primary/btn-danger`）；`.dialog*`、`.toast*`、`.error-banner*` 使用 token 重绘；`.ui-menu*` 菜单样式与 `.ui-icon-button`、`.ui-kbd`。
- `styles.css` 仅 `@import './tokens.css'` 由 `base.css` 汇总？实现方式：`tokens.css` + `base.css` 由 `main.tsx` import（在 `styles.css` 里 `@import '../ui/tokens.css'; @import '../ui/base.css';` 亦可），不再保留旧蓝色 `--color-*` 变量与旧 `.workspace*`/`.welcome*` 样式（由 Part C/D 的页面级 CSS 接管）。
- `Button`：保留现有 props 兼容，新增可选 `size?: 'sm' | 'md' | 'lg'`（默认 md=32）、`className?: string`；默认=次级（raised+border），`primary`=accent，`danger`=danger；应用 token 状态/焦点/按压。
- `IconButton`（新）：
  ```ts
  export interface IconButtonProps {
    label: string; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
    children: ReactNode; testId?: string; size?: 28 | 32; active?: boolean;
    disabled?: boolean; className?: string; ariaHasPopup?: 'menu'; ariaExpanded?: boolean;
  }
  ```
  渲染 `<button type="button" aria-label={label} title={label} data-testid={testId} ...>`，类 `ui-icon-button`，`data-active` 供样式。
- `Kbd`（新）：`<kbd className="ui-kbd">{children}</kbd>`。
- `Menu`（新）：
  ```ts
  export interface MenuEntry {
    id: string; label: string; testId?: string; danger?: boolean;
    disabled?: boolean; separatorBefore?: boolean; hint?: string;
  }
  export interface MenuProps {
    items: readonly MenuEntry[]; onSelect: (id: string) => void; onClose: () => void;
    position: { x: number; y: number }; testId?: string; ariaLabel?: string;
  }
  ```
  固定定位（视口边缘 8px 自动翻转/夹取）、`role="menu"`、点击外部/Esc 关闭、方向键/Home/End/Enter 键盘操作；焦点管理不抢页面已有输入焦点可用 mousedown preventDefault。
- `icons.tsx`：导出 `PlusIcon`、`MoreHorizontalIcon`、`PanelLeftIcon`、`ChevronDownIcon`、`FolderIcon`、`FileTextIcon`、`XIcon`、`AlertIcon`（props `{ size?: number; className?: string }`），单色线性 SVG，`aria-hidden="true"`。
- `Dialog`、`ToastQueue`、`ErrorBanner` 保留现有 props/testid/行为，仅视觉升级；`Dialog` 可加可选 `size?: 'confirm' | 'form'`。
- 测试：可加 `tests/component/ui/menu.test.tsx`（键盘/Esc）与 `icon-button` 基本断言；跑相关组件测试不回归。

## 4. 项目首页 / 数据管理 UI（Part C）

**所有权**：`src/renderer/pages/project-home/**`（含新建 `project-home.css`、`relative-time.ts` 等）、`src/renderer/app/App.tsx`、`src/renderer/stores/app-store.tsx`。不要修改 `ui/**` 已有文件（使用 Part B 契约中的 `Button/IconButton/Dialog/Kbd/Menu/icons` 与全局类）。

- `App.tsx`：`WelcomePage` 仍传 `services` 与 `onOpened`；`WorkspacePage` 加 `key={state.project.dir}`；`enterProject(project, intent?)` 支持第二参数。
- `AppState` 新增：`pendingScriptFileName: string | null`、`pendingDialog: 'new-script' | null`；`ENTER_PROJECT` 支持可选 `initialScriptFileName` / `initialDialog`；新增 `CLEAR_PENDING_NAVIGATION`；`EXIT_PROJECT`/`ENTER_PROJECT` 重置这些字段。
- `WelcomePage` 保留 props：`{ services, onOpened: (project: OpenedProject, intent?: { scriptFileName?: string; openNewScript?: boolean }) => void }`；**无 intent 时只传一个参数调用 `onOpened(project)`**（兼容旧测试 `toHaveBeenCalledWith(oneArg)`）。
- 页面结构与文案按 `docs/ui/ui-design-system.md` §4.2（首页顶栏）/§4.7/§6.4：
  - 根节点 `data-testid="welcome-page"`，通栏布局：顶栏 44px（左侧品牌「剧本管理」15px/600 + 8px 朱砂方块；右侧 `create-project-button`「＋ 新建项目」主按钮 + 28px 圆形头像「剧」）。
  - 主体 `--ui-color-desk`，内容区 max-width 1120px 居中、内边距 40/24px；大标题「我的项目」+ 右侧 `open-project-button` 次要按钮「打开项目…」；空状态按钮 `create-project-empty-button`。
  - 启动时调用 `services.useCases.listProjects()`；读取中超过 300ms 才显示骨架（3 张卡片 + 2 行列表），≤300ms 不闪骨架；失败显示常驻 `ErrorBanner` + 重试；无项目显示 EmptyState「还没有项目 / 创建一个项目，开始整理你的剧本。」+ 主按钮；`bridge === null` 时不报错，仅保留「请从桌面应用中打开本页面，或重启应用。」提示，点击打开/新建仍显示 IPC_UNAVAILABLE 错误（兼容 `welcome.test`）。
  - 卡片网格：`project-card`，`data-project-dir`；≥1280px 3 列、1024–1279px 2 列（CSS grid + media query）；卡片含项目名、右上 `project-card-menu-button`（IconButton MoreHorizontal）、元信息 `${scriptCount} 个剧本 · ${相对时间}`；选中 `aria-current="true"` + 顶部朱砂书签条；单击选中、双击打开（仅 `status==='ok'`）；键盘 Enter 打开、Space 选中；`status !== 'ok'` 时显示「文件夹不可用」/「项目文件损坏」且禁用打开。
  - 默认选中首个 `ok` 项目（若当前选中仍存在则保持）；选中项目下方显示「剧本文件」区：标题行「剧本文件」+ 项目名小字；列表容器 raised + 边框 + 圆角 8px；行显示剧本名、`${wordCount ?? 0} 字 · ${相对时间}`、右侧「打开」文字按钮（`project-script-open-button`，点击 `openProject` 后 `onOpened(opened, { scriptFileName })`）；无剧本显示内嵌空状态「这个项目还没有剧本」+「新建剧本」按钮（`project-empty-new-script-button`，点击 `openProject` 后 `onOpened(opened, { openNewScript: true })`）；未选中项目时隐藏该区域。
  - 卡片 `···` 菜单（使用 `Menu`）：打开（disabled 若不可用）、重命名、在文件夹中显示、删除（danger，separatorBefore）。重命名弹窗 `rename-project-dialog`（`rename-project-input`、`rename-project-confirm`，使用 core `validateProjectName` 校验，调用 `useCases.renameProject`，成功后刷新列表并更新选择，toast/错误 banner）；删除确认 `delete-project-dialog`（`delete-project-confirm`，正文包含「移动到 .trash」与「恢复」，调用 `useCases.trashProject`，成功后刷新列表、清空或改选首选项目，toast「已移动到 .trash」；`trashed:false` 时提示「已从项目列表移除」）；在文件夹中显示调用 `useCases.revealProject`。
  - 新建项目弹窗保留旧 testid：`create-project-dialog`、`project-name-input`、`project-parent-input`、`choose-parent-button`、`create-project-cancel`、`create-project-confirm`；创建成功调用 `onOpened(result.value)`（进入编辑页；数据注册由用例完成）。
  - 打开已有项目：`chooseDirectory` → `useCases.openProject` → `onOpened(result.value)`；错误用 banner 展示。
- `relative-time.ts`：纯函数 `formatRelativeTime(timestampMs, nowMs): string`：<60s「刚刚」、<60m「N 分钟前」、<24h「N 小时前」、<30d「N 天前」、否则 `YYYY-MM-DD`；配单元测试 `tests/unit/renderer/relative-time.test.ts`。
- 更新 `tests/component/app/welcome.test.tsx` 既有 3 例继续通过；新增组件测试覆盖：项目列表卡片与剧本文件区、选中切换、打开剧本 intent、重命名/删除到 trash、空状态、列表失败 Banner。
- 页面需适配最小 1024×680，无横向溢出。

## 5. 编辑页 UI 优化（Part D）

**所有权**：`src/renderer/pages/script-editor/**`、`src/renderer/features/script-editor/**`、`src/renderer/features/project/**`、`src/renderer/ui/status-bar.tsx`，并新增 `src/renderer/pages/script-editor/workspace.css`（或在页面组件导入）。不要修改 Part B 的 ui 文件与 Part C 的首页/App/store 文件（按第 4 节契约消费 store 新字段）。

- 保留根 `data-testid="project-workspace"` 与全部既有业务逻辑（保存/冲突/备份/导出/诊断/快捷键/修复/预览/空剧本首块修复）。
- **顶栏 44px**（`workspace-topbar`）：
  - 左：侧栏开关 IconButton（`sidebar-toggle-button`，PanelLeft，`aria-label` 收起/展开侧栏）、面包屑 `剧本管理 / {project.name} / {active?.title ?? '未选择剧本'}`（过长中间截断）。
  - 右：`StatusBar`（改为顶栏保存状态：6px 状态圆点 + 文本，保留 `data-testid="save-status"`、`data-status`、`retry-save-button`、`resolve-conflict-button` 与错误码/短编号文案）、`export-pdf-button`（次要/ghost 按钮「导出 PDF」，保持可直点）、`more-menu-button`（IconButton MoreHorizontal，打开 `Menu`）：立即保存（`save-now-button`）、重命名剧本（`rename-script-button`，active 为空/修复视图禁用）、在文件夹中显示（调用 `useCases.revealProject(project.dir)`）、分页预览（`toggle-preview-button`）、历史备份（`backups-button`）、诊断信息（`diagnostics-button`）、快捷键（`shortcuts-button`）、分隔线、删除剧本（`delete-script-button`，danger）。
  - 兼容更新：`tests/component/app/workspace-navigation.test.tsx` 改为先打开更多菜单再点 `rename-script-button`；`tests/e2e/backups.spec.ts` 先点 `more-menu-button` 再点 `backups-button`。其余行为断言不放宽。
- **左侧栏 248px**（`script-list`）：
  - 项目切换按钮（`project-switch-button`，高 40px，项目名 15/600 + ChevronDown）打开 `Menu`（`project-switch-menu`）：项目列表项 `project-switch-item`（`data-project-dir`，当前项目标记；点击先 `prepareToLeaveCurrent` 再 `openProject` 并 `dispatch ENTER_PROJECT`；不可用项目禁用）、末项「新建项目…」（`project-switch-create`：保存检查通过后返回项目首页 `onExit` 或触发创建流程）；菜单打开时调用 `useCases.listProjects()` 刷新。
  - 分组标题「剧本」；剧本项高 36px，保留 `data-testid="script-list-item"`、`data-script-file`、`data-active`、`aria-current`；选中浅朱砂底 + 左侧 2px 竖条；悬停显示右侧 `script-item-menu-button`（IconButton，点击不切换剧本）→ 菜单：重命名剧本（`rename-script-button` 菜单项）、历史备份（`backups-button` 菜单项）、删除剧本（`delete-script-button` 菜单项，danger）；为避免同一时刻重复 testid，仅打开菜单时渲染这些菜单项（顶栏菜单与侧栏菜单互斥/按需）。保留标题 `title` 全名提示。
  - 底部固定 `new-script-button`「＋ 新建剧本」占满内宽；列表独立滚动。
  - 侧栏展开/收起：宽 0↔248px（`data-sidebar="open|collapsed"`）；折叠偏好读写 `localStorage['screenplay.sidebarCollapsed']`（try/catch）；窗口 `<1180px` 默认折叠，展开为浮层抽屉 + overlay 遮罩，点击遮罩/选剧本后收起。
- **主体**：`workspace-main` 背景 `--ui-color-desk`，编辑区上下 32/48px、左右 24px 滚动；桌面上不写次要文字正文。稿纸 `.editor-area` 居中、无卡片外框；`.sp-editor-host` 宽 8.5in、min-height 11in、背景 `--ui-color-paper`、直角、`box-shadow: var(--ui-shadow-paper)`、内边距 `1in 1in 1in 1.5in`；`.sp-editor-host-inner` 宽 6in、透明背景、padding 0。保留高度修复 `min-height: var(--sp-line-height)`。
- **稿纸与间隙**（`features/script-editor/editor.css` + `InsertGapMenu.tsx`）：
  - 稿纸文字统一 `--ui-color-text`，caret/accent、selection token；`.sp-block:focus` 去掉灰底，改为左侧纸边留白处 2px 朱砂竖线（可用 `.sp-block:focus::before` 配合 `.sp-editor` 相对定位，或测量定位；不得改变文字布局/行高/缩进）。
  - `.sp-gap:hover` 显示 1px 朱砂横线（从内容左界到右界）与左端 20px 圆形 `+` 手柄（`::before/::after` 或子元素，不占布局）；右键菜单 `.sp-gap-menu` 按规范：224px 宽、标题「在此处插入」、六项固定顺序；编号 01–06 用 `data-index` + CSS `::before` 显示，**按钮 textContent 仍只含中文标签**（兼容既有测试断言）；菜单项高 32px，hover/键盘高亮 selected 底色。
  - `InsertGapMenu` 定位需视口内翻转/夹取：根据 `state.x/y` 与 `window.innerWidth/Height` 计算 `left/top`（测试环境 jsdom 下 innerWidth 默认 1024 不会出错）。
  - 空剧本引导层：保留 `data-testid="editor-empty-hint"`（点击中心仍落到宿主触发 starter action），显示标题「开始写第一场」+ 三行提示（含 `Kbd`：`右键两段之间`/`Mod + Alt + 1–6` 由平台标签生成/`Enter`）；首次输入或 Esc 后淡出，后续空文档仅保留一行浅提示「右键两段之间可插入元素」。
  - 编辑工具栏 `EditorToolbar` 保留全部 testid 与行为，样式改为轻量工具栏（位于稿纸上方或下方），不破坏现有 `editor-toolbar-*` 测试。
  - 纸张/预览区样式 token 化；`preview-area` 在宽屏可作右侧面板，窄屏可切换；不破坏 `preview-pane` 测试。
- **状态栏 28px**（新增 `EditorStatusBar`，可放在 `workspace-page.tsx` 或 `ui/editor-status-bar.tsx`；`StatusBar` 仍保留在 `ui/status-bar.tsx` 供顶栏与旧测试）：
  - 左侧：`{当前元素类型} · {第 N 场 / 未分场} · {总字数} 字`（字数用 `countScreenplayWords`；场次按 `selection.elementId` 所属 `deriveScenes` 场景计算；无 active 时显示 `未选择剧本`）。
  - 右侧：`Courier ${US_FEATURE_PRESET.font.sizePt}pt · 美式剧本` + ghost 小按钮「快捷键」（`shortcuts-button`? 注意顶栏菜单已用该 testid -> 若重复，底部按钮用 `status-shortcuts-button`，或顶栏菜单不设 `shortcuts-button` 改在菜单项；保留 component 测试可用 `shortcuts-button` 直点？检查现有测试：workspace 截图/测试可能没有直接测 shortcuts-button；E2E 无。保留底部「快捷键」按钮 testid `shortcuts-button` 作为直点入口，顶栏菜单项去掉该 testid 或用 `more-shortcuts-button`。确认 `grep shortcuts-button tests` 无使用）。
- **待处理导航**：WorkspacePage 挂载 effect 消费 `state.pendingScriptFileName`（存在且匹配 scripts 时调用 `openScript` 后清空）与 `state.pendingDialog === 'new-script'`（打开新建剧本对话框后清空）；调用 `dispatch({ type: 'CLEAR_PENDING_NAVIGATION' })`。空状态（无 active）按规范：主区域 EmptyState「开始你的第一个剧本」+ 副说明，按钮不重复使用 `new-script-button` testid（用 `empty-new-script-button`）。
- 弹窗组件（`features/project/*.tsx`）保持 props/testid/行为，仅补充语义类名；样式由全局 `.dialog/.form-field` 接管；`conflict-dialog` 三个动作保持可用。
- 更新受 UI 结构调整影响的测试（`workspace-navigation.test.tsx`、`backups.spec.ts` 等）；新增组件测试验证：项目切换菜单触发打开项目、侧栏折叠、状态栏字数/场次/元素类型展示。

## 6. 集成与验收（Part E / MainAgent）

- `npm run verify`（typecheck + lint + vitest 全部）、`npx playwright test` 全过。
- 视觉/布局自检：1440×900 项目首页（有项目/空状态）、编辑页（有稿纸/空剧本）、1024×680 无溢出；可用 Playwright 截图人工查看。
- `npm run pack:win` 重建便携版与 `release/剧本管理-0.1.0-win32-x64.zip`；用无残留进程方式做打包后冒烟（首页创建/列表/进入编辑页）。
- 文档：`CHANGELOG.md`、`README.md`、`docs/development/implementation-parts.md` 增补本轮说明。

## 7. 约束提醒

- 禁止 `any`；公共导出加 TSDoc；`core` 不碰 IO/时间/随机；所有 IPC 入参 Zod；日志/错误不泄露绝对路径、项目名、剧本正文。
- 不改用户测试项目 `tests/剧本/测试1`。
- 不引入新依赖，不改打包签名逻辑。
- 保留 `WelcomePage` / `WorkspacePage` 既有测试语义与 E2E 必需 testid；需要移动入口时同步更新测试，不删除断言。
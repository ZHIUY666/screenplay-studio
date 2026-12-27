# 版本管理规范（Version Management）

本文定义剧本历史版本的存储布局、元数据 sidecar、标签规则、保留策略、IPC 契约、错误映射、日志安全边界与 UI 交互语义。自动版本沿用既有覆盖前备份链路；手动版本（里程碑）为 Round 5 新增。实现位于 `src/main/persistence/`、`src/application/use-cases/script/` 与 `src/shared/`；本文只约定对外可见契约与规则。

## 目录

1. [定位与用户故事](#1-定位与用户故事)
2. [数据布局](#2-数据布局)
3. [meta sidecar JSON 契约](#3-meta-sidecar-json-契约)
4. [标签（label）规则](#4-标签label规则)
5. [保留策略与轮转隔离](#5-保留策略与轮转隔离)
6. [IPC 契约](#6-ipc-契约)
7. [仓库端口与应用用例](#7-仓库端口与应用用例)
8. [错误映射](#8-错误映射)
9. [日志事件与安全边界](#9-日志事件与安全边界)
10. [UI 交互语义](#10-ui-交互语义)
11. [与 `.screenplay` 格式的关系](#11-与-screenplay-格式的关系)
12. [非目标](#12-非目标)
13. [测试覆盖清单](#13-测试覆盖清单)

## 1. 定位与用户故事

- **作为编剧**，我在保存覆盖前需要看到自动产生的历史备份，随时预览并恢复任一旧版本，避免误改丢失内容。
- **作为编剧**，我可以在关键节点（如第二稿、送审版）把当前已落盘剧本保存为带说明的手动版本，便于日后回溯里程碑；手动版本不被自动轮转清理。
- **作为编剧**，我可以删除自己保存的手动版本；自动备份不可手动删除，只能由轮转策略回收。

## 2. 数据布局

所有版本快照位于项目目录的 `.backup/<scriptId>/` 下（`scriptId` 为剧本不透明 ID）。目录内混合存放两类版本：

| 类别 | 文件名 | 生成时机 | 说明 |
| --- | --- | --- | --- |
| 自动版本 | `<sanitizedTimestamp>.screenplay` | 保存覆盖前由既有备份链路生成 | 保存当前磁盘文件之前，把旧版本复制一份；轮转策略回收 |
| 手动版本 | `v-<sanitizedTimestamp>.screenplay` | 用户在版本管理对话框主动「保存当前版本」时生成 | 里程碑快照；永不被自动轮转删除 |
| 手动版本 sidecar | `v-<sanitizedTimestamp>.screenplay.meta.json` | 与手动版本快照同时写入 | 记录标签与创建时间；不单独进入版本列表 |

- `sanitizedTimestamp` 由 ISO 时间戳把 `:` / `.` 替换为 `-` 得到，保证文件名只含安全字符。
- 同毫秒文件名冲突时追加序号：自动版本 `<baseName>-1.screenplay`、`<baseName>-2.screenplay`…；手动版本 `v-<baseName>-1.screenplay`、`v-<baseName>-2.screenplay`…。
- 示例文件名：

```text
.backup/sp_01J9Z3K2Q7/
├─ 2026-12-27T09-12-03-118Z.screenplay
├─ 2026-12-27T09-15-47-502Z.screenplay
├─ v-2026-12-27T10-30-05-123Z.screenplay
└─ v-2026-12-27T10-30-05-123Z.screenplay.meta.json
```

- 共享常量（`src/shared/constants.ts`）：

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `MANUAL_VERSION_PREFIX` | `v-` | 手动版本文件名前缀 |
| `MANUAL_VERSION_META_SUFFIX` | `.meta.json` | 手动版本 sidecar 文件名后缀 |
| `MAX_VERSION_LABEL_LENGTH` | 60 | 手动版本标签最大字符数 |

## 3. meta sidecar JSON 契约

手动版本 sidecar 内容为 2 空格缩进的 JSON，末尾带换行：

```json
{
  "schemaVersion": 1,
  "label": "第二稿",
  "createdAtMs": 1798367405123
}
```

| 字段 | 类型 | 规则 |
| --- | --- | --- |
| `schemaVersion` | number | 当前固定为 `1` |
| `label` | `string \| null` | 归一化后的标签；无标签为 `null` |
| `createdAtMs` | number | 写入时刻的毫秒时间戳 |

**缺失 / 损坏回退**：读取手动版本时 sidecar 缺失、不可读、JSON 损坏或字段不合法，则 `label` 回退为 `null`、`savedAtMs` 回退为快照文件 mtimeMs；列表生成不因此失败。`.meta.json` 文件本身不单独进入版本列表。

## 4. 标签（label）规则

- 标签在 application 用例层归一化：
  - `undefined` / `null` / 空串 / 仅空白 → `null`；
  - 其余输入先 `trim()`；归一化后长度为 0 → `null`；
  - `trim()` 后长度超过 `MAX_VERSION_LABEL_LENGTH`（60）→ 拒绝，错误码 `SYSTEM_INVALID_INPUT`。
- IPC 层 `label` 仅做类型校验（`string | null`），长度与空白归一化在应用用例与仓库层完成。
- 标签是用户可读的短说明，可省略；UI 输入框 `maxLength` 为 60。
- 标签文本、文件名、目录与剧本正文一律不写入日志（见 §9）。

## 5. 保留策略与轮转隔离

| 版本类别 | 保留策略 |
| --- | --- |
| 自动版本 | 由 `rotateBackups` 轮转：按 mtime 倒序保留最近 20 份，且清理超过 7 天的旧备份；轮转失败不影响主保存流程（best-effort） |
| 手动版本 | 永久保留；其 `.meta.json` sidecar 一并保留，永不被 20 份 / 7 天策略删除 |

轮转隔离规则：

- 轮转只扫描 `.screenplay` 快照；非 `.screenplay` 条目（含 `.meta.json`）跳过；
- 以 `v-` 前缀开头的手动版本快照跳过；
- 自动版本与手动版本在同一份混合时间线中列出（`listBackups`），但清理策略互不影响。

## 6. IPC 契约

通道定义在 `src/shared/ipc.ts`，Zod strictObject 校验在 `src/main/ipc/contract.ts`；请求/响应类型与 `src/shared/bridge.ts`、preload 同源。

### 6.1 `script:version-create`

- 请求：`{ dir: string, scriptId: string, fileName: string, label: string | null, traceId: string }`
- 响应：`BackupInfo`
- 校验：`dir` 非空字符串；`scriptId` 为不透明 ID；`fileName` 为合法剧本文件名；`label` 仅类型校验 `z.string().nullable()`；`traceId` 必填。
- 语义：把当前已落盘的 `scripts/<fileName>` 磁盘字节复制为手动版本快照；调用前剧本必须已落盘。先原子写快照，再原子写 sidecar；sidecar 写入失败时清理已写入的残留快照并报错。

### 6.2 `script:version-delete`

- 请求：`{ dir: string, scriptId: string, versionFileName: string, traceId: string }`
- 响应：`null`
- 校验：`versionFileName` 经 `isManualVersionFileName` refine 校验；自动备份名、穿越路径名、sidecar 名均拒绝。
- 语义：同时删除手动版本快照与其 sidecar；快照不存在返回 `FS_NOT_FOUND`。

### 6.3 `BackupInfo`

由 `listBackups`（`script:backups`）返回，自动与手动版本在同一时间线列出：

```ts
interface BackupInfo {
  readonly fileName: string;
  readonly savedAtMs: number;
  readonly sizeBytes: number;
  readonly kind: 'auto' | 'manual';
  readonly label: string | null;
}
```

| 字段 | 自动版本 | 手动版本 |
| --- | --- | --- |
| `kind` | `auto` | `manual` |
| `label` | 恒为 `null` | 取 sidecar 的 `label`；缺失/非法回退 `null` |
| `savedAtMs` | 取文件 mtimeMs | 优先取 sidecar 的 `createdAtMs`；回退 mtimeMs |
| `sizeBytes` | 文件字节数 | 文件字节数 |

- 排序：按 `savedAtMs` 倒序；时间相等时按 `fileName` 倒序。
- 读取快照（`script:read-backup`，复用既有 `readBackup`）对自动与手动版本一视同仁；预览与恢复都走同一读取链路。

## 7. 仓库端口与应用用例

### 7.1 仓库端口（`src/application/ports/project-repository.ts`）

| 方法 | 输入 | 返回 | 语义 |
| --- | --- | --- | --- |
| `createVersion` | `{ dir, scriptId, fileName, label, traceId }` | `Result<BackupInfo>` | 读取 `scripts/<fileName>` 当前磁盘字节作为快照，写入手动版本快照与 sidecar；快照/meta 写错误映射为 `FS_*`（不新增错误码） |
| `deleteVersion` | `{ dir, scriptId, versionFileName, traceId }` | `Result<null>` | 仅删除手动 `v-*.screenplay`；自动备份名/穿越/sidecar 名拒绝；快照不存在 → `FS_NOT_FOUND`；同时删快照与 sidecar |
| `listBackups` | `{ dir, scriptId, traceId }` | `Result<readonly BackupInfo[]>` | 混合时间线，按 §6.3 规则派生 |
| `readBackup` | `{ dir, scriptId, backupFileName, traceId }` | `Result<ScriptFilePayload>` | 自动/手动快照统一可读 |

### 7.2 应用用例（`src/application/use-cases/script/`）

| 用例 | 输入 | 语义 |
| --- | --- | --- |
| `createScriptVersion` | `{ dir, scriptId, fileName, label? }` | 校验目录 / `scriptId` / 文件名 / 标签；归一化标签后委托仓库 `createVersion`；由 `bindUseCases` 生成 `traceId` |
| `deleteScriptVersion` | `{ dir, scriptId, versionFileName }` | 校验目录 / `scriptId` / 版本文件名（自动备份名拒绝）；委托仓库 `deleteVersion` |

- 用例由 `src/application/use-cases/index.ts` 统一导出；渲染进程经 `useCases.createScriptVersion` / `useCases.deleteScriptVersion` 调用。
- `recoverBackup`（既有恢复用例）复用于手动版本的预览与恢复。

## 8. 错误映射

不新增错误码；复用既有 `SYSTEM_INVALID_INPUT`、`FS_*` 与 `SAVE_BACKUP_FAILED`。

| 场景 | 错误码 | 说明 |
| --- | --- | --- |
| 目录为空 / `scriptId` 不合法 / 文件名不合法 | `SYSTEM_INVALID_INPUT` | 用例层或仓库层校验拒绝 |
| 标签为空以外的类型错误，或归一化后长度 > 60 | `SYSTEM_INVALID_INPUT` | 标签不合法 |
| `versionFileName` 不是手动版本文件名（自动备份名、`v-` 以外前缀、穿越、sidecar 名） | `SYSTEM_INVALID_INPUT` | 删除请求被拒绝 |
| 读取待快照的剧本磁盘字节失败 | `FS_READ_FAILED`（或对应 `FS_*`） | 快照源文件不可读 |
| 快照 / sidecar 写入失败 | `FS_WRITE_FAILED`（或对应 `FS_*`） | 不新增错误码；sidecar 失败清理残留快照 |
| 待删除快照不存在 | `FS_NOT_FOUND` | sidecar 缺失时不视为失败 |

## 9. 日志事件与安全边界

新增 5 个日志事件（字段只有 `traceId` / `scriptId` / `errorCode`；不携带标签文本、文件名、目录、正文）：

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `script.version_created` | info | 创建手动版本成功 |
| `script.version_rejected` | warn | 入参校验失败，`errorCode: SYSTEM_INVALID_INPUT` |
| `script.version_create_failed` | warn | 仓库创建失败，`errorCode` 透传 |
| `script.version_deleted` | info | 删除手动版本成功 |
| `script.version_delete_failed` | warn | 仓库删除失败，`errorCode` 透传 |

安全边界：

- 日志、错误上报、诊断包与 UI 提示中禁止记录版本标签文本、版本文件名、目录路径与剧本正文；
- 错误码与不透明 ID（`scriptId`）可以记录；
- 预览 / 恢复只读快照，不直接覆盖磁盘；恢复后经自动保存落盘，覆盖前仍会生成自动备份。

## 10. UI 交互语义

UI 由渲染层实现，组件与样式位于 `src/renderer/features/project/`（`versions-dialog.tsx` + `versions-dialog.css`）；本节描述已定稿的交互契约，最终 testid 以集成实现为准。

### 10.1 入口

- 顶栏「导出 PDF」旁新增「版本管理」按钮（`versions-button`，`size="sm"`）；无 active 态；无 `scriptId` 或处于修复（只读）视图时禁用。
- 「更多」菜单与剧本菜单中旧「历史备份」条目改为「版本管理…」（`versions-menu-button`）；旧备份对话框与旧按钮移除。
- 应用状态内对话框类型由 `backups` 更名为 `versions`。

### 10.2 对话框布局

- 对话框标题「版本管理」，使用宽弹窗档位；左栏为版本列表，右栏为只读预览区。两栏共用固定可用高度（`.versions-columns` 高度 `clamp(320px, 50vh, 440px)`，宽视口 760px 弹窗在 798 高视口内完整显示不溢出；窄视口单列降级仍可用），列表与预览各自内部滚动，不滚动整个对话框。
- 列表项（`version-item`，原生 `<button type="button">`，整行可点、可 Tab 聚焦、Enter / 空格激活，保留 `data-version-file` / `data-version-kind="auto|manual"` / `data-selected` / `aria-current` 选择器语义，focus-visible 显示焦点环）：
  - 手动版本：显示标签或「手动版本」，附「手动」徽标；
  - 自动版本：显示「自动保存」，附「自动」徽标；
  - 同时展示时间与大小；选中态高亮；点击 / Enter 后选中态与预览立即更新；
  - 空态文案：「还没有历史版本。保存当前版本，或继续编辑产生自动备份后，会显示在这里。」
- 新建栏：可选说明输入（`version-label-input`，`maxLength` 60，placeholder「版本说明（可选），例如：第二稿 / 送审版」）+「保存当前版本」按钮（`version-create-button`）。
- 预览区（`version-preview`，含 `version-preview-loading` / `version-preview-error` / `version-preview-empty`；`version-preview-content` = 固定头部 + 操作栏，内容块 `version-preview-blocks` / `version-preview-block`）：只读块级文本，场景标题粗体；展示字数与场数统计（复用核心 `countScreenplayWords` 与 `deriveScenes`）；结构为 `.versions-preview-body`（`display: flex; flex-direction: column; flex: 1; min-height: 0; height: 100%`）包裹头部、内容块区、操作栏与内联确认栏，其中仅 `.versions-preview-blocks`（`flex: 1; min-height: 0; overflow-y: auto`）滚动；预览面板 `.versions-preview-pane` 自身 `overflow: hidden` 不滚动。因此「切换到此版本」「删除此版本」按钮与内联确认栏始终固定在预览区可见位置，长剧本无需滚动到底即可切换版本；切换选中版本时内容块区滚动位置归零（预览主体以版本文件名作 React `key` 重挂载），且不沿用上一版本的内联确认栏。
- 对话框 testid：`versions-dialog`；空态 `versions-empty`。

### 10.3 操作流程

| 操作 | 流程 |
| --- | --- |
| 保存当前版本 | 先 `prepareToLeaveCurrent()`（flush 当前编辑；冲突 / 保存失败则阻断并中止），再 `createScriptVersion`（快照 = 当前磁盘文件）；成功后刷新列表、选中新版本、清空输入，toast「已保存版本」；对话框保持打开 |
| 预览 | 选中版本后复用 `recoverBackup` 读取解析后的快照，在预览区只读呈现；不改动当前文档 |
| 切换到此版本（`version-restore-button`） | 内联二次确认（提示「切换后当前内容将被此版本覆盖（覆盖前会自动备份）。」、确认按钮「确认切换」`version-restore-confirm` / 取消 `version-restore-cancel`）后先 `prepareToLeaveCurrent()`，再 `recoverBackup` 加载到编辑器（新 `documentKey`、`markDirty` → 自动保存覆盖前会再备份当前版本）；关闭对话框并 toast「已切换到该版本，将自动保存」 |
| 删除此版本 | 仅手动版本可删；内联二次确认（`version-delete-confirm` / `version-delete-cancel`）后 `deleteScriptVersion`；成功后刷新列表并选中相邻版本，toast「已删除版本」 |

### 10.4 行为与禁用规则

- 打开对话框不自动 flush 当前未保存编辑；列表与预览均为只读。
- 失败错误显示在对话框内（`ErrorBanner`），不关闭对话框、不丢失当前文档。
- 仅手动 `v-*` 版本可删除、可写标签；自动版本不显示删除操作。
- Esc / 遮罩关闭沿用既有 `Dialog` 行为。
- 宽视口下列表栏与预览区并排；窄视口下按 Dialog 既有响应式规则收拢为单列，不出现横向溢出。切换选中版本时只刷新只读预览（请求序号丢弃过期响应），不改动当前文档；切换按钮与确认栏始终固定在预览区可见位置。
- 版本项为原生按钮，支持 Tab 聚焦与 Enter / 空格激活切换；预览区操作按钮同样可键盘聚焦。

## 11. 与 `.screenplay` 格式的关系

- 版本快照是 `.screenplay` 文件的完整副本；版本管理不改变 `.screenplay` 语法、头部指令、元素标签与序列化规则。
- sidecar JSON 是版本管理自身的元数据，不属于剧本正文格式；解析 `.screenplay` 时不读取 sidecar。
- 切换版本只把快照文本载入编辑器；是否写回、何时写回仍由自动保存 / 保存链路决定。

## 12. 非目标

- 不做版本 diff、版本对比或文本合并；
- 不做云端同步、多设备版本合并与账号体系；
- 不提供手动版本的重命名、标签事后编辑或标签删除；
- 不提供手动版本的批量删除 / 手动版本导出；
- 不对自动备份提供手动删除入口；
- 版本管理一期不提供版本之间的分支或并排对照。

## 13. 测试覆盖清单

- 单元（用例）：`tests/unit/application/script/version-management.test.ts` —— 标签归一化（省略 / null / 空白 → null、超长拒绝）、成功 / 拒绝 / 失败分支、事件级别与字段、日志不含标签文本与文件名。
- 单元（主进程）：`tests/unit/main/backup-rotator.test.ts` —— 轮转只回收自动版本，手动版本及其 sidecar 不被 20 份 / 7 天策略删除。
- 集成：`tests/integration/fs-project-repository.test.ts` —— `createVersion` / `deleteVersion` / `listBackups`：快照与 sidecar 落盘、sidecar 损坏回退、排序、删除手动版本与 sidecar、自动备份名拒绝、快照缺失 `FS_NOT_FOUND`；`tests/integration/ipc-contract.test.ts` —— 两个新通道的 Zod 契约与请求/响应映射。
- 组件：`tests/component/app/versions-dialog.test.tsx`（列表徽标、空态、标签输入与计数、创建 / 预览 / 切换 / 删除流程、内联二次确认、按钮/确认栏文案、版本项为原生 button 可聚焦、切换版本后选中态与预览内容变化且不沿用确认栏、预览主体固定头部/操作栏 + 内容块内部滚动结构、错误横幅与禁用规则）；`tests/component/app/workspace-versions.test.tsx`（入口禁用、打开拉取列表、创建/切换/删除回调与 toast、错误态）。
- E2E：`tests/e2e/versions.spec.ts` —— 保存两个内容不同的手动版本（第一版 / 第二版）→ 点击与键盘（聚焦 + Enter）切换版本项，断言预览标题与正文实际变化 → 长内容预览时「切换到此版本」按钮始终在预览面板可视区内、仅内容块区内部滚动 → 内联确认切换 → 编辑器与磁盘文件回到旧版本内容 → 重启后手动版本保留、版本预览仍区分内容 → 自动版本无删除按钮、手动版本删除生效。

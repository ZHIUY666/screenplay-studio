# 版本管理规范（Version Management）

本文定义剧本历史版本的存储布局、元数据 sidecar、标签规则、保留策略、IPC 契约、错误映射、日志安全边界与 UI 交互语义。自动版本为**唯一一份自动快照**（最近一次真实保存后的当前修改版本，Round 7 起不再按时间戳累积/轮转）；手动版本（里程碑）为 Round 5 新增。实现位于 `src/main/persistence/`、`src/application/use-cases/script/` 与 `src/shared/`；本文只约定对外可见契约与规则。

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

- **作为编剧**，只有当我真正修改并保存了剧本时才会生成/更新自动版本；仅仅打开、查看、切换预览不会触发自动保存。
- **作为编剧**，我可以在关键节点（如第二稿、送审版）把当前已落盘剧本保存为带说明的手动版本，便于日后回溯里程碑；手动版本不被自动快照清理。
- **作为编剧**，系统始终只保留**一份**自动保存快照，内容就是最近一次保存后的当前修改版本，不会堆积大量自动备份；自动版本和手动版本都可以由我手动删除（删除后下次真实编辑保存时会重新生成自动保存）。

## 2. 数据布局

所有版本快照位于项目目录的 `.backup/<scriptId>/` 下（`scriptId` 为剧本不透明 ID）。目录内混合存放两类版本：

| 类别 | 文件名 | 生成时机 | 说明 |
| --- | --- | --- | --- |
| 自动版本（唯一自动快照） | `autosave.screenplay` | 每次**真实修改**后的保存（自动保存 / 手动保存 / 切换版本后内容不同时的保存） | 保存时先把当前修改后的新文本原子写入本文件（覆盖旧单份快照），再写主文件；每个剧本只保留这一份自动版本；若新旧内容完全相同则保存为 no-op，不更新快照 |
| 手动版本 | `v-<sanitizedTimestamp>.screenplay` | 用户在版本管理对话框主动「保存当前版本」时生成 | 里程碑快照；永不被自动快照清理删除 |
| 手动版本 sidecar | `v-<sanitizedTimestamp>.screenplay.meta.json` | 与手动版本快照同时写入 | 记录标签与创建时间；不单独进入版本列表 |

- `sanitizedTimestamp` 由 ISO 时间戳把 `:` / `.` 替换为 `-` 得到，保证文件名只含安全字符（用于手动版本命名）。
- 手动版本同毫秒文件名冲突时追加序号：`v-<baseName>-1.screenplay`、`v-<baseName>-2.screenplay`…。
- 历史兼容：旧版本应用生成的时间戳自动备份（`<sanitizedTimestamp>.screenplay`、`auto-*.screenplay` 等）仍可读取与删除；`listBackups` 读取前会做迁移清理，只保留唯一一份自动快照（见 §5）。
- 示例目录：

```text
.backup/sp_01J9Z3K2Q7/
├─ autosave.screenplay                                # 唯一自动快照（最近一次保存后的当前内容；无 sidecar）
├─ v-2026-12-27T10-30-05-123Z.screenplay              # 手动版本
└─ v-2026-12-27T10-30-05-123Z.screenplay.meta.json    # 手动版本 sidecar
```

- 共享常量（`src/shared/constants.ts`）：

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `AUTO_VERSION_FILE_NAME` | `autosave.screenplay` | 唯一自动版本快照文件名 |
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

## 5. 保留策略与自动快照清理

| 版本类别 | 保留策略 |
| --- | --- |
| 自动版本 | 每个剧本**只保留一份** `autosave.screenplay`，内容 = 最近一次真实保存后的当前修改版本；写入走原子写覆盖旧单份快照，不保留历史多份 |
| 手动版本 | 永久保留；其 `.meta.json` sidecar 一并保留，永不被自动快照清理删除 |

保存与清理规则（`src/main/persistence/backup-rotator.ts`）：

- **仅真实修改才保存**：`saveScript` 先做冲突校验并读取旧字节；若旧字节与 `Buffer.from(text, 'utf8')` 完全相同，则**不写主文件、不更新自动快照、不改 stamp / 文件 mtime**，直接返回 `backupFileName: null`（幂等 no-op），不会记 `SAVE_BACKUP_FAILED`。
- 正常保存顺序：冲突校验 → 读旧字节 → 内容相同直接返回 → 先原子写唯一自动快照 `autosave.screenplay`（内容 = 新文本）→ 再原子写主文件 → 清理旧自动快照（`pruneAutoVersions`）→ 返回新 stamp 与 `backupFileName: AUTO_VERSION_FILE_NAME`。自动快照写入失败 → `SAVE_BACKUP_FAILED`，不覆盖主文件。
- 清理（`pruneAutoVersions(backupDir, keepFileName?)`）：只删除**非手动**（非 `v-` 前缀）的 `.screenplay` 旧自动保存文件（兼容历史 `<sanitizedTimestamp>.screenplay`、`auto-*.screenplay`），只保留唯一一份；手动 `v-*.screenplay` 与 `.meta.json` sidecar 永不触碰；删除失败 best-effort 忽略。
- **旧数据迁移清理**：`listBackups` 读取前调用清理逻辑——若目录已有 `autosave.screenplay`，则以它为准删除其余自动文件；若只有历史时间戳自动备份，则按 mtime 保留最新一份、删除其余；清理失败不使列表失败。因此版本管理对话框最多出现 1 条 `kind: 'auto'` 版本；被保留的历史自动文件名仍可被 `readBackup` / `recoverBackup` / `deleteVersion` 正常读写删除。
- 「仅真实修改才触发自动保存」还包含：打开旧文件补齐内存 id（`idAssigned`）不标脏、不写盘；切换预览、打开/关闭对话框、删除版本均不触发保存；「切换到此版本」时若恢复文本与当前文档文本相同，则不标脏、不自动保存（toast「已切换到该版本」），内容不同才自动保存（toast「已切换到该版本，将自动保存」）。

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
- 校验：`versionFileName` 经 `isSafeBackupFileName` refine 校验（允许唯一自动快照 `autosave.screenplay`、兼容历史自动备份名、手动版本 `v-*.screenplay`）；穿越路径名、sidecar `.meta.json` 等非 `.screenplay` / 非法名拒绝。
- 语义：删除手动版本时一并删除其 sidecar；删除自动版本时只删除快照本身（无 sidecar）；快照不存在返回 `FS_NOT_FOUND`。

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
| `kind` | `auto`（列表至多 1 条，fileName 通常为 `autosave.screenplay`；兼容历史被保留的自动文件名） | `manual` |
| `label` | 恒为 `null` | 取 sidecar 的 `label`；缺失/非法回退 `null` |
| `savedAtMs` | 取文件 mtimeMs（= 最近一次真实保存的时间） | 优先取 sidecar 的 `createdAtMs`；回退 mtimeMs |
| `sizeBytes` | 文件字节数 | 文件字节数 |

- 排序：按 `savedAtMs` 倒序；时间相等时按 `fileName` 倒序。
- 读取快照（`script:read-backup`，复用既有 `readBackup`）对自动与手动版本一视同仁；预览与恢复都走同一读取链路。

## 7. 仓库端口与应用用例

### 7.1 仓库端口（`src/application/ports/project-repository.ts`）

| 方法 | 输入 | 返回 | 语义 |
| --- | --- | --- | --- |
| `createVersion` | `{ dir, scriptId, fileName, label, traceId }` | `Result<BackupInfo>` | 读取 `scripts/<fileName>` 当前磁盘字节作为快照，写入手动版本快照与 sidecar；快照/meta 写错误映射为 `FS_*`（不新增错误码） |
| `deleteVersion` | `{ dir, scriptId, versionFileName, traceId }` | `Result<null>` | 允许删除自动快照（含 `autosave.screenplay` 与兼容历史自动名）与手动 `v-*.screenplay`；穿越 / sidecar 等非法名拒绝；快照不存在 → `FS_NOT_FOUND`；手动版本同时删 sidecar，自动版本只删快照 |
| `listBackups` | `{ dir, scriptId, traceId }` | `Result<readonly BackupInfo[]>` | 读取前迁移清理旧自动快照（最多 1 条 `auto`）；混合时间线，按 §6.3 规则派生 |
| `readBackup` | `{ dir, scriptId, backupFileName, traceId }` | `Result<ScriptFilePayload>` | 自动/手动快照统一可读 |

### 7.2 应用用例（`src/application/use-cases/script/`）

| 用例 | 输入 | 语义 |
| --- | --- | --- |
| `createScriptVersion` | `{ dir, scriptId, fileName, label? }` | 校验目录 / `scriptId` / 文件名 / 标签；归一化标签后委托仓库 `createVersion`；由 `bindUseCases` 生成 `traceId` |
| `deleteScriptVersion` | `{ dir, scriptId, versionFileName }` | 校验目录 / `scriptId` / 版本文件名（`isSafeBackupFileName`：允许自动与手动快照，拒绝穿越、sidecar 等非法名）；委托仓库 `deleteVersion` |

- 用例由 `src/application/use-cases/index.ts` 统一导出；渲染进程经 `useCases.createScriptVersion` / `useCases.deleteScriptVersion` 调用。
- `recoverBackup`（既有恢复用例）复用于手动版本的预览与恢复。

## 8. 错误映射

不新增错误码；复用既有 `SYSTEM_INVALID_INPUT`、`FS_*` 与 `SAVE_BACKUP_FAILED`。

| 场景 | 错误码 | 说明 |
| --- | --- | --- |
| 目录为空 / `scriptId` 不合法 / 文件名不合法 | `SYSTEM_INVALID_INPUT` | 用例层或仓库层校验拒绝 |
| 标签为空以外的类型错误，或归一化后长度 > 60 | `SYSTEM_INVALID_INPUT` | 标签不合法 |
| `versionFileName` 不是合法 `.screenplay` 备份文件名（穿越、sidecar `.meta.json`、非 `.screenplay`、点号/非法字符） | `SYSTEM_INVALID_INPUT` | 删除请求被拒绝 |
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
| `script.version_deleted` | info | 删除版本成功（手动或自动快照） |
| `script.version_delete_failed` | warn | 仓库删除失败，`errorCode` 透传 |

安全边界：

- 日志、错误上报、诊断包与 UI 提示中禁止记录版本标签文本、版本文件名、目录路径与剧本正文；
- 错误码与不透明 ID（`scriptId`）可以记录；
- 预览 / 恢复只读快照，不直接覆盖磁盘；恢复后若内容与当前文档不同，经自动保存落盘，并同步更新唯一自动快照 `autosave.screenplay`；内容相同则不写盘。
- 自动保存副本写入失败（`SAVE_BACKUP_FAILED`）时提示：自动保存副本写入失败，本次没有覆盖原文件，请检查 `.backup` 目录权限后重试。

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
  - 自动版本：显示「自动保存」，附「自动」徽标（列表至多 1 条）；
  - 同时展示时间与大小；选中态高亮；点击 / Enter 后选中态与预览立即更新；
  - 空态文案：「还没有历史版本。编辑并保存后会生成一份自动保存，也可以保存当前版本。」
- 新建栏：可选说明输入（`version-label-input`，`maxLength` 60，placeholder「版本说明（可选），例如：第二稿 / 送审版」）+「保存当前版本」按钮（`version-create-button`）。
- 预览区（`version-preview`，含 `version-preview-loading` / `version-preview-error` / `version-preview-empty`；`version-preview-content` = 固定头部 + 操作栏，内容块 `version-preview-blocks` / `version-preview-block`）：只读块级文本，场景标题粗体；展示字数与场数统计（复用核心 `countScreenplayWords` 与 `deriveScenes`）；结构为 `.versions-preview-body`（`display: flex; flex-direction: column; flex: 1; min-height: 0; height: 100%`）包裹头部、内容块区、操作栏与内联确认栏，其中仅 `.versions-preview-blocks`（`flex: 1; min-height: 0; overflow-y: auto`）滚动；预览面板 `.versions-preview-pane` 自身 `overflow: hidden` 不滚动。因此「切换到此版本」「删除此版本」按钮与内联确认栏始终固定在预览区可见位置，长剧本无需滚动到底即可切换版本；切换选中版本时内容块区滚动位置归零（预览主体以版本文件名作 React `key` 重挂载），且不沿用上一版本的内联确认栏。
- 对话框 testid：`versions-dialog`；空态 `versions-empty`。

### 10.3 操作流程

| 操作 | 流程 |
| --- | --- |
| 保存当前版本 | 先 `prepareToLeaveCurrent()`（flush 当前编辑；冲突 / 保存失败则阻断并中止），再 `createScriptVersion`（快照 = 当前磁盘文件）；成功后刷新列表、选中新版本、清空输入，toast「已保存版本」；对话框保持打开 |
| 预览 | 选中版本后复用 `recoverBackup` 读取解析后的快照，在预览区只读呈现；不改动当前文档 |
| 切换到此版本（`version-restore-button`） | 内联二次确认（提示「切换后当前内容将被此版本覆盖，无法撤销（如需保留请先保存当前版本）。」、确认按钮「确认切换」`version-restore-confirm` / 取消 `version-restore-cancel`）后先 `prepareToLeaveCurrent()`，再 `recoverBackup` 加载到编辑器（新 `documentKey`）。比较恢复文本与当前文档文本：**相同** → 不标脏、不触发自动保存，关闭对话框并 toast「已切换到该版本」；**不同** → `reset()` 后 `markDirty` 由自动保存落盘（并同步更新唯一自动快照），关闭对话框并 toast「已切换到该版本，将自动保存」 |
| 删除此版本 | 自动版本与手动版本均可删；内联二次确认（`version-delete-confirm` / `version-delete-cancel`）后 `deleteScriptVersion`；成功后刷新列表并选中相邻版本（无剩余版本时进入空态），toast「已删除版本」；删除本身不触发自动保存（自动版本将在下次真实编辑保存时重新生成） |

### 10.4 行为与禁用规则

- 打开对话框不自动 flush 当前未保存编辑；列表与预览均为只读。
- 失败错误显示在对话框内（`ErrorBanner`），不关闭对话框、不丢失当前文档。
- 自动版本与手动版本都提供「删除此版本」并显示内联二次确认；确认文案区分：手动「删除后不可恢复。」；自动「删除后不可恢复，下次编辑保存时会重新生成自动保存。」；标签仅手动版本可写。
- 删除自动版本后，列表进入空态（或选中相邻手动版本），磁盘 `.backup/<scriptId>/` 下不再有自动快照，且不会因此触发任何自动保存。
- Esc / 遮罩关闭沿用既有 `Dialog` 行为。
- 宽视口下列表栏与预览区并排；窄视口下按 Dialog 既有响应式规则收拢为单列，不出现横向溢出。切换选中版本时只刷新只读预览（请求序号丢弃过期响应），不改动当前文档；切换按钮与确认栏始终固定在预览区可见位置。
- 版本项为原生按钮，支持 Tab 聚焦与 Enter / 空格激活切换；预览区操作按钮同样可键盘聚焦。

## 11. 与 `.screenplay` 格式的关系

- 版本快照是 `.screenplay` 文件的完整副本；版本管理不改变 `.screenplay` 语法、头部指令、元素标签与序列化规则。
- sidecar JSON 是版本管理自身的元数据，不属于剧本正文格式；解析 `.screenplay` 时不读取 sidecar。
- 切换版本只把快照文本载入编辑器；是否写回、何时写回仍由自动保存 / 保存链路决定：内容与当前文档相同不写盘，不同则经自动保存落盘并同步刷新唯一自动快照。

## 12. 非目标

- 不做版本 diff、版本对比或文本合并；
- 不做云端同步、多设备版本合并与账号体系；
- 不提供手动版本的重命名、标签事后编辑或标签删除；
- 不提供手动版本的批量删除 / 手动版本导出；
- 版本管理一期不提供版本之间的分支或并排对照。

## 13. 测试覆盖清单

- 单元（用例）：`tests/unit/application/script/version-management.test.ts` —— 标签归一化（省略 / null / 空白 → null、超长拒绝）、成功 / 拒绝 / 失败分支、事件级别与字段、日志不含标签文本与文件名；`deleteScriptVersion` 允许自动快照名（`autosave.screenplay` / 历史自动名），非法名（穿越 / sidecar / 非 `.screenplay`）仍拒绝。
- 单元（主进程）：`tests/unit/main/backup-rotator.test.ts` —— `writeAutoVersion` 多次写入只保留唯一 `autosave.screenplay` 且内容为最新；`pruneAutoVersions` 清理多个历史自动文件只留 1 个（保留指定 / `autosave.screenplay` / 最新 mtime），手动版本与 sidecar 完整保留。
- 集成：`tests/integration/fs-project-repository.test.ts` —— `saveScript`：正常保存后 `.backup/<scriptId>/` 只有 `autosave.screenplay` 且内容 = 新文本（不是旧文本）；连续保存多次仍只有 1 个且为最后版本；相同内容再保存为 no-op（主文件与快照 mtime/内容不变、`backupFileName: null`，即使 `.backup` 被占位也不报 `SAVE_BACKUP_FAILED`）；`listBackups` 迁移清理历史多份自动备份只留最新 1 份（已有 `autosave.screenplay` 则以其为准）且手动版本/sidecar 保留；`deleteVersion` 可删自动快照（只删快照）与手动版本（含 sidecar），仍拒绝穿越 / sidecar 名，不存在 → `FS_NOT_FOUND`；`createVersion` 落盘、sidecar 损坏回退、排序；`tests/integration/ipc-contract.test.ts` —— 两个新通道的 Zod 契约与请求/响应映射（`script:version-delete` 接受 `autosave.screenplay` 与历史自动名，拒绝穿越 / `.meta.json`）。
- 组件：`tests/component/app/versions-dialog.test.tsx`（列表徽标、空态新文案、标签输入与计数、创建 / 预览 / 切换 / 删除流程、自动版本也显示删除按钮并区分确认文案、按钮/确认栏新文案、版本项为原生 button 可聚焦、切换版本后选中态与预览内容变化且不沿用确认栏、预览主体固定头部/操作栏 + 内容块内部滚动结构、错误横幅与禁用规则）；`tests/component/app/workspace-versions.test.tsx`（入口禁用、打开拉取列表、创建/切换/删除回调与 toast、切换相同内容不触发保存并 toast「已切换到该版本」、切换不同内容触发保存并 toast「已切换到该版本，将自动保存」、删除自动版本不触发保存、`idAssigned=true` 打开旧文件不自动保存、真实编辑后才保存、错误态）。
- E2E：`tests/e2e/versions.spec.ts` —— ① 打开剧本静置超过 autosaveMs → 空态新文案、`.backup/<scriptId>/` 无自动文件；② 编辑保存一次 → 恰 1 条自动版本，预览含新修改内容，磁盘仅 `autosave.screenplay`；③ 再编辑保存 → 仍恰 1 条、预览含两次修改、磁盘仍仅 1 个自动文件；④ 删除自动版本（确认文案说明下次编辑保存会重新生成）→ 列表空态、磁盘快照删除、不产生新自动保存 → 再次编辑保存后重新出现唯一最新自动版本；⑤ 手动版本保存、内容不同版本切换（点击与键盘 Enter）、确认文案为「无法撤销」提示、toast 新文案、自动快照同步为切换后当前内容、切换相同内容不写盘 toast 仅「已切换到该版本」、重启保留并可删除；⑥ 长内容预览时「切换到此版本」按钮始终在预览面板可视区内、仅内容块区内部滚动，长内容自动版本唯一且可删除。

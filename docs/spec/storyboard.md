# 分镜创作台与外部分镜导入规范（Storyboard）

本文定义「分镜创作台」与「外部分镜导入」功能的领域模型、原生 `.storyboard` 格式、CSV 交换格式、场次匹配规则、追加/替换/备份语义、磁盘布局、图片资产规则、工作台交互与错误处理。纯算法实现位于 `src/core/storyboard/`（无 IO、无 DOM、无时间与随机数，`newId`、`nowMs` 注入）；端口与用例位于 `src/application/`；特权 IO、对话框与备份位于 `src/main/`；UI 位于 `src/renderer/features/storyboard/`。本文只约定对外可见契约与规则，权威类型定义在代码与 `src/shared/` 中。

## 目录

1. [定位与范围](#1-定位与范围)
2. [原生 `.storyboard` 格式](#2-原生-storyboard-格式)
3. [场次联动与视图派生](#3-场次联动与视图派生)
4. [镜头操作纯函数](#4-镜头操作纯函数)
5. [CSV 格式与模板](#5-csv-格式与模板)
6. [外部分镜导入](#6-外部分镜导入)
7. [磁盘布局与图片资产规则](#7-磁盘布局与图片资产规则)
8. [端口、用例与 IPC 契约](#8-端口用例与-ipc-契约)
9. [工作台交互](#9-工作台交互)
10. [错误处理](#10-错误处理)
11. [错误码与日志事件](#11-错误码与日志事件)
12. [非目标](#12-非目标)
13. [验收与测试覆盖清单](#13-验收与测试覆盖清单)

## 1. 定位与范围

### 1.1 本轮范围

- **分镜创作台**：与当前打开剧本的场次实时联动，在独立分镜页面中以表格按剧本场景分组展示镜头行（含空场分组、未关联分组）；镜头行支持镜名、镜号、场次归属、景别、运镜、时长、画面内容、台词/声音、备注与可选图片；支持新建、复制、删除、上移/下移、拖拽排序（同组重排与跨场插入）、跨场移动、单选/多选批量删除与移动、镜号重排与分镜标题编辑；支持导出 `.storyboard`、CSV 与 CSV 模板；自动保存（防抖 + 单飞 + 冲突粘滞），切换剧本前 flush，损坏文件保护。
- **外部分镜导入**：支持原生 `.storyboard` 与 CSV 模板导入；场次按 `sceneRef` → 标题 → 场次序号匹配，预览可逐组改派；追加（append）与替换（replace）两种模式，替换前自动备份旧分镜；可选图片随镜头一并导入到资产目录，缺失时按告警跳过（镜头保留、无图）。

### 1.2 非目标

- 不做时间轴、动态分镜、视频预览、AI 生成分镜、分镜 PDF 导出。
- 不做分镜版本管理 UI（只保留替换前的磁盘备份文件）。
- 不做分镜级回收站；不自动删除任何资产文件（孤儿资产保留，无害）。
- 不新增应用菜单项、命令目录项与快捷键。

## 2. 原生 `.storyboard` 格式

`.storyboard` 是 UTF-8（无 BOM）JSON 文本，确定性序列化：固定字段顺序、2 空格缩进、LF、末尾换行。当前格式版本固定为 `1`，文件扩展名为 `.storyboard`。

### 2.1 分镜与镜头字段

| 字段 | 类型 | 规则 |
| --- | --- | --- |
| `format` | `'storyboard'` | 固定标识；解析时必须等于 `'storyboard'` |
| `version` | number | 固定 `1`；其余正整数按不支持版本处理，其它类型/值按字段非法处理 |
| `id` | string | 分镜稳定 id，前缀 `sb_`；分镜 id 不要求全局唯一 |
| `scriptId` | string | 所属剧本 `%id`（不透明 id） |
| `scriptTitle` | string | 剧本标题快照，用于显示与导出；保存前与当前剧本标题同步 |
| `title` | string | 分镜标题，≤ `titleMax`；默认 `${scriptTitle} 分镜` |
| `updatedAtMs` | number | 信息字段，不参与冲突检测 |
| `shots` | `readonly StoryboardShot[]` | 全局顺序：数组顺序即镜头顺序 |

| 镜头字段 | 类型 | 规则 |
| --- | --- | --- |
| `id` | string | 镜头稳定 id，前缀 `sh_`，组内/全局唯一；字符必须通过安全不透明 id 校验 |
| `sceneRef` | `string \| null` | 关联的剧本场景标题元素 id；`null` = 未关联；非空字符串 ≤ 80 字符 |
| `sceneTitle` | string | 场次标题快照（未关联时用于显示与再次导入匹配） |
| `sceneOrdinal` | number | 场次序号快照：1 起；`0` = 未知；非负整数 |
| `shotNo` | string | 镜号（字符串，可为 `"12A"`）；≤ `shotNoMax`；新建/复制默认自动取组内下一个整数 |
| `title` | string | 镜名，≤ `shotTitleMax` |
| `shotSize` | `ShotSize` | 景别枚举；见 §2.2 |
| `cameraMove` | `CameraMove` | 运镜枚举；见 §2.2 |
| `durationSec` | number | 0..`durationMaxSec`，有限数 |
| `description` | string | 画面内容，≤ `textFieldMax` |
| `dialogue` | string | 台词/声音，≤ `textFieldMax` |
| `note` | string | 备注，≤ `textFieldMax` |
| `image` | `string \| null` | 资产文件名（仅 basename，如 `sh_ab12.png`）或 `null`；文件名必须通过资产文件名规则 |

### 2.2 枚举与中文标签

景别 `ShotSize`（代码 → 中文标签）：

| 代码 | 标签 |
| --- | --- |
| `unspecified` | 未指定 |
| `extremeLong` | 大远景 |
| `long` | 远景 |
| `full` | 全景 |
| `medium` | 中景 |
| `mediumCloseUp` | 中近景 |
| `closeUp` | 近景 |
| `extremeCloseUp` | 特写 |
| `empty` | 空镜 |

运镜 `CameraMove`（代码 → 中文标签）：

| 代码 | 标签 |
| --- | --- |
| `unspecified` | 未指定 |
| `static` | 固定 |
| `push` | 推 |
| `pull` | 拉 |
| `pan` | 摇 |
| `tilt` | 俯仰 |
| `track` | 横移 |
| `follow` | 跟 |
| `crane` | 升降 |
| `handheld` | 手持 |
| `zoom` | 变焦 |
| `orbit` | 环绕 |

### 2.3 长度与数量上限

上限定义在 `src/core/storyboard/`，文档不手抄第二份规则：

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `titleMax` | 80 | 分镜标题最大长度 |
| `shotTitleMax` | 60 | 镜名最大长度 |
| `shotNoMax` | 12 | 镜号最大长度 |
| `textFieldMax` | 2000 | `description` / `dialogue` / `note` 各自上限 |
| `durationMaxSec` | 3600 | 单镜时长上限（秒） |
| `maxShots` | 2000 | 单个分镜镜头数上限 |
| `maxImportFileBytes` | 2 MB | 单个导入 `.storyboard` / CSV 文件大小上限 |
| `maxImportImages` | 40 | 单次导入图片张数上限 |
| `maxImageBytes` | 5 MB | 单张图片大小上限 |
| `maxImportImagesTotalBytes` | 30 MB | 单次导入图片累计大小上限 |

### 2.4 文件示例

```json
{
  "format": "storyboard",
  "version": 1,
  "id": "sb_ab12cd",
  "scriptId": "sp_01J9Z3K2Q7",
  "scriptTitle": "夜班",
  "title": "夜班 分镜",
  "updatedAtMs": 1766966400000,
  "shots": [
    {
      "id": "sh_9f01aa",
      "sceneRef": "s01",
      "sceneTitle": "INT. 便利店 - 夜",
      "sceneOrdinal": 1,
      "shotNo": "1",
      "title": "开场全景",
      "shotSize": "full",
      "cameraMove": "push",
      "durationSec": 4,
      "description": "白炽灯嗡嗡作响。",
      "dialogue": "",
      "note": "冷色调",
      "image": "sh_9f01aa.png"
    }
  ]
}
```

序列化键顺序：分镜固定为 `format, version, id, scriptId, scriptTitle, title, updatedAtMs, shots`；镜头固定为 `id, sceneRef, sceneTitle, sceneOrdinal, shotNo, title, shotSize, cameraMove, durationSec, description, dialogue, note, image`。序列化前不静默修正非法值；调用方保证模型合法。

### 2.5 解析诊断

`parseStoryboard(text)` 返回 `Result` 形态：成功带 `storyboard`；失败带诊断数组，一次收集全部错误（不在第一处停止）。诊断包含 `code`、`path`（如 `shots[2].shotSize`）与不含正文的中文说明。

| 诊断码 | 触发条件 |
| --- | --- |
| `SB_INVALID_JSON` | 文本不是合法 JSON |
| `SB_UNSUPPORTED_VERSION` | `format` 正确但 `version` 为其它正整数（当前仅支持 `1`） |
| `SB_INVALID_FIELD` | 类型/枚举/长度/范围不符；`version` 为非法类型或值；`image` 非 `null` 且未通过资产文件名规则；`sceneOrdinal` 非非负整数等 |
| `SB_UNKNOWN_FIELD` | 顶层或镜头出现未声明字段 |
| `SB_DUPLICATE_ID` | 镜头 `id` 重复（分镜 `id` 不要求唯一） |
| `SB_TOO_MANY_SHOTS` | 镜头数超过 `maxShots` |

## 3. 场次联动与视图派生

### 3.1 视图分组

`buildStoryboardView(screenplay, storyboard)` 产出只读视图：

- **场景来源**：按 `screenplay.elements` 顺序，`kind === 'sceneHeading'` 的元素即一场；`ordinal` 为该顺序号（与场景导航显示号一致）。
- **分组顺序**＝场景顺序；镜头在各组内按 `storyboard.shots` 数组相对顺序排列。
- **未关联镜头**：`sceneRef === null`，或 `sceneRef` 不存在于当前剧本场景标题 id 集合（场景被删除）。全部未关联镜头按数组相对顺序放入末尾 `unlinked` 组；该组仅在存在未关联镜头时出现。
- 视图统计满足 `linkedShots + unlinkedShots === totalShots`；空分镜也列出全部场景空分组。

分组分两类：`StoryboardSceneGroup`（`kind: 'scene'`，含场景 id、序号、显示号、标题文本与镜头列表）与 `StoryboardUnlinkedGroup`（`kind: 'unlinked'`，含未关联镜头列表）。场景显示号优先取场景标题手写编号，为空时用序号字符串。

### 3.2 快照同步

- `syncStoryboardWithScreenplay(storyboard, screenplay)`：对 `sceneRef` 能在当前剧本找到的场景镜头，刷新 `sceneTitle` 为当前标题文本、`sceneOrdinal` 为当前序号；`sceneRef` 失联或为 `null` 的镜头保持快照不变；不修改 `updatedAtMs`。
- `sceneSnapshotFor(screenplay, headingId)`：返回当前场景的 `{ sceneRef, sceneTitle, sceneOrdinal }`，场景不存在返回 `null`。

## 4. 镜头操作纯函数

所有操作返回新对象、不修改入参；除特别说明外，`nowMs` 用于写入 `updatedAtMs`；`newId: () => string` 返回全新 `sh_...` id（测试注入确定性序列）。DOM/UI 层不重复实现这些规则，组件只调用纯函数。

| 操作 | 契约要点 |
| --- | --- |
| `createShot` | 新镜头追加到 `shots` 末尾（进入对应分组末尾）；`shotNo` 取该组下一个整数镜号；其余默认：`title ''`、`shotSize 'unspecified'`、`cameraMove 'unspecified'`、`durationSec 0`、文本为空、`image null` |
| `updateShot` | 按 `shotId` 局部更新；`shotId` 不存在时返回原对象（不产生新引用）；更新为不可变对象 |
| `deleteShots` | 按 id 列表删除镜头；空列表返回原对象 |
| `duplicateShot` | 副本紧插在源镜头之后；新 id；同场次；`title` 为源标题非空时追加「副本」并截断到 `shotTitleMax`，否则为空；`shotNo` 取目标组下一个整数镜号；图片引用原样保留（复用同一资产文件）；源镜头不存在返回 `null` |
| `moveShotWithinGroup` | 与同组相邻镜头交换位置（跨组不交换）；已在组首/组尾返回 `null`。同一有效 `sceneRef` 为一组；未关联（`null` 或失联）统一视为同一组 |
| `reorderShot` | 按 `before` / `after` 移动到目标镜头前后：同组内重排；跨组时迁入目标镜头所在场次并更新场次快照，镜号为空或冲突时补号；`from === target` 或目标不存在返回 `null` |
| `moveShotsToScene` | 选中镜头按原相对顺序移到目标分组末尾，更新 `sceneRef` / `sceneTitle` / `sceneOrdinal`；`shotNo` 保留原值，若与目标组内其它镜头冲突或为空则分配该组下一个整数镜号 |
| `renumberShots` | 按视图分组与组内顺序，逐组把 `shotNo` 重写为 `'1'..'n'`；未关联组同样从 1 起 |
| `setStoryboardTitle` | 标题去首尾空白并截断到 `titleMax` |
| `validateStoryboardInvariants` | 校验唯一镜头 id、合法 id 字符、枚举合法、数值范围、字符串长度、资产文件名合法、`shots ≤ maxShots`；返回问题列表（空 = 通过） |

组内下一个整数镜号：组内现有 `shotNo` 中按纯数字（`${整数}$`）解析的最大整数 + 1，最小为 1。分组键：场景 id；未关联统一为 `__unlinked__`。

## 5. CSV 格式与模板

### 5.1 表头

官方表头 11 列，顺序固定；解析时允许列乱序、按表头名映射：

```text
场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片
```

### 5.2 编码与引号规则

- **导出与模板**：UTF-8 **带 BOM**、CRLF、末尾换行（Excel 中文友好）。
- **解析**：接受有无 BOM、CRLF/LF、末尾空行；空行跳过。
- **引号**：RFC 4180——字段含逗号/引号/换行时用双引号包裹，内部 `"` 写作 `""`，支持引号内换行。

### 5.3 列语义

| 列 | 规则 |
| --- | --- |
| `场次序号` | 正整数（1 起）或空（→ 0） |
| `场次标题` | 场景标题文本，可空 |
| `镜号` | 字符串，可空（导入时自动补号），≤ `shotNoMax` |
| `镜名` | ≤ `shotTitleMax` |
| `景别` | 景别中文标签或英文代码；空或 `未指定` / `unspecified` → `unspecified`；其它未知值为行错误 |
| `运镜` | 运镜中文标签或英文代码；空 → `unspecified`；未知为行错误 |
| `时长` | 空 → 0；否则必须是 0..3600 的有限数字（允许小数）；非法为行错误 |
| `画面描述` / `台词` / `备注` | 多行文本，各 ≤ `textFieldMax` |
| `图片` | 图片文件名（basename，须通过资产文件名规则），可空；未知/不合法为行错误（直接报错，不猜测） |

### 5.4 校验诊断码

| code | 级别 | 触发条件 |
| --- | --- | --- |
| `CSV_MISSING_COLUMN` | error | 表头缺少必需列 |
| `CSV_DUPLICATE_COLUMN` | error | 表头出现重复列 |
| `CSV_UNKNOWN_COLUMN` | warning | 出现未知列（忽略） |
| `CSV_EMPTY` | error | 无数据行 |
| `CSV_INVALID_VALUE` | error | 行级错误，带 1 起数据行号 `row`；枚举未知、时长非法、镜号/镜名/文本超长、图片名非法等 |

错误总数 ≥1 时解析 `ok: false`，一次返回全部诊断；行级错误带 `row`（文件级错误 `row` 为 `null`）。

### 5.5 导出映射

`serializeStoryboardCsv(screenplay, storyboard)` 按视图顺序输出全部镜头：

- 场次序号 = 组 `ordinal`（未关联为空）；场次标题 = 当前标题（未关联取快照 `sceneTitle`）；
- 景别/运镜输出中文标签（`unspecified` 输出空串）；时长 >0 输出数字原样，0 输出空串；
- 图片输出资产文件名或空串。

`buildCsvTemplate()` 生成仅表头的模板：BOM + 表头 + CRLF，无示例行。

## 6. 外部分镜导入

### 6.1 解析为导入草稿

`parseStoryboardImport({ format: 'storyboard' | 'csv', text })` 把源文件解析为镜头草稿（`ImportShotDraft`）与诊断。

- **原生 `.storyboard`**：`parseStoryboard` 成功后把每个镜头映射为草稿；`sceneKey = sceneRef ?? snap:${sceneOrdinal}:${sceneTitle.trim()}`（同一失联/无 ref 但快照相同的镜头归同组）；无警告。
- **CSV**：按 §5 解析；`sceneKey = csv:${sceneOrdinal}:${sceneTitle.trim()}`；图片列为 `imageRef`。
- 空文件 / 0 镜头 → 错误诊断 `IMPORT_EMPTY`；超过 `maxShots` → 错误 `IMPORT_TOO_MANY_SHOTS`。

草稿携带源顺序、场景键、`sceneRef`（原生文件为 heading id，CSV 为 `null`）、快照标题/序号、镜号、镜名、景别、运镜、时长、画面描述、台词、备注与 `imageRef`（源文件引用的图片 basename）。

### 6.2 场次自动匹配

`matchImportScenes(drafts, screenplay)` 按 `sceneKey` 首次出现顺序分组；逐个组按下列优先级匹配当前剧本场景：

1. **ref**：`sceneRef` 命中当前场景标题 id；
2. **title**：`sceneTitle` 去首尾空白后非空，与当前场景标题去首尾空白比较，唯一命中 → `title`；多个同名场景时优先序号相同者，否则取第一个；标题非空但无同名场景 → 不匹配（`none`，**不退回序号**，避免误归场）；
3. **ordinal**：`sceneTitle` 为空且 `1 ≤ sceneOrdinal ≤ 场景数` → 该序号场景；
4. **none**：其余情况不匹配。

匹配结果 `ImportSceneMatch` 含场景键、源标题/序号、镜头数、自动匹配到的场景 id（未匹配为 `null`）与 `matchReason`（`ref` / `title` / `ordinal` / `none`）。

### 6.3 应用导入：追加 / 替换 / 改派

`applyStoryboardImport` 输入：当前分镜、当前剧本、解析结果、可选改派映射 `sceneChoices`、模式 `append` / `replace`、可用图片引用列表、`newId`、`nowMs`。

- **目标场景解析**：`sceneChoices[key]` 存在则用之（`null` = 未关联）；否则用自动匹配结果。
- **命中场景**：`sceneRef = 当前场景 id`，`sceneTitle = 当前标题文本`，`sceneOrdinal = 当前序号`；未关联：`sceneRef = null`，保留源 `sceneTitle` / `sceneOrdinal`。
- **镜头 id**：每个导入镜头分配全新 `id = newId()`；导入镜头 id 全唯一，不与现有镜头冲突。
- **图片**：`imageRef` 非空且存在于 `availableImageRefs` → `image = ${newShotId}.${ext}`（`ext` 取 `imageRef` 小写扩展名），并写入图片请求；`imageRef` 非空但缺失 → `image = null` 且一条 warning（`IMPORT_IMAGE_MISSING`）；`imageRef` 为空 → `image = null`。
- **镜号**：采用源 `shotNo.trim()`（≤ `shotNoMax`），若为空或与目标组已有镜号冲突 → 取该组下一个整数镜号。
- **模式**：
  - `append`：`shots = [...current.shots, ...新镜头（源顺序）]`；
  - `replace`：`shots = 新镜头（源顺序）`。
- **元数据**：保留 `current.id` / `scriptId` / `title`；`scriptTitle = screenplay.meta.title || current.scriptTitle`；`updatedAtMs = nowMs`；`version` / `format` 不变。
- 纯函数不写盘、不涉及备份；备份与落盘由用例/主进程按 `createBackup` 标志完成。

### 6.4 导入对话框预览与确认

导入对话框展示：源文件名与格式标签（原生 `.storyboard` / CSV）、镜头数与场次数统计、场次匹配表（源场次描述、镜头数、目标下拉；选项为「未关联（保留原场次信息）」+ 各场景，默认值为自动匹配结果，改动即更新匹配统计）、已匹配/未匹配镜头统计、警告列表（含图片缺失提示）。

模式选择：

- **追加到现有分镜**（默认）：保留现有镜头，把导入镜头追加到各场次末尾。
- **替换现有分镜**：用导入内容替换现有全部分镜；选中后显示备份提示「替换前会自动备份当前分镜到 `.backup/<剧本>/storyboards/`，原内容可随时从磁盘备份恢复。」

确认流程：先 flush 当前分镜获取最新 stamp → 纯函数合并分镜 → 按图片请求组装资产 → 落盘。替换模式主进程以 `allowOverwrite: true, createBackup: true` 执行（自动备份后写入）；追加模式以 `allowOverwrite: false, createBackup: false` 执行（磁盘外部变更会返回冲突并提示，不覆盖）。

## 7. 磁盘布局与图片资产规则

### 7.1 项目目录内布局

```text
<projectDir>/
  storyboards/
    <scriptId>.storyboard                 # 原生格式，内部存储 + 交换文件
    assets/
      <scriptId>/
        <shotId>.png|.jpg|.jpeg|.webp     # 可选镜头图片（basename 唯一）
  .backup/
    <scriptId>/
      storyboards/
        autosave.storyboard                        # 唯一自动版本快照，随每次真实保存刷新（Round 11）
        sb-v-<timestamp>.storyboard               # 手动版本快照（Round 11，长期保留）
        sb-v-<timestamp>.storyboard.meta.json     # 手动版本 sidecar：{schemaVersion:1,label,createdAtMs}
        storyboard-v-<YYYYMMDD-HHmmss>.storyboard # 导入替换/覆盖保存前的安全备份（历史兼容）
```

- 创建项目时不预建 `storyboards/`，首次写入时惰性创建（兼容既有项目和种子项目）。
- 已有剧本版本扫描（`listBackups`）只扫 `.backup/<scriptId>/` 下的 `.screenplay` 文件；`storyboards/` 子目录必须被忽略，且不破坏现有版本管理。
- 备份文件名：安全备份 `storyboard-v-<YYYYMMDD-HHmmss>.storyboard`；同秒冲突追加 `-1`、`-2`…；文件名必须通过备份文件名安全校验（不含 `..`、不以 `.` 开头，扩展名 `.storyboard`）。
- 分镜版本文件命名（Round 11）：
  - 自动快照固定为 `autosave.storyboard`（唯一，覆盖写入），每次真实保存（内容有变化且写盘成功前）原子刷新；提交失败则不动正文件。
  - 手动版本为 `sb-v-<YYYY-MM-DDTHH-MM-SS-mmmZ>.storyboard`（时间戳经 `sanitizeTimestamp`），同毫秒/重名追加 `-1`、`-2`…；同名前缀 sidecar `<fileName>.meta.json`，JSON `{ schemaVersion: 1, label: string | null, createdAtMs: number }`。
  - 历史安全备份 `storyboard-v-*` 原样保留，读作 `kind: 'auto'`、`label: null`，版本列表 UI 标签显示「安全备份」；不得被版本管理误删/覆盖。
  - 版本文件名校验 `isStoryboardVersionFileName`：必须通过 `isSafeStoryboardBackupFileName` 且属于 `autosave.storyboard` / `storyboard-v-*` / `sb-v-*` 三类之一；读取/删除/恢复经 `safeJoin` 限定在 `.backup/<scriptId>/storyboards/`，拒绝穿越与任意 `.storyboard` 名（`SYSTEM_INVALID_INPUT`）。
  - 版本列表按 `savedAtMs` 倒序、同值按文件名倒序；手动版本 `savedAtMs`/`label` 优先取 sidecar，sidecar 缺失或非法回退文件 `mtimeMs` 与 `null`。
  - 不自动删除资产文件；孤儿资产保留。

### 7.2 图片资产规则

| 项 | 规则 |
| --- | --- |
| 文件名 | 匹配 `^[A-Za-z0-9_-]{1,80}\.(png\|jpg\|jpeg\|webp)$`；仅存 basename，不含目录分隔符 |
| MIME 类型 | `image/png`、`image/jpeg`、`image/webp`；按扩展名判定 |
| 大小上限 | 单张 ≤ `maxImageBytes`（5 MB）；单次导入最多 `maxImportImages`（40）张；累计 ≤ `maxImportImagesTotalBytes`（30 MB） |
| 写入位置 | 主进程复制到 `storyboards/assets/<scriptId>/<shotId>.<ext>`，原子写；已存在且字节相同则跳过 |
| 移除引用 | 编辑面板「移除图片」只把镜头 `image` 置为 `null`，不删除磁盘资产文件；同一镜头换扩展名时旧文件保留，不删除 |
| 缺失图片 | 资产文件读取失败时记入缺失集合：镜头行与编辑面板显示占位「图片文件缺失」，不阻止编辑；镜头保留、无图 |
| 导入图片收集 | 选择导入文件后，扫描**同目录**（非递归）的 `.png` / `.jpg` / `.jpeg` / `.webp` 常规文件，按文件名排序；超限图片跳过不报错；`ref` 为 basename，不返回目录路径；读图失败跳过 |

保存分镜时，主进程先校验每个资产文件名合法、base64 可解码、解码后 ≤ `maxImageBytes`、张数 ≤ `maxImportImages`、总量 ≤ `maxImportImagesTotalBytes`；不合规返回 `SYSTEM_INVALID_INPUT` 或 `STORYBOARD_IMPORT_TOO_LARGE`。任一资产写失败则不写 `.storyboard` 主文件。

## 8. 端口、用例与 IPC 契约

### 8.1 端口 `StoryboardRepository`

端口定义在 `src/application/ports/storyboard-repository.ts`，职责：

| 方法 | 职责 |
| --- | --- |
| `readStoryboard` | 读取 `<dir>/storyboards/<scriptId>.storyboard`；文件不存在 → `ok(null)`；读取失败 → `FS_READ_FAILED`；返回文本与文件戳（`mtimeMs` 取整、`size`） |
| `saveStoryboard` | 资产先写；幂等判断；冲突校验；按需自动备份；原子写 `.storyboard`；返回文件名、新文件戳、备份文件名（无备份为 `null`）与保存时间 |
| `readAsset` | 读取资产目录内图片；不存在 → `FS_NOT_FOUND`；返回 MIME 与 base64 |
| `pickImport` | 弹系统对话框选择单个 `.storyboard` / `.csv` 文件（E2E 可经环境变量注入路径）；取消 → `ok(null)`；收集同目录图片；返回基础文件名、格式、文本、字节数与图片载荷，不回传绝对路径 |
| `pickImage` | 弹系统对话框选择单张图片；取消 → `ok(null)`；复制到资产目录；返回资产文件名、MIME、base64 与字节数 |
| `exportStoryboard` | 弹保存对话框（或 E2E 环境变量注入目录）；文件名净化并强制扩展名；原子写；取消 → `ok({ filePath: null })` |
| `listVersions` | 扫描 `.backup/<scriptId>/storyboards/`：`autosave.storyboard` 与 `storyboard-v-*` 为 `auto`（`label: null`），`sb-v-*` 为 `manual`（读 sidecar 取 label/createdAtMs，缺失回退 mtime/`null`）；按 `savedAtMs` 倒序；目录不存在 → `ok([])` |
| `readVersion` | 校验版本文件名与 `safeJoin` 后读取版本文本与文件戳；缺失 → `FS_NOT_FOUND` |
| `createVersion` | 读取当前已落盘的 `<scriptId>.storyboard`（缺失 → `FS_NOT_FOUND`），原子写 `sb-v-*` 快照 + `.meta.json` sidecar（meta 写失败回滚快照）；标签空白归一化为 `null`、>60 字拒绝；返回 `BackupInfo` |
| `deleteVersion` | 校验版本文件名后删除快照（缺失 → `FS_NOT_FOUND`）；手动版本 best-effort 删除 `.meta.json`；自动快照删除后下次真实保存重新生成 |
| `restoreVersion` | 校验版本文件名、读取并 `parseStoryboard` 校验版本内容（损坏 → `SYSTEM_INVALID_INPUT` 且不改当前）；原子写回 `<scriptId>.storyboard`，并同步刷新 `autosave.storyboard`（内容 = 被切换版本）；返回新文本与文件戳 |

### 8.2 用例

应用层用例（`src/application/use-cases/storyboard/`）均返回 `Promise<Result<...>>`，渲染层统一生成 `traceId`：

| 用例 | 职责 |
| --- | --- |
| `loadStoryboard` | 读取分镜：不存在 → 空分镜（`empty`，不写盘）；解析失败 → 损坏态（`parse-error`，不写盘、不覆盖）；读取成功 → `loaded` |
| `saveStoryboard` | 先同步剧本快照再序列化；经仓库保存；成功记 `storyboard.saved`，失败记 `storyboard.save_failed` 与 `errorCode` |
| `pickStoryboardImport` | 选择导入文件并读取载荷（含同目录图片）；取消返回 `null` |
| `confirmStoryboardImport` | 确认导入并落盘；`replace` → `allowOverwrite: true, createBackup: true`；`append` → `allowOverwrite: false, createBackup: false`；成功记 `storyboard.imported`，失败记 `storyboard.import_failed` |
| `pickStoryboardImage` / `readStoryboardAsset` | 选择镜头图片 / 读取资产图片用于镜头行预览 |
| `exportStoryboard` | 导出 `.storyboard` / CSV / CSV 模板 / Excel；成功记 `storyboard.exported`，失败记 `storyboard.export_failed` |
| `listStoryboardVersions` / `readStoryboardVersion` | 列出分镜版本（时间倒序）/ 读取指定版本文本用于只读预览；列表失败记 `storyboard.versions_failed`，读取失败记 `storyboard.version_read_failed` |
| `createStoryboardVersion` | 校验目录 / `scriptId` / 标签并委托仓库保存手动版本；成功记 `storyboard.version_created`，失败记 `storyboard.version_create_failed`，输入拒绝记 `storyboard.version_rejected` |
| `deleteStoryboardVersion` | 校验版本文件名并删除版本（手动连带 sidecar）；成功记 `storyboard.version_deleted`，失败记 `storyboard.version_delete_failed` |
| `restoreStoryboardVersion` | 切换并覆盖当前分镜 + 刷新自动快照；成功记 `storyboard.version_restored`，失败记 `storyboard.version_restore_failed` |

### 8.3 IPC 通道

新增 6 个 invoke 通道（`src/shared/ipc.ts`），Zod `strictObject` 校验入参，响应沿用统一 `IpcResponse<T>` 封套：

| 通道 | 请求摘要 | 响应 |
| --- | --- | --- |
| `storyboard:read` | `dir`、`scriptId`、`traceId` | `StoryboardFilePayload \| null` |
| `storyboard:save` | `dir`、`scriptId`、文本、`expectedStamp`、`allowOverwrite`、`createBackup`、资产列表、`traceId` | `StoryboardSavePayload` |
| `storyboard:read-asset` | `dir`、`scriptId`、资产文件名、`traceId` | `StoryboardAssetPayload` |
| `storyboard:pick-import` | `traceId` | `StoryboardImportPayload \| null` |
| `storyboard:pick-image` | `dir`、`scriptId`、`shotId`、`traceId` | `StoryboardImagePayload \| null` |
| `storyboard:export` | 文件名、格式（`storyboard` / `csv` / `xlsx`）、文本、`traceId` | `StoryboardExportPayload` |

Round 11 新增 5 个版本管理通道（均 Zod `strictObject`；`versionFileName` 经 `isStoryboardVersionFileName` refine 防穿越）：

| 通道 | 请求摘要 | 响应 |
| --- | --- | --- |
| `storyboard:versions` | `dir`、`scriptId`、`traceId` | `readonly BackupInfo[]` |
| `storyboard:read-version` | `dir`、`scriptId`、`versionFileName`、`traceId` | `StoryboardFilePayload` |
| `storyboard:version-create` | `dir`、`scriptId`、`label: string \| null`、`traceId` | `BackupInfo` |
| `storyboard:version-delete` | `dir`、`scriptId`、`versionFileName`、`traceId` | `null` |
| `storyboard:version-restore` | `dir`、`scriptId`、`versionFileName`、`traceId` | `StoryboardFilePayload` |

入参校验要点：`dir` 非空且长度受限；`scriptId` / `shotId` 为不透明 id；资产文件名经资产文件名规则 refine；版本文件名经 `isStoryboardVersionFileName` refine；文本长度受限；`allowOverwrite` / `createBackup` 为布尔；资产数组张数与单个 base64 长度受限；导出文件名长度受限、格式为枚举。所有路径经安全拼接限定在项目目录内，拒绝 `..` / 越界（`FS_INVALID_PATH`）。

## 9. 工作台交互

### 9.1 入口与页面分离

- 剧本编辑台与分镜创作台为两套互不嵌套的页面壳层。剧本编辑台顶栏操作区提供「分镜」入口按钮（`storyboard-entry-button`）；无活动剧本、修复态或剧本 id 为空时禁用。点击进入独立分镜页面。
- 分镜页面自带完整壳层：顶栏（返回剧本按钮、面包屑、分镜标题输入、保存状态、新建/重排/导入/导出工具按钮）、左侧栏（剧本列表 + 场次导航）、主区分镜表、底部统计栏；不再借用剧本编辑台的顶栏、侧栏与底部状态栏，两页不共享顶栏。
- 分镜页「返回剧本」按钮（`storyboard-back-button`）回到剧本编辑台；进入分镜页与返回剧本均不持久化模式。
- 离开分镜页前：若创作台存在未保存内容，先调用 `flush()`；`flush` 返回 `false`（存在未保存失败/冲突）则提示「分镜尚未保存，已取消切换」并留在分镜页；成功后继续原流程。切换剧本、退出项目、切换项目前同样经过该门禁。新剧本以新 key 重新挂载创作台。
- 专注模式下不渲染分镜入口；进入专注模式时若处于分镜页先切回剧本编辑台。
- 既有剧本编辑台行为、保存状态、选择/修复/版本/导出 PDF 等完全不变；修复状态强制剧本编辑台。

### 9.2 加载与状态

挂载时调用 `loadStoryboard`：

- **loaded**：设置分镜、文件戳与已保存文本基线；对镜头中出现的唯一 `image` 资产逐个读取，成功存入 dataUrl 映射；失败记入缺失集合（显示占位，不阻止编辑）。
- **empty**：使用返回的空分镜、`stamp = null`；无保存动作（打开不改盘）。
- **parse-error**：显示损坏态（标题「分镜文件无法解析」、诊断列表 code + path、不含正文）；提供「重新加载」与「用空白分镜重建」按钮——重建以空白分镜 + `createBackup: true, allowOverwrite: true` 保存，旧文件自动备份；损坏态下禁用其余编辑/导入/导出。
- **加载失败**：错误态 + 重试按钮。

空白分镜打开时不立即写盘；首次真实修改后自动保存写入 `storyboards/<scriptId>.storyboard`。

### 9.3 自动保存

- 任何镜头/标题/图片改动 → 更新本地分镜（`updatedAtMs` 由注入的当前时间写入纯函数）并标记脏（先同步剧本快照再序列化比较）；防抖 800ms；同一时刻单飞；保存中再改则补存最新一次。
- 序列化文本与已保存基线相同 → 视为成功（no-op，不调 IPC）；否则 `saveStoryboard({ expectedStamp, allowOverwrite: false, createBackup: false })`，成功更新文件戳与基线。
- 保存状态指示 `sb-save-status`：`saved` / `dirty` / `saving` / `error` / `conflict`，文案对应「已保存 / 未保存 / 保存中… / 保存失败 / 文件被外部修改」。
- **冲突**：`SAVE_CONFLICT` → 冲突态横幅，提供「覆盖保存」（`allowOverwrite: true, createBackup: true`）与「重新加载」（丢弃本地修改并重载）。
- 其它失败 → 错误态横幅 + 重试按钮，保留未保存内容。
- 卸载 / 切换剧本前 `flush()`：等待当前保存结束；仍有 dirty/error/conflict → 返回 `false`，否则 `true`。flush 不丢弃未保存数据。文件损坏/冲突/失败场景绝不静默覆盖。

### 9.4 布局与主要操作

- **页面工具栏**（独立分镜页顶栏）：分镜标题输入（失焦或 Enter 提交）；保存状态；按钮：新建镜头、重排镜号、导入分镜…、版本管理（`sb-versions-button`）、导出下拉菜单（`sb-export-menu-button`）。统计 `N 镜 · M 场`（N = 镜头总数，M = 有镜头的场次数，不含未关联组）展示在底部状态栏。
- **场次导航**（独立分镜页左侧栏）：按场景顺序列出各场景（场号 + 标题 + 镜头数；空场景标题显示「（空场景）」），点击设置活动场次并滚动到对应分组；有未关联镜头时末尾显示「未关联」项。初始活动场次为第一场（无场景则未关联）。左侧栏同时保留剧本列表，可在剧本间切换（切换前经 flush 门禁）。
- **分镜表**：用语义化表格按视图顺序渲染分组——表头吸顶；每个场次一个分组标题行（场号/标题/镜头数/添加入口），其下为镜头行；无镜头显示「本场还没有镜头」+「新建镜头」。镜头行展示复选框、拖拽手柄、镜号、镜名（空显示「未命名镜头」）、图片缩略图（有图显示图片，无图占位「无图片」，缺失显示「图片文件缺失」）、景别、运镜、时长、画面内容（空显示「—」）、台词/声音、备注。
  - 点击行主体（非复选框）单选该镜头并在右侧编辑面板显示；复选框切换多选集合；多选集合与单选可并存，勾选 ≥1 个即显示批量条。
  - HTML5 拖拽排序：`dragstart` 写入镜头 id 与 `effectAllowed='move'`；`dragover` 按鼠标 Y 相对行中点决定 `before` / `after`，目标行上/下方显示 2px 插入线；`drop` 调 `reorderShot`，支持同组重排与拖到其他场镜头前后（跨场插入并更新场次归属）。
  - 两镜之间（同组相邻镜头行之间）渲染朱砂横线间隙行，悬停显示左端圆形「+」；右键横线弹出「新增分镜」，右键镜头行弹出「在此镜前新增分镜 / 在此镜后新增分镜」。新增镜头按锚点插入相邻位置、归属同组并自动选中。
  - 批量条：已选计数（1 镜及以上）；目标场次下拉 + 「移动到该场」（`moveShotsToScene`）；「删除所选」（`deleteShots`）；「取消选择」；工具条内提示「Delete 删除所选」，删除按钮 `title`「删除所选（Delete）」，编辑面板删除按钮 `title`「删除镜头（Delete）」。
- **编辑面板**：未选中镜头显示「选择一行镜头开始编辑」；选中后展示「镜头 <镜号或序号>」与关闭按钮。受控字段：镜名、场次（select，切换 = 移动到目标场末尾，保留镜头 id 与内容）、镜号、景别、运镜、时长（0..3600，非法输入不提交，失焦规范化；>3600 截断 3600，<0 归 0）、画面描述、台词、备注、图片区（预览 + 「选择图片…」+ 「移除图片」）；操作按钮：上移、下移（组首/组尾禁用）、复制镜头、删除镜头。
  - 文本类字段使用 onChange 即时更新，避免失焦丢字；改动均经 `updateShot` 进入自动保存。
- **导出**：顶栏统一为单一「导出」下拉菜单按钮 `sb-export-menu-button`（非 embedded 在 Workbench 工具栏，embedded 在 StoryboardPage 顶栏，不并列 5 个导出按钮）；菜单 `role="menu"`，项保留原 testId：`sb-export-button`（分镜文件 .storyboard）、`sb-export-xlsx-button`（Excel .xlsx）、`sb-export-csv-button`（CSV）、`sb-export-pdf-button`（PDF）、`sb-template-button`（CSV 导入模板）。导出 `.storyboard`、CSV、Excel 前先 flush 当前保存；文件名由剧本标题净化得到（去除 `\ / : * ? " < > |` 并 trim，空回退「分镜」），强制与格式一致的扩展名；CSV 模板文件名固定「分镜导入模板.csv」；用户取消不是错误；失败 toast 错误提示。详见 §15.1。

## 10. 错误处理

| 场景 | 行为 |
| --- | --- |
| `.storyboard` 损坏 / 版本不支持 / 字段非法 | 进入损坏态：展示诊断列表（code + path，不含正文），不写盘、不覆盖原文件；可重新加载，或经备份后用空白分镜重建 |
| 保存冲突（外部修改） | 粘滞等待用户处理：冲突横幅提供「覆盖保存」（先备份）或「重新加载」；不自动覆盖、不清脏状态 |
| 保存失败（权限/磁盘/写入等） | 错误态横幅 + 重试；保留未保存内容；失败记录 `errorCode`，不记录正文/标题/文件名/路径 |
| 图片资产缺失 | 镜头行与编辑面板显示「图片文件缺失」占位；镜头保留、无图；不阻断编辑与保存 |
| 导入文件格式不支持 | 拒绝并提示仅支持 `.storyboard` 原生分镜或 `.csv` 模板文件（`STORYBOARD_IMPORT_UNSUPPORTED`） |
| 导入文件 / 图片超限 | 拒绝并提示大小与张数上限（`STORYBOARD_IMPORT_TOO_LARGE`）；超限图片在收集阶段跳过不报错 |
| 导入解析错误（缺列/重复列/空文件/非法枚举/非法时长/非法图片名等） | 对话框内展示错误列表（行级错误带「第 N 行：」），不能导入；不改本地分镜 |
| 导入图片缺失 | 镜头保留、`image = null`，记录 warning（`IMPORT_IMAGE_MISSING`）；其余镜头正常导入 |
| 替换前备份失败 | `SAVE_BACKUP_FAILED`：不覆盖原 `.storyboard`，导入失败保留对话框与本地状态 |
| 导出失败 | 提示确认目标位置可写后重试（`STORYBOARD_EXPORT_FAILED`）；取消不记为错误 |

## 11. 错误码与日志事件

### 11.1 错误码

本轮新增 3 个错误码（`src/shared/errors.ts` 集中定义，面向用户文案在 `application/errors/user-messages.ts` 穷尽映射）：

| 错误码 | 触发条件 | 面向用户文案要点 |
| --- | --- | --- |
| `STORYBOARD_IMPORT_UNSUPPORTED` | 选择的导入文件扩展名不在 `.storyboard` / `.csv` 白名单；选择的图片扩展名不在 png/jpg/jpeg/webp | 不支持的分镜文件格式；仅支持 `.storyboard` 原生分镜或 `.csv` 模板文件，请重新选择 |
| `STORYBOARD_IMPORT_TOO_LARGE` | 导入文件超 2 MB；单张图片超 5 MB；图片超 40 张；图片累计超 30 MB；资产不合规 | 分镜导入文件过大；`.storyboard` / `.csv` 不能超过 2 MB，单张图片不能超过 5 MB，最多 40 张图片 |
| `STORYBOARD_EXPORT_FAILED` | 导出 `.storyboard` / CSV / 模板写入失败 | 导出分镜失败；请确认目标位置可写后重试 |

其余场景复用既有错误码：`FS_NOT_FOUND`、`FS_READ_FAILED`、`FS_WRITE_FAILED`、`FS_INVALID_PATH`、`SAVE_CONFLICT`、`SAVE_BACKUP_FAILED`、`IMPORT_READ_FAILED`、`SYSTEM_INVALID_INPUT`、`IPC_*`。

### 11.2 日志事件

分镜链路日志事件（事件名以代码为准，文档与源码由一致性测试双向校验）：

| 事件名 | 级别 | 含义 |
| --- | --- | --- |
| `storyboard.opened` | info | 分镜加载成功（空分镜或已解析；带 `scriptId`、`durationMs`） |
| `storyboard.load_failed` | error | 分镜文件读取失败（带 `scriptId`、`errorCode`） |
| `storyboard.parse_failed` | warn | 分镜解析失败，进入损坏态（带 `scriptId`；诊断不含正文） |
| `storyboard.saved` | info | 分镜保存成功（带 `scriptId`、`durationMs`） |
| `storyboard.save_failed` | error | 分镜保存失败（带 `scriptId`、`errorCode`） |
| `storyboard.image_pick_failed` | warn | 镜头图片选择失败（带 `scriptId`、`errorCode`）；用户取消不记日志 |
| `storyboard.asset_read_failed` | warn | 镜头图片资产读取失败（带 `scriptId`、`errorCode`）；缺失图片按告警占位 |
| `storyboard.import_pick_failed` | warn | 外部导入文件选择/读取失败（带 `errorCode`）；用户取消不记日志 |
| `storyboard.imported` | info | 分镜导入成功（带 `scriptId`、`durationMs`） |
| `storyboard.import_failed` | error | 分镜导入失败（带 `scriptId`、`errorCode`、`err` 摘要） |
| `storyboard.export_cancelled` | info | 用户取消分镜导出（取消不是错误；仅 `traceId`） |
| `storyboard.exported` | info | 分镜导出成功（带 `durationMs`） |
| `storyboard.export_failed` | error | 分镜导出失败（带 `errorCode`、`err` 摘要） |
| `storyboard.version_rejected` | warn | 分镜版本操作输入校验拒绝（`errorCode: SYSTEM_INVALID_INPUT`；不含标签文本、文件名与目录） |
| `storyboard.version_created` | info | 保存手动分镜版本成功（仅 `traceId` / `scriptId`） |
| `storyboard.version_create_failed` | warn | 保存手动分镜版本失败（带 `scriptId`、`errorCode`） |
| `storyboard.version_deleted` | info | 删除分镜版本成功（自动快照 / 安全备份 / 手动版本；仅 `traceId` / `scriptId`） |
| `storyboard.version_delete_failed` | warn | 删除分镜版本失败（带 `scriptId`、`errorCode`） |
| `storyboard.version_restored` | info | 切换分镜版本成功（仅 `traceId` / `scriptId`） |
| `storyboard.version_restore_failed` | warn | 切换分镜版本失败（带 `scriptId`、`errorCode`） |
| `storyboard.versions_failed` | warn | 列出分镜版本失败（带 `scriptId`、`errorCode`） |
| `storyboard.version_read_failed` | warn | 读取分镜版本预览失败（带 `scriptId`、`errorCode`） |

事件字段仅允许 `scriptId`、`traceId`、`durationMs`、`errorCode`、`err`（名称 + 消息，不含正文）。日志、错误信息与诊断不得包含分镜标题、镜名、台词、画面描述、备注、资产文件名与绝对路径。

## 12. 非目标

- 时间轴 / 动态分镜 / 视频预览 / AI 生成；分镜 PDF 导出已由 Round 10 纳入（见 §14）。
- 分镜级回收站、自动多份滚动快照（仅保留唯一自动快照 + 手动版本长期保留）；资产文件自动清理。
- 新应用菜单项、命令目录项与快捷键；`.screenplay` 语法与语义、美式版式预设、分页与 PDF 黄金值不变。

## 13. 验收与测试覆盖清单

契约与验收项（实现方按设计文档测试计划落地，不在本文断言测试结果）：

- **格式**：空/多镜头序列化确定性（键顺序、末尾换行、幂等 round-trip）；各字段校验错误（非法 JSON、版本、未知字段、枚举、范围、重复 id、图片名、超限）；中文/引号/换行/emoji 往返。
- **场次联动**：分组顺序、空场、未关联（`null` 与失联）、手写场号显示；剧本改场景后镜头跟随或落入未关联；快照在保存前刷新；计数满足 `linked + unlinked = total`。
- **操作纯函数**：新建（各组自动镜号）、更新、删除、复制（新 id/副本名/紧邻）、上下移边界、同组/跨组/自身重排、跨场移动（冲突补号）、重排镜号、标题截断、快照同步、不变量校验；全部不改入参。
- **CSV**：模板表头；导出/再导入往返；BOM/CRLF/LF；引号转义、字段内逗号/换行/引号；列乱序；未知列 warning；缺列/重复列/空文件/非法枚举/非法时长/非法图片名行错误；中文枚举与英文代码。
- **导入**：原生/CSV 解析为草稿；`matchImportScenes`（ref/title/同名多场按序号/仅序号/标题不匹配不退回序号/空标题无序号）；apply 的 append/replace、`sceneChoices` 覆盖、新 id 全唯一、图片请求/扩展名/缺失告警、镜号冲突补号、快照同步、保留分镜元数据。
- **存储与集成**：缺失读取 → `null`；保存布局正确、文本精度、文件戳；幂等 no-op（不写不备份）；每次真实保存刷新唯一自动快照 `autosave.storyboard`；冲突（戳不符、缺/多文件、`allowOverwrite`）；`createBackup: true` 覆盖前备份内容等于旧文本且命名合法；备份失败不覆盖原文件；资产写入/校验；路径穿越拒绝；6 个分镜通道 + 5 个版本管理通道 Zod 拒绝未知字段/非法 id/非法版本名/超限资产，合法请求路由到假端口；版本存储/列表倒序/sidecar/切换/删除/损坏拒绝见 §15.3。
- **组件与 E2E**：分组/表格行/统计渲染；选中/多选/批量删除/批量移动；上移下移边界；复制；标题编辑；图片选择/移除/缺失提示/重开持久化；损坏态与备份重建；冲突横幅与覆盖/重载；导入预览、匹配默认值、改派统计、替换备份提示、确认携带备份标志与资产；导出下拉菜单（5 菜单项、外部/Esc/键盘、取消不报错）与 toast；版本管理对话框（列表、只读预览、保存、二次确认切换/删除、禁用态）见 §15.4；保存状态流转；入口/返回独立页面不嵌套剧本壳层；flush 保护（未保存阻止离开）。

## 14. Round 10 扩展：效率包（P0）与剧本-分镜联动（P1）

> 本节覆盖 Round 10 对分镜工作台的增量能力；与上文既有约定并存，未改动 `.storyboard` 文件格式、CSV 列定义与排版黄金值。

### 14.1 新增核心纯函数（`src/core/storyboard/`）

| 模块 | 公开 API | 说明 |
| --- | --- | --- |
| `stats.ts` | `formatDurationHuman(totalSec)`、`sumShotDuration(shots)`、`storyboardDurationStats(view)`、`UNLINKED_DURATION_KEY = 'unlinked'` | 时长人类可读（`0 秒` / `45 秒` / `1 分 05 秒` / `1 小时 02 分 03 秒`）；按场次/未关联汇总（`sceneDurations` 键为 `sceneId` 或 `unlinked`） |
| `filter.ts` | `StoryboardFilter`、`EMPTY_STORYBOARD_FILTER`、`isStoryboardFilterActive`、`matchesStoryboardFilter`、`filterStoryboardView` | 关键词（镜名/画面/台词/备注/镜号，大小写不敏感）+ 景别 + 运镜 + 图片（全部/有图/无图）；过滤态隐藏无匹配分组，空组不计可见镜头 |
| `script-link.ts` | `sceneScriptLines(screenplay, sceneRef)`、`shotSceneStatus(screenplay, shot)` | 场次原文段（含 sceneHeading，至下一 sceneHeading 之前）；镜头关联状态 `linked` / `missing` / `unlinked` |
| `breakdown.ts` | `ShotCandidate`、`breakdownScene(screenplay, sceneRef)` | 规则化拆镜：动作元素 → 1 个候选（景别关键词 特写→closeUp / 近景→mediumCloseUp / 中景→medium / 全景·远景→full / 空镜→empty；运镜关键词 推→push / 拉→pull / 摇→pan / 移→track / 跟→follow / 升·降→crane / 环绕→orbit，设计稿中的 `dolly` 因枚举无此成员映射为 `track`；时长取文本 `N秒` 默认 3、clamp 1..60；镜名取前 16 字）；对白元素 → 1 个候选（description 取之前最近动作前 16 字或「对白镜头」）；单场上限 `min(50, maxShots)` |
| `xlsx.ts` | `serializeStoryboardXlsx(screenplay, storyboard)`、`parseStoryboardXlsx(bytes)` | 最小合法 OOXML（`fflate` 打包/解包，无第三方表格库）。工作表名「分镜」，11 列表头与 `STORYBOARD_CSV_HEADERS` 完全一致、行顺序与 CSV 导出一致（共享行构造器 `storyboardExportRows`）。解析只读首个工作表（sharedStrings / inlineStr / 数值 / 空单元格 / 公式缓存值），输出 RFC4180 CSV 文本。无法解压/无工作表/无行 → 诊断 `XLSX_PARSE_FAILED`（`row: null`，文件级）且 `csvText: ''`。2 MB 上限由调用方在读取前检查 |
| `clipboard.ts` | `parseClipboardShots(text)` | TSV（含 `\t`）/ 逗号 CSV / 纯文本逐行；首行匹配表头列名（至少含 `画面描述` 或 `镜名`）按列映射，否则 11 列无表头位置映射，单列按行取 description；枚举中英文均支持，非法值记诊断回退 `unspecified`；时长缺省 3，非法/越界记诊断并规整；文本按 `STORYBOARD_LIMITS` 截断；数据行上限 200 |
| `print.ts` | `buildStoryboardPrintHtml({ screenplay, storyboard, assets })` | 分镜打印 HTML：`@page { size: A4 landscape; margin: 12mm }`，内联 CSS 无脚本无外链；标题 + 剧本名 + 总镜数/总时长/场数统计；按场次分组（场号/标题/本场镜数/本场时长）；每镜块含镜号、镜名、景别、运镜、时长、画面、台词/声音、备注与可选缩略图（仅 `data:image/` 前缀资产，否则「无图」占位）；所有用户文本 HTML 转义；镜头块 `break-inside: avoid` |
| `operations.ts` | `moveShotsRelative(storyboard, shotIds, targetShotId, position, nowMs)` | 多选相对移动：`shotIds` 去重保序、排除目标自身；从数组移除后以目标为锚点整组插入（`before`/`after`）；跨场时同步场次快照并按 `nextShotNo` 补冲突镜号；非法输入返回 `null`，不改入参 |

`parseStoryboardImport` 入参 `format` 扩展接受 `'xlsx'`（走与 `'csv'` 相同的文本解析路径，返回 `ParsedStoryboardImport.format` 为 `'csv'`）。

### 14.2 P0 效率包 UI 约定

- **撤销 / 重做**：`useStoryboardHistory` 状态机（`src/renderer/features/storyboard/use-storyboard-history.ts`）深度 50；同一镜头同一文本字段 800ms 内连续修改合并为 1 条；首次加载/重载/损坏重建/导入后重置（导入不入历史）；撤销/重做走统一 `persist` 自动保存与冲突逻辑，冲突时仍允许本地编辑不静默覆盖。快捷键 `Ctrl/Cmd+Z` 撤销、`Ctrl/Cmd+Shift+Z` / `Ctrl/Cmd+Y` 重做；事件目标在 `input/textarea/select/contentEditable` 内不劫持。按钮 `sb-undo-button` / `sb-redo-button`（无历史禁用）。
- **表格内联编辑**：8 个字段（`shotNo`、`title`、`shotSize`、`cameraMove`、`durationSec`、`description`、`dialogue`、`note`）；单元格容器 `sb-cell-<field>`，编辑控件 `sb-inline-<field>`；双击单元格进入，`Enter`（文本/数字）或 `Ctrl/Cmd+Enter`（多行）/ blur 提交，`Esc` 取消，景别/运镜 change 即提交；时长空按 0、负数归 0、>3600 截 3600、非数字不提交。
- **搜索与筛选**：`sb-search-input`、`sb-filter-size`、`sb-filter-move`、`sb-filter-image`、`sb-filter-summary`（`显示 X / Y 镜`）、`sb-filter-clear-button`、空态 `sb-filter-empty`；仅为视图状态，不写文件、不入撤销历史；左侧场次计数保持总数。
- **时长统计**：底栏 `sb-duration-summary`（`总时长 <human>`）与场次分组标题 `sb-scene-group-duration`（`N 镜 · <human>`）；既有 `sb-shot-count` 文本口径 `${N} 镜 · ${M} 场` 不变。
- **PDF 导出**：`sb-export-pdf-button`（非 embedded 在 Workbench 工具栏，embedded 在 StoryboardPage 顶栏，同一时刻 DOM 唯一）；流程 `flush()` → `buildStoryboardPrintHtml` → `exportPdf({ html, suggestedFileName: '<净化标题>.pdf' })`；取消不报错，成功 toast「已导出 PDF」，失败 toast 错误文案。

### 14.3 P1 剧本-分镜联动 UI 约定

- **剧本原文与跳转**：`ShotInspector` 折叠区 `sb-script-excerpt`（行 `sb-script-line`，元素类型前缀；最多 40 行，超出显示 `sb-script-excerpt-omitted`；空态 `sb-script-excerpt-empty`「该镜头未关联剧本场次」）；`sb-script-jump-button`「定位到剧本」仅 `linked` 可用，未关联/失联禁用并 `title` 说明。`StoryboardWorkbench` / `StoryboardPage` 可选 `onOpenScriptScene(sceneId)`；`workspace-page` 先 `flushStoryboardGate()`（失败提示「分镜尚未保存，已取消切换」并留在分镜页），通过后切回剧本页并 `scrollToElement(sceneId, true)`（rAF 短重试）。
- **规则化拆镜**：`sb-breakdown-button` → 对话框 `sb-breakdown-dialog`：场次下拉 `sb-breakdown-scene-select`（默认当前场次或首场）、候选项 `sb-breakdown-row` + `sb-breakdown-checkbox`（默认全选，切换场次重生成并全选）、行内字段 `sb-breakdown-title/size/move/duration/description/dialogue`、确认 `sb-breakdown-confirm-button`（无勾选禁用）。确认后按序插入所选场次末尾，新 id/场次快照/镜号自动补齐并避免同组冲突，一次 `persist` 记 1 条撤销历史，选中首个新镜头，toast「已添加 N 个镜头」；取消不改数据。
- **Excel `.xlsx`**：导入沿用 pickImport → `parseStoryboardImport({format:'xlsx'})` → 预览匹配 → 追加/替换（失败复用 `STORYBOARD_IMPORT_UNSUPPORTED`；2 MB 上限）；导出 `sb-export-xlsx-button`：`serializeStoryboardXlsx` → base64 → `exportStoryboard({ format:'xlsx', text: base64 })`，主进程 base64 解码后二进制原子写盘，成功 toast「已导出 Excel」。主进程 `pickImport` 白名单为 `.storyboard` / `.csv` / `.xlsx`（不接 `.xlsm`）。
- **多选拖拽**：拖拽集合 = 若来源镜头在多选集合内则按未过滤视图顺序收集多选镜头，否则单镜头；`DataTransfer` 携带 `JSON.stringify(ids)`（兼容旧纯字符串单 id）；所有被拖行 `is-dragging`；drop 用 `moveShotsRelative` 一次 `persist`（1 条撤销），目标属于拖拽集合时忽略。
- **剪贴板批量粘贴**：`sb-paste-shots-button`；非输入控件聚焦时 `Ctrl/Cmd+V` 拦截并读取剪贴板（输入控件内保留原生粘贴）。读取经 `services.readClipboardText()` → 主进程 `clipboard:read-text`（Electron `clipboard.readText()`；E2E 环境变量 `SCREENPLAY_E2E_CLIPBOARD_TEXT` 覆盖；无 bridge 时回退 `navigator.clipboard`）。解析失败/空/无候选 toast 错误不改数据；成功按选中镜头之后插入（无选中则活动场次末尾或未关联组末尾），候选场景字段被目标覆盖、补 id 与镜号，一次 `persist` 1 条撤销，toast「已粘贴 N 个镜头」。
- **Delete 删除镜头**：非输入控件、无修饰键、无打开的模态对话框且分镜未锁定时，`Delete` 优先删除多选集合，否则删除单选镜头；无选中行不拦截。复用 `removeShots` → `deleteShots`，走统一 `persist`（1 条撤销历史、自动保存），并清理单选/多选/编辑态。守卫条件：事件目标在 `input/textarea/select/contentEditable` 内不触发；导入 / 版本 / 拆镜等内部对话框、`locked` 锁定期间不触发；壳层插件对话框按 `[role="dialog"]` / `[aria-modal="true"]` 兜底拦截；`Ctrl/Cmd/Alt/Shift + Delete` 等修饰键组合交还原生行为，不 `preventDefault()`。

### 14.4 新增 IPC 通道

| 通道 | 请求 | 响应 | 说明 |
| --- | --- | --- | --- |
| `clipboard:read-text` | `{ traceId }` | `{ text: string }` | 主进程读取剪贴板纯文本；E2E 经 `SCREENPLAY_E2E_CLIPBOARD_TEXT` 覆盖；不新增应用端口，不新增日志事件 |

`storyboard:export` 的 `format` 合法值扩展为 `storyboard` / `csv` / `xlsx`，xlsx 时 `text` 为 base64 编码二进制；`storyboard:pick-import` 支持 `.xlsx` 并返回 `format: 'xlsx'` + 转换后的 CSV 文本（`sizeBytes` 为原文件字节数）。

### 14.5 测试覆盖（Round 10）

- core 单测：`tests/unit/core/storyboard/{stats,filter,script-link,breakdown,xlsx,clipboard,print}.test.ts`，`operations.test.ts`（`moveShotsRelative`）、`import.test.ts`（xlsx 路径）。
- 渲染器：`tests/unit/renderer/use-storyboard-history.test.ts`；组件 `tests/component/app/storyboard-workbench.test.tsx`（P0/P1 共 40 例）。
- 集成：`tests/integration/fs-storyboard-repository.test.ts`（xlsx 识别/拒绝/导出）、`tests/integration/ipc-contract.test.ts`（export xlsx、`clipboard:read-text`）。
- E2E：`tests/e2e/storyboard.spec.ts` 共 20 条（含 P0 5 条、P1 5 条）。

## 15. Round 11 扩展：导出菜单收拢与分镜版本管理

> 本节覆盖 Round 11 增量；未改动 `.storyboard` 正文件格式、CSV 列定义与现有安全备份（`storyboard-v-*`）兼容。

### 15.1 导出下拉菜单

- 顶栏移除并列的「导出 .storyboard / 导出 CSV / CSV 模板 / 导出 PDF / 导出 Excel」按钮，统一为单一「导出」下拉按钮 `sb-export-menu-button`（`aria-haspopup="menu"`、`aria-expanded`）；非 embedded 模式在 Workbench 工具栏、embedded 模式在 StoryboardPage 顶栏，同一时刻 DOM 仅一处。
- 复用 `src/renderer/ui/menu.tsx` 的 `Menu` 原语：菜单 `role="menu"`，`data-testid="sb-export-menu"`；打开时焦点落到首个菜单项，支持 `ArrowUp/Down`、`Home/End`、`Enter`、`Space` 导航；点击外部（`mousedown`）与 `Esc` 关闭；`Esc` 与选择菜单项后焦点回到触发按钮；菜单打开时再次点击触发按钮仅关闭不重开。
- 菜单项顺序与 testId：分镜文件（.storyboard）`sb-export-button`、Excel（.xlsx）`sb-export-xlsx-button`、CSV `sb-export-csv-button`、PDF `sb-export-pdf-button`、CSV 导入模板 `sb-template-button`。
- 各菜单项复用既有导出函数与 toast 文案；用户取消（`filePath: null`）不报错；组件 `src/renderer/features/storyboard/export-menu.tsx`（`StoryboardExportMenu` / `STORYBOARD_EXPORT_MENU_ITEMS`）。

### 15.2 版本管理对话框与交互

- 分镜页顶栏与独立模式工具栏提供「版本管理」按钮 `sb-versions-button`，调用 Workbench 句柄 `openVersions()`；对话框 `sb-versions-dialog` 由 Workbench 渲染（损坏态 / 加载失败态同样可打开，便于切回历史版本），`StoryboardWorkbenchHandle` 追加 `openVersions`。
- **保存当前版本**：输入框 `sb-version-label-input`（可选，`maxLength=60`，placeholder 提示「手动版本」语义）与按钮 `sb-version-create-button`；空标签传 `null`，UI 缺省显示「手动版本」。未加载 / 损坏态 / 空分镜（0 镜头）或保存中禁用；点击先 `flush()`（失败在对话框内显示错误、不创建），成功调用 `createStoryboardVersion` 并 toast「已保存版本」、刷新列表并选中新版本。触发按钮 `Enter` 等价点击。
- **版本列表**：`sb-versions-list` / `sb-versions-empty`；每项 `sb-version-item`（`data-version-file`、`data-version-kind`、选中标记 `data-selected`/`aria-current`），展示标签 `sb-version-item-label`（手动版本 `label ?? '手动版本'`；唯一自动快照「自动保存」；历史安全备份「安全备份」）、类型徽章 `sb-version-item-badge`、时间 `sb-version-item-time`、大小 `sb-version-item-size`；按时间倒序。列表加载失败显示错误横幅。
- **只读预览**（`sb-version-preview`）：读取选中版本文本并在渲染层 `parseStoryboard`；加载态 `sb-version-preview-loading`、读取/解析失败 `sb-version-preview-error`；就绪内容 `sb-version-preview-content` 展示标签/徽章/时间、统计 `sb-version-preview-stats`（`N 镜 · M 场 · 总时长 <human>`）、分镜标题 `sb-version-preview-title`、按场次分组的镜头表格 `sb-version-preview-group` / `sb-version-preview-shot`（镜号、镜名、景别中文、运镜中文、时长、画面内容、台词/声音）；0 镜头版本展示 `sb-version-preview-empty-shots`「该版本为空分镜（0 个镜头）」而非报错；未选中显示 `sb-version-preview-empty`。预览读取用序号丢弃过期响应。
- **切换到此版本**：`sb-version-restore-button` → 内联二次确认 `sb-version-restore-confirm-bar`（提示「切换后当前分镜将被此版本覆盖并写入磁盘，无法撤销（如需保留请先保存当前版本）。」）→ `sb-version-restore-confirm` 确认 / `sb-version-restore-cancel` 取消。确认流程：先 `flush()`（失败显示 `sb-versions-action-error` 且不调用恢复）→ `restoreStoryboardVersion`（主进程校验内容可解析后覆盖正文件并同步刷新自动快照）→ 渲染层解析返回文本，更新分镜/标题/文件戳/已保存基线，`autosave.reset()`，重置撤销重做历史、单选/多选、筛选、拖拽、右键菜单、批量条与编辑态，重新加载图片资产，关闭对话框并 toast「已切换到该版本」。切换后立即可编辑（后续编辑以新戳继续保存）；冲突/损坏场景不覆盖当前文件。
- **删除版本**：`sb-version-delete-button` → 内联二次确认 `sb-version-delete-confirm-bar` → `sb-version-delete-confirm` / `sb-version-delete-cancel`。手动版本文案「删除后不可恢复。」；自动版本（含安全备份）文案「删除后不可恢复，下次保存分镜时会重新生成自动保存。」。确认后调用 `deleteStoryboardVersion`，toast「已删除版本」并刷新列表选中相邻版本（删空回到空态）。自动快照删除后下次真实保存重新生成；手动版本连带删除 `.meta.json`。
- 对话框关闭（`Esc` / 关闭按钮）不修改分镜；业务状态与失败错误（`sb-versions-action-error`）由 Workbench 管理。

### 15.3 版本存储、安全与兼容

- 存储位置 `.backup/<scriptId>/storyboards/`；`autosave.storyboard` 为唯一自动快照，每次真实 `saveStoryboard`（内容有变化）在写正文件前原子刷新，写失败返回 `SAVE_BACKUP_FAILED` 且不动正文件；幂等 no-op 不刷新。
- 手动版本 `sb-v-<timestamp>.storyboard` + `<fileName>.meta.json`（`{schemaVersion:1,label,createdAtMs}`）；`createVersion` 只复制当前已落盘分镜，meta 写失败回滚快照；标签 trim、空白→`null`、>60 字拒绝；同毫秒重名追加 `-1`、`-2`…。
- 历史安全备份 `storyboard-v-*` 仍由替换导入（`createBackup: true`）与覆盖保存生成，`StoryboardSavePayload.backupFileName` 语义不变（正常保存为 `null`）；版本列表把它们与 `autosave.storyboard` 都作为 `kind: 'auto'` 展示，UI 区分「自动保存」与「安全备份」。
- `restoreVersion` 读取版本 → `parseStoryboard` 校验（损坏返回 `SYSTEM_INVALID_INPUT`，消息「版本内容已损坏，无法切换」，不改动当前文件）→ 原子写正文件并同步刷新自动快照（切换目标为自动快照本身时无需重复写）；返回新文本与文件戳。
- 版本文件名经 `isStoryboardVersionFileName` 校验 + `safeJoin` 限定目录，拒绝穿越、越界与任意 `.storyboard` 文件；错误码复用 `SYSTEM_INVALID_INPUT`、`FS_NOT_FOUND`、`FS_READ_FAILED`、`FS_WRITE_FAILED`、`FS_INVALID_PATH`、`SAVE_BACKUP_FAILED`（无新增错误码）。
- 日志事件见 §11.2（新增 9 个 `storyboard.version*` 事件）；日志不含标签文本、版本文件名、目录与分镜正文；IPC 入参全 `strictObject`，preload 仅最小桥接 5 个方法。

### 15.4 测试覆盖（Round 11）

- 单元：`tests/unit/application/storyboard/versions.test.ts`（5 个版本用例的校验、归一化、日志事件、脱敏与错误透传）；`tests/unit/shared/file-name.test.ts`（版本文件名安全校验）。
- 集成：`tests/integration/fs-storyboard-repository.test.ts`（自动快照刷新/删除重建、手动版本快照+sidecar、列表倒序、读取、切换覆盖与自动快照同步、损坏版本拒绝且不改当前、路径穿越/非法名/非法标签拒绝、缺当前文件 `FS_NOT_FOUND`）；`tests/integration/ipc-contract.test.ts`（5 个版本通道合法路由与非法入参拒绝）。
- 组件：`tests/component/app/storyboard-workbench.test.tsx`（导出菜单先开后点；Delete 快捷键：单选删除、多选删除、多选优先于单选、输入框聚焦不触发、无选中不触发、模态对话框不触发、锁定不触发、修饰键组合不触发、撤销恢复）；`tests/component/app/storyboard-versions.test.tsx`（导出菜单交互与取消不报错；版本列表/预览/空分镜/空态/损坏态禁用/保存/二次确认切换与瞬态重置/flush 失败/删除/读取失败）。
- E2E：`tests/e2e/storyboard.spec.ts`（既有导出用例改为先开菜单再点项；新增导出菜单交互与键盘用例、版本管理全流程用例；Delete 快捷键：单选删除并落盘 + Ctrl+Z 撤销恢复、多选批量删除、输入框内不删除）。

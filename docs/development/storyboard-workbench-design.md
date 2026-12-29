# 分镜创作台与外部分镜导入设计（冻结）

> 状态：**已冻结**（组织者 o_000SXf2qVFk 编写；实施方必须严格按本文契约落地，偏离必须先回报）。
> 基线：HEAD `8e3dd0a`（Round 9 Phase 1 已提交、工作区干净）。
> 用户已确认的四项决策：**1. 原生格式；2. 可选；3. 允许；4. 同时做。**
> 展开：外部分镜交换与内部存储统一采用原生 `.storyboard` 格式（另提供 CSV 模板导入）；分镜图片为可选能力；替换现有分镜前允许且必须自动备份；分镜创作台与外部分镜导入同一轮同时制作。

全局约束（与 `AGENT.md`、Round 9 设计一致）：

- 不新增 npm 依赖；不修改 `.screenplay` 语法与语义；不改 `US_FEATURE_PRESET` / 分页 / PDF 黄金值；不动 `tests/剧本/测试1` 与 `examples/night-shift.screenplay`。
- 分层：纯算法放 `src/core/storyboard/**`（无 IO / DOM / 时间 / 随机数，`newId`、`nowMs` 注入）；端口与用例放 `src/application/**`；特权 IO 与对话框放 `src/main/**`；桥与契约放 `src/shared/**`、`src/preload/**`；UI 放 `src/renderer/features/storyboard/**`、`src/renderer/pages/storyboard/**` 与 `src/renderer/pages/script-editor/workspace-page.tsx`。
- 所有预期失败返回 `Result` / 诊断数组，不抛异常；禁止 `any`；外部输入（IPC）必须 Zod 校验。
- 日志、错误信息、诊断不得包含分镜正文、台词、标题、资产文件名、绝对路径。
- 不执行 `git commit`；不执行 `npm run pack:win`（由组织者验收后统一打包）。
- 不得删除或跳过既有失败测试来“变绿”；改动既有测试仅限适配新增契约字段（`UseCases` / `Services` / `ScreenplayBridge` 测试替身等）。

---

## 1. 范围与非目标

### 1.1 本轮范围

1. **分镜创作台**（Storyboard Workbench）
   - 与当前打开的剧本场次实时联动：按剧本场景分组以表格行展示镜头（含空场分组、未关联分组）。
   - 镜头行编辑：镜名、镜号、场次归属、景别、运镜、时长、画面内容、台词/声音、备注、可选图片。
   - 操作：新建镜头、复制镜头、删除镜头、上移/下移、站内拖拽排序（同组）、移动到其他场次、多选（复选框）批量删除/批量移动、镜号重排、分镜标题编辑。
   - 图片：可选，逐镜选择图片（主进程复制到项目资产目录），移除图片引用。
   - 导出：导出 `.storyboard`、导出 CSV、导出 CSV 模板。
   - 自动保存（防抖 + 单飞 + 冲突粘滞）、切换剧本前 flush、损坏文件保护。
2. **外部分镜导入**
   - 原生 `.storyboard` 导入；CSV 模板导入。
   - 场次匹配（原生 `sceneRef` → 标题 → 场次序号；预览可逐组改派）。
   - 追加（append）与替换（replace）两种模式；**替换前自动备份**旧分镜到 `.backup/<scriptId>/storyboards/`。
   - 可选图片：导入文件同目录同名图片随镜头一并导入到资产目录；缺失时按告警跳过（镜头保留、无图）。

### 1.2 非目标

- 不做时间轴/动态分镜/视频预览/AI 生成/分镜 PDF 导出。
- 不做分镜版本管理 UI（只保留替换前磁盘备份文件）。
- 不做分镜级回收站；不自动删除任何资产文件（孤儿资产保留，无害）。
- 不新增应用菜单项、命令目录项与快捷键（不修改 `src/shared/command-catalog.ts`、`src/main/menu/app-menu.ts`）。

---

## 2. 领域模型与原生 `.storyboard` 格式（core）

目录：`src/core/storyboard/`，导出入口 `src/core/storyboard/index.ts`。

### 2.1 类型与枚举（`types.ts`）

```ts
export const STORYBOARD_FORMAT_VERSION = 1 as const;
export const STORYBOARD_FILE_EXTENSION = '.storyboard';

export const SHOT_SIZES = [
  'unspecified', 'extremeLong', 'long', 'full', 'medium', 'mediumCloseUp',
  'closeUp', 'extremeCloseUp', 'empty',
] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];
export const SHOT_SIZE_LABELS: Readonly<Record<ShotSize, string>> = {
  unspecified: '未指定', extremeLong: '大远景', long: '远景', full: '全景', medium: '中景',
  mediumCloseUp: '中近景', closeUp: '近景', extremeCloseUp: '特写', empty: '空镜',
};

export const CAMERA_MOVES = [
  'unspecified', 'static', 'push', 'pull', 'pan', 'tilt', 'track', 'follow',
  'crane', 'handheld', 'zoom', 'orbit',
] as const;
export type CameraMove = (typeof CAMERA_MOVES)[number];
export const CAMERA_MOVE_LABELS: Readonly<Record<CameraMove, string>> = {
  unspecified: '未指定', static: '固定', push: '推', pull: '拉', pan: '摇', tilt: '俯仰',
  track: '横移', follow: '跟', crane: '升降', handheld: '手持', zoom: '变焦', orbit: '环绕',
};

export const STORYBOARD_LIMITS = {
  titleMax: 80,          // 分镜标题
  shotTitleMax: 60,      // 镜名
  shotNoMax: 12,         // 镜号
  textFieldMax: 2000,    // description / dialogue / note 各自上限
  durationMaxSec: 3600,
  maxShots: 2000,
  maxImportFileBytes: 2 * 1024 * 1024,
  maxImportImages: 40,
  maxImageBytes: 5 * 1024 * 1024,
  maxImportImagesTotalBytes: 30 * 1024 * 1024,
} as const;

export interface StoryboardShot {
  readonly id: string;              // 镜头稳定 id：`sh_...`（isSafeOpaqueId）
  readonly sceneRef: string | null; // 关联的剧本 `@scene` 元素 id；null = 未关联
  readonly sceneTitle: string;      // 场次标题快照（未关联时用于显示与再次导入匹配）
  readonly sceneOrdinal: number;    // 场次序号快照：1 起；0 = 未知
  readonly shotNo: string;          // 镜号（字符串，可为 "12A"；新建/复制默认自动取组内下一个整数）
  readonly title: string;           // 镜名
  readonly shotSize: ShotSize;
  readonly cameraMove: CameraMove;
  readonly durationSec: number;     // 0..3600，有限数
  readonly description: string;     // 画面内容
  readonly dialogue: string;        // 台词/声音
  readonly note: string;            // 备注
  readonly image: string | null;    // 资产文件名（仅 basename，如 `sh_ab12.png`）或 null
}

export interface Storyboard {
  readonly format: 'storyboard';
  readonly version: 1;
  readonly id: string;              // `sb_...`
  readonly scriptId: string;        // 所属剧本 `%id`
  readonly scriptTitle: string;     // 剧本标题快照（显示/导出用，保存前同步）
  readonly title: string;           // 分镜标题，默认 `${scriptTitle} 分镜`
  readonly updatedAtMs: number;     // 信息字段，不参与冲突检测
  readonly shots: readonly StoryboardShot[]; // 全局顺序：数组顺序即镜头顺序
}

export function isStoryboardAssetFileName(name: string): boolean;
// ^[A-Za-z0-9_-]{1,80}\.(png|jpg|jpeg|webp)$
export function isImageMimeType(value: string): value is StoryboardImageMime;
export type StoryboardImageMime = 'image/png' | 'image/jpeg' | 'image/webp';
export function mimeTypeFromAssetFileName(name: string): StoryboardImageMime;
export function createEmptyStoryboard(input: {
  id: string; scriptId: string; scriptTitle: string; title?: string; nowMs: number;
}): Storyboard; // title 缺省 `${scriptTitle || '未命名剧本'} 分镜`
```

### 2.2 原生 `.storyboard` 文件（`format.ts`）

`.storyboard` 是 UTF-8（无 BOM）JSON 文本，确定性序列化（固定字段顺序、2 空格缩进、LF、末尾换行）：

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

- `serializeStoryboard(storyboard): string`：对象键顺序固定为 `format, version, id, scriptId, scriptTitle, title, updatedAtMs, shots`；每个 shot 键顺序固定为 `id, sceneRef, sceneTitle, sceneOrdinal, shotNo, title, shotSize, cameraMove, durationSec, description, dialogue, note, image`。序列化前不静默修正非法值；调用方保证模型合法。
- `parseStoryboard(text): ParseStoryboardResult`
  ```ts
  export type StoryboardDiagnosticCode =
    | 'SB_INVALID_JSON' | 'SB_UNSUPPORTED_VERSION' | 'SB_INVALID_FIELD'
    | 'SB_UNKNOWN_FIELD' | 'SB_DUPLICATE_ID' | 'SB_TOO_MANY_SHOTS';
  export interface StoryboardDiagnostic {
    readonly code: StoryboardDiagnosticCode;
    readonly path: string;   // 如 `shots[2].shotSize`
    readonly message: string; // 中文可读说明（不含正文）
  }
  export type ParseStoryboardResult =
    | { readonly ok: true; readonly storyboard: Storyboard }
    | { readonly ok: false; readonly diagnostics: readonly StoryboardDiagnostic[] };
  ```
  严格校验：JSON 解析失败 → `SB_INVALID_JSON`；`format !== 'storyboard'` 或 `version !== 1`（正整数且仅支持 1）→ `SB_UNSUPPORTED_VERSION`（version 为其它正整数）或 `SB_INVALID_FIELD`；顶层与 shot 出现未声明字段 → `SB_UNKNOWN_FIELD`；类型/枚举/长度/范围不符 → `SB_INVALID_FIELD`；`id` 重复（storyboard id 不要求唯一，shot id 必须唯一）→ `SB_DUPLICATE_ID`；超过 `maxShots` → `SB_TOO_MANY_SHOTS`。`image` 必须为 `null` 或通过 `isStoryboardAssetFileName`。`sceneRef` 为 `null` 或非空字符串（≤80 字符）。`sceneOrdinal` 为非负整数。诊断收集全部错误（不在第一处停止）。

### 2.3 镜头 id / 分镜 id 生成

- `IdGenerator`（`src/application/ports/id-generator.ts`）新增 `nextStoryboardId(): string`（前缀 `sb_`）与 `nextShotId(): string`（前缀 `sh_`）。
- 同步实现：`src/renderer/services/id-generator.ts`（`sb_${randomPart()}` / `sh_${randomPart()}`）、`src/main/system/id-generator.ts`（`sb_${randomHex(6)}` / `sh_${randomHex(6)}`）、测试夹具（`tests/fixtures/application-fakes.ts` 等，顺序 id）。

---

## 3. 场次联动与视图派生（`scene-link.ts`）

```ts
export interface StoryboardSceneGroup {
  readonly kind: 'scene';
  readonly sceneId: string;        // 场景标题元素 id（heading）
  readonly ordinal: number;        // 1 起
  readonly displayNumber: string;  // heading.number 非空则用之，否则 String(ordinal)
  readonly heading: string;        // 场景标题文本（可为空串）
  readonly shots: readonly StoryboardShot[];
}
export interface StoryboardUnlinkedGroup {
  readonly kind: 'unlinked';
  readonly shots: readonly StoryboardShot[];
}
export type StoryboardGroup = StoryboardSceneGroup | StoryboardUnlinkedGroup;

export interface StoryboardView {
  readonly groups: readonly StoryboardGroup[]; // 全部剧本场景分组（含空组），必要时末尾附未关联组
  readonly totalShots: number;
  readonly linkedShots: number;
  readonly unlinkedShots: number;
  readonly sceneCount: number; // 剧本场景数
}
export function buildStoryboardView(screenplay: Screenplay, storyboard: Storyboard): StoryboardView;
```

规则：

- 场景来源：按 `screenplay.elements` 顺序，`kind === 'sceneHeading'` 的元素即一场；`ordinal` 为该顺序号（与 `SceneRange.ordinal` / 场景导航显示号一致）。
- 分组顺序＝场景顺序；镜头在各组内按 `storyboard.shots` 数组相对顺序排列。
- **未关联镜头**：`sceneRef === null`，或 `sceneRef` 不存在于当前剧本场景标题 id 集合（场景被删除）。全部未关联镜头按数组相对顺序放入末尾 `unlinked` 组；该组仅在存在未关联镜头时出现。
- `linkedShots + unlinkedShots === totalShots`；空 storyboard 也列出全部场景空分组。

辅助：
```ts
export function syncStoryboardWithScreenplay(storyboard: Storyboard, screenplay: Screenplay): Storyboard;
// 对 sceneRef 能在当前剧本找到的场景镜头：刷新 sceneTitle = 当前标题文本、sceneOrdinal = 当前序号；
// sceneRef 失联/null 的镜头保持快照不变；不修改 updatedAtMs。
export function sceneSnapshotFor(screenplay: Screenplay, headingId: string):
  { sceneRef: string; sceneTitle: string; sceneOrdinal: number } | null;
```

---

## 4. 镜头操作纯函数（`operations.ts`）

所有操作返回新对象、不修改入参；除特别说明外，`nowMs` 用于写入 `updatedAtMs`；`newId: () => string` 返回全新 `sh_...` id（测试注入确定性序列）。

```ts
export type ShotGroupKey = string; // 分组键：场景 id；未关联统一 `__unlinked__`
export function shotGroupKey(shot: Pick<StoryboardShot,'sceneRef'>, sceneIds: ReadonlySet<string>): ShotGroupKey;
/** 组内下一个整数镜号：组内现有 shotNo 中按 `${整数}$`/纯数字解析的最大整数 + 1，最小 1。 */
export function nextShotNo(shotsInGroup: readonly StoryboardShot[]): string;

export function createShot(storyboard: Storyboard, input: {
  readonly sceneRef: string | null;
  readonly sceneTitle: string;
  readonly sceneOrdinal: number;
  readonly newId: () => string;
  readonly nowMs: number;
}): { readonly storyboard: Storyboard; readonly shotId: string };
// 新镜头追加到 shots 末尾（进入对应分组末尾）；shotNo = 该组 nextShotNo；其余字段默认：title '', shotSize 'unspecified', cameraMove 'unspecified', durationSec 0, 文本 ''，image null。

export function updateShot(storyboard: Storyboard, shotId: string,
  patch: Partial<Omit<StoryboardShot, 'id'>>, nowMs: number): Storyboard;
// shotId 不存在时返回原对象（不产生新引用）；更新为不可变对象。

export function deleteShots(storyboard: Storyboard, shotIds: readonly string[], nowMs: number): Storyboard;

export function duplicateShot(storyboard: Storyboard, shotId: string, newId: () => string, nowMs: number):
  { readonly storyboard: Storyboard; readonly shotId: string } | null;
// 副本紧插在源镜头之后；新 id；同场次；title = 源 title 非空 ? `${源 title} 副本`（截断到 shotTitleMax）: ''；
// shotNo = 目标组 nextShotNo；image 引用原样保留（同一资产文件复用）。

export function moveShotWithinGroup(storyboard: Storyboard, shotId: string,
  direction: 'up' | 'down', nowMs: number): Storyboard | null;
// 与同组相邻镜头交换位置（跨组不交换）；已在组首/组尾返回 null。
// 组：同一有效 sceneRef；未关联（null 或失联）统一视为同一组。

export function reorderShot(storyboard: Storyboard, fromShotId: string, targetShotId: string,
  position: 'before' | 'after', nowMs: number): Storyboard | null;
// 仅同组（按同一 sceneRef；失联/null 统一为未关联组）内重排；from===target 或跨组返回 null。

export function moveShotsToScene(storyboard: Storyboard, shotIds: readonly string[], target: {
  readonly sceneRef: string | null; readonly sceneTitle: string; readonly sceneOrdinal: number;
}, nowMs: number): Storyboard;
// 选中的镜头按原相对顺序移到目标分组末尾，更新 sceneRef/sceneTitle/sceneOrdinal；
// shotNo：保留原值，若与目标组内其它镜头冲突或为空则分配该组 nextShotNo。

export function renumberShots(storyboard: Storyboard, screenplay: Screenplay, nowMs: number): Storyboard;
// 按 buildStoryboardView 的分组与组内顺序，逐组把 shotNo 重写为 '1'..'n'；未关联组同样从 1 起；

export function setStoryboardTitle(storyboard: Storyboard, title: string, nowMs: number): Storyboard;
// title 去首尾空白并截断到 titleMax。

export function validateStoryboardInvariants(storyboard: Storyboard): readonly string[];
// 唯一 shot id、合法 id 字符、枚举合法、数值范围、字符串长度、资产文件名合法、shots ≤ maxShots。返回问题列表（空=通过）。
```

DOM/UI 层不重复实现上述规则；组件只调用这些纯函数。

---

## 5. CSV 格式与模板（`csv.ts`）

官方表头（11 列，顺序固定；解析时允许列乱序、按表头名映射）：

```text
场次序号,场次标题,镜号,镜名,景别,运镜,时长,画面描述,台词,备注,图片
```

- 编码与换行：导出与模板为 UTF-8 **带 BOM**、CRLF、末尾换行（Excel 中文友好）；解析接受有无 BOM、CRLF/LF、末尾空行、空行跳过。
- 引号规则：RFC 4180（字段含逗号/引号/换行时用双引号包裹，内部 `"` 写作 `""`，支持引号内换行）。
- 列语义：
  - `场次序号`：正整数（1 起）或空（→ 0）。
  - `场次标题`：场景标题文本，可空。
  - `镜号`：字符串，可空（导入时自动补号），≤ shotNoMax。
  - `镜名`：≤ shotTitleMax。
  - `景别`：`SHOT_SIZE_LABELS` 中文名或 `SHOT_SIZES` 英文代码；空或 `未指定`/`unspecified` → unspecified；其它未知值 → **行错误**。
  - `运镜`：`CAMERA_MOVE_LABELS` 中文名或 `CAMERA_MOVES` 英文代码；空 → unspecified；未知 → **行错误**。
  - `时长`：空 → 0；否则必须是 0..3600 的有限数字（允许小数）；非法 → **行错误**。
  - `画面描述` / `台词` / `备注`：多行文本，各 ≤ textFieldMax。
  - `图片`：图片文件名（basename，须通过 `isStoryboardAssetFileName`），可空；未知/不合法 → **行错误**（直接报错，不猜测）。
- 校验：表头缺失列 → `CSV_MISSING_COLUMN`（error）；重复列 → `CSV_DUPLICATE_COLUMN`；未知列 → `CSV_UNKNOWN_COLUMN`（warning，忽略）；无数据行 → `CSV_EMPTY`；行错误带 1 起数据行号 `row`；错误总数 ≥1 时解析 `ok:false`（一次返回全部诊断）。

```ts
export interface StoryboardImportDiagnostic {
  readonly severity: 'error' | 'warning';
  readonly code: string;   // 上列 code
  readonly row: number | null; // CSV 数据行号（1 起）；文件级错误 null
  readonly message: string;
}
export function serializeStoryboardCsv(screenplay: Screenplay, storyboard: Storyboard): string;
// 按 buildStoryboardView 顺序输出全部镜头；场次序号=组 ordinal（未关联为空）；场次标题=当前标题（未关联取快照 sceneTitle）；
// 景别/运镜输出中文标签（unspecified 输出空串）；时长 >0 输出数字原样，0 输出空串；图片输出资产文件名或空串。
export function buildCsvTemplate(): string; // BOM + 表头 + CRLF（仅表头，无示例行）
```

---

## 6. 外部分镜导入（`import.ts`）

```ts
export interface ImportShotDraft {
  readonly sourceIndex: number;   // 0 起源顺序
  readonly sceneKey: string;      // 同源场次分组的键
  readonly sceneRef: string | null; // 原生文件里的 heading id；CSV 为 null
  readonly sceneTitle: string;
  readonly sceneOrdinal: number;
  readonly shotNo: string;
  readonly title: string;
  readonly shotSize: ShotSize;
  readonly cameraMove: CameraMove;
  readonly durationSec: number;
  readonly description: string;
  readonly dialogue: string;
  readonly note: string;
  readonly imageRef: string | null; // 源文件引用的图片文件名（basename）
}
export interface ParsedStoryboardImport {
  readonly format: 'storyboard' | 'csv';
  readonly drafts: readonly ImportShotDraft[];
  readonly diagnostics: readonly StoryboardImportDiagnostic[]; // 仅 warning（error 时 ok:false）
}
export type ParseStoryboardImportResult =
  | { readonly ok: true; readonly value: ParsedStoryboardImport }
  | { readonly ok: false; readonly diagnostics: readonly StoryboardImportDiagnostic[] };

export function parseStoryboardImport(input: {
  readonly format: 'storyboard' | 'csv'; readonly text: string;
}): ParseStoryboardImportResult;
// storyboard：parseStoryboard 成功后把每个 shot 映射为 draft：
//   sceneKey = sceneRef ?? `snap:${sceneOrdinal}:${sceneTitle.trim()}`
//   （同一失联/无 ref 但快照相同的镜头归同组）；警告无。
// csv：按第 5 节解析；sceneKey = `csv:${sceneOrdinal}:${sceneTitle.trim()}`；图片列为 imageRef。
// 空文件/0 镜头 → 错误诊断 code `IMPORT_EMPTY`；超过 maxShots → 错误 `IMPORT_TOO_MANY_SHOTS`。

export interface ImportSceneMatch {
  readonly sceneKey: string;
  readonly sceneTitle: string;
  readonly sceneOrdinal: number;
  readonly shotCount: number;
  readonly matchedSceneId: string | null; // 自动匹配结果
  readonly matchReason: 'ref' | 'title' | 'ordinal' | 'none';
}
export function matchImportScenes(drafts: readonly ImportShotDraft[], screenplay: Screenplay): readonly ImportSceneMatch[];
// 按 sceneKey 首次出现顺序分组；逐个组按优先级匹配当前剧本场景：
// 1) sceneRef 命中当前场景标题 id → ref；
// 2) sceneTitle 去首尾空白后非空：与当前场景标题去首尾空白比较，唯一命中 → title；
//    多个同名场景时优先 ordinal 相同者，否则取第一个；
//    title 非空但无同名场景 → 不匹配（none，不退回序号，避免误归场）。
// 3) sceneTitle 为空且 1 ≤ sceneOrdinal ≤ 场景数 → 该序号场景（ordinal）；
// 4) 否则 none。

export function applyStoryboardImport(input: {
  readonly current: Storyboard;
  readonly screenplay: Screenplay;
  readonly parsed: ParsedStoryboardImport;
  readonly sceneChoices?: Readonly<Record<string, string | null>>; // sceneKey → 目标场景 id | null（未关联）；缺省用自动匹配
  readonly mode: 'append' | 'replace';
  readonly availableImageRefs: readonly string[];
  readonly newId: () => string;
  readonly nowMs: number;
}): AppliedStoryboardImport;

export interface AppliedStoryboardImport {
  readonly storyboard: Storyboard;
  readonly importedCount: number;
  readonly imageRequests: readonly { readonly assetFileName: string; readonly sourceRef: string }[];
  readonly diagnostics: readonly StoryboardImportDiagnostic[]; // warning（如缺失图片）
}
```

`applyStoryboardImport` 语义（冻结）：

- 目标场景解析：`sceneChoices[key]` 存在则用之（`null` = 未关联）；否则用 `matchImportScenes` 的自动结果。
- 命中场景：`sceneRef = 当前场景 id`，`sceneTitle = 当前标题文本`，`sceneOrdinal = 当前序号`；未关联：`sceneRef = null`，保留源 `sceneTitle`/`sceneOrdinal`。
- 每个导入镜头分配全新 `id = newId()`；`imageRef` 非空且存在于 `availableImageRefs` → `image = `${newShotId}.${ext}``（ext 取 imageRef 小写扩展名），并写入 `imageRequests`；`imageRef` 非空但缺失 → `image = null` 且一条 warning（code `IMPORT_IMAGE_MISSING`）；`imageRef` 为空 → `image = null`。
- `shotNo`：采用源 `shotNo.trim()`（≤ shotNoMax），若为空或与目标组已有镜号冲突 → 取该组 `nextShotNo`。
- `mode: 'append'`：`shots = [...current.shots, ...新镜头（源顺序）]`；`mode: 'replace'`：`shots = 新镜头（源顺序）`。
- 保留 `current.id / scriptId / title`；`scriptTitle = screenplay.meta.title || current.scriptTitle`；`updatedAtMs = nowMs`；`version/format` 不变。
- 不写盘、不涉及备份（备份与落盘由用例/主进程 `createBackup: true` 完成）。

---

## 7. 存储布局、端口与用例

### 7.1 磁盘布局（项目目录内）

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
        storyboard-v-<YYYYMMDD-HHmmss>.storyboard  # 导入替换/覆盖保存前的自动备份（多次冲突追加 -1、-2）
```

- 已有剧本版本扫描（`listBackups`）只扫 `.backup/<scriptId>/` 下的 `.screenplay` 文件；`storyboards/` 子目录必须被忽略且不破坏现有版本管理测试。
- 创建项目时不预建 `storyboards/`，首次写入时惰性创建（兼容既有项目和 E2E 种子项目）。
- 不自动删除资产文件。

### 7.2 端口 `StoryboardRepository`（新文件 `src/application/ports/storyboard-repository.ts`，从 `ports/index.ts` 导出）

```ts
export interface StoryboardRepository {
  readStoryboard(input: { dir: string; scriptId: string; traceId: string }):
    Promise<Result<StoryboardFilePayload | null>>; // 文件不存在 → ok(null)
  saveStoryboard(input: {
    dir: string; scriptId: string; text: string;
    expectedStamp: FileStamp | null; allowOverwrite: boolean; createBackup: boolean;
    assets: readonly StoryboardSaveAsset[];
    traceId: string;
  }): Promise<Result<StoryboardSavePayload>>;
  readAsset(input: { dir: string; scriptId: string; assetFileName: string; traceId: string }):
    Promise<Result<StoryboardAssetPayload>>;
  pickImport(input: { traceId: string }): Promise<Result<StoryboardImportPayload | null>>;
  pickImage(input: { dir: string; scriptId: string; shotId: string; traceId: string }):
    Promise<Result<StoryboardImagePayload | null>>;
  exportStoryboard(input: { fileName: string; format: 'storyboard' | 'csv'; text: string; traceId: string }):
    Promise<Result<StoryboardExportPayload>>;
}
```

共享类型（`src/shared/types.ts`）：

```ts
export interface StoryboardFilePayload { readonly fileName: string; readonly text: string; readonly stamp: FileStamp; }
export interface StoryboardSaveAsset { readonly fileName: string; readonly base64: string; }
export interface StoryboardSavePayload {
  readonly fileName: string; readonly stamp: FileStamp;
  readonly backupFileName: string | null; readonly savedAtMs: number;
}
export interface StoryboardAssetPayload { readonly mimeType: StoryboardImageMime; readonly base64: string; }
export interface StoryboardImagePayload {
  readonly assetFileName: string; readonly mimeType: StoryboardImageMime;
  readonly base64: string; readonly sizeBytes: number;
}
export interface StoryboardImportImage {
  readonly ref: string; // 同目录图片文件名（basename，作为 imageRef 匹配键）
  readonly mimeType: StoryboardImageMime; readonly base64: string; readonly sizeBytes: number;
}
export interface StoryboardImportPayload {
  readonly fileName: string; // basename
  readonly format: 'storyboard' | 'csv';
  readonly text: string; readonly sizeBytes: number;
  readonly images: readonly StoryboardImportImage[];
}
export interface StoryboardExportPayload { readonly filePath: string | null; }
```

### 7.3 主进程适配器（`src/main/storyboard/fs-storyboard-repository.ts`）

行为（全部 IO 收口，映射为 `AppError`，不抛异常）：

- 输入校验：`dir` 非空绝对化；`scriptId` 必须 `isSafeOpaqueId`；`assetFileName` 必须 `isSafeStoryboardAssetFileName`；`shotId` 必须 `isSafeOpaqueId`；所有路径经 `safeJoin` 限定在项目目录内（拒绝 `..`/越界 → `FS_INVALID_PATH`）。
- `readStoryboard`：目标 `<dir>/storyboards/<scriptId>.storyboard`；`ENOENT` → `ok(null)`；读取失败 → `FS_READ_FAILED`；`stamp = { mtimeMs: floor(mtimeMs), size }`。
- `saveStoryboard`：
  1. 大写文本以 UTF-8 字节为准计算大小与写入（`atomicWriteFile`，同目录临时文件→rename）。
  2. **资产先写**：校验每个 `assets[i].fileName` 合法、base64 可解码、解码后 ≤ maxImageBytes、总数 ≤ maxImportImages、总量 ≤ maxImportImagesTotalBytes；不合规 → `SYSTEM_INVALID_INPUT` 或 `STORYBOARD_IMPORT_TOO_LARGE`；写入 `<dir>/storyboards/assets/<scriptId>/<fileName>`（原子写，已存在且字节相同则跳过）。任一资产写失败 → `FS_WRITE_FAILED`，**不写** `.storyboard`。
  3. 读取现有文件（不存在 → null）；**幂等**：现有存在且字节完全等于新文本 → 不写盘、不备份，返回现有 stamp 与 `backupFileName: null`、`savedAtMs = clock.nowMs()`。
  4. **冲突**：`expectedStamp` 与现有 stamp 不一致（含：传了非空 expectedStamp 但现有不存在；传 null 但现有存在）且 `allowOverwrite === false` → `SAVE_CONFLICT`，不写盘。
  5. **自动备份**（`createBackup === true` 且现有存在且内容不同）：写现有字节到 `.backup/<scriptId>/storyboards/storyboard-v-<YYYYMMDD-HHmmss>.storyboard`（本地/UTC 均可，需确定性测试友好；同秒冲突追加 `-1`、`-2`…；`isSafeStoryboardBackupFileName`），原子写；失败 → `SAVE_BACKUP_FAILED`，**不覆盖原 `.storyboard`**。
  6. 原子写 `.storyboard`；失败 → `FS_WRITE_FAILED`（逐级 mapWriteError 可用）。
  7. 返回 `{ fileName: '<scriptId>.storyboard', stamp: 新文件 stat, backupFileName: 备份名或 null, savedAtMs: clock.nowMs() }`。
- `readAsset`：读 `<dir>/storyboards/assets/<scriptId>/<assetFileName>`；不存在 → `FS_NOT_FOUND`；返回 mime（按扩展名）+ base64。
- `pickImport`：环境变量 `SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT` 存在则直接作为路径，否则 `dialog.showOpenDialog`（单文件，filters `.storyboard` / `.csv`）；取消 → `ok(null)`。扩展名（小写）非 `.storyboard`/`.csv` → `STORYBOARD_IMPORT_UNSUPPORTED`；文件 > maxImportFileBytes(2MB) → `STORYBOARD_IMPORT_TOO_LARGE`；读取失败 → `IMPORT_READ_FAILED`。返回 `{ fileName: basename, format, text: utf8 原文, sizeBytes, images }`：扫描**同目录**（非递归）的 `.png/.jpg/.jpeg/.webp` 常规文件，按文件名排序，单张 ≤ maxImageBytes，最多 maxImportImages 张、累计 ≤ maxImportImagesTotalBytes，超限的跳过不报错；`ref` = 文件名 basename；不返回目录路径。读图失败跳过。
- `pickImage`：环境变量 `SCREENPLAY_E2E_PICK_STORYBOARD_IMAGE` 存在则直接作为路径，否则 `dialog.showOpenDialog`（单文件，图片 filters）；取消 → `ok(null)`。扩展名非 png/jpg/jpeg/webp → `STORYBOARD_IMPORT_UNSUPPORTED`；> maxImageBytes → `STORYBOARD_IMPORT_TOO_LARGE`；读取失败 → `IMPORT_READ_FAILED`。写入 `<dir>/storyboards/assets/<scriptId>/<shotId>.<ext>`（原子写；同 shotId 换扩展名时保留旧文件，不删除）；返回 `{ assetFileName, mimeType, base64, sizeBytes }`。
- `exportStoryboard`：环境变量 `SCREENPLAY_E2E_SAVE_STORYBOARD_DIR` 存在则直接写该目录（文件名 = 净化后的 `fileName`），否则 `dialog.showSaveDialog`（filters 按 format：`.storyboard` → 分镜文件；`.csv` → CSV 文件）；取消 → `ok({ filePath: null })`。文件名净化：去路径分隔符与 `\ / : * ? " < > |`，空则回退 `storyboard`；强制扩展名与 format 一致（缺/错则补/换）。原子写；失败 → `STORYBOARD_EXPORT_FAILED`。

`shared/file-name.ts` 新增：
```ts
export function isSafeStoryboardAssetFileName(name: string): boolean; // ^[A-Za-z0-9_-]{1,80}\.(png|jpg|jpeg|webp)$
export function isSafeStoryboardBackupFileName(name: string): boolean; // ^[0-9A-Za-z._-]+\.storyboard$，不含 '..'，不以 '.' 开头
export function storyboardFileNameFor(scriptId: string): string; // `${scriptId}.storyboard`
```

`shared/constants.ts` 新增：`STORYBOARDS_DIR_NAME='storyboards'`、`STORYBOARD_ASSETS_DIR_NAME='assets'`、`STORYBOARD_BACKUP_SUBDIR='storyboards'`、`STORYBOARD_BACKUP_PREFIX='storyboard-v-'`。

### 7.4 应用层用例（`src/application/use-cases/storyboard/`）

新增错误码（`src/shared/errors.ts` + `application/errors/user-messages.ts` 穷尽文案）：
- `STORYBOARD_IMPORT_UNSUPPORTED`：不支持的分镜文件格式｜仅支持 `.storyboard` 原生分镜或 `.csv` 模板文件，请重新选择。
- `STORYBOARD_IMPORT_TOO_LARGE`：分镜导入文件过大｜`.storyboard`/`.csv` 不能超过 2MB，单张图片不能超过 5MB，最多 40 张图片。
- `STORYBOARD_EXPORT_FAILED`：导出分镜失败｜请确认目标位置可写后重试。
（其余复用 `FS_NOT_FOUND/FS_READ_FAILED/FS_WRITE_FAILED/FS_INVALID_PATH/SAVE_CONFLICT/SAVE_BACKUP_FAILED/IMPORT_READ_FAILED/IPC_*` 等。）

用例函数（都接收 `{ projects/repo deps, logger, ids, clock }`，返回 `Promise<Result<...>>`，写 `storyboard.saved` / `storyboard.save_failed` / `storyboard.imported` / `storyboard.import_failed` / `storyboard.exported` / `storyboard.export_failed` 日志，字段仅 `scriptId?/traceId/durationMs/errorCode`）：

```ts
// load-storyboard.ts
export interface LoadStoryboardOutcome =
  | { readonly status: 'loaded'; readonly storyboard: Storyboard; readonly stamp: FileStamp }
  | { readonly status: 'empty'; readonly storyboard: Storyboard; readonly stamp: null } // id=ids.nextStoryboardId(), title 默认
  | { readonly status: 'parse-error'; readonly rawText: string; readonly stamp: FileStamp;
      readonly diagnostics: readonly StoryboardDiagnostic[] };
export function loadStoryboard(input: { dir; scriptId; scriptTitle; traceId }, deps):
  Promise<Result<LoadStoryboardOutcome>>;
// 读取为 null → empty（createEmptyStoryboard）；parse 失败 → parse-error（不写盘、不覆盖）。

// save-storyboard.ts
export function saveStoryboard(input: {
  dir; scriptId; storyboard; expectedStamp: FileStamp | null;
  allowOverwrite?: boolean; createBackup?: boolean;
  assets?: readonly StoryboardSaveAsset[];
  projectId?: string; traceId: string;
}, deps): Promise<Result<StoryboardSavePayload>>;
// 先 syncStoryboardWithScreenplay 由调用方完成或在此完成（输入含 screenplay 可选）；serializeStoryboard → repo.saveStoryboard；
// 成功日志 storyboard.saved（scriptId/traceId/durationMs），失败日志 storyboard.save_failed + errorCode（message 不含正文）。

// import-storyboard.ts
export function pickStoryboardImport(input: { traceId }, deps): Promise<Result<StoryboardImportPayload | null>>;
export function confirmStoryboardImport(input: {
  dir; scriptId; storyboard: Storyboard; // 已合并好的目标分镜（调用方/纯函数生成）
  expectedStamp: FileStamp | null; mode: 'append' | 'replace';
  assets?: readonly StoryboardSaveAsset[];
  projectId?: string; traceId: string;
}, deps): Promise<Result<StoryboardSavePayload>>;
// 内部调用 saveStoryboard：mode==='replace' → allowOverwrite: true, createBackup: true；append → allowOverwrite: false, createBackup: false。
// 成功日志 storyboard.imported（scriptId/traceId/durationMs），失败 storyboard.import_failed。

// storyboard-assets.ts / export-storyboard.ts
export function pickStoryboardImage(input: { dir; scriptId; shotId; traceId }, deps):
  Promise<Result<StoryboardImagePayload | null>>;
export function readStoryboardAsset(input: { dir; scriptId; assetFileName; traceId }, deps):
  Promise<Result<StoryboardAssetPayload>>;
export function exportStoryboard(input: { fileName; format: 'storyboard' | 'csv'; text: string; traceId }, deps):
  Promise<Result<StoryboardExportPayload>>;
```

`src/renderer/services/use-cases.ts` 的 `UseCases` 接口新增（渲染层统一生成 traceId）：

```ts
loadStoryboard(input: { dir: string; scriptId: string; scriptTitle: string }): Promise<Result<LoadStoryboardOutcome>>;
saveStoryboard(input: {
  dir: string; scriptId: string; storyboard: Storyboard; expectedStamp: FileStamp | null;
  allowOverwrite?: boolean; createBackup?: boolean; assets?: readonly StoryboardSaveAsset[];
}): Promise<Result<StoryboardSavePayload>>;
pickStoryboardImport(): Promise<Result<StoryboardImportPayload | null>>;
confirmStoryboardImport(input: {
  dir: string; scriptId: string; storyboard: Storyboard; expectedStamp: FileStamp | null;
  mode: 'append' | 'replace'; assets?: readonly StoryboardSaveAsset[];
}): Promise<Result<StoryboardSavePayload>>;
pickStoryboardImage(input: { dir: string; scriptId: string; shotId: string }): Promise<Result<StoryboardImagePayload | null>>;
readStoryboardAsset(input: { dir: string; scriptId: string; assetFileName: string }): Promise<Result<StoryboardAssetPayload>>;
exportStoryboard(input: { fileName: string; format: 'storyboard' | 'csv'; text: string }): Promise<Result<StoryboardExportPayload>>;
```

`createServices` 增加 `readonly storyboards: StoryboardRepository`；`bindUseCases` 的 `UseCaseDeps` 增加 `storyboards`。

---

## 8. IPC / Preload / 桥契约

`src/shared/ipc.ts` 新增 6 个 invoke 通道（`IPC_CHANNELS`、`IpcRequestMap`、`IpcResponseMap`、`IpcContractMap` 同步）：

| 通道 | 请求 | 响应 |
| --- | --- | --- |
| `storyboard:read` | `{ dir, scriptId, traceId }` | `StoryboardFilePayload \| null` |
| `storyboard:save` | `{ dir, scriptId, text, expectedStamp: FileStamp\|null, allowOverwrite: boolean, createBackup: boolean, assets: StoryboardSaveAsset[], traceId }` | `StoryboardSavePayload` |
| `storyboard:read-asset` | `{ dir, scriptId, assetFileName, traceId }` | `StoryboardAssetPayload` |
| `storyboard:pick-import` | `{ traceId }` | `StoryboardImportPayload \| null` |
| `storyboard:pick-image` | `{ dir, scriptId, shotId, traceId }` | `StoryboardImagePayload \| null` |
| `storyboard:export` | `{ fileName, format: 'storyboard'\|'csv', text, traceId }` | `StoryboardExportPayload` |

Zod（`src/main/ipc/contract.ts`，全部 `strictObject`）：
- `dir`: `z.string().min(1).max(4096)`；`scriptId`/`shotId`: `opaqueId`；`assetFileName`: `z.string().refine(isSafeStoryboardAssetFileName)`；
- `text`: `z.string().max(8_000_000)`；`expectedStamp`: `stamp.nullable()`；`allowOverwrite`/`createBackup`: `z.boolean()`；
- `assets`: `z.array(z.strictObject({ fileName: z.string().refine(isSafeStoryboardAssetFileName), base64: z.string().min(1).max(7_000_000) })).max(40)`；
- `fileName`（export）: `z.string().min(1).max(255)`；`format`: `z.enum(['storyboard', 'csv'])`；`text`: `z.string().min(1).max(8_000_000)`；`traceId` 沿用。

`handlers.ts`：`IpcDispatcherDeps` 增加 `storyboards: StoryboardRepository`；`route` 增加 6 个 case（`default: assertNever` 保证穷尽）。`main.ts` 构造并注入 `createFsStoryboardRepository({ clock: systemClock })`。

`shared/bridge.ts`：`ScreenplayBridge` 增加 `readonly storyboard: { read, save, readAsset, pickImport, pickImage, export }`（方法签名与上表一致）。`preload.ts` 对应 `ipcRenderer.invoke(IPC_CHANNELS.storyboardXxx, input)`。渲染进程适配器 `src/renderer/services/storyboard-repository.ts` 用 `unwrapIpcResponse` 包装为 `StoryboardRepository`。

---

## 9. 分镜创作台 UI（renderer）

### 9.1 入口与页面分离（`workspace-page.tsx` + `pages/storyboard/storyboard-page.tsx`）

- 剧本编辑台与分镜创作台为两套互不嵌套的页面壳层。本地状态 `workspaceMode: 'script' | 'storyboard'`（默认 `'script'`，不持久化）只控制路由，不再渲染分段切换控件。
- 剧本编辑台顶栏操作区提供入口按钮 `button[data-testid="storyboard-entry-button"]`「分镜」；`disabled` 当 `active === null || active.repair !== null || active.scriptId === ''`。点击后壳层整体切换为独立 `<StoryboardPage>`。
- `<StoryboardPage>`（`src/renderer/pages/storyboard/storyboard-page.tsx`，`sbp-*` 类名）自带顶栏（返回剧本 `storyboard-back-button`、面包屑、标题输入、保存状态、工具按钮）、左侧栏（剧本列表 + 场次导航）、主区与底部统计栏；`<StoryboardWorkbench>` 以 `embedded` 模式挂载于主区，不再复用剧本编辑台的顶栏/侧栏/状态栏。
- 返回剧本：`storyboard-back-button` → 先 flush 门禁；`false`（未保存失败/冲突）则 toast 错误「分镜尚未保存，已取消切换」并留在分镜页；成功后切回剧本编辑台。
- 切换剧本（`openScript` / `handleSwitchScript`）、退出项目（`handleExitProject`）、切换项目（`handleSwitchProject`）前：若处于分镜页且 `storyboardPageRef.current !== null`，先 `flush()`；`false` 则中止切换。新剧本用新 key 重新挂载创作台。
- 专注模式下不渲染分镜入口；进入专注模式时若处于分镜页先切回剧本编辑台。既有 script 模式行为、保存状态、选择/修复/版本/导出 PDF 等完全不变；`repair` 状态强制剧本编辑台。

### 9.2 组件结构（`src/renderer/features/storyboard/`）

- `StoryboardWorkbench.tsx`（`forwardRef`，`StoryboardWorkbenchHandle = { flush, addShot, renumber, startImport, exportFile, commitTitle, setActiveTarget }`）：加载、自动保存、状态、导入/导出对话框编排；`embedded` 模式下不渲染内部工具栏与场次栏，由独立页面壳层提供。
- `shot-card.tsx`：镜头表格行（`<tr>`，展示 + 复选框 + DnD）。
- `shot-inspector.tsx`：右侧编辑面板（受控字段）。
- `storyboard-import-dialog.tsx`：导入预览/匹配/模式确认对话框（使用 `Dialog size="wide"`）。
- `storyboard-autosave.ts`：分镜自动保存控制器（可参考 `autosave-script.ts` 实现单飞/防抖/冲突粘滞；或泛化复用，但不得破坏既有 `autosave-script` 契约与测试）。
- `storyboard.css`：全部样式（只引用 `--ui-*` token，禁止字面量 hex/rgb；风格与稿纸/朱砂一致）。

加载与状态：
- 挂载时调用 `loadStoryboard({ dir, scriptId, scriptTitle })`：
  - `loaded` → 设置 storyboard、stamp、`lastSavedText = serializeStoryboard(syncStoryboardWithScreenplay(storyboard, screenplay))`；对 `shots` 中出现的唯一 `image` 资产逐个 `readStoryboardAsset`，成功存 `dataUrl = data:${mimeType};base64,${base64}` 映射；失败记入 `missingAssets`（显示占位「图片文件缺失」，不阻止编辑）。
  - `empty` → 使用返回的空 storyboard、`stamp = null`；无保存动作（打开不改盘）。
  - `parse-error` → 显示损坏态 `sb-corrupt-state`：标题「分镜文件无法解析」、诊断列表 `sb-corrupt-diagnostics`（code + path，不含正文）、按钮 `sb-corrupt-reload-button`（重新加载）、`sb-corrupt-reset-button`（用空白分镜重建：以空白分镜 + `createBackup: true, allowOverwrite: true` 保存，旧文件自动备份）；损坏态下禁用其余编辑/导入/导出。
  - 加载失败（AppError）→ 错误态 `sb-load-error` + `sb-load-retry-button`。
- 空白分镜打开时不立即写盘；首次真实修改后自动保存写入 `storyboards/<scriptId>.storyboard`。

自动保存：
- 任何镜头/标题/图片改动 → 更新本地 storyboard（`updatedAtMs` 用 `Date.now()` 传入纯函数）并调用 autosave `markDirty(syncedStoryboard)`（先 `syncStoryboardWithScreenplay` 再序列化比较）；防抖 800ms；同一时刻单飞；保存中再改则补存最新一次。
- 保存回调：若序列化文本与 `lastSavedText` 相同 → 直接视为成功（no-op，不调 IPC）；否则 `saveStoryboard({ dir, scriptId, storyboard, expectedStamp, allowOverwrite: false, createBackup: false })`，成功更新 `stamp`、`lastSavedText`；`SAVE_CONFLICT` → 冲突态（显示 `sb-save-conflict-banner`，提供 `sb-overwrite-button`「覆盖保存」：`saveStoryboard({ ..., allowOverwrite: true, createBackup: true })`；`sb-reload-button`「重新加载」丢弃本地修改并重载）；其它失败 → 错误态（`sb-save-error-banner` + `sb-save-retry-button` 重试），保留未保存内容。
- 保存状态指示 `sb-save-status`：`data-status="saved|dirty|saving|error|conflict"`，文案 已保存 / 未保存 / 保存中… / 保存失败 / 文件被外部修改。
- 卸载 / 切换剧本前 `flush()`：等待当前保存结束；若仍有 dirty/error/conflict → 返回 false，否则 true。flush 不丢弃未保存数据。
- 文件损坏/冲突/失败场景绝不静默覆盖。

### 9.3 布局与冻结测试 ID

根：`<section class="sb-workbench" data-testid="storyboard-workbench">`，内部为 body（board + inspector）/ batch bar（条件）；`embedded` 模式下工具栏与场次栏由独立页面壳层提供，创作台只渲染表格、编辑面板、横幅与对话框。

**页面工具栏 / 场次导航**（独立分镜页 `storyboard-page.tsx`）：
- 顶栏：分镜标题输入 `sb-title-input`（`aria-label="分镜标题"`，失焦或 Enter 提交 `setStoryboardTitle`）；保存状态 `sb-save-status`；按钮 `sb-add-shot-button`「新建镜头」、`sb-renumber-button`「重排镜号」、`sb-import-button`「导入分镜…」、`sb-export-button`「导出 .storyboard」、`sb-export-csv-button`「导出 CSV」、`sb-template-button`「CSV 模板」。统计 `sb-shot-count`（`N 镜 · M 场`，N=totalShots，M=有镜头的场次数，不含未关联组）展示在页面底部状态栏。
- 左侧栏场次导航 `<nav class="sbp-rail" data-testid="sb-scene-rail" aria-label="分镜场次">`：每个剧本场景一项 `button[data-testid="sb-scene-item"][data-scene-id="<headingId>"][data-rail-target="scene:<headingId>"][data-active]`：场号 + 标题（空显示「（空场景）」）+ 镜头数（`N 镜`）；点击设置活动场次并滚动到对应分组。有未关联镜头时末尾一项文案「未关联」。
- 导出：`sb-export-button` 先 flush；`serializeStoryboard(syncStoryboardWithScreenplay(...))`，`exportStoryboard({ fileName: `${safeBase(scriptTitle)}-分镜.storyboard`, format: 'storyboard', text })`；CSV 走 `serializeStoryboardCsv`；模板 `buildCsvTemplate()`，`fileName: '分镜导入模板.csv'`。`safeBase(s)`：去掉 `\ / : * ? " < > |` 并 trim，空回退 `分镜`。

**分镜表**（`<div class="sb-board" data-testid="sb-board">` 内 `<table class="sb-table">`）：
- 表头 `thead` 吸顶；按 `buildStoryboardView` 顺序渲染每个分组：组标题行 `tr[data-testid="sb-scene-group"][data-group-key="<sceneId 或 __unlinked__>"][data-rail-target="..."]`：场号 + 标题（未关联组标题「未关联」）+ 镜头数 + 添加入口 `sb-group-add-shot-button`（加入该组；未关联组创建 `sceneRef:null` 镜头，快照空）。无镜头：空行 `sb-group-empty`「本场还没有镜头」+ 新建按钮。
- 镜头行为 `<tr class="sb-shot-card" data-testid="sb-shot-card" data-shot-id="<id>" data-selected="true|false" data-multi-selected="true|false" draggable="true">`，列：复选框 `sb-shot-select-checkbox`、拖拽手柄 `sb-shot-drag-handle`、镜号 `sb-shot-no`、缩略图 `sb-shot-thumb`（`sb-shot-image` / 占位「无图片」/「图片文件缺失」）、镜名 `sb-shot-title`（空显示「未命名镜头」）、景别 `sb-shot-size`、运镜 `sb-shot-move`、时长 `sb-shot-duration`（`N 秒`）、画面 `sb-shot-desc`（空显示「—」）、台词 `sb-shot-dialogue`、备注 `sb-shot-note`。
- 点击行主体（非复选框）→ 选中该镜头（单选），右侧 inspector 显示；再次点击保持。复选框切换多选集合；多选集合与单选可并存（多选 ≥2 时显示批量条）。
- DnD（HTML5，同场景导航模式）：`dragstart` 行写入 `dataTransfer.setData('application/x-storyboard-shot-id', shotId)`、`effectAllowed='move'`，加 `is-dragging`；`dragover` 行 `preventDefault()`，按鼠标 Y 相对行中点决定 `before`/`after`，目标行加 `is-drop-target` 与 `data-drop-position`（上/下方 2px 插入线）；`drop` 调 `reorderShot`（跨组返回 null 时忽略）；`dragend` 清反馈。
- 批量条（多选集合 ≥2 时显示，`<div class="sb-batch-bar" data-testid="sb-batch-bar" role="toolbar" aria-label="批量操作">`）：
  - 计数 `sb-batch-count`「已选 N 镜」；
  - 目标场次下拉 `sb-batch-move-select`（选项：未关联 + 各场景 `${displayNumber} · ${heading}`）× `sb-batch-move-apply-button`「移动到该场」→ `moveShotsToScene`（未关联目标：sceneRef null、快照空）；
  - `sb-batch-delete-button`「删除所选」→ `deleteShots`；
  - `sb-batch-clear-button`「取消选择」。

**编辑面板**（`<aside class="sb-inspector" data-testid="sb-inspector" aria-label="镜头编辑">`）：
- 未选中镜头：`sb-inspector-empty`「选择一行镜头开始编辑」。
- 选中镜头：头部 `sb-inspector-heading`「镜头 <镜号或序号>」+ 关闭按钮 `sb-inspector-close-button`；字段（全部受控，改动经 `updateShot` 并进入自动保存）：
  - `sb-field-title`（文本输入，镜名，≤60）
  - `sb-field-scene`（select：`未关联` + 各场景；切换 = `moveShotsToScene` 到目标场末尾，保留镜头 id 与内容）
  - `sb-field-shot-no`（文本输入，镜号，≤12）
  - `sb-field-size`（select，`SHOT_SIZES` + `SHOT_SIZE_LABELS`）
  - `sb-field-move`（select，`CAMERA_MOVES` + `CAMERA_MOVE_LABELS`）
  - `sb-field-duration`（`type="number"` min 0 max 3600 step 0.5；非法输入不提交，失焦规范化；>3600 截断 3600，<0 归 0）
  - `sb-field-description`（textarea，≤2000，2-3 行高）
  - `sb-field-dialogue`（textarea，≤2000）
  - `sb-field-note`（textarea，≤2000）
  - 图片区：`sb-image-preview`（有 dataUrl 则 `<img alt="镜头图片">`，资产缺失提示 `sb-image-missing`「图片文件缺失」）；按钮 `sb-image-pick-button`「选择图片…」→ `pickStoryboardImage({ dir, scriptId, shotId })` → 取消忽略；成功则 `updateShot(image: assetFileName)` 并把 base64 存入 `assets` 映射（dataUrl）；失败 toast 错误；`sb-image-remove-button`「移除图片」（仅 image 非空时显示）→ `updateShot(image: null)`（不删除磁盘资产文件）。
  - 操作按钮：`sb-shot-move-up-button`「上移」、`sb-shot-move-down-button`「下移」（组首/组尾禁用）、`sb-shot-duplicate-button`「复制镜头」、`sb-shot-delete-button`「删除镜头」（删除后清除选中/多选中的 id；若该组仍有镜头可选相邻，否则清空）。
- 字段输入对中文输入法：文本类使用 onChange 即时更新；避免失焦丢字。

**导入对话框**（`<Dialog testId="sb-import-dialog" title="导入分镜" size="wide" ...>`）：
- 解析失败：`sb-import-errors` 列表（每条 `row !== null` 显示「第 N 行：」+ message，否则 message）；`sb-import-errors-title`「文件无法导入，请修正以下问题」；底部按钮 `sb-import-cancel-button`「关闭」。
- 解析成功（`ParsedStoryboardImport` + `matchImportScenes`）：
  - `sb-import-file-name`：源文件名 + 格式标签（原生 .storyboard / CSV）；
  - `sb-import-summary`：「共 N 个镜头，来自 K 个场次」；
  - 场次匹配表 `sb-import-match-list`：每组一行 `div[data-testid="sb-import-match-row"][data-source-key]`：源场次描述（`序号 · 标题`，缺项用「—」）+ 镜头数 + 目标 `<select data-testid="sb-import-match-select">`（选项：`value=""`「未关联（保留原场次信息）」+ 各场景 `${displayNumber} · ${heading || '（空场景）'}`），默认值 = 自动匹配结果（场景 id 或空）；改动即更新 `sceneChoices` 与统计；
  - 统计 `sb-import-match-summary`：「已匹配 X 镜 / 未匹配 Y 镜」（随选择实时更新）；
  - 警告列表 `sb-import-warnings`（如有 warning/图片缺失提示）；
  - 模式单选（`<input type="radio" name="sb-import-mode">`）：
    - `sb-import-mode-append`「追加到现有分镜」（默认）说明「保留现有镜头，把导入镜头追加到各场次末尾。」
    - `sb-import-mode-replace`「替换现有分镜」说明「用导入内容替换现有全部分镜。」；选中后显示 `sb-import-replace-warning`「替换前会自动备份当前分镜到 .backup/<剧本>/storyboards/，原内容可随时从磁盘备份恢复。」
  - 底部：`sb-import-cancel-button`「取消」、`sb-import-confirm-button`「开始导入」（提交中禁用，文案「导入中…」）。
- 确认流程：
  1. 先 `await flush()` 确保当前分镜已落盘（获取最新 stamp）。
  2. `applyStoryboardImport({ current, screenplay, parsed, sceneChoices, mode, availableImageRefs: payload.images.map(i => i.ref), newId: ids.nextShotId, nowMs: Date.now() })`。
  3. 由 `imageRequests` 组装 `assets`（按 sourceRef 在 payload.images 查找 base64；缺失跳过已在 core 记 warning）。
  4. `confirmStoryboardImport({ dir, scriptId, storyboard: result.storyboard, expectedStamp: stamp, mode, assets })`：
     - replace → 主进程 `createBackup:true, allowOverwrite:true`：自动备份后写入；
     - append → `createBackup:false, allowOverwrite:false`（若磁盘外部变更会返回冲突并提示，不覆盖）。
  5. 成功：更新本地 storyboard/stamp/lastSavedText；刷新资产 dataUrl 映射（对 `imageRequests` 用 payload 中已拿到的 base64 直接写入 assets 映射）；重置 autosave 基线；清空选中与多选；关闭对话框；toast「已导入 N 个镜头（追加/替换）」；多出 warning 时 toast 或保留提示。
  6. 失败：对话框内 `sb-import-error` 显示 error.message（及 traceId 后 6 位），不关闭、不改本地状态（replace 时若备份失败也不写入）。

**toast**：经 `onToast(message, kind)` 由 workspace 传入 `pushToast`。

---

## 10. 错误码 / 日志 / 隐私

- 新错误码（3 个）见 §7.4；`tests/unit/application/errors` 的文案覆盖测试须通过。
- 新日志事件（全部写入 `docs/ops/observability.md`）：`storyboard.saved`、`storyboard.save_failed`、`storyboard.imported`、`storyboard.import_failed`、`storyboard.exported`、`storyboard.export_failed`（若有新增事件名必须同步文档；字段只允许 `scriptId`/`traceId`/`durationMs`/`errorCode`/`err`(名称+消息，不含正文)）。
- 不允许在日志/错误/诊断里写入分镜标题、镜名、台词、画面描述、文件名、绝对路径。

---

## 11. 文档同步

必须同轮更新：

- 新建 `docs/spec/storyboard.md`：工作台交互、`.storyboard` 字段表与示例、CSV 列说明与模板、场次匹配规则、追加/替换/备份语义、磁盘布局、图片资产规则、错误处理（损坏/冲突/缺失图片）。
- `docs/architecture/overview.md`：模块地图新增 `core/storyboard`、`main/storyboard`、`renderer/features/storyboard`；端口表新增 `StoryboardRepository`；IPC 表新增 6 个 `storyboard:*` 通道；主进程特权边界补充分镜存储/备份/图片。
- `docs/product/scope-and-acceptance.md`：新增本轮范围条目（分镜创作台 + 外部分镜导入）与验收方式。
- `docs/ops/observability.md`：补充 3 个错误码与全部新事件。
- `CHANGELOG.md`：新增「分镜创作台与外部分镜导入」条目（Added）。
- `README.md`：功能列表/当前状态补充分镜创作台一句话。
- `docs/development/implementation-parts.md`：按现有格式追加本轮阶段记录（简短）。

---

## 12. 测试计划（最低要求）

1. **core 单测** `tests/unit/core/storyboard/`：
   - `format.test.ts`：空/多镜头序列化确定性（键顺序、末尾换行、幂等 round-trip）；各字段校验错误（非法 JSON、版本、未知字段、枚举、范围、重复 id、图片名、超限）；中文/引号/换行/emoji 往返。
   - `operations.test.ts`：create（各组 nextShotNo）、update、delete、duplicate（新 id/副本名/紧邻）、move 边界、reorder 同组/跨组/自身、moveToScene（冲突补号）、renumber、setTitle、sync（场景改名/删场→未关联/移场）、validateInvariants；全部不改入参、updatedAtMs 更新。
   - `scene-link.test.ts`：分组顺序、空场、未关联（null 与失联）、displayNumber（手写场号优先）、计数。
   - `csv.test.ts`：模板表头；导出/再导入往返；BOM/CRLF/LF；引号转义、字段内逗号/换行/引号；列乱序；未知列 warning；缺列/重复列/空文件/非法枚举/非法时长/非法图片名行错误；中文枚举与英文代码。
   - `import.test.ts`：原生解析→drafts；CSV→drafts；`matchImportScenes`（ref/title/同名多场按序号/仅序号/标题不匹配不退回序号/空标题无序号）；`applyStoryboardImport` append/replace、sceneChoices 覆盖、新 id 全唯一、图片请求/ext/缺失告警、shotNo 冲突补号、快照同步、保留 storyboard 元数据。
2. **应用层单测** `tests/unit/application/storyboard/`：`load-storyboard`（empty/loaded/parse-error）、`save-storyboard`（调用与日志脱敏、失败日志）、`confirmStoryboardImport`（replace 携带 allowOverwrite+createBackup，append 否）、`export-storyboard`、`pick/read asset`。
3. **集成** `tests/integration/fs-storyboard-repository.test.ts`：读缺失→null；保存→布局正确、文本精度、stamp；幂等 no-op（不写不备份）；冲突（expectedStamp 不符、缺/多文件、allowOverwrite）；`createBackup:true` 覆盖前备份文件内容等于旧文本且命名合法、无旧文件不备份；备份失败（构造 `.backup/<scriptId>/storyboards` 为同名文件）→ `SAVE_BACKUP_FAILED` 且原文件未变；`assets` 写入/校验（坏名/超限/坏 base64）；`readAsset` 正确 mime/base64；`pickImport`（env 注入：`.storyboard`/`.csv`、同目录图片收集、不支持的扩展名、超 2MB、取消）；`pickImage`（复制到资产目录、返回 data、坏扩展名/超限）；`exportStoryboard`（env 目录：强制扩展名、净化文件名、取消）；路径穿越拒绝（`scriptId: '../x'`、`assetFileName` 带 `/`）。
   - 扩展 `tests/integration/ipc-contract.test.ts`：6 个新通道 Zod 拒绝未知字段/非法 id/超限 assets；合法请求路由到假 storyboards 端口。
4. **测试夹具**：`fake-bridge.ts`、`fake-services.ts`、`application-fakes.ts` 增加 storyboard 方法默认实现（内存/无操作），保持既有测试编译与通过。
5. **组件测试** `tests/component/app/`：
   - `storyboard-workbench.test.tsx`：加载有场景与镜头渲染分组/表格行/统计；空态与新镜头→改字段→保存调用；选中/检查框多选/批量删除/批量移动；上移下移禁用边界；复制；重命名标题；图片选择（mock 返回 base64 → img src → image 字段写入）；移除图片；损坏态（解析错误 → 诊断 + 重置调用 createBackup）；保存冲突横幅与覆盖/重载；导入对话框（解析失败列表；成功预览、匹配默认值、改派 select 更新统计、切换 replace 显示备份提示、确认时 replace 携带 createBackup+allowOverwrite 并传 assets；追加模式；取消）；导出三个按钮调用与 toast；`sb-save-status` 状态流转。
   - `workspace-storyboard-mode.test.tsx`：入口按钮进入独立分镜页、返回按钮回剧本；两页互不嵌套、不共享壳层；分镜页自带顶栏/侧栏/底栏与场次导航；切换剧本/离开前 flush 失败阻止；剧本编辑台不渲染分镜壳层。
6. **E2E** `tests/e2e/storyboard.spec.ts`（Playwright Electron，使用既有 `helpers.ts`，可新增辅助）：
   - 种子项目含 2 场剧本（`%id sp_...`）→ 打开剧本 → 点「分镜」→ 新建镜头 → 填镜名/景别/运镜/时长/画面描述 → `waitSaved` 等价等待 `sb-save-status[data-status="saved"]` → 断言 `storyboards/<scriptId>.storyboard` 存在且 JSON 字段正确。
   - 多镜头：加第 2/3 镜 → 复制、上移/下移、多选 2 → 批量删除 → 重排镜号 → 断言磁盘镜头数与镜号。
   - 图片（env `SCREENPLAY_E2E_PICK_STORYBOARD_IMAGE` 指向测试临时生成的 1×1 PNG）：选图 → `sb-shot-image` 出现且 `assets/<scriptId>/<shotId>.png` 存在 → 关闭重开项目/剧本/切分镜 → 图片仍显示（`img` naturalWidth > 0 或 src 前缀 data:image/png）→ 移除图片引用后重开无图（资产文件仍存在）。
   - 导入 `.storyboard`（env `SCREENPLAY_E2E_PICK_STORYBOARD_IMPORT` 指向临时生成的导出文件：含 2 场、3 镜、其中 1 镜带同目录 png）：打开导入对话框断言匹配统计与图片提示 → 追加 → 镜头数增加、图片资产复制；再次导入选替换 → 确认 → 旧分镜备份出现在 `.backup/<scriptId>/storyboards/` 且内容为旧文本、分镜被替换。
   - CSV 导入（独立 launch 或单独用例，env 指向临时 CSV 含 BOM/引号/多行字段/2 场）：断言匹配、追加结果、字段正确（含中文枚举映射）；再测错误 CSV（坏枚举）→ 对话框显示行错误且不能导入。
   - 导出（env `SCREENPLAY_E2E_SAVE_STORYBOARD_DIR`）：点导出 `.storyboard` → 文件存在且 `parseStoryboard` 通过；点导出 CSV → 文件含表头与镜头行；点 CSV 模板 → 仅表头。
   - 切换剧本/退出前未保存自动保存生效（防抖等待）。
7. **回归**：`npm run typecheck`、`npm run lint`、`npm run test`（全量 vitest）、`npm run build`、`npx playwright test tests/e2e/storyboard.spec.ts`、全量 `npx playwright test`（若环境单实例锁冲突，串行运行并清理残留 electron 进程）。

---

## 13. 验收清单（DoD）

- [ ] `.storyboard` 原生格式（内部存储 + 交换）：严格解析诊断、确定性序列化、round-trip 单测通过。
- [ ] CSV：模板、导出、导入（RFC4180、BOM/CRLF、中文枚举、行级诊断）全部单测/集成通过。
- [ ] 场次联动：场景分组/空场/未关联/手写场号显示；剧本改场景后镜头跟随或落入未关联；sync 快照在保存前刷新。
- [ ] 创作台：镜头 CRUD、复制、上下移、拖拽排序、跨场移动、多选批量删除/移动、重排镜号、标题编辑；图片可选（选图/移除/缺失提示/持久化展示）；保存状态机与冲突处理（不静默覆盖、备份后才覆盖）；损坏态与重建（先备份）。
- [ ] 导入：`.storyboard` 与 CSV；预览/匹配/改派；追加/替换；替换前自动备份（`.backup/<scriptId>/storyboards/storyboard-v-*.storyboard`）且备份失败不覆盖；图片随导入复制、缺失告警；重复 id 不产生冲突。
- [ ] 导出：`.storyboard`、CSV、CSV 模板均可用，文件名净化、取消不是错误。
- [ ] IPC 6 通道全链路（shared → contract Zod → handlers → preload → bridge → renderer 适配器 → services → use-cases），`ipc-contract` 测试通过，无路径穿越。
- [ ] 分层干净（ESLint 边界通过）；`core` 无 IO/时间/随机数；无 `any`；无新依赖。
- [ ] 文档：`docs/spec/storyboard.md`、architecture overview、scope-and-acceptance、observability、CHANGELOG、README、implementation-parts 已更新；文档一致性测试全通过。
- [ ] 全量门禁：typecheck 0 错、lint 0 错、vitest 全绿、build 成功、新增 E2E 与全量 E2E 通过；真实 Electron 视觉复核（分镜工作台截图：分组、表格行、选中/多选、inspector、导入对话框、替换警告）。
- [ ] 未修改 `.screenplay` 格式/排版/PDF 黄金值；未改 `tests/剧本/测试1` 与 `examples/night-shift.screenplay`；未 `git commit`；未 `pack:win`。
- [ ] 交付说明：改动摘要、契约变化、测试实际输出、假设与遗留风险。
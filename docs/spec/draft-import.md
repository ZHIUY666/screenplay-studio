# 粗稿导入规范（Draft Import）

本文定义「导入粗稿」功能的解析契约、识别规则、置信度分级、提示码与文件层边界。解析实现位于 `src/core/import/`（纯函数、无 IO、无网络）；文件选择、解码、DOCX 解压与落盘编排由主进程与 application 层负责，本文只约定对外可见契约与规则。

## 目录

1. [总体流程与模块边界](#1-总体流程与模块边界)
2. [解析契约](#2-解析契约)
3. [输入预处理](#3-输入预处理)
4. [Markdown 清理规则](#4-markdown-清理规则)
5. [元素识别规则](#5-元素识别规则)
6. [置信度分级](#6-置信度分级)
7. [提示码（issues）](#7-提示码issues)
8. [建议标题与统计口径](#8-建议标题与统计口径)
9. [文件层规范（主进程实现）](#9-文件层规范主进程实现)
10. [联网扩展点](#10-联网扩展点)
11. [测试与验收清单](#11-测试与验收清单)

## 1. 总体流程与模块边界

端到端链路：

```text
用户选择导入文件（txt / md / markdown / docx 粗稿，或 .screenplay 原生剧本）
  → 主进程读取字节、编码探测、二进制拦截、DOCX 解压提取纯文本（.screenplay 按文本解码，format:'screenplay'）
  → 粗稿：core parseRoughDraft 产出 DraftElement[] + stats + issues + suggestedTitle
    / 原生 .screenplay：core convertScreenplayToDraft → parseScreenplay 产出同形预览数据（失败给出可读错误，不回退粗稿解析）
  → 渲染层预览对话框：逐项核对类型、可改类型、可丢弃、低置信度高亮
  → application 用例构造 Screenplay（注入 id）→ 不变量校验 → 序列化落盘
  → 刷新列表并自动打开新剧本
```

边界约定：

- `src/core/import/` 只做纯文本规则解析：不读文件、不访问网络、不使用时间与随机数、不引入新依赖。
- 文件读取、编码检测、大小校验、DOCX 解压、IPC 与日志隐私收口在主进程；core 不感知文件路径。
- 解析误判由预览层改类型兜底；core 不做「猜中即正确」的强假设，模糊结果以中低置信度标记。
- `format: 'docx'` 传入解析器时，收到的仍是主进程从 DOCX 提取出的纯文本，按纯文本规则解析，解析器内部不做解压。

## 2. 解析契约

公共入口（`src/core/import/index.ts`）：

```ts
export type DraftSourceFormat = 'txt' | 'md' | 'docx';

export interface DraftElement {
  readonly kind: ElementKind;
  readonly text: string;
  readonly confidence: number; // 0..1
  readonly sourceLine: number; // 1 起算
}

export interface DraftParseIssue {
  readonly code: string;
  readonly message: string;
  readonly line?: number;
}

export interface DraftParseStats {
  readonly elementCount: number;
  readonly sceneCount: number;
  readonly characterCount: number;
  readonly wordCount: number;
}

export interface DraftParseResult {
  readonly elements: readonly DraftElement[];
  readonly issues: readonly DraftParseIssue[];
  readonly stats: DraftParseStats;
  readonly suggestedTitle: string | null;
}

export function parseRoughDraft(
  input: string,
  options?: { readonly format?: DraftSourceFormat; readonly fileName?: string },
): DraftParseResult;
```

语义约定：

- 纯函数：不修改入参；同一输入两次解析结果深度相等；不抛异常，问题以 `issues` 返回。
- `kind` 取值为领域六类元素：`sceneHeading` / `action` / `character` / `parenthetical` / `dialogue` / `transition`。
- `text` 保留用户可读原文（含中文标点与用词），解析器不擅自改写、不重排场景标题。
- `sourceLine` 指原始输入中的 1 起算行号；空行、被丢弃的标记行不占用元素行号。
- `options.format` 缺省时按 `options.fileName` 扩展名推断：`.md` / `.markdown` → `md`，`.docx` → `docx`，其余 → `txt`；无文件名时按 `txt`。
- `docx` 与 `txt` 在解析器内采用同一套纯文本规则。

## 3. 输入预处理

| 步骤 | 规则 |
| --- | --- |
| BOM | 开头的 UTF-8 BOM（`U+FEFF`）剥离 |
| 换行 | `\r\n` 与孤立 `\r` 统一为 `\n`；行号在清理前按原始行记录，不因 Markdown 清理错位 |
| 空白 | 行内重复空白折叠为单个空格；去首尾空白；保留中文标点 |
| 空行 | 清理后为空的行作为段落/对白组分隔符，不进入元素列表 |
| 空输入 | 输入为空或纯空白：空元素、全 0 统计、`suggestedTitle = null`，issue `EMPTY_INPUT` |
| 二进制 | 含 NUL（`U+0000`），或其余 C0 控制字符与 DEL（`U+007F`，不含制表/换行/回车）在非空白字符中占比超过 25%：空元素、全 0 统计、`suggestedTitle = null`，issue `BINARY_CONTENT` |

## 4. Markdown 清理规则

仅当格式为 `md`（或由文件名推断为 `md`）时执行 Markdown 标记剥离；`txt` / `docx` 模式只做换行规范化与空白折叠，不剥离任何 Markdown 标记。

| 标记 | 处理 |
| --- | --- |
| 一级标题 `# 标题` | 文本作为 `suggestedTitle` 首选候选，**不进入正文元素**；多个 H1 时取第一个非空 |
| 二至六级标题 `## …` | 剥离 `#` 前缀后保留为正文行 |
| 粗体 `**…**` / `__…__` | 去除标记，保留文字 |
| 斜体 `*…*` / `_…_` | 去除标记，保留文字 |
| 行内代码 `` `…` `` | 去除反引号，保留文字 |
| 链接 `[文字](url)` | 保留显示文字，去除 URL |
| 引用前缀 `> ` | 剥离前缀 |
| 无序列表 `- ` / `* ` / `+ ` | 剥离前缀 |
| 有序列表 `1. ` / `1) ` | 剥离前缀 |
| 分隔线 `---` / `***` / `___` | 整行丢弃 |

## 5. 元素识别规则

规则按下表顺序匹配；先命中先定型，未命中的行兜底为动作。全角标点仅用于匹配判定时转半角，元素文本保留原文。

### 5.1 场景标题（sceneHeading）

| 形态 | 示例 | 置信度 |
| --- | --- | --- |
| 英文场景关键字开头 | `INT. OFFICE - NIGHT`、`EXT. STREET - DAY`、`INT./EXT.`、`I/E.`、`EST.` | 0.95 |
| 中文场景词开头 | `内景 咖啡馆 日`、`外景 街道 傍晚`、`内外景 …` | 0.95 |
| 场次/幕号开头 | `第3场 内景 客厅 夜`、`第二幕 外景 郊野`、`场景1 门口` | 0.95 |
| 弱形态：短行全大写且含 ` - ` 的 slugline | `THE PARK - AFTERNOON` | 0.50（低置信，交预览确认） |

- 文本保留原始可读形式；识别到的前置场次号保留在 `text` 中，不自动剥离、不重排。
- 弱形态仅在不含强场景关键字时启用，避免把普通全大写动作误判为标题。

### 5.2 转场（transition）

| 语言 | 识别形态 | 置信度 |
| --- | --- | --- |
| 英文 | `CUT TO:`、`FADE IN:`、`FADE OUT.`、`FADE TO BLACK.`、`SMASH CUT TO:`、`DISSOLVE TO:`、`MATCH CUT TO:`、`FADE TO:` | 0.95 |
| 中文 | `切至`、`切到`、`淡出`、`淡入`、`黑屏`、`叠化`、`渐隐`、`渐显`、`黑场`（可后跟冒号/句点） | 0.95 |

### 5.3 表演提示（parenthetical）

- 整行被 `（）` / `()` / `【】` / `[]` 包裹，长度不超过 40 个 code point，非空；置信度 0.90。
- 角色名尾部修饰：`店员（旁白）` 拆为角色名 `店员` + 表演提示 `（旁白）`。
- 台词开头前置括号：`（推门进来）有人吗？` 拆为表演提示 `（推门进来）` + 对白 `有人吗？`。

### 5.4 角色名（character）

**冒号行（高置信）**：`角色：台词` / `角色: 台词`（全半角冒号均可）。

- 冒号前为角色名：去前导 `@` 等标记，长度 1–12 字，含字母或汉字，不含句读标点；纯时间（如 `10:30`）不误判为角色名。
- 冒号后为台词；台词为空时，后续连续非空行归入该角色对白。
- 置信度：角色名 0.90；同行拆出的表演提示 0.85；对白 0.85。

**独立成行（启发式）**：

| 形态 | 规则 | 置信度 |
| --- | --- | --- |
| 英文全大写短名 | 全大写字母/数字/空格/`'’&_-/`，长度 ≤ 31，不以句末标点结尾，且下一非空行不是场景标题/转场 | 0.75 |
| 中文短名 | 2–12 个汉字/字母/数字/间隔号，无句读标点，且下一非空行不是场景标题/转场 | 0.65 |

### 5.5 对白（dialogue）

- 紧跟角色名（或表演提示）之后的连续非空行归入同一对白组；组内多行合并为一个 `dialogue` 元素，行之间用 `\n` 连接，`sourceLine` 取首行。
- 对白组内遇到表演提示行时切出独立 `parenthetical`，对白保持开启。
- 对白组在以下情况关闭：空行、场景标题、转场、新角色名；组内兜底归入的对白置信度不高于 0.70。
- 角色名与对白之间允许紧邻；空行后再接明显句子且无新角色前缀时，归为动作。

### 5.6 动作（action，兜底）

- 其余非空行兜底为 `action`；同一非空段落内连续多个动作行合并为一个动作元素，行之间用 `\n` 连接，`sourceLine` 取首行。
- 空行（或被丢弃的 Markdown 标记行）构成段落边界，前后动作段拆为不同元素；空行同时关闭对白组。
- 置信度：明显段落（≥ 15 个 code point 或含句末标点）0.70；模糊短行 0.55。

### 5.7 歧义取舍

- 旁白/叙述行出现在对白组之后：规则优先跟随对白组，可能误判为对白；该类结果置信度 ≤ 0.70，由预览层校正。
- 中文两字短名 + 后续句子存在主语误判风险，按 0.65 中置信标记。
- 解析器不识别角色名跨行、双场景并行、表格化分镜、Markdown 表格；这些形态在预览中手动调整。

## 6. 置信度分级

`confidence` 取值 `[0, 1]`，预览界面按三档分级：

| 档位 | 阈值 | 含义 | UI 处理 |
| --- | --- | --- | --- |
| 高 | `≥ 0.80` | 强特征命中（关键字、冒号拆分、整行括号） | 常规展示 |
| 中 | `≥ 0.55` 且 `< 0.80` | 上下文启发式识别 | 可中性提示，建议核对 |
| 低 | `< 0.55` | 弱形态或模糊兜底 | 高亮提示，优先核对类型与文本 |

典型置信度：

| 元素 | 典型置信度 |
| --- | --- |
| 场景标题（强形态） | 0.95 |
| 场景标题（弱 slugline） | 0.50 |
| 转场 | 0.95 |
| 表演提示（整行括号） | 0.90 |
| 角色名（冒号行） | 0.90 |
| 角色名（独立英文全大写） | 0.75 |
| 角色名（独立中文短名） | 0.65 |
| 对白（冒号行） | 0.85 |
| 对白（上下文归并） | ≤ 0.70 |
| 动作（明显段落） | 0.70 |
| 动作（模糊短行） | 0.55 |

## 7. 提示码（issues）

`code` 为大写蛇形；`message` 为中文可读说明；`line` 为关联原始行号（文档级问题可缺省）。

| code | 触发条件 | message |
| --- | --- | --- |
| `EMPTY_INPUT` | 输入为空或纯空白 | 输入内容为空或仅含空白 |
| `BINARY_CONTENT` | 含 NUL 或明显二进制/乱码内容 | 输入内容疑似二进制或乱码，无法解析为剧本文本 |
| `NO_SCENE_HEADING` | 产出了元素但未识别到任何场景标题 | 未识别到场景标题，可在预览中把某行改为场景标题 |
| `LOW_CONFIDENCE` | 存在置信度低于 0.55 的元素 | 部分元素置信度较低，建议在预览中核对类型与文本 |

## 8. 建议标题与统计口径

### 8.1 suggestedTitle

优先级：

1. Markdown 一级标题（`# `）的非空文本；
2. 否则取 `fileName` 主体：去路径、去 `.txt` / `.md` / `.markdown` / `.docx` 扩展名；
3. 都没有时为 `null`。

- 标题截断到 200 字符；空结果回退为 `null`。
- 不擅自取第一行正文作为标题。

### 8.2 stats

| 字段 | 口径 |
| --- | --- |
| `elementCount` | `elements.length` |
| `sceneCount` | `sceneHeading` 元素数 |
| `characterCount` | 所有元素 `text` 去掉空白后的 Unicode code point 数（对齐 `deriveScenes` 口径） |
| `wordCount` | 复用 `core/model/word-count` 现有口径（`countTextChars` 非空白字符数之和）；中英文混排均按非空白字符计数，与 `characterCount` 同值 |

空输入 / 二进制时四项统计全为 0。

## 9. 文件层规范（主进程实现）

本章约束主进程读取与解码契约；core 解析器只接收解码后的纯文本。

### 9.1 支持范围与大小上限

| 项 | 规则 |
| --- | --- |
| 扩展名白名单 | `.txt`、`.md`、`.markdown`、`.docx`、`.screenplay`（大小写不敏感） |
| 文本大小上限 | `.txt` / `.md` / `.markdown` / `.screenplay` 不超过 2 MB |
| DOCX 大小上限 | `.docx` 不超过 10 MB |
| 越界 | 超过上限返回 `IMPORT_FILE_TOO_LARGE` |
| 扩展名不在白名单 | 返回 `IMPORT_UNSUPPORTED_FORMAT` |

### 9.2 编码检测与解码

1. 优先按 BOM 识别：UTF-8 BOM、UTF-16LE BOM、UTF-16BE BOM；
2. 无 BOM 时先按 UTF-8 fatal 解码；失败回退 GB18030；
3. 解码后无有效文本返回 `IMPORT_EMPTY_FILE`；
4. 含 NUL / 二进制特征直接拒绝，不进入解析器；
5. 读取或解码异常返回 `IMPORT_READ_FAILED`。

### 9.3 DOCX 提取

- 使用既有 `fflate` 的 `unzipSync` 读取 `word/document.xml`；不新增解压依赖。
- 按段落 `<w:p>` 拼接其中 `<w:t>` 文本；`<w:br/>` 转换行，`<w:tab/>` 转制表符（`\t`）。
- 解码 XML 实体：`&amp;` `&lt;` `&gt;` `&quot;` `&apos;` 与数字实体。
- 表格、批注、修订、图片一期忽略；解压失败、缺少 `document.xml` 或无有效文本返回 `IMPORT_INVALID_DOCX`。
- 提取出的纯文本交回 `parseRoughDraft`，格式标记为 `docx`。

### 9.4 错误码

| code | 触发条件 |
| --- | --- |
| `IMPORT_FILE_TOO_LARGE` | 文件超过文本 2 MB / DOCX 10 MB 上限 |
| `IMPORT_UNSUPPORTED_FORMAT` | 扩展名不在白名单 |
| `IMPORT_EMPTY_FILE` | 解码后无有效文本 |
| `IMPORT_INVALID_DOCX` | DOCX 解压失败或缺少 `word/document.xml`；提取后无有效文本记 `IMPORT_EMPTY_FILE` |
| `IMPORT_READ_FAILED` | 文件读取、编码解码均失败，或文本含 NUL / 二进制特征等其他异常 |

面向用户的文案由 application 层提供；core 解析器的 `issues` 码见 §7。

### 9.5 IPC 契约摘要

- 通道：`draft:pick`。
- 请求：`{ traceId: string }`。
- 响应：`DraftFilePayload | null`；用户取消返回 `null`（取消不是错误）。
- `DraftFilePayload` 仅含基础文件名（不含目录）、格式、解码后纯文本、字节数与编码标识；不回传绝对路径。
- 日志与诊断包不记录粗稿文件名、路径与正文；错误封套不含堆栈。

### 9.6 落盘与重名

- 导入用例输入校验：标题 trim 后 1–200 字符；元素数 1–5000；单元素文本 ≤ 20,000 字符；总文本 ≤ 2,000,000 字符；元素类型必须为六类之一；不合法记 `script.import_rejected`（`SYSTEM_INVALID_INPUT`），不落盘。
- 构造领域模型时注入剧本 id 与元素 id，场景标题按出现顺序重排 `number` 1..N；通过不变量校验后序列化落盘。
- 导入产物在当前项目内新建剧本；文件名冲突时复用现有重名规则自动追加副本序号（`-2`、`-3`…），不覆盖已有剧本；并发重名遇到 `FS_ALREADY_EXISTS` 时重新列表并重算文件名重试一次。
- 导入成功后刷新剧本列表并自动打开新导入的剧本；不修改用户原始粗稿文件。

## 10. 联网扩展点

core 解析器默认离线运行：正文不出本机、不发起任何网络请求、不持有 API key、不引入网络依赖。

预留可选增强器接口 `DraftEnhancer`（`src/core/import/draft-types.ts`）：

```ts
export interface DraftEnhancer {
  enhance(input: {
    readonly format: DraftSourceFormat;
    readonly elements: readonly DraftElement[];
  }): Promise<readonly DraftElement[]>;
}
```

约束：

- 该接口仅为扩展点，默认离线解析链路不调用；
- 后续若接入可选 AI / 规则增强，必须由调用方显式注入，且在用户明确开启后才允许联网；
- 增强实现自行负责隐私告知、输出校验与错误处理；返回值仍须满足 `DraftElement` 形状；
- 未获用户明确许可，不得调用此接口或发起网络请求。

## 11. 测试与验收清单

core 单元测试位于 `tests/unit/core/import/`，覆盖：

- 中文粗稿：场次标题、`角色：台词`、独立角色名 + 多行对白、全角括号提示、中文转场、动作段；
- 英文粗稿：`INT.` / `EXT.` 场景、`CUT TO:` / `FADE OUT.`、全大写角色、`(whispering)` 提示、动作段；
- Markdown 清理：H1 标题、粗/斜体、列表、引用、分隔线、链接、代码；纯文本模式不剥离标记；
- 混合粗稿；空输入 / 纯空白 / 仅 Markdown 标记；NUL / 二进制；CRLF / CR 行号准确；
- 无场景标题提示；低置信元素；置信度全部落在 `[0, 1]`；`sourceLine` 1 起算且可回溯；
- `suggestedTitle` 的 H1 / 文件名 / null 分支与 200 字符截断；stats 各字段对照；
- 同输入两次解析深度相等、入参不被修改；格式缺省与按文件名推断；长文本线性完成；
- `DraftEnhancer` 类型可从入口导入并满足接口形状。

验收要点：标准中英剧本格式可直接产出可用初稿；自由格式误判可在预览层改类型/丢弃；解析器本身无 IO、无网络、无随机与时间依赖。

## 12. 原生 `.screenplay` 导入（2026-12-31 增补）

- 文件对话框白名单加入 `.screenplay`（保留 txt/md/markdown/docx），扩展名大小写不敏感；`DraftFilePayload.format` 新增 `'screenplay'`。
- 主进程 `parseDraftFile` 对 `.screenplay` 沿用文本解码（BOM / UTF-8 / GB18030 / UTF-16 回退）、2 MB 上限与 NUL/空内容拦截，**不做语法解析**，只回传 `format: 'screenplay'` 与文本。
- 渲染层导入流程按 `format === 'screenplay'` 分支：调用 core `convertScreenplayToDraft`（内部使用 `parseScreenplay`）解析原生剧本，成功后转换为现有 `ImportDraftDialog` 预览数据（保留标题、元素类型/文本/顺序、统计与文件信息，`sourceLine` 按标签顺序回标，confidence 固定 1）；来源格式标签显示「纸游剧本（.screenplay）」。
- 解析失败（版本头/标签/诊断错误）返回可读错误并在界面提示，**不**回退粗稿解析；不打开预览对话框。
- 预览后的改标题、改类型、删行与确认流程不变；确认仍经既有 `importDraft` 落盘为项目内唯一命名的新剧本并自动打开。
- 原有 txt/md/markdown/docx 粗稿解析路径、测试与行为保持不变。

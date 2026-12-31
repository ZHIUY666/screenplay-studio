# 分片实施计划与契约（内部施工单）

> 本文件把 `AGENT.md` 与《剧本管理工具架构设计.md》落成 7 个可独立施工的分片（Part）。
> 每个 Part 由独立 subagent 完成；分片之间的公共契约已由主控在仓库中写好（类型、端口、命令目录、IPC 契约），
> 施工时**不得改动已固定的公共契约签名**；如确实需要变更，在交付报告中明确说明，由主控统一裁决。

## 0. 仓库与通用约定（所有 Part 必读）

- 仓库根目录：`E:\ai\a视频\纸游的工作站`（下称"根目录"，Windows PowerShell）。
- 依赖已全部安装（`node_modules` 就绪，Electron 二进制已下载）。**不要运行 `npm install`，不要修改 `package.json` / `package-lock.json`，不要引入新依赖。**
- 其他 Part 正在并行修改其他目录。**只允许新建/修改本 Part "Own" 列出的路径**；看到范围外仍是桩实现或报错的文件，忽略它，不要代改。
- 语言与格式：TypeScript `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`，禁 `any`；文件 kebab-case，React 组件 PascalCase，函数 camelCase；默认具名导出；Prettier 单引号、分号、宽度 100。
- ESLint 使用 `@typescript-eslint/consistent-type-imports`：类型导入必须写 `import type` 或内联 `import { type X }`。
- 路径别名：`@core/*`、`@application/*`、`@renderer/*`、`@shared/*` 分别指向 `src/*`。分层边界由 ESLint `no-restricted-imports` 强制（见 `eslint.config.js`）。
- 注释只写"为什么 / 约束 / 不变量 / 格式语法"，不复述代码；`core` 公开函数写 TSDoc。
- 禁止 `console.log`（`console.warn/error` 仅用于适配器兜底）；禁止注释掉的代码；禁止 `eslint-disable` 除非写明原因。
- 命名与错误处理：预期失败返回 `Result` / `Diagnostic`，不抛异常；对 `kind` 等多形态联合的 `switch` 用 `@shared/assert` 的 `assertNever` 收尾；领域字段 `readonly`。
- 隐私红线：任何日志、错误、诊断包、IPC 载荷中都**不得**记录/传递剧本正文、标题、作者、绝对路径（错误消息只写不透明 ID 与错误码；UI 层的用户可见提示、文件读写本身除外）。测试里要断言日志记录中不含正文/标题/路径。
- 验证命令（在根目录运行）：
  - `npx tsc --noEmit`（整个仓库；只需保证自己范围内 0 报错；范围外并行进度造成的报错在报告中注明即可）
  - `npx eslint <自己修改的路径>`（必须 0 error）
  - `npx vitest run <自己的测试目录>`（必须全绿）
- 交付报告（你的最终回复）必须包含：①改动/新增文件清单；②运行的验证命令与真实结果（失败也如实写）；③契约偏差或假设；④遗留风险/待办。禁止虚报"已通过"。

### 已固定、不可改签名的公共契约文件

| 文件 | 内容 |
| --- | --- |
| `src/shared/constants.ts` | 磁盘布局名、默认自动保存 1200ms、备份保留策略、日志常量 |
| `src/shared/errors.ts` | `ERROR_CODES`（唯一权威）、`ErrorCode`、`AppError`、`IpcErrorBody` |
| `src/shared/types.ts` | `Result`、`FileStamp`、`ScriptSummary`、`OpenedProject`、各 IPC 载荷、`LogRecord`/`LogEventInput`、`AppSettings`、`AppInfo` |
| `src/shared/ipc.ts` | `IPC_CHANNELS`、`IpcRequestMap`、`IpcResponseMap`、`IpcResponse<T>` 封套 |
| `src/shared/bridge.ts` | `ScreenplayBridge`（`window.screenplay` 的方法签名）与全局声明 |
| `src/shared/command-catalog.ts` | `COMMAND_IDS`、`COMMAND_CATALOG`、`COMMAND_META_BY_ID`、`ELEMENT_CONVERT_COMMANDS`、`CONVERT_COMMAND_BY_KIND` |
| `src/shared/shortcut.ts` | `ShortcutBinding`、`matchesShortcut`、`displayShortcut(s)`、`toElectronAccelerator`、`primaryShortcut` |
| `src/shared/file-name.ts` | `isSafeScriptFileName`、`slugifyScriptBaseName`、`isSafeBackupFileName`、`isSafeOpaqueId` |
| `src/core/model/element.ts` | `ELEMENT_KINDS`、`ElementKind`、`ELEMENT_KIND_LABELS`、`ScriptElement` 联合 |
| `src/core/model/screenplay.ts` | `Screenplay`、`ScriptMeta`、`createEmptyScreenplay` |
| `src/core/model/project.ts` | `Project`、`PROJECT_PRESETS`、`DEFAULT_PROJECT_AUTOSAVE_MS` |
| `src/core/model/derive-scenes.ts` | `DerivedScene`、`deriveScenes` 签名（Part 1 实现） |
| `src/core/model/invariants.ts` | `validateScreenplayInvariants`、`assertValidScreenplay` 签名（Part 1 实现） |
| `src/core/screenplay-format/grammar.ts` | `FORMAT_VERSION`、`TAG_BY_KIND`、`KIND_BY_TAG`、`EXTRA_ATTRIBUTES_BY_KIND`、`HEADER_DIRECTIVES`、`tagForKind` |
| `src/core/screenplay-format/diagnostics.ts` | `Diagnostic`、`ParseResult`、`errorDiagnostic`、`warningDiagnostic` |
| `src/core/screenplay-format/parser.ts` / `serializer.ts` / `migrations/index.ts` | 签名固定（Part 1 实现） |
| `src/core/layout/types.ts` | `Inches`、`MeasureStyle`、`MeasureText`、`LayoutPreset`、`LayoutLine`、`LayoutPage`、`LayoutDocument` 等 |
| `src/core/layout/presets/us-feature.ts` | `US_FEATURE_PRESET`、`US_FEATURE_FONT_FAMILY`（数值即规范默认值） |
| `src/core/layout/paginate.ts` / `speech-groups.ts` | 签名固定（Part 2 实现） |
| `src/application/ports/*.ts` | 端口接口：`ProjectRepository`、`Logger`、`ErrorReporter`、`PdfExporter`、`DiagnosticsExporter`、`Clock`、`IdGenerator` |
| `src/application/errors/*.ts` | `USER_MESSAGES`（已写好全部错误码文案）、`createAppError`、`describeAppError`、`formatShortTraceId`、`toAppError` |
| `src/application/use-cases/**` | 各用例导出名与签名（Part 3 实现桩函数） |
| `src/renderer/features/script-editor/index.tsx` | 编辑器特性公开接口（Part 5 替换实现但保留导出名/签名） |

**统一术语**：`traceId` 由发起动作的渲染进程用 `IdGenerator.nextTraceId()` 生成，贯穿用例、IPC、日志、错误提示；主进程 / 仓库不得更换。

---

## Part 1 ｜ core 领域模型 + `.screenplay` 格式（解析 / 序列化 / 迁移 / 不变量 / 场次派生）

**Own（只改这些）**
- `src/core/model/derive-scenes.ts`、`src/core/model/invariants.ts`（实现桩；可加同目录私有辅助文件；不得改 `element.ts`/`screenplay.ts`/`project.ts` 的既有导出签名）
- `src/core/screenplay-format/parser.ts`、`serializer.ts`、`migrations/index.ts`（实现桩；可在 `src/core/screenplay-format/` 下新增私有辅助文件，如 `attributes.ts`、`escape.ts`、`auto-ids.ts`）
- `tests/unit/core/model/**`、`tests/unit/core/screenplay-format/**`、`tests/unit/shared/**`
- 若确有需要，可新建 `tests/fixtures/format-*.ts`（不要动其他 fixtures 文件）

**格式规范（以设计文档 §3 为准，以下是补充裁定）**
1. 头部指令（每个一行，位于文件开头）：`%screenplay 1` 必填且必须是首个非空行；`%id`、`%title`、`%author` 可选、顺序任意、不可重复；`%` 指令出现在第一个元素之后 → 错误。未知指令名 → `FORMAT_UNKNOWN_DIRECTIVE`；指令缺参数/参数非法/重复 → `FORMAT_INVALID_DIRECTIVE`。`%id` 值必须非空且不含空白；`%title` / `%author` 的值是首个空白分隔后的整行内容（允许为空字符串；`%title` / `%author` 后无空格视为非法指令）。**Round 8 更新（引号与转义契约）**：值可裸写整行，也可按 §3.2 属性值规则用双引号包裹并转义（`quoteAttributeValue`：含空白/逗号/引号/等号/花括号时加引号并转义 `\` 与 `"`）；解析用 `escape.ts` 的 `unquoteAttributeValue` / `unquoteHeaderValue`：完整双引号值按逆规则还原（`\"`→`"`、`\\`→`\`，其他反斜杠序列字面保留），未闭合/不完整引号值原样返回；对纯引号包裹值递归解码（上限 16 层）以兼容历史重复转义损坏（如 `%title "\"\\\"第1集 前情轮回·天台篇\\\"\""` → 打开即恢复干净标题，写回归一为标准形式）。`%author` 解码后为空字符串时视为未提供；`%title ""` 解析为空串。`%id` 仍不适用引号规则。
2. 版本：`%screenplay N` 中 N 非正整数 → `FORMAT_INVALID_DIRECTIVE`；N 为合法正整数但不等于 1 → `FORMAT_UNSUPPORTED_VERSION`；缺失 → `FORMAT_MISSING_VERSION`（line 1, column 1）。
3. 输入预处理：去掉 UTF-8 BOM；把 `\r\n` 与孤立 `\r` 统一为 `\n`。行列号基于规范化后的文本，从 1 开始，`column` 按 UTF-16 code unit 计（指向出错字符起始位置）。
4. 元素标签行必须从第 0 列开始：`@scene` / `@action` / `@character` / `@parenthetical` / `@dialogue` / `@transition`，紧跟 `{...}` 属性块，再可选"一个空格 + 首行文本"。未知标签名 → `FORMAT_UNKNOWN_TAG`。`@` 后无 `{`、`}` 后紧跟非空格且非行尾字符、属性块语法错误 → `FORMAT_INVALID_ATTRIBUTE`。
5. 属性语法：`{key=value, key="带空格的值"}`；逗号后、等号两侧可选空白；不允许重复 key、空 key、空 value、缺少 `=`、缺少 `}`；未加引号的 value 不允许包含空白、`,`、`}`、`"`、`=`；引号内支持 `\"` 与 `\\` 两种转义，其他反斜杠序列保留字面量；未闭合引号 → 错误。`id` 必须非空且匹配 `^[A-Za-z0-9_.:-]+$`（否则 `FORMAT_INVALID_ATTRIBUTE`）；允许属性仅 `id`，场景标题额外允许 `number`（`number` 不能为空字符串），其他属性 → `FORMAT_UNKNOWN_ATTRIBUTE`。`id` 缺失合法（自动补齐，见 7）；`{ }` 空属性块无 id 也合法（补齐）？—— 裁定：空属性块 `@action{}` 合法（等价于缺省 id）。
6. 元素内容：标签行 `}` 后的内容（若 `}` 后是一个空格则跳过该单个空格；再后面的整行，包含可能的前导空格）是第一行；之后直到下一个第 0 列以 `@` 或 `%` 开头的行（或 EOF）之前的所有行都属于该元素内容。去掉末尾的空行（仅含空白的行也算空行）；**保留**块内软换行、段内空行、非空行行尾空白。空元素合法（`text === ''`）。
7. 行首转义：解析时，内容行以 `\\`、`\@`、`\%` 开头分别还原为 `\`、`@`、`%`；以单个 `\` 后接其他字符的行按字面保留；其他位置反斜杠不特殊处理。序列化时，内容行若以 `@`、`%`、`\` 开头，在行首加一个 `\`。任意文本必须无损往返。
8. 缺失 id 的处理：解析器通过 `options.ids`（`IdSource`）补齐缺失的 `%id` 与元素 `id`；未提供 `options.ids` 时使用**确定性**自动 ID（前缀 `auto_`，例如剧本 `sp_auto_1`、元素 `${kind}_auto_${n}`，并跳过文件中已出现的 id 以免冲突）。只要发生任何补齐，就在 `warnings` 里追加一条 `severity: 'warning'`、`code: 'FORMAT_IDS_ASSIGNED'`、`line` 为触发补齐的最小行号、`column: 1` 的 Diagnostic（多个缺失合并为一条即可）。`loadScript` 用例（Part 3）通过 `warnings.some(w => w.code === 'FORMAT_IDS_ASSIGNED')` 判断 `idAssigned`——Part 3 与 Part 1 必须一致使用 `'FORMAT_IDS_ASSIGNED'`。
9. 其他行处理：头部结束后、第一个元素标签之前的非空行 → 错误 `FORMAT_UNKNOWN_TAG`（或 `FORMAT_INVALID_DIRECTIVE`，message 说明"元素之前出现无法识别的内容"）；空文件 → `FORMAT_MISSING_VERSION`。解析遇到错误时应尽量收集多条 error（不必首错即停），但保证确定性顺序（按行号）。`ParseResult.ok === true` 时 `diagnostics` 为空数组之外只放 warning。
10. 错误码只用 `@shared/errors` 中已有值（`FORMAT_*` 系列）；`code` 字段即该字符串。`message` 用中文、说明问题与位置上下文（不要求包含正文原文？可以包含截断后的标签片段，但不得把整段正文放进日志——诊断只在 UI 展示）。
11. 序列化（`serializeScreenplay`）：UTF-8 文本、LF、文件末尾有换行；头部顺序固定 `%screenplay 1`、`%id`（必输出，即使为空串？不变量要求非空；直接输出值）、`%title`（仅当 `meta.title !== ''` 时输出）、`%author`（仅当 `meta.author` 存在且非空时输出）；`%title` / `%author` 的值与属性值一样按 `quoteAttributeValue` 决定裸写或双引号包裹并转义（Round 8 起解析端 `unquoteHeaderValue` 与之互逆，往返稳定；不含需引号字符时仍裸写，如黄金样例 `%title 夜班` / `%author 林默` 不变）；头部后一个空行；元素之间恰有一个空行；每个元素 `@tag{id=..., number=...} 内容`：属性顺序 `id` 在前、`number` 紧随（仅 `sceneHeading` 且 `number` 已定义且非空时输出）；属性值含空白/逗号/引号/等号/花括号或为空时用双引号包裹并转义 `\` 与 `"`，否则裸写；`text === ''` 时输出 `@tag{...}`（不带尾随空格），否则输出 `@tag{...} ` + 转义后的文本行（文本首行可能为空字符串，此时就是 `@tag{...} ` 后接换行+后续内容；注意 `text` 以 `\n` 开头时首行为空，必须保留那个空格作为分隔）。零元素剧本：只有头部 + 末尾换行（头部最后一行即带 `\n`，不要再加额外空行？裁定：头部每行以 `\n` 结尾，若没有元素则结束；有元素时头部后多一个空行）。**不要改动 `examples/night-shift.screenplay`**，它就是标准写回的黄金样例（含元素间空行、末尾换行），解析后序列化必须逐字节相等。
12. `parse(serialize(doc))` 与 `doc` 深度相等（`warnings` 为空，不产生 `FORMAT_IDS_ASSIGNED`）；`serialize(parse(canonicalText))` === `canonicalText`。同时必须能解析设计文档 §3.2 那种元素间没有空行的紧凑写法（结果与标准文本解析一致）。
13. `migrateScreenplayToCurrent(text, options)`：当前仅有版本 1 —— 先探测头部版本是否高于 1（高版本返回 `{ ok: false, diagnostics: [FORMAT_UNSUPPORTED_VERSION] }`），否则调用 `parseScreenplay`：成功 → `{ ok: true, screenplay, warnings, migratedFrom: null }`；失败 → `{ ok: false, diagnostics }`。在 TSDoc 写明以后新增版本的迁移链登记位置。
14. `deriveScenes(elements)`：按设计 §4.2 与桩文件注释实现（含 `index: 0` 未分场、`number` 取场景标题 `number` 否则 null、`characterCount` 为该场所有元素 `text` 去掉所有空白（`/\s+/gu`）后按 `[...str].length`（code point）计数）。
15. `validateScreenplayInvariants`：检查 `schemaVersion === 1`、`screenplay.id` 非空、元素 `kind` 属于六类、元素 `id` 非空、元素 id 全局唯一、`text` 为 string、除 sceneHeading 外不得带 `number`、sceneHeading 的 `number` 若存在必须为 string 且非空。违规 `code` 使用 `FORMAT_DUPLICATE_ID` / `FORMAT_INVALID_SCREENPLAY` 等已有错误码；`assertValidScreenplay` 在存在违规时抛出 `Error`（message 含违规明细），合法时不抛。

**测试要求（`tests/unit/core/**`、`tests/unit/shared/**`）**
- 黄金样例：读取 `examples/night-shift.screenplay`（用 `node:fs` 读取相对仓库根路径，测试里用 `new URL('../../../../examples/night-shift.screenplay', import.meta.url)` 或 `process.cwd()`）→ 解析成功、无 error、无 `FORMAT_IDS_ASSIGNED`、元素数量与类型/文本/属性逐项断言、`serializeScreenplay(screenplay)` 与原文件逐字符相等。
- 紧凑写法（§3.2 去掉空行）解析结果与黄金样例解析结果深度相等。
- 每条错误规则至少一个样例：缺版本、高版本、未知/重复/非法指令、指令在元素之后、未知标签、属性语法各类错误（无 `}`、无 `=`、空值、未闭合引号、重复 key、未知属性、`number` 用在动作、非法 id）、重复 id、元素前杂散文本；断言 `ok: false`、诊断的 `code` 与 `line`（必要时 `column`）。
- 缺失 `%id` / 缺失元素 id：使用注入 `IdSource` 与默认确定性 `auto_` 两种情况；断言 `warnings` 含 `FORMAT_IDS_ASSIGNED`；确定性自动 id 不冲突。
- 往返：空元素、文本含内部空行/软换行/行首 `@`/`%`/`\`/行首 `\x`/行尾空格/中文标点/emoji/连续空格；零元素剧本；无 `title`、有 `author`、无 `author`；sceneHeading 有/无 `number`（含带空格需加引号的 number）。
- 随机往返（不引第三方库）：自写带种子的 PRNG，生成 ≥300 组随机 `Screenplay`（随机元素数 0..8、随机 kind、随机 id、number、随机多行文本字符集包含 `\n`、空格、`@`、`%`、`\`、`{}`、`=`、`"`、中文、emoji、控制符外的标点）→ `parse(serialize(doc))` 成功且深度相等且无警告；再随机生成任意文本验证解析永不抛异常（返回 ok 或 diagnostics）。
- `deriveScenes`：空数组、首元素即标题、无标题、连续标题（空场）、number 取值、characterCount（含空白/emoji）。
- `invariants`：合法文档无违规、重复 id、空 id、非法 kind（用 `as unknown as` 构造）、非场景标题带 number、高 schemaVersion、空文本合法；`assertValidScreenplay` 抛/不抛。
- `tests/unit/shared/`：`shortcut.ts` 的 `matchesShortcut`（mac / win 的 Mod 映射、多余修饰键不匹配、onlyOn 平台过滤、大小写）、`displayShortcut(s)`、`toElectronAccelerator`、`primaryShortcut`；`command-catalog.ts` 完整性（ID 唯一、convert 命令按 `ELEMENT_KINDS` 顺序对应 1..6、快捷键在 win32 与 darwin 上无冲突、每个命令都有 title/description/scope、`ELEMENT_CONVERT_COMMANDS` 与 `COMMAND_CATALOG` 一致）；`file-name.ts` 安全校验（合法中文名、拒绝 `../x.screenplay`、`a/b.screenplay`、`.hidden.screenplay`、无扩展名、空白主体）；`errors.ts`（`ERROR_CODES` 唯一）。

---

## Part 2 ｜ core 美式排版引擎 + 对白组派生

**Own**
- `src/core/layout/paginate.ts`、`src/core/layout/speech-groups.ts`（实现桩；可在 `src/core/layout/` 新增私有辅助文件如 `wrap-text.ts`；**不要改** `types.ts` 与 `presets/us-feature.ts` 的字段/默认值，除非发现算术矛盾——此时在报告中说明）
- `tests/unit/core/layout/**`、`tests/fixtures/fixed-measure.ts`（固定测量表，仅此一个文件）

**实现要求**
1. `deriveSpeechGroups(elements)`：按桩注释；测试：标准对白组（character + parenthetical + dialogue）、character 后直接 dialogue、多个对白组、孤立 dialogue/parenthetical 不构成组、连续 character（前面的成空组）、多段 dialogue 连续属于同一组、`parts` 顺序、索引正确、不改入参。
2. `paginate(screenplay, preset, measureText)` 纯函数（不读时间/随机/IO）。全部几何量来自 `preset`，不得硬编码 12pt、1.5in 等魔法数（默认值在 `US_FEATURE_PRESET`）。
3. 坐标系：纸张左上角为原点，`xIn`/`yIn` 为英寸，`yIn` 是行盒顶部；内容区顶部 = `page.marginTopIn`，每行占 `font.lineHeightIn`；每页内容区可容纳行槽数 `linesPerPage = floor((height - marginTop - marginBottom) / lineHeightIn)`（US 预设应为 54，写测试断言）。
4. 行槽（slot）模型：把"段前空行 + 元素文本行"都视为占用行槽；每页第一个被占用的行槽不能是段前空行（页首丢弃段前空行）；空文本元素（无行）不占任何行槽，也不产生段前空行。元素行换行后 `Line.lineIndexInElement` 从 0 递增；`xIn` / `widthIn` / `alignment` 取自 `preset.indents[kind]`：left → `x = leftIn`；right → `x = leftIn + widthIn(栏宽) - measure(文本)`（不小于 `leftIn`）；`LayoutLine.widthIn = measureText(text, style)`（style = `{ fontFamily: preset.font.family, fontSizePt: preset.font.sizePt }`，空行宽度 0）；`fontFamily = preset.font.family`，`fontSizePt = preset.font.sizePt`；`text` 是换行后的一行文本（不含换行符）。
5. 换行算法：先按 `\n` 拆成硬行（保留空硬行，空硬行产生 `text: ''` 的一行；文本末尾的 `\n` 会多出一个空硬行吗？裁定：`text.split('\n')`，因此 "a\n" → ["a", ""]，保持一致即可）；对每个硬行贪心装填：若整行宽度 ≤ 栏宽 → 单行；否则找当前能放下的最长前缀，优先在最后一个空格处断行（断行空格不进入下一行行首），没有空格（如 CJK）则按 code point 断行；单个字符超宽也至少放 1 个 code point 防止死循环；不得丢失非断行空格外的任何字符（测试用拼接还原硬行忽略断行空格）。行首行尾空白不做额外 trim（除断行时被消耗的那个空格）。
6. 分页规则（全部必须实现且有单测）：
   - 块 = 单个元素换行后的 `BlockLine[]`；块按其顺序携带段前空行数 `spacing = preset.spacingBeforeLines[kind]`。
   - 基本放置：当前页剩余行槽不足时新开一页；新页顶部不写段前空行（丢弃）。
   - 场景标题（`sceneHeading` 块）不能单独留在页底：必须与"下一个有内容块"的前 `keepRules.headingWithNextLines` 行同页；放不下则整个场景标题（含其段前空行逻辑）移到下一页；若后面没有块则正常放置。
   - 角色名块与后续台词：`character` 块必须与其后第一个有内容块的前 `keepRules.characterWithNextLines` 行同页（角色名 + 前两行台词不断开）；若角色名紧跟 parenthetical，则把 parenthetical 视为台词的一部分计入这些行；放不下则整体（角色名及其后续保持组）移到下一页。简化裁定：把"character + 紧随的 parenthetical/dialogue 块序列"视作对白组整体参与 keep 判定：只需保证角色名块与其后内容的前 `characterWithNextLines` 行同页、且 `parenthetical` 块与其后紧邻的 dialogue 块的首行同页（`parentheticalWithNextLines`）。实现需通过测试覆盖：角色名在页底放不下两行台词 → 角色名移到下一页；parenthetical 在页底放不下后面对白首行 → parenthetical 移到下一页（若连带角色名也放不下则角色名一起移）。
   - 动作/对白等普通块跨页拆分：`lines.length < keepRules.minLinesAtPageBottom + keepRules.minLinesAtPageTop`（默认 2+2=4）的块永不拆分（放不下整体移下一页）；可拆分的块若当前页剩余槽数 `r >= minLinesAtPageBottom` 且 `r < lines.length`，则在本页放 `r` 行、其余放下一页（下一页开头继续，无需段前空行）；若 `r < minLinesAtPageBottom`，整块移下一页。跨页拆分后不生成 `(MORE)/(CONT'D)`。
   - 当某块因 keep 规则整体移到下一页时，其前导空行不得留在上一页页尾（页尾不残留多余空行）。
   - 不可拆分块更高优先级：若剩余槽位放不下整块，直接换页。
   - 算法建议：以"对白组/场景标题+后继"为不可分割单元做前瞻规划，或用递归的"确保接下来的若干块能放进当前页，否则换页"实现；务必保证线性复杂度（2000 元素 < 200ms）且结果确定。
7. 页码：`pageNumberText = pageNumber >= preset.pageNumber.startOnPage ? String(pageNumber) : null`；第 1 页通常为 null。
8. 空剧本（elements 为空，或全部为空文本元素）→ `pages` 至少包含 1 页（`{ pageNumber: 1, lines: [], pageNumberText: null }`）；`LayoutDocument` 顶层 `presetId = preset.id`、`pageWidthIn`、`pageHeightIn` 来自预设。
9. 性能与纯函数：不修改入参；同样输入两次调用结果深度相等；`measureText` 调用次数合理（可做简单缓存但非必需）。

**测试要求（`tests/unit/core/layout/**` + `tests/fixtures/fixed-measure.ts`）**
- `tests/fixtures/fixed-measure.ts`：导出 `createFixedMeasurer()`——ASCII 非 CJK 字符宽 0.1in、CJK/全角字符宽 1/6 in、空格宽 0.1in（给出清晰注释与实现；返回类型为 `MeasureText`）。
- 黄金快照：用固定测量表对 `examples/night-shift.screenplay` 解析结果（Part 1 解析器；若并行期间桩未好，先在测试中直接手写等价 `Screenplay` 对象，等 Part 1 完成后再加一条从文件解析的用例）分页：断言页数、每页行数、首行坐标（scene heading x=1.5, y=1.0）、character x=3.7、parenthetical x=3.1、dialogue x=2.5、transition 右对齐（`x + width ≈ 7.5`）、y 步进 = 1/6、页码从第 2 页起。
- 换行：短行、超宽英文按空格断、超宽中文按字符断、混排中英、硬换行 `\n`、连续空行、超宽单字符、行宽恢复无损（拼接检查）、空文本元素。
- 分页规则：构造自定义小页预设（`{...US_FEATURE_PRESET, page: {...}}` 或自写 helper 基于大行数避免依赖具体 54）逐条覆盖：页首不叠加空行；场景标题页底保护；角色名+两行台词保护；parenthetical 与对白保护；普通块 4 行以上拆分且页底/页顶各 ≥2 行；≤3 行块不拆；块剩余 1 行时整块下移；对白跨页拆分；多页连续；空剧本 1 页空白；全空元素；100+ 页大文档（例如 3000 个动作元素）性能断言（宽松阈值如 < 1500ms，CI 机器可能慢）与页数公式正确。
- 断言 `LayoutDocument` 每页行 yIn 不重叠、均在内容区内（`yIn >= marginTopIn - 1e-9`、`yIn + lineHeightIn <= height - marginBottom + 1e-9`）、行数与槽位一致。
- 对白组派生全套单测。

---

## Part 3 ｜ application 用例 + 自动保存控制器 + 错误文案测试

**Own**
- `src/application/use-cases/**`（实现所有桩函数，**保留导出名、参数与返回类型**；可新增私有辅助文件如 `use-cases/script/migrate-script.ts`、`use-cases/index.ts` 汇总导出）
- 可调整/补充 `src/application/errors/*`（保留既有导出名与 `USER_MESSAGES` 语义；文案已写好，除非缺漏不必改）
- `tests/unit/application/**`（可新建 `tests/fixtures/application-fakes.ts`：内存版 `ProjectRepository`、`RecordingLogger`、`FixedClock`、`SequentialIdGenerator`、假 `PdfExporter`/`DiagnosticsExporter` —— 仅此文件）

**实现要求**
1. 每个用例都是依赖注入的纯编排：不导入具体适配器、不写 JSX、不碰 Electron/Node；返回值统一 `Result<...>`（`loadScript` 的解析失败是 `ok: true` 的 `parse-error` 值，不是 error）。抛出的意外异常不要吞（或转 `createAppError('SYSTEM_UNEXPECTED')`？裁定：用例内不 catch 意外异常，由上层边界处理；repository 返回的 `Result.err` 原样透传并记录日志）。
2. `createProject`：校验 `name`（trim 后非空、长度 ≤ 80、不含 `/\:*?"<>|`、不为 `.`/`..`、不以 `.` 开头）与 `parentDir`（trim 非空）→ 不合法返回 `SYSTEM_INVALID_INPUT`（不调仓库、记 warn 日志 `project.create_rejected`）；合法则 `await projects.createProject({parentDir, name: trimmed, traceId})`；成功记 info `project.created`（durationMs、projectId），失败记 warn 或 error（`FS_ALREADY_EXISTS`/`SYSTEM_INVALID_INPUT` 视为 warn，其余 error，event `project.create_failed`，errorCode）并透传错误。
3. `openProject`：调 `projects.openProject({dir, traceId})`；成功记 info `project.opened`（durationMs、projectId）；失败记 error `project.open_failed`（errorCode）并透传。
4. `listScripts`：调仓库，失败记 warn `script.list_failed`；成功不强制记日志（可选 debug？Logger 无 debug 方法，跳过）。
5. `createScript`：校验 `title` trim 非空（≤ 200 字符）与 `fileName` 通过 `isSafeScriptFileName`，否则 `SYSTEM_INVALID_INPUT`；`createEmptyScreenplay({ id: deps.ids.nextScriptId(), title: trimmed })`；`serializeScreenplay`；调 `projects.createScript({dir, fileName, text, traceId})`；成功记 info `script.created`（projectId 不要求、scriptId 用 screenplay.id，durationMs）返回 `{ summary, screenplay, text }`；失败记 error/warn `script.create_failed`（errorCode；`FS_ALREADY_EXISTS` 用 warn）透传。
6. `deleteScript`：校验 fileName 安全（否则 `SYSTEM_INVALID_INPUT`）；调仓库；成功记 info `script.deleted`；失败记 error `script.delete_failed`。
7. `renameScript`：校验 `newFileName` 安全且 `fileName` 安全（否则 `SYSTEM_INVALID_INPUT`）；`newTitle` trim 为空时取 `newFileName` 去掉扩展名的部分；先 `projects.readScript({dir, fileName, traceId})`；`parseScreenplay(text)` 失败 → 返回 `FORMAT_INVALID_SCREENPLAY`（message 带首条诊断的行列与 code，不落盘，记 warn `script.rename_failed`，**不要**调仓库写任何东西）；成功则 `screenplay = { ...parsed.screenplay, meta: { ...parsed.screenplay.meta, title: newTitle } }`（author 保留）；`text = serializeScreenplay(screenplay)`；`projects.renameScript({dir, fileName, newFileName, text, expectedStamp, traceId})`；成功记 info `script.renamed`，返回 `{ summary: payload.summary, screenplay, text, stamp: payload.stamp }`；失败（SAVE_CONFLICT / FS_ALREADY_EXISTS 等）记 warn/error `script.rename_failed` 并透传。
8. `loadScript`：`projects.readScript` 失败 → 记 error `script.open_failed` 透传；成功则 `parseScreenplay(payload.text, { ids: { scriptId: () => deps.ids.nextScriptId(), elementId: (kind) => deps.ids.nextElementId(kind) } })`（只在缺失时被调用）。`ok === false`：`unsupportedVersion = diagnostics.some(d => d.code === 'FORMAT_UNSUPPORTED_VERSION')`；`errorCode` 取 `diagnostics.find(d => isErrorCode(d.code))?.code ?? 'FORMAT_INVALID_SCREENPLAY'`；记 warn `format.parse_failed`（errorCode、scriptId 可缺省、traceId）；返回 `ok({ status: 'parse-error', diagnostics, rawText: payload.text, stamp: payload.stamp, unsupportedVersion })`。`ok === true`：`idAssigned = warnings.some(w => w.code === 'FORMAT_IDS_ASSIGNED')`；`text = serializeScreenplay(screenplay)`；若 `idAssigned` 记 info `format.ids_assigned`；记 info `script.opened`（durationMs、scriptId = screenplay.id、projectId 若传入）；返回 `ok({ status: 'loaded', screenplay, text, stamp, idAssigned, warnings })`。注意 `loadScript` 不写盘（id 写回由渲染层标脏后走自动保存）。
9. `saveScript`：`validateScreenplayInvariants(screenplay)` 非空 → 记 error `script.save_failed`（errorCode `FORMAT_INVALID_SCREENPLAY`），返回 `err(createAppError({code:'FORMAT_INVALID_SCREENPLAY', traceId, message: violations[0].message}))`，不调仓库；否则 `text = serializeScreenplay(screenplay)`，`start = deps.clock.nowMs()`，调 `projects.saveScript({ dir, fileName, scriptId, text, expectedStamp, allowOverwrite: input.allowOverwrite === true, traceId })`；`durationMs = Math.max(0, deps.clock.nowMs() - start)`；成功记 info `script.saved`（durationMs、projectId、scriptId）返回 ok；失败：`SAVE_CONFLICT` → warn `script.save_conflict`（errorCode），其他 → error `script.save_failed`（errorCode + `err: { name: 'AppError', message: error.message }`），返回 err 原样。
10. `recoverBackup`：`projects.readBackup({dir, scriptId, backupFileName, traceId})`；用与 `loadScript` 相同的 `IdSource` 解析；失败 → 记 warn `script.backup_failed`（errorCode），返回 `err(createAppError({ code: unsupported ? 'FORMAT_UNSUPPORTED_VERSION' : 'FORMAT_INVALID_SCREENPLAY', traceId, message }))`；成功 → `screenplay`、`text = serializeScreenplay(screenplay)`、`warnings`；记 info `script.backup_recovered`（scriptId），返回。
11. `exportPdf`：记录开始时间；`await pdfExporter.exportPdf({ html, suggestedFileName, traceId })`；成功且 `filePath === null` → 记 info `export.pdf_cancelled`（durationMs）返回 ok；成功有路径 → 记 info `export.pdf_completed`（durationMs）返回；失败 → 记 error `export.pdf_failed`（errorCode）返回 err。不记录路径/文件名。
12. `exportDiagnostics`：同理，事件 `export.diagnostics_completed` / `export.diagnostics_cancelled` / `export.diagnostics_failed`。
13. `createAutosaveController(options)` 完整状态机（见桩文件 TSDoc）。细节裁定：
    - 计时器：`setTimer = options.setTimer ?? ((cb, ms) => setTimeout(cb, ms))`，`clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))`；所有内部 handle 用 `unknown`。
    - `markDirty(snapshot)`：保存 `pending = snapshot`；若当前非 saving，状态置 `dirty`（若之前是 error 也回到 dirty 并重新计时）；重置防抖计时器（先清旧的后设新的）；若正在 saving，只更新 `pending`（不调用 onStatusChange 改状态，仍为 saving；保存结束后依据是否有更新的 pending 决定继续）。每次状态变化（或错误对象变化）都应调用 `onStatusChange(status, error?)`（相同状态重复调用可接受，测试按需断言）。`markDirty` 同步返回，不阻塞。
    - 触发保存（计时器到点、`flushNow()`、`retry()`）：`flushNow()` 必须先清除挂起计时器并立即启动保存（即使还在防抖等待期）；若当前已有保存进行中，`flushNow()` 返回一个 Promise，等当前保存结束以及随后对最新快照的保存也结束；若没有 pending（或无脏）则直接 resolve（saved 状态时 `flushNow()` 也是 resolve）。`retry()`：仅当状态为 `error` 且有 pending 时立即重新保存并返回等待 Promise；其他状态直接 resolve。
    - 单飞：同一时刻最多一个 `save` 在途；保存使用发起时的最新 `pending` 快照（传给 `save(screenplay)`）；保存期间来的更新快照记录为 `pending` 且 `dirtyWhileSaving = true`；一次保存结束（ok）后：若期间有更新快照 → 状态回到 `dirty`（onStatusChange），清 pending 标志并立即再次发起保存（不再等防抖，因为已经过了防抖/手动触发）；否则清 pending → `saved`。
    - 失败：`SAVE_CONFLICT` → `conflict`（保存错误，pending 保留，不自动重试）；其他错误 → `error`（错误保留，pending 保留，不自动重试）；两者之后都不再自动触发计时器，直到 `markDirty`（重新计时并进入 dirty）或 `retry()`（仅 error）或 `reset()`。
    - `reset()`：清计时器、`pending = null`、`lastError = null`、状态 `saved`（若状态本来就 saved 不必重复回调）；保存仍在途的旧结果返回后被忽略（用代际号 generation 实现）。
    - `setDelayMs(ms)`：替换延迟，若当前处于 dirty 且计时器挂起，则用新延迟重置计时器。
    - `dispose()`：清计时器、不再回调 onStatusChange、忽略在途结果后续影响；之后调用其他方法为无害空操作。
    - `getStatus()` / `getLastError()`（非 error/conflict 时返回 null）/ `hasPendingChanges()`（pending 非空，即存在尚未成功落盘的快照）。
    - 注意 `options.save` 的 Promise 拒绝（reject）：视为 `SYSTEM_UNEXPECTED` 错误处理（转为 error 状态并保留 pending，`lastError = createAppError({code:'SYSTEM_UNEXPECTED', traceId:'unknown'...})`？无 traceId；使用 `lastError = { code: 'SYSTEM_UNEXPECTED', message, traceId: 'autosave', retryable: true }` 且不抛出未处理 rejection）。`flushNow` 的 Promise 永远 resolve。
14. 新增（可选）`src/application/use-cases/script/migrate-script.ts`：导出 `migrateScriptText(text, options?)` 包装 `migrateScreenplayToCurrent`，不强制被引用；若新增需有单测。

**测试要求（`tests/unit/application/**`）**
- 错误文案：`ERROR_CODES` 每个码都在 `USER_MESSAGES` 中且 `title`/`hint` 非空、`retryable` 为布尔；`describeAppError` 返回短 traceId（后 6 位）；`createAppError` 缺省值；`toAppError` 对 Error / 非 Error 的行为。
- 每个用例：至少成功 + 失败 + 输入非法路径；用 fake repository 断言调用参数（含 traceId 原样传递、expectedStamp、allowOverwrite 布尔、serialize 文本）；断言日志事件名、级别、errorCode、traceId、durationMs（用 FixedClock 推进）；**断言所有日志记录 JSON 中不包含剧本标题、正文片段、项目路径**（例如放一个独特中文标题与路径，检查 JSON.stringify(records) 不含它们）。
- `loadScript`：loaded、idAssigned=true、parse-error（普通/unsupportedVersion）各一；解析失败不抛异常。
- `renameScript`：成功更新 title/保留 author、解析失败不写仓库、空标题回退文件名。
- `createAutosaveController`（用注入的假计时器，手工触发回调，避免真实时间）：防抖合并（连续 5 次 markDirty 仅 1 次 save，保存的是最后快照）、flushNow 立即保存并等待完成、保存中再编辑 → 串行两次保存且第二次是最新快照、保存中多次编辑只补存一次最新、防抖期间新编辑重置计时、成功状态流转序列（onStatusChange 记录）、失败保留 dirty + status error 且不自动重试、error 后 markDirty 恢复自动保存、retry 成功、conflict 粘滞不自动重试（markDirty 后仍可触发？裁定：conflict 状态下 markDirty 只更新 pending 不自动保存，直到调用方 reset 后重新 markDirty；但调用方在冲突解决后也可直接 reset 再 markDirty）、reset 丢弃并忽略在途旧结果、setDelayMs 生效、dispose 后无回调且无在途影响、save reject 不产生未处理异常、flushNow 在 idle 时立即 resolve。
- 导出用例：成功、取消（不记 error）、失败路径。

---

## Part 4 ｜ Electron 主进程 + preload + 持久化 / 原子写 / 备份 / 日志 / 菜单

**Own**
- `src/main/**`、`src/preload/preload.ts`
- `tests/integration/**`
- 如 `scripts/build-main.mjs` 无法解析 `@shared/*` 别名，可修改该构建脚本（最小改动）。

**模块划分（不强制文件名，但建议与设计 §5.2 对齐；fs/日志/设置/契约等纯 Node 模块禁止导入 `electron`，便于 vitest 集成测试）**
- `src/main/main.ts`：应用生命周期与组合根。
- `src/main/ipc/contract.ts`：Zod 校验（请求 schema 映射所有 invoke 通道；合约类型从 `@shared/ipc` 来，二者必须同源可编译）。
- `src/main/ipc/channels.ts`（可重导出 `IPC_CHANNELS`）、`src/main/ipc/handlers.ts`。
- `src/main/persistence/{fs-project-repository.ts, atomic-writer.ts, backup-rotator.ts, project-scanner.ts, fs-errors.ts}`。
- `src/main/logging/{file-logger.ts, rotating-sink.ts, crash-handlers.ts}`、`src/main/settings/settings-store.ts`、`src/main/export/{print-pdf-exporter.ts, diagnostics-exporter.ts}`、`src/main/menu/app-menu.ts`、`src/main/system/{clock.ts, id-generator.ts}`（命名自定）。
- `src/preload/preload.ts`。

**功能要求**
1. `FsProjectRepository`（`createFsProjectRepository({ clock, ids, appVersion? })` 或工厂函数返回 `ProjectRepository` 实现；不导入 electron）：
   - 路径安全：`fileName` 必须通过 `isSafeScriptFileName`，否则 `FS_INVALID_PATH`；`scriptId` 通过 `isSafeOpaqueId`；`backupFileName` 通过 `isSafeBackupFileName`；所有拼出的路径必须仍位于对应项目子目录内（防穿越，`path.resolve` 后校验前缀）；`dir` 必须为非空字符串。
   - `createProject({parentDir, name, traceId})`：parentDir 必须存在且为目录（否则 `FS_NOT_FOUND`/`FS_INVALID_PATH`）；项目目录 = `path.join(parentDir, name)`，已存在 → `FS_ALREADY_EXISTS`；`mkdir` 项目目录（不 recursive），创建 `scripts/`、`exports/`、`.backup/`、`.trash/`；构造 `Project { schemaVersion: 1, id: ids.nextProjectId(), name, preset: 'us-feature', autosaveMs: DEFAULT_PROJECT_AUTOSAVE_MS, createdAt: clock.nowIso(), updatedAt: 同 }` 原子写入 `project.json`（2 空格缩进 JSON + 末尾换行）；失败时清理本次新建目录（best-effort）并返回映射后的错误。成功返回 `{ project, dir: 绝对路径, scripts: [] }`。
   - `openProject({dir, traceId})`：读 `project.json`（缺失 → `FS_NOT_FOUND` 或 `SYSTEM_PROJECT_INVALID`？裁定：目录不存在 → `FS_NOT_FOUND`；project.json 不存在或非法/字段不合法/版本≠1 → `SYSTEM_PROJECT_INVALID`）；校验字段类型（`schemaVersion===1`、`id` 非空、`name` 非空字符串、`preset==='us-feature'`、`autosaveMs` 为 1..60000 整数、`createdAt`/`updatedAt` 为 ISO 字符串）；确保 `scripts/` 存在？若缺失则创建或报 `FS_SCAN_FAILED`？裁定：缺失 `scripts/` 目录时自动补建（`mkdir recursive`），不报错；扫描返回 `OpenedProject`。
   - `project-scanner.ts` `scanScripts(dir)`：读取 `scripts/` 下扩展名为 `.screenplay` 的普通文件（忽略隐藏/临时文件、目录；忽略 `.tmp`）；对每个文件读 UTF-8 文本并 `parseScreenplay`（`parseScreenplay` 抛异常也当作 `parseOk:false` 兜底），得到 `scriptId = ok ? screenplay.id : null`、`title = ok && meta.title !== '' ? meta.title : 去扩展名的文件名`、`parseOk`；`sizeBytes`、`modifiedAtMs`、`createdAtMs` 来自 `stat`；按 `fileName` 升序（`localeCompare('en')`）排序。读目录失败 → `FS_SCAN_FAILED`。
   - `createScript({dir, fileName, text, traceId})`：目标 `scripts/<fileName>` 已存在 → `FS_ALREADY_EXISTS`；原子写入；返回 `ScriptSummary`（解析 text 得 title/id；`parseOk:true` 或按解析结果）。`scripts/` 不存在时 `FS_SCAN_FAILED`/`FS_NOT_FOUND`。
   - `deleteScript({dir, fileName, traceId})`：源缺失 → `FS_NOT_FOUND`；移动到 `.trash/<timestamp>__<fileName>`（时间戳由 `clock` 生成、只含安全字符；若重名追加 `-1`…；`.trash` 不存在则创建），返回 `ok(null)`。
   - `renameScript({dir, fileName, newFileName, text, expectedStamp, traceId})`：源=目标且同名 → 视为 `SYSTEM_INVALID_INPUT`（或允许仅改内容？裁定返回 `FS_INVALID_PATH` 之前的 `SYSTEM_INVALID_INPUT`，用例层保证新文件名不同）；校验源存在并比对 stamp（不一致 → `SAVE_CONFLICT`）；目标已存在 → `FS_ALREADY_EXISTS`；原子写入新文件；删除源文件；返回 `RenameScriptPayload { summary, text, stamp }`（summary 解析 text 得到 title/id，stat 新文件得到时间与大小）。
   - `readScript({dir, fileName, traceId})`：缺失 → `FS_NOT_FOUND`；读取 UTF-8（`utf8` 解码，容错替换非法字节）；返回 `ScriptFilePayload { fileName, text, stamp: { mtimeMs, size } }`（`size` 用 `Buffer.byteLength(text, 'utf8')` 或 stat.size，二者一致即可，建议 `stat.size` 且与保存时对比口径一致）。
   - `saveScript({dir, fileName, scriptId, text, expectedStamp, allowOverwrite, traceId})`（Round 7 更新）：目标路径 = `scripts/<fileName>`；先 `stat` 目标：不存在 → `FS_NOT_FOUND`；（`expectedStamp === null` 且文件存在且 `!allowOverwrite` → `SAVE_CONFLICT`；`expectedStamp !== null` 且（`mtimeMs` 或 `size` 任一不等）且 `!allowOverwrite` → `SAVE_CONFLICT`）。读取旧文件字节后**内容幂等兜底**：若 `oldBytes` 与 `Buffer.from(text, 'utf8')` 完全相同 → 不写主文件、不更新自动快照、不改 stamp / mtime，直接 `ok({ fileName, stamp: stampFromStat(currentStat), backupFileName: null, savedAtMs: clock.nowMs() })`（不记 `SAVE_BACKUP_FAILED`）。正常保存：先把**当前修改后的新文本**原子写入唯一自动快照 `.backup/<scriptId>/autosave.screenplay`（`writeAutoVersion`，覆盖旧单份；目录不存在自动创建；写入失败（任何原因）→ `SAVE_BACKUP_FAILED`，**不覆盖原文件**）；再原子写主文件：`atomic-writer.ts` 在同目录创建临时文件（`.${basename}.${pid}.${随机hex}.tmp`）→ writeFile → open+fsync → `rename` 覆盖目标 → 失败清理临时文件并映射 `FS_WRITE_FAILED`/`FS_DISK_FULL`/`FS_PERMISSION_DENIED`；随后 `pruneAutoVersions(backupDir, AUTO_VERSION_FILE_NAME)` 清理历史多份自动快照（只保留唯一 `autosave.screenplay`，手动版本与 sidecar 不触碰，best-effort）；`stat` 新文件得到新 stamp；返回 `SaveScriptPayload { fileName, stamp, backupFileName: AUTO_VERSION_FILE_NAME, savedAtMs: clock.nowMs() }`。**映射错误码**：`ENOENT`→`FS_NOT_FOUND`、`EACCES/EPERM`→`FS_PERMISSION_DENIED`、`ENOSPC`→`FS_DISK_FULL`、`EEXIST`→`FS_ALREADY_EXISTS`、`EISDIR/ENOTDIR/ENAMETOOLONG/EINVAL`→`FS_INVALID_PATH`，其余读写上下文分别 `FS_READ_FAILED`/`FS_WRITE_FAILED`。
   - `listBackups({dir, scriptId, traceId})`（Round 7 更新）：目录不存在返回空数组（不是错误）；读取前调用 `pruneAutoVersions(backupDir)` 做旧数据迁移清理——若已有 `autosave.screenplay` 则以它为准删除其余自动文件；若只有历史时间戳自动备份则按 mtime 保留最新一份、删除其余（手动版本与 sidecar 全保留；清理失败不使列表失败）；列出 `.screenplay` 文件（过滤非法名）；`savedAtMs = stat.mtimeMs`，`sizeBytes = stat.size`；按 `savedAtMs` 倒序；读取失败 → `FS_SCAN_FAILED`。
   - `readBackup({dir, scriptId, backupFileName, traceId})`：校验 `scriptId` 与 `backupFileName` 安全；缺失 → `FS_NOT_FOUND`；返回 `ScriptFilePayload { fileName: backupFileName, text, stamp }`。
   - 自动快照清理（Round 7 取代原 20 份 / 7 天轮转）：`backup-rotator.ts` 提供 `writeAutoVersion`（唯一 `autosave.screenplay`）与 `pruneAutoVersions(backupDir, keepFileName?)`（只删非手动的旧自动 `.screenplay`，只留唯一一份；手动 `v-*.screenplay` 与 `.meta.json` 永不触碰；删除失败 best-effort 忽略）。`BACKUP_RETENTION_COUNT` / `BACKUP_RETENTION_DAYS` 已移除。
2. 日志：`FileLogger`（选项：`{ dir, appVersion, isDebugEnabled?: () => boolean, maxBytes?: number, retentionDays?: number, now?: () => Date }`；测试可注入小 `maxBytes`）。`log(event: LogEventInput)`：补齐 `ts`（`now().toISOString()`）、`appVersion`；`debug` 级别仅在 `isDebugEnabled()` 为真时写入；写入 `<dir>/main-YYYY-MM-DD.jsonl`（按天；单文件超过 maxBytes 时轮转到 `main-YYYY-MM-DD.<n>.jsonl` 或 `main-YYYY-MM-DD-HHmmss.jsonl`——自定，文件名仍可识别）；同步或串行队列写入、写入失败不得抛到业务（吞掉并 console.error 一次即可）；初始化/轮转时清理超过 retentionDays 的日志文件。提供 `readRecentErrors(limit)`：扫描当前与最近日志文件（按新到旧），解析 JSONL，收集含 `errorCode` 的记录，返回 `RecentErrorEntry[]`（`ts,errorCode,event`，最多 limit 条，坏行跳过）。`log:append` 的 `LogRecord[]` 直接落盘（已是完整记录；仍校验级别）。
3. `SettingsStore`：`<userData>/settings.json`，默认 `{ remoteErrorReportingEnabled: false, debugLoggingEnabled: false }`；读取容错（缺失/损坏 → 默认值，不抛）；`update(patch)` 只接受这两个布尔字段（Zod 在 IPC 层校验），合并后原子写入；返回最新 `AppSettings`。
4. `export/print-pdf-exporter.ts`：实现 `PdfExporter`：
   - 保存对话框：`dialog.showSaveDialog(mainWindow, { title: '导出 PDF', defaultPath: sanitize(suggestedFileName), filters: [{ name: 'PDF 文档', extensions: ['pdf'] }] })`；取消 → `ok({ filePath: null })`。若设置环境变量 `SCREENPLAY_E2E_SAVE_DIR` → 不弹窗，直接存到该目录下 `<sanitized>.pdf`（若重名覆盖）。
   - 用隐藏 `BrowserWindow`（`show:false`, `webPreferences:{ sandbox:true, contextIsolation:true, nodeIntegration:false, javascript:false }`）加载 HTML：把 `html` 写入 `userData/tmp/print-<random>.html` 再 `loadFile`（避免 data URL 长度限制），加载完成（`did-finish-load` 或 loadFile promise）后 `webContents.printToPDF({ preferCSSPageSize: true, printBackground: true })`；校验 Buffer 以 `%PDF` 开头；`fs.writeFile` 写入目标；关闭并清理临时文件。任何失败 → 日志 error `export.pdf_host_failed`（不含路径/文本），返回 `createAppError({ code: 'EXPORT_PDF_FAILED', traceId, ... })`。
   - html 为空或非字符串由 Zod 拦截；`suggestedFileName` 只取 basename 并强制 `.pdf` 结尾（防路径注入）。
5. `export/diagnostics-exporter.ts`：实现 `DiagnosticsExporter`：收集环境信息（appVersion、process.platform、os.release()、Electron/Chrome/Node 版本、locale、导出时间）、`recentErrors`（来自 FileLogger）、最近 7 天日志文件（全部做脱敏：把 `userData`、`logsDir`、用户主目录、`os.tmpdir()` 字符串替换为 `<REDACTED>`；再用正则把 Windows 盘符路径 `[A-Za-z]:\\[^\s"']+` 与常见 Unix 绝对路径 `/Users/...`、`/home/...` 替换为 `<PATH>`）；用 `fflate` 的 `zipSync` 打包为 `logs/*.jsonl`、`environment.json`、`summary.json`；保存对话框（默认 `screenplay-diagnostics-<yyyyMMdd-HHmmss>.zip`，同样支持 `SCREENPLAY_E2E_SAVE_DIR`）→ 写文件 → `ok({ filePath })` 或取消 `ok({ filePath: null })`；失败 → `EXPORT_DIAGNOSTICS_FAILED`。绝不打包项目目录/剧本内容。
6. IPC `contract.ts`（Zod v4，`z.strictObject` 拒绝未知字段）：
   - 为 `IpcInvokeChannel` 每个通道定义 schema；用类型约束保证覆盖完整（例如 `const IPC_REQUEST_SCHEMAS: { [K in IpcInvokeChannel]: z.ZodType<IpcRequestMap[K]> }`，编译期检查）。
   - `traceId`: string 1..100；`dir`/`parentDir`: string 1..4096；`name`/`title`: string 1..200；`fileName`/`newFileName`: refine `isSafeScriptFileName`；`scriptId`: refine `isSafeOpaqueId`；`backupFileName`: refine `isSafeBackupFileName`；`expectedStamp`: strict `{ mtimeMs: number >= 0 finite, size: int >= 0 }`（save 允许 null）；`allowOverwrite`: boolean；`html`: string 1..30_000_000；`suggestedFileName`: string 1..255；`records`: array 0..`LOG_BATCH_MAX`(100) 的 strict LogRecord（level enum、event 1..100、ts/appVersion/traceId 字符串、可选 projectId/scriptId/durationMs/errorCode（`ERROR_CODES` 枚举）/err(strict {name,message,stack?})）；`patch`: strict 可选布尔两字段（至少一个键？允许空对象）；`app:info`/`settings:get`: 允许 `{}`（strictObject({})）；`title`（choose-directory）1..100。
   - 导出 `parseIpcRequest(channel, payload)` 或直接暴露 schemas 给 handler 与测试。
7. `handlers.ts`：`registerIpcHandlers(deps)`：对每个 invoke 通道 `ipcMain.handle(channel, listener)`；listener 内：
   - 用 schema 校验 payload；失败 → 记 warn 日志 `ipc.invalid_payload`（event 字段不记录 payload 原文，可记录 channel 名与 zod issue 数量），返回 `{ ok:false, traceId: 可提取的合法 traceId 否则 'unknown', error: { code:'IPC_INVALID_PAYLOAD', message:'请求参数不合法', traceId, retryable:false } }`；
   - 合法 → 分发：项目/剧本通道调用 `repository` 对应方法；`log:append` → fileLogger 写入每条并返回 `ok(null)`；`export:pdf` / `export:diagnostics` → 端口；`app:info` → 组装 `AppInfo`（`initialProjectDir` 取 `process.env.SCREENPLAY_OPEN_PROJECT_DIR`，存在时 `path.resolve`；`recentErrors` 来自 `fileLogger.readRecentErrors(20)`）；`settings:get/update`；`dialog:choose-directory` → `dialog.showOpenDialog(mainWindow, { properties:['openDirectory','createDirectory'], title })`（若 `process.env.SCREENPLAY_E2E_CHOOSE_DIR` 已设置则直接返回该目录；取消 → `{ path: null }`）。
   - 统一封套：成功 `{ ok:true, value, traceId }`，失败 `{ ok:false, traceId, error: { code, message, traceId, retryable } }`（不含 cause/堆栈）；`traceId` 使用请求里的 `traceId`（`log:append`/`app:info`/`settings:get` 用 `'ipc'`）。listener 外层 try/catch：意外异常 → 记 error `ipc.handler_failed`（errorCode `IPC_HANDLER_FAILED`，err 含 name/message，stack 可入本地日志）→ 返回 `IPC_HANDLER_FAILED` 封套；若抛出的对象形如 `AppError`（有合法 code）则用该 code 返回。**不向渲染进程泄漏堆栈或原始系统错误字符串**（message 用用户文案标题或安全描述）。
   - 为便于测试：把"纯分发函数" `createIpcDispatcher(deps)` 与 `ipcMain.handle` 注册分离，测试可直接调用 dispatcher（不需要 Electron 运行时）。dispatcher 可以接收 channel + unknown payload 返回 `IpcResponse`。
8. `main.ts`：Electron 入口（CJS bundle 后 `__dirname` 可用）：
   - 单实例/生命周期：`app.whenReady()` 后初始化：`app.getPath('userData')` → `logsDir = join(userData,'logs')`、`tmpDir = join(userData,'tmp')`、`settingsStore`、`fileLogger`（appVersion = `app.getVersion()`）；`FsProjectRepository`（SystemClock/SystemIdGenerator：`prj_`/`sp_`/元素前缀 `s_ a_ c_ p_ d_ t_` + `crypto.randomBytes` 的 base32/hex；trace `tr_`+…）；`PrintPdfExporter`、`DiagnosticsExporter`；`registerIpcHandlers`；`createAppMenu`；创建主窗口。
   - 主窗口：`width: 1360, height: 860, minWidth: 1080, minHeight: 680, show:false, backgroundColor:'#1e1e1e'`（或与 UI 匹配的浅色）, `title: '剧本管理'`, `webPreferences: { preload: path.join(__dirname, '../preload/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false }`；`ready-to-show` 后 `show()`；`loadURL(process.env.VITE_DEV_SERVER_URL)` 或 `loadFile(path.join(__dirname, '../renderer/index.html'))`；`webContents.setWindowOpenHandler(() => ({ action: 'deny' }))`；`will-navigate` 阻止非本地导航；`webContents.on('render-process-gone', (_e, details) => log error 'renderer.crashed')`。
   - 关闭保护：监听 `win.webContents.on('will-prevent-unload', (event) => { ... })`：弹出 `dialog.showMessageBoxSync(win, { type:'warning', buttons:['取消','放弃更改并关闭'], defaultId:0, cancelId:0, title:'有未保存的更改', message:'当前剧本还有未保存的更改', detail:'放弃更改将丢失尚未保存的内容；选择“取消”返回应用后可再次保存。' })`；用户选“放弃更改并关闭”(index 1) 时调用 `event.preventDefault()`（Electron 语义：忽略 beforeunload 阻止，允许关闭）；选取消则不调用（保持窗口）。渲染进程侧 `beforeunload` 由 Part 6 实现。
   - 崩溃与未捕获异常：`process.on('uncaughtException')`、`process.on('unhandledRejection')` 记录 error 日志（事件 `main.uncaught_exception` / `main.unhandled_rejection`，traceId `'main'`，不退出进程但要防重复风暴）；`app.on('child-process-gone')` 可选。
   - 菜单 `app-menu.ts`：`buildAppMenu({ onCommand, platform })` 返回 `Menu`。从 `COMMAND_CATALOG`/`COMMAND_META_BY_ID` 读取标题与快捷键（`primaryShortcut` + `toElectronAccelerator`）：文件菜单 [新建剧本 script.new, 打开项目 project.open, 保存 script.save, 导出 PDF file.exportPdf, 分隔, 退出(role quit)]；编辑菜单 [撤销 edit.undo, 重做 edit.redo, 分隔, cut/copy/paste/selectAll roles]；元素菜单 [转换为 → 6 个 convert 命令（顺序 ELEMENT_CONVERT_COMMANDS）, 分隔, 在下方插入动作, 打开插入菜单, 上移, 下移]；视图菜单 [reload(仅在 dev 或保留), toggleDevTools, 分隔, resetZoom/zoomIn/zoomOut, togglefullscreen]；帮助菜单 [键盘快捷键 help.shortcuts, separator, about(role about)]；macOS 补 appMenu（role about/services/hide/quit）。点击命令项 → `onCommand(commandId)`（主进程 `send(IPC_CHANNELS.menuCommand, commandId)`）。菜单快捷键 `accelerator` 正常注册（Electron 会拦截并转为 menuCommand 发给渲染进程）；若某命令无快捷键则不设。
   - 窗口关闭 / 激活等标准生命周期（`window-all-closed` 非 mac 退出；`activate` 重新创建窗口）。
9. `preload.ts`：`contextBridge.exposeInMainWorld('screenplay', bridge: ScreenplayBridge)`；每个方法固定调用 `ipcRenderer.invoke(IPC_CHANNELS.xxx, input)` 并返回结果；`log.append(records)` 走 invoke 且失败 `.catch(() => undefined)`（不抛出）；`events.onMenuCommand(listener)`：`ipcRenderer.on(IPC_CHANNELS.menuCommand, handler)`，handler 取 `(_event, commandId: unknown) => { if (typeof commandId === 'string') listener(commandId) }`，返回取消订阅函数。不暴露通用 invoke，不引入业务模块（只可 import `@shared/ipc`、`@shared/bridge` 类型等纯共享模块）。
10. 构建：`npm run build:main` 成功产出 `dist/main/main.cjs` 与 `dist/preload/preload.cjs`（esbuild 会自动读取 tsconfig paths；如不行在 `scripts/build-main.mjs` 加 alias，最小改动）。

**测试要求（`tests/integration/**`，vitest node 环境，每个测试用 `fs.mkdtemp(path.join(os.tmpdir(), 'sp-int-'))` 并在 afterEach 清理）**
- `fs-project-repository.test.ts`：createProject 目录结构 + project.json 字段；已存在 → FS_ALREADY_EXISTS；parentDir 不存在 → FS_NOT_FOUND；openProject 非法/缺失/高版本 project.json → SYSTEM_PROJECT_INVALID；openProject 列出剧本并按名排序（用最小合法 `.screenplay` 文本，如 `%screenplay 1\n%id sp_x\n%title 测试\n\n@action{id=a1} 你好\n`；如 Part 1 尚未就绪可先只断言 filename/size/parseOk 布尔与文本读写）；createScript 成功/重复/非法文件名（`../x.screenplay` 等）；readScript 内容与 stamp；saveScript（Round 7 更新）：正常保存后 `.backup/<scriptId>/` 只有唯一 `autosave.screenplay` 且内容 = 当前修改后的新文本（不是旧文本）、`backupFileName` 为 `autosave.screenplay`；连续保存多次仍只有 1 个且为最后版本；新旧内容完全相同的保存为 no-op（主文件与快照 mtime/内容不变、`backupFileName: null`）；外部修改后（直接 `fs.writeFile` 改文件内容）保存 → `SAVE_CONFLICT` 且磁盘内容仍为外部版本；`allowOverwrite: true` → 覆盖成功且自动快照写入当前修改后的版本；`.backup/<scriptId>` 被一个同名文件占位导致快照写入失败 → `SAVE_BACKUP_FAILED` 且原文件内容不变；目标文件缺失保存 → `FS_NOT_FOUND`；非法 scriptId / 非法 fileName → 对应错误；renameScript 成功（新文件存在、旧文件不存在、内容为新文本、stamp 返回）/ 目标已存在 `FS_ALREADY_EXISTS` / 源 stamp 过期 `SAVE_CONFLICT`；deleteScript 移入 `.trash`（可找到且内容保留）、再次删除 `FS_NOT_FOUND`；listBackups 迁移清理历史多份自动备份只留最新 1 份且手动保留、readBackup 内容正确/非法备份名拒绝；**序列化→保存→重开全链路**：用 Part 1 的 `serializeScreenplay`/`parseScreenplay`（若可用）保存后重新读取解析并深度相等；原子写失败不留临时文件。
- `ipc-contract.test.ts`：逐个通道合法样例通过、非法样例被拒（未知字段、缺字段、越界、非法 fileName/backupFileName/scriptId、错误 errorCode、超过 100 条日志、html 非字符串）；`createIpcDispatcher` 测试：合法请求成功返回封套并调用 fake 端口；非法 payload 返回 `IPC_INVALID_PAYLOAD` 错误体且不含堆栈；端口返回错误时封套透传 code/traceId/retryable；抛异常时返回 `IPC_HANDLER_FAILED` 且序列化后字符串中不含 `Error:` 堆栈与绝对路径；`app:info` 的 `initialProjectDir` 受环境变量控制（测试后清理 env）。
- `file-logger.test.ts`：写入 JSONL 行格式与字段补齐（ts/appVersion）、debug 开关过滤、轮转（注入小 maxBytes）、保留期清理（注入 now）、`readRecentErrors` 倒序/limit/坏行容错。
- `settings-store.test.ts`、`diagnostics-exporter.test.ts`（可只测打包内容脱敏函数：给定含路径的样例文本被 `<PATH>`/`<REDACTED>` 替换；以及 zip 可被 fflate 解开且不含正文）。若导出器依赖 electron dialog 则把纯函数（collect/sanitize/buildZip）单独拆出测试。
- 注：`main.ts`/`menu`/`print-pdf-exporter`/`diagnostics-exporter` 依赖 electron 运行时，不要求 vitest 覆盖；确保 `npx tsc --noEmit` 与 `npm run build:main` 通过即可。

---

## Part 5 ｜ renderer 剧本编辑器特性（ProseMirror：schema / 映射 / 命令注册表 / 快捷键 / 间隙插入菜单 / 工具栏）

**Own**
- `src/renderer/features/script-editor/**`（替换 `index.tsx` 占位为真实实现，**必须保留** `ScriptEditor`、`EditorToolbar`、`ScriptEditorHandle`、`ScriptEditorProps`、`EditorToolbarProps`、`EditorSelectionInfo` 的导出名与签名；内部结构按设计 §5.2：`editor/{schema.ts, plugins.ts, mapping.ts, gap-decoration.ts}`、`commands/{registry.ts, insert-between.ts, convert-kind.ts, smart-enter.ts, move-block.ts}`、`shortcuts/{keymap.ts, labels.ts, next-kind.ts}`、`components/{EditorSurface.tsx, InsertGapMenu.tsx, Toolbar.tsx}`；可加 `editor.css`、`ids.ts` 等文件）
- `tests/unit/editor/**`、`tests/component/script-editor/**`

**实现要求**
1. Schema（`editor/schema.ts`）：
   - `doc: { content: 'block*' }`（支持真正的空文档，不得凭空产生持久元素）；六个块节点（节点名直接用 `ElementKind` 字符串：`sceneHeading`、`action`、`character`、`parenthetical`、`dialogue`、`transition`），`group: 'block'`，`content: 'inline*'`，`attrs: { id: { default: null }, number: { default: null } }`（仅 sceneHeading 使用 number，其他类型转换时清空并把 number 置 null；`id` 为 string）；每个块 `parseDOM`/`toDOM` 输出 `<div class="sp-block sp-kind-<kind>" data-element-id="...">`；行内节点 `hard_break`（`inline: true, group: 'inline', selectable: false`, toDOM `<br>`，parseDOM `<br>`）与默认 `text`。不要启用行内 mark；粘贴纯文本时把 `\n` 转成 `hard_break`（可用 `clipboardTextParser` 或 transformPastedText；至少保证粘贴多行文本不丢换行），并限制只粘贴到块内（跨块粘贴可退化为按 `\n` 拆成多个同类型块或直接作为软换行——选择一种并加测试）。
2. 映射（`editor/mapping.ts`）：
   - `screenplayToDoc(screenplay, schema) → ProseMirrorNode`：按元素顺序构造块节点；`text` 按 `\n` 拆分为文本节点 + `hard_break`（空行表示为连续两个 hard_break 或首尾 hard_break，确保 `docToScreenplay` 能还原 `\n`；空字符串 → 空内容）；设置 `id` 与 `number`（仅 sceneHeading 且 `number !== undefined`）。
   - `docToScreenplay(doc, base: { id, meta, schemaVersion }) → Screenplay`：用 `node.textBetween(0, node.content.size, '\n', (leaf) => (leaf.type.name === 'hard_break' ? '\n' : ''))` 之类的等价方式精确还原文本；`number` 仅在 sceneHeading 且 attr 为非空字符串时写入（`exactOptionalPropertyTypes`：不要写 `number: undefined`，用条件展开）；不得修改 `base`。
   - 辅助：`getTopLevelBlocks(doc)`、`findBlockAt(state/selection)`（返回 `{ index, node, pos, start, end }`）、`createElementId(kind)`（生成合法唯一 id，例如 `crypto.randomUUID()` 截取，格式 `${前缀}_${hex}`；渲染层内可用随机数，不放进 core）。
   - 单测：往返（空文档、六类、空元素、软换行、连续换行、含 `@`/`%`/`\` 文本、emoji、`number`）；`docToScreenplay(screenplayToDoc(s))` 深度相等；选区/attrs 保留。
3. 命令注册表（`commands/registry.ts`）：
   - 以 `@shared/command-catalog` 为唯一来源：为每个 `scope: 'editor'` 的 `CommandId` 提供执行函数（ProseMirror 风格 `(state, dispatch?, view?) => boolean`；无 dispatch 时只判断可执行性），导出 `executeEditorCommand(commandId, state, dispatch, view?)`、`isEditorCommand(commandId)`、`getRegisteredCommandIds()`。元数据（标题/快捷键/工具栏可见性）从 `COMMAND_META_BY_ID` 读取，**禁止手抄快捷键或标题**。
   - 结构命令的每个 transaction 都要 `closeHistory(tr)`（`prosemirror-history`）以保证"结构操作独立成步"、可一步撤销；文本输入仍由 history 正常合并。`addToHistory` 默认 true。
   - 各命令语义（设计 §6.1/6.2）：
     - `element.convert.<kind>`（6 个）：把当前顶层块 `setNodeMarkup` 为目标 kind，保留 `id`、文本与选区；转换为 sceneHeading 时 `number: null`，转换为非场景标题时移除 number（置 null）；已经是目标 kind 时返回 true 但无变化（不产生 undo 步）。若选区跨多个块？只转换选区所在（`selection.$from`）的顶层块（文档写明）。
     - `element.cycleKindForward` / `cycleKindBackward`：按 `ELEMENT_KINDS` 顺序（sceneHeading → action → character → parenthetical → dialogue → transition → sceneHeading）循环转换当前块，复用 convert 逻辑，一步撤销。'Tab' 键绑定在 `shortcuts/keymap.ts`；注意 Tab 在本编辑器内始终被拦截（即使命令返回 false 也不把焦点移走，`preventDefault`——无块时返回 false 让默认可聚焦？见键盘处理：空文档 Tab 直接返回 true 不做事）。
     - `element.smartNew`（Enter）：若选区非空，先删除选区再做后续判断（视为光标落在删除处）；若光标位于块内容末尾（`selection.from === blockStart + 1 + content.size` 且 `selection.empty`）：在当前块后插入一个空块，类型按 next-kind 表（sceneHeading→action；action→action；character→dialogue；parenthetical→dialogue；dialogue→character；transition→sceneHeading），新 id，光标放入新块；否则（块开头/中间，含空块开头即末尾的情况除外——空块开头==末尾算末尾）：按当前类型拆分为两块，原块保留 id 与前段文本，新块用新 id 承载后段文本，光标置于新块开头。全部一步 transaction。
     - `element.softBreak`（Shift+Enter）：在选区处插入 `hard_break`（有选区先删除选区），不是新建元素；在空块中也可用。
     - `element.insertActionBelow`（Mod+Enter）：在当前块后插入空 `action` 块（新 id），光标放入；空文档时插入首个 action。一步撤销。
     - `element.insertBetween`（Mod+Shift+Enter）：打开插入菜单（见 §6.3），记录目标 `gapIndex = 当前块 index + 1`（空文档为 0）；本身不改文档；渲染层通过 plugin state + React 回调展示菜单（无 view 时返回 false 或 true？headless 测试用 `insert-between.ts` 导出的纯函数 `computeGapBelowCurrent(state)` 与 `insertElementAt(state, dispatch, gapIndex, kind)` 断言；命令本身在有 view 时返回 true）。
     - `element.moveUp` / `moveDown`（Alt+↑/↓）：与相邻顶层块交换位置；只在目标存在时执行（首块上移 / 末块下移返回 false 无变化）；交换后 `id` 与块内文本/attrs 完整保留，选区跟随到移动后的块内相同文本偏移处；一步撤销。
     - `edit.undo` / `edit.redo`：`prosemirror-history` 的 `undo`/`redo`。
   - 单独导出可单测的内部纯函数：`insertElementAt(state, dispatch, gapIndex, kind, createId?)`、`convertBlockKind(state, dispatch, kind)`、`computeNextKind(kind)`（`shortcuts/next-kind.ts`）、`moveBlock(state, dispatch, delta)`、`smartNew(state, dispatch)`、`softBreak(state, dispatch)`、`computeGapBelowCurrent(state)`。
   - 插入位置裁定：`insertElementAt(gapIndex, kind)` 的合法范围 `0..blockCount`；`gapIndex = k` 表示插在第 k 个块之前（k === blockCount 为末尾）；新块空文本、新 id；光标置于新块内；事务 `scrollIntoView`（view 存在时）。
4. 快捷键（`shortcuts/keymap.ts`、`labels.ts`）：
   - `keymap.ts` 从 `COMMAND_CATALOG` 过滤 `scope === 'editor'` 的条目生成 `prosemirror-keymap` 的 keymap 映射：把 `ShortcutBinding` 转成 key 字符串（`Mod-Alt-1`、`Tab`、`Shift-Tab`、`Enter`、`Shift-Enter`、`Mod-Enter`、`Mod-Shift-Enter`、`Alt-ArrowUp`、`Alt-ArrowDown`、`Mod-z`、`Mod-Shift-z`、`Mod-y`；`onlyOn: 'nonMac'` 的绑定在 mac 平台（`navigator.platform`/`userAgent` 判定，非浏览器环境按 win32）跳过）；每个 key 映射到 `executeEditorCommand(commandId)`。同时添加非目录键位：`Escape` → `view.dom.blur()` 并返回 true（焦点移出编辑器）；`Backspace` → 自定义 `deleteBackward`（见下）；`Mod-y` 已在 redo 绑定。**`keymap.ts` 不得手写命令快捷键表**，一律由目录推导；目录之外仅允许 `Escape`、`Backspace` 这两个非命令按键处理（在代码注释说明）。
   - `deleteBackward`：选区非空或光标不在块首 → 返回 false 交还 PM 默认行为；光标在块首：若当前块为空：不是首块 → 删除该块，光标置于前一块末尾（若前一块为空则仍是其末尾）；是首块且为唯一块 → 允许删除该块得到空文档（`doc` content 允许空）——并在空文档时通过占位提示恢复输入；若当前块非空：首块 → 返回 false（无操作或由 PM 处理，裁定首块块首退格无变化并 return true 防止奇怪合并）；非首块 → 把当前块文本合并到前一块末尾（保留前一块 kind/id/attrs，删除当前块），光标置于合并点；一步撤销。测试覆盖：空块合并到前块、删除空块、前块非空、首块、`onChange` 后模型正确。
   - `labels.ts`：基于 `@shared/shortcut` 的 `displayShortcuts` + 平台探测（导出 `detectPlatform(): Platform`，非浏览器/无法判定时返回 `'win32'`），提供 `getCommandShortcutLabel(commandId)` 等。
5. 间隙挂件与右键菜单（`editor/gap-decoration.ts`、`editor/plugins.ts`、`components/InsertGapMenu.tsx`）：
   - 用 `Plugin` 的 `props.decorations(state)` 生成 `Decoration.widget`：每个间隙一个（首块前 `pos 0`、相邻块之间 `pos = 前块结束位置`、末块后 `pos = doc.content.size`；空文档在 `pos 0` 放一个）。widget DOM：`<div class="sp-gap" data-testid="insert-gap" data-gap-index="i" contenteditable="false" aria-hidden="true">`；零高度、绝对/粘性定位的细插入条（hover 时显示；CSS 保证不参与正常排版高度，不遮挡文字点击，只有右键才触发菜单；`pointer-events` 设计需让右键能命中——例如透明 hotzone 高度 8px 居中覆盖块间距，正常左键不 `preventDefault` 时点击应落到最近块/无副作用，可设置 `pointer-events: auto` 且 mousedown 不拦截（不 preventDefault，允许浏览器处理焦点））。
   - `contextmenu` 事件（在 widget 上 `addEventListener` 或在 `handleDOMEvents.contextmenu` 中通过 `event.target.closest('.sp-gap')` 识别）：`preventDefault()` + `stopPropagation()`，读取 `data-gap-index`，记录菜单状态 `{ gapIndex, x, y }`（`x/y` 来自 `event.clientX/clientY`，夹在视口内由组件处理），编辑状态存入一个 ProseMirror 插件（`insertMenuPluginKey`）以便命令/React 共享；在正文文字上右键不触发间隙菜单（`contextmenu` 默认浏览器菜单保留/或交由壳层，不得 preventDefault、不得打开插入菜单）。
   - `InsertGapMenu`（React 组件，由 `EditorSurface` 根据 plugin state 渲染在编辑器容器内绝对定位）：列出六种类型（顺序固定同 `ELEMENT_KINDS`），用 `ELEMENT_KIND_LABELS` 显示，按钮带 `data-testid="insert-gap-item"` 与 `data-kind="<kind>"`；`data-testid="insert-gap-menu"`；鼠标点击或 Enter 选择 → 调用 `insertElementAt(gapIndex, kind)`，关闭菜单，焦点回到编辑器新块；`Esc` 关闭并归还焦点；↑/↓ 移动高亮、Home/End 可选；菜单打开时若窗口失焦（`window.blur`）**不得关闭**，保持目标位置与高亮，窗口重新聚焦后仍可继续操作；点击菜单外部（document `mousedown` 且 target 不在菜单内）关闭；菜单打开时记录目标 `gapIndex`，即使文档期间变化也不重新计算，插入时若 `gapIndex` 超出当前块数则钳制到合法范围（或取消并关闭）。键盘可完整操作（方向键 + Enter + Esc）。
   - 测试（组件级，jsdom）：空文档右键唯一 gap → 菜单出现 6 项且顺序正确 → 点击 `character` → doc 出现一个 character 空元素且获得焦点、菜单关闭；首块前 / 中间 / 末块后插入；文字内部右键不出现 `insert-gap-menu`；菜单打开后触发 `window.blur` 再 `focus`，菜单仍在且选择后插在原 `gapIndex`；Esc 关闭；撤销一步回到插入前（用 ref.executeCommand('edit.undo') 或 view dispatch 断言）。
6. `EditorSurface.tsx` 与插件：
   - `EditorView` 挂载在 `<div class="sp-editor-host" data-testid="editor-surface">`（contenteditable 由 PM 管理）；`EditorState.create({ doc: screenplayToDoc(screenplay, schema), plugins: [history(), insertMenuPlugin(...), gapDecorationPlugin, keymapPlugin, ...] })`；`editable: () => !readOnly`；`attributes: { class: 'sp-editor', spellcheck: 'false', 'aria-label': '剧本编辑区' }`。
   - props 变化：仅当 `documentKey` 变化时用新 `props.screenplay` 重建 EditorState（销毁/替换 view state；先清菜单状态）；`screenplay` prop 在 key 不变时忽略 `elements` 变化，但**同步文档级元数据**（`id` / `meta` / `schemaVersion`，Round 8 新增 effect，依赖 `props.screenplay.id` / `.meta` / `.schemaVersion`）：更新 `baseRef.current` 与 `latestRef.current` 的对应字段并保留当前文档元素与撤销历史，不重建 EditorView，使重命名后下一次 `docToScreenplay` / `getScreenplay()` 即带新 meta（`documentKey` 变化时仍按新 `screenplay` 整体重建）；`readOnly` 变化时 `view.setProps({ editable: () => !readOnly })` 并禁用命令（executeCommand 在 readOnly 下返回 false；insertElementAt 同）。onChange：每次 view update 若 `docChanged` → `onChange?.(docToScreenplay(view.state.doc, base))`——`base`（id/meta/schemaVersion）取自最近一次传入的 `screenplay` prop 或 `getScreenplay()` 的组合：id/meta 始终用 props.screenplay.id/meta（加载时的元数据；meta 变化由壳层重载文档），elements 来自 doc。onSelectionChange：`selectionUpdate` 或 doc 变化时计算 `EditorSelectionInfo`（elementId/kind；gapIndex 仅在……选区是文本选区，gapIndex 恒为 null 即可，或当光标在空块末尾时给出下方 gap？保持 `gapIndex: null`，除非有明确选中 gap；简单实现：始终 null）。
   - `useImperativeHandle` 实现 handle：`focus()` → view.focus()；`executeCommand(id)` → readOnly 返回 false；`edit.undo/redo` 用 `executeEditorCommand`；`insertElementAt` → readOnly 检查 + 调用内部函数并在成功后 view.focus()；`openInsertMenuAtCurrentGap()` → 计算当前块下方 gap 并打开菜单（位置取当前块 DOM 的 `getBoundingClientRect().bottom`，无布局信息时用 `{x:20,y:20}` 兜底）；`getScreenplay()` → docToScreenplay(view.state.doc, base)。`onChange` 之后内部 `latestScreenplay` 同步更新。
   - 空文档占位与输入：当 doc 为空时在编辑器底部显示占位提示（CSS `:empty` 或 React overlay：`data-testid="editor-empty-hint"`，文案如"点击这里或按 Enter 开始写作…"）。保证空文档可用：`handleKeyDown` 中若 `doc.childCount === 0`：Enter/任意可打印单字符键（无 mod/alt，长度 1）→ 先插入一个 `action` 空块并把选区放入，然后若可打印字符则用 `handleTextInput` 或手动插入? 简化：在 `handleKeyDown` 对 Enter 调 `smartNew`（空文档插入 action）；对可打印字符：先 dispatch 插入 action 空块，再通过 `view.someProp('handleTextInput')`? 更简单：在 `handleTextInput(view, from, to, text)` 中若 doc 为空 → dispatch 插入带该 text 的 action 块并返回 true（测试可用 `view.dispatch` 或模拟 beforeinput；如 jsdom 输入不可靠则组件测试直接 focus + Enter）。在 DOM 上点击空文档时 `handleClick`/`handleDOMEvents.mousedown`：若 doc 为空 → 插入 action 空块并聚焦（返回 false 不阻止默认）。`view.pasteText` 等无需支持空文档特例（可忽略）。
   - 编辑器样式（`editor.css`）：容器靠 `US_FEATURE_PRESET`（从 `@core/layout` 导入，禁止深层导入）生成 CSS 变量（内联 `style` 对象即可）：`--sp-font-family: preset.font.family`、`--sp-font-size: 12pt`、`--sp-line-height: preset.font.lineHeightIn + 'in'`；编辑区呈现纸张观感：`.sp-editor` 宽度 6in 居中（外容器宽度 8.5in、左右 padding 1.5in/1in，或等价），块 margin-top 按 `preset.spacingBeforeLines[kind] × lineHeight`；缩进：character margin-left `3.7-1.5=2.2in` 宽 2.3in；parenthetical margin-left 1.6in 宽 2.0in；dialogue margin-left 1.0in 宽 3.5in；transition 右对齐（`text-align: right`）；sceneHeading/action 宽 6in；`white-space: pre-wrap`；`outline: none`；块最小高度 1 行（空块可见可点，`min-height: 1em`）；`:focus` 块高亮浅色背景；间隙 `.sp-gap` 绝对定位/负 margin 方案须"零布局高度"。
   - 工具栏 `Toolbar.tsx`：读取 `COMMAND_CATALOG` 中 `scope==='editor' && toolbarVisible` 的条目渲染按钮（顺序按目录顺序；可将同一组用分隔线分开）：按钮文本用简短中文标题（meta.title），`title` 属性 = `${meta.title}（${displayShortcuts(meta.shortcuts, detectPlatform())}）`，`data-command-id`，`data-testid="editor-toolbar-<commandId>"`；当前选区 kind 对应的 convert 按钮 `aria-pressed="true"`（如 selection.kind 等于该命令目标 kind）；`disabled` 时全部禁用；点击调用 `props.onExecute(commandId)`。不直接依赖 store。
   - `index.tsx` 只做再导出：`export { ScriptEditor, EditorToolbar } from './components/...'` 及类型（保证从 `@renderer/features/script-editor` 导入的既有 API 不变）。
7. 代码边界：不导入 `@application` 之外禁止的东西？本特性只依赖 `@core/model`、`@core/layout`（公开入口）、`@shared/*`、`prosemirror-*`、`react`。不得读写文件/不走 IPC。
8. 测试环境注意：无头命令测试用 `EditorState.create({ doc, plugins: [history()] })` + 直接 `command(state, dispatch)`，放 `tests/unit/editor/*.test.ts`（node 环境即可）；组件测试文件首行写 `// @vitest-environment jsdom`，使用 `@testing-library/react` 的 `render`/`fireEvent`/`act`；ProseMirror 在 jsdom 中 `getBoundingClientRect` 为 0，确保菜单坐标与打开逻辑有兜底；如 jsdom 下 `EditorView` 创建需要 `document.createRange` 等已由 jsdom 提供，若遇缺失 API 可在测试 setup 里补 polyfill（放在你自己的测试文件内）。

**测试要求（`tests/unit/editor/**`、`tests/component/script-editor/**`）**
- 如上各条：转换保留 id/文本/选区 + 一步撤销（转换→undo 恢复原 kind 与原 id）；Tab/Shift+Tab 循环与边界回绕；Enter 六种当前类型的下一类型表逐一验证；文本中间回车拆分同类型、原块保留 id、新块新 id、id 唯一；块尾回车（含空块）；有选区时 Enter；Shift+Enter 软换行且元素数不变；Mod+Enter 在块下插入 action（含末块、空文档）；move up/down 首尾边界、id/文本/选区跟随、一步撤销；insertElementAt 在 `0 / mid / end` 与空文档（gap 0）插入六种类型、选区在新块、一步撤销后恢复原状；Backspace 合并/删除逻辑；undo/redo 组合（两步结构操作分别撤销、输入合并）。
- 组件：工具栏按钮数与顺序符合目录、title 含快捷键提示、aria-pressed 随选区变化、点击调用 onExecute、disabled；间隙右键菜单全流程（见上）；文字右键不触发；失焦保持；Esc/方向键/Enter 键盘操作；`onChange` 在输入后收到更新模型且 meta 保留；readOnly 不响应插入/命令；documentKey 变化时按新 screenplay 重建（用 rerender 断言）；空文档 Enter/点击可开始输入。

---

## Part 6 ｜ renderer 壳层（页面 / 服务 / 状态 / 项目与导出特性 / 预览 / UI 原语）

**Own**
- `src/renderer/**` 除 `src/renderer/features/script-editor/**` 与 `src/renderer/index.html` 之外的全部文件（新建）：
  - `src/renderer/app/{main.tsx, App.tsx, error-boundary.tsx, styles.css}` 等
  - `src/renderer/pages/{project-home/, script-editor/}`
  - `src/renderer/features/{project/, export/}`、`src/renderer/services/**`、`src/renderer/stores/**`、`src/renderer/ui/**`
- `tests/component/app/**`、`tests/unit/renderer/**`（可新建 `tests/fixtures/fake-bridge.ts` 用于组件测试的 `window.screenplay` 假实现——仅此文件）

**已可依赖的接口**
- 编辑器：`import { ScriptEditor, EditorToolbar, type ScriptEditorHandle, ... } from '@renderer/features/script-editor'`（Part 5 并行实现；当前是占位组件，契约见 `index.tsx` 注释）。**不要修改 `features/script-editor/**`。**
- 用例：`@application/use-cases/project/*`、`@application/use-cases/script/{load-script, save-script, autosave-script, recover-backup}`、`@application/use-cases/export/*`；端口类型 `@application/ports/*`；错误文案 `describeAppError` / `formatShortTraceId`；`createAppError`。
- 核心：`@core/model`、`@core/screenplay-format`（`parseScreenplay`/`serializeScreenplay`）、`@core/layout`（`paginate`、`US_FEATURE_PRESET`、类型）、`@shared/*`（bridge、ipc、command-catalog、shortcut、file-name、constants、errors、types）。
- `window.screenplay?: ScreenplayBridge` 由 preload 注入（类型已全局声明于 `@shared/bridge`，建议在 `src/renderer/app/` 或 `services/` 顶部 `import type {} from '@shared/bridge'` 确保声明生效）。

**服务层（`src/renderer/services/`）——组合根**
1. `getBridge()`：返回 `window.screenplay`；缺失时抛/返回错误（页面显示"请从桌面应用启动"）。
2. IPC 适配器：`unwrapIpcResponse<T>(resp: IpcResponse<T>): Result<T, AppError>`（把 `{ok:false,error}` 转 `err(error)`，保留 traceId；缺少 bridge 时返回 `IPC_UNAVAILABLE`）；`IpcProjectRepository implements ProjectRepository`（每个方法调用 bridge 对应命名方法并 unwrap；参数原样传）；`IpcLogger implements Logger`（批量队列：把 `LogEventInput` 补成 `LogRecord`（`ts: new Date().toISOString()`、`appVersion` 从 `AppInfo` 缓存或 `0.0.0`、`level` 等），入队；用 `queueMicrotask`/50ms `setTimeout` 批量 `bridge.log.append(records)`，单批 ≤ `LOG_BATCH_MAX`；IPC 不可用或 reject 时 `console.warn` 一次并丢弃；`flush()` 可选；`dispose` 不必须）；`IpcPdfExporter implements PdfExporter`；`IpcDiagnosticsExporter implements DiagnosticsExporter`；`SystemClock`、`RendererIdGenerator`（`prj_`/`sp_`/元素前缀 `s_ a_ c_ p_ d_ t_`/`tr_`，用 `crypto.randomUUID()` 去掉连字符或 `crypto.getRandomValues` 生成，带时间前缀可选；保证唯一）；`CanvasTextMeasurer implements MeasureText`：创建离屏 canvas 2D context，`ctx.font = '${sizePt}pt ${family}'`，`ctx.measureText(text).width / 96`（CSS px → inch，96dpi）；对每 (font, size, text) 简单 Map 缓存；`document`/canvas/measureText 不可用或抛异常时退回估算函数（CJK/全角字符按 `1em`、其他按 `0.6em`，em = sizePt/72 in）。`measureText` 要快、纯结果。
3. `createServices()`（单例/React context）：构建 `{ bridge, logger, projects: IpcProjectRepository, pdfExporter, diagnosticsExporter, clock, ids, measurer, chooseDirectory(title) }`，以及绑定了依赖的用例函数集合 `useCases`（`createProject(input)` 自动补 traceId 等；每个调用生成新 traceId）；同时 `ErrorReporter`：`createRendererErrorReporter({ logger, isEnabled: () => settings.remoteErrorReportingEnabled })`（默认关闭时 no-op；开启时只记录本地日志 `"remote_report_skipped"`? 不真正联网——实现为本地记录占位并在设置页说明"已开启：将上报脱敏后的崩溃指纹（当前版本仅本地记录）"？——**裁定**：远程上报一期为可选增强但无真实后端；`ErrorReporter` 实现：开启时把错误以白名单字段写入本地日志 `event: 'error_report.queued'`（fingerprint=code、traceId、release=appVersion），不上报任何正文；设置页文案明确"当前版本仅记录到本地诊断日志，不发送到网络"。在 `docs/ops/observability.md`（Part 7）会说明）；全局 `window.onerror` / `unhandledrejection` / React ErrorBoundary 捕获的意外异常 → logger error（事件 `ui.error_boundary`、`renderer.uncaught_error`、`renderer.unhandled_rejection`，errorCode `SYSTEM_UNEXPECTED`，err 只含 name/message，禁止把含正文的异常消息写入？错误消息可能含用户文本——隐私红线：日志不记录正文；`err.message` 可能来自代码，风险低；为稳妥只记录 `err.name` 与错误码，不写 message）。
4. 组件测试时可通过 props/Context 注入假 services（不要在模块顶层直接访问 window 导致无法测试；`App` 接受可选 `services` prop 或 context）。

**应用状态与流程（`stores/`、`pages/`、`features/project/`）**
- 状态管理不引第三方库：用 React Context + `useReducer`/`useState`/`useRef`（或自写极简 external store + `useSyncExternalStore`）。
- 启动：读取 `bridge.app.info()`（失败 → 全屏错误页，显示 `describeAppError`，含"重试"）；缓存 appVersion/settings；若 `initialProjectDir` 非空（E2E/自动化）→ 自动调用打开项目流程。
- **欢迎页**（`pages/project-home`，`data-testid="welcome-page"`）：应用名、简介；按钮"新建项目"（`create-project-button`）、"打开项目"（`open-project-button`）。新建项目 → 模态 `CreateProjectDialog`（`create-project-dialog`）：项目名称输入（`project-name-input`）、父目录输入（`project-parent-input`，可直接编辑）+"选择文件夹…"（`choose-parent-button`，调 `services.chooseDirectory`）、取消/创建（`create-project-confirm`）；提交 → `createProject` 用例（traceId 新生成）；成功后进入工作区；失败在对话框内显示 `ErrorBanner`（用 `describeAppError`：标题 + hint + 短编号 + 可重试时"重试"按钮）。打开项目 → `services.chooseDirectory('选择项目文件夹')` → 非空则 `openProject` 用例 → 成功进工作区；失败 toast/横幅。
- **工作区**（`pages/script-editor`，`data-testid="project-workspace"`）：
  - 顶栏：项目名、当前剧本标题；按钮：新建剧本（`new-script-button`）、保存（`save-now-button`：调 autosave.flushNow()）、重命名（`rename-script-button`）、删除（`delete-script-button`）、历史备份（`backups-button`）、分页预览开关（`toggle-preview-button`）、导出 PDF（`export-pdf-button`，无剧本/解析失败时禁用）、诊断信息（`diagnostics-button`）、快捷键（`shortcuts-button`）、返回/关闭项目（可选）。
  - 左侧栏（`script-list`）：剧本列表项（`script-list-item`，`data-script-file=<fileName>`，`data-active="true|false"`），显示 title 与 fileName（小字）；空列表提示。点击切换：若当前有未保存（autosave `hasPendingChanges()`）先 `await flushNow()`；若保存后状态为 error/conflict → 不切换，弹出 toast/错误提示并打开冲突对话框（若是 conflict）；否则加载目标剧本。
  - 新建剧本对话框（`new-script-dialog`）：标题输入（`new-script-title-input`）、取消/创建（`new-script-confirm`）；创建文件名：`slugifyScriptBaseName(title) + '.screenplay'`，若与现有列表重名则自动追加 `-2`/`-3`…；调用 `createScript` 用例 → 成功后刷新列表并打开新剧本（`loadScript` 或直接用返回的 screenplay/text 但需要 stamp → 统一用 loadScript）。
  - 重命名对话框（`rename-script-dialog`）：输入新标题（`rename-script-input`，默认当前去掉扩展名的文件名），确认（`rename-script-confirm`）：先 flush 当前剧本（若为当前剧本且 dirty）；用当前 stamp 调 `renameScript` 用例（`newFileName = slugifyScriptBaseName(新标题) + '.screenplay'`，若与自身原名相同没问题，与其他现有剧本重名 → 自动追加 `-2`…；`newTitle = 新标题`）；成功后更新列表与活动文件（更新 stamp、text、documentKey 递增？内容仅 meta 变化不需要重建编辑器；更新 active.fileName/title）；**Round 8 更新（重命名后完整同步运行时 meta）**：成功分支用用例返回的 `result.value.screenplay`（含新 `meta.title`，保留 author 等）更新 `active.initialScreenplay`、`latestScreenplayRef.current`、`setScreenplay(...)`；`renamed.fileName = result.value.summary.fileName`、`title = result.value.screenplay.meta.title || stripScriptExtension(newFileName)`、`stamp = result.value.stamp`；`activeRef.current = renamed` 并 `dispatch({ type:'SET_ACTIVE', active: renamed })`；`documentKey` 不变（编辑器经 meta 同步 effect 取新标题，不重挂载）。此后继续编辑自动保存按新标题、新文件名写盘，侧边栏/顶栏/状态栏不回退旧标题；失败显示错误。
  - 删除确认（`confirm-dialog`）：确认后调用 `deleteScript` 用例；若删除活动剧本 → `autosave.dispose()`、清空活动文档与编辑器（切到空态）；刷新列表（`listScripts` 用例）。文案说明将移入 `.trash` 可恢复。
  - **打开剧本**（`openScript(fileName)`，用 `loadScript` 用例）：
    - 先 dispose 旧 autosave、清空编辑器（loading 态）；
    - `status === 'loaded'`：设置活动文档 `{ fileName, scriptId: screenplay.id, title: screenplay.meta.title || 去扩展名, stamp, documentKey: `${fileName}#${++nonce}`, initialScreenplay: screenplay, readOnly: false }`；创建 `createAutosaveController({ delayMs: project.autosaveMs, save: async (screenplay) => { const r = await saveScript({... 用例, dir, fileName, scriptId, screenplay, expectedStamp: stampRef.current, allowOverwrite: false, traceId: newTraceId, projectId }, deps); if (r.ok) { stampRef.current = r.value.stamp; refreshSummary(...) } return r; }, onStatusChange })`；`idAssigned === true` 只在内存中补齐 id，**不再标脏、不触发自动保存**，状态保持 `saved`（Round 7 更新；下次真实编辑保存时随保存写回）。
    - `status === 'parse-error'`：活动文档进入修复视图状态：`{ fileName, stamp, rawText, diagnostics, unsupportedVersion }`，不创建 autosave，不渲染编辑器；`data-testid="repair-view"`：提示（unsupportedVersion ? "该文件版本高于当前应用，只读打开" : "文件格式解析失败，已进入只读修复视图（不会自动保存覆盖）"）、只读 `<pre>` 原文、诊断列表（每条：`第 line 行 第 column 列 · code · message`）、按钮"复制全文"（`navigator.clipboard.writeText`，失败兜底用 textarea `execCommand('copy')` 或提示手动复制）、"重新加载"（重新 `openScript(fileName)`）、"回到空态"可选。
  - 编辑器区域：`<EditorToolbar onExecute={(id) => editorRef.current?.executeCommand(id)} disabled={!active || active.readOnly} selection={selection} />` + 包一层 Editor 级 ErrorBoundary 的 `<ScriptEditor ref={editorRef} screenplay={initialScreenplay} documentKey={documentKey} readOnly={false} onChange={handleEditorChange} onSelectionChange={setSelection} />`。`handleEditorChange(screenplay)`: `latestScreenplayRef.current = screenplay`；`autosave.markDirty(screenplay)`；更新本地统计（元素数、场次数 `deriveScenes(screenplay.elements)`，可选）。空态（无活动剧本）：显示提示与"新建剧本"按钮。
  - **状态栏**（`data-testid="save-status"`，`data-status={saveStatus}`）：始终显示保存状态：`saved`→"已保存"；`dirty`→"待保存"；`saving`→"保存中…"；`error`→"保存失败 · <错误码> · 编号 <短traceId>" + "重试"按钮（`retry-save-button` 调 `autosave.retry()`）+ "诊断"？；`conflict`→"外部已修改" + "处理冲突"按钮（打开 ConflictDialog，可自动在进入 conflict 时弹出）；另显示当前元素类型、场次数、元素数、当前文件名。
  - **冲突处理对话框**（`conflict-dialog`）：说明文件被外部修改；三选项按钮：①"重新加载磁盘版本"（`reload-script-button`）：重新 `loadScript` 当前文件并重置编辑器（documentKey 递增）与新 autosave（丢弃当前编辑器内容）；②"用当前版本覆盖"（`overwrite-script-button`）：用最新 `latestScreenplayRef.current` 调 `saveScript` 用例 `allowOverwrite: true`（expectedStamp 用当前已知 stamp 即可），成功 → 更新 stamp、`autosave.reset()`，状态已保存；失败 → 显示错误并保持；③"另存副本"（`save-copy-button`）：弹输入新文件名（默认原文件名加 `-副本` 或递增），调用 `createScript` 用例（`text = serializeScreenplay(latestScreenplay)`，新 fileName），成功后切换到新副本（刷新列表并 `openScript(newFileName)`），原文件保持磁盘版本；取消关闭对话框。
  - **自动保存细节**：`save` 回调里若 `autosave` 已 dispose 则直接返回 `err(createAppError({code:'SYSTEM_UNEXPECTED'...}))`（或用 generation 标志忽略结果）；每次保存成功后更新 stampRef 并更新 sidebar 中该文件的 `modifiedAtMs`/`sizeBytes`（或重新 `listScripts` 刷新摘要；避免阻塞：可在保存成功后调用轻量 `listScripts` 更新列表）。保存期间用户继续输入不会阻塞（`onChange` 只 `markDirty`）。`Mod+S`（菜单命令 `script.save`）→ `autosave.flushNow()`。
  - **关闭保护**：`useEffect` 注册 `window.addEventListener('beforeunload', handler)`：若当前有活动文档且（`autosave.hasPendingChanges()` 或状态为 `error`/`conflict`）→ `event.preventDefault(); event.returnValue = '';`（Electron 会触发主进程 `will-prevent-unload` 弹原生确认）。清理时移除监听。
  - **版本管理对话框**（`versions-dialog`，取代旧 `backups-dialog`；Round 7 更新）：打开时 `services.projects.listBackups({ dir, scriptId, traceId })`（失败显示错误）；列表含唯一自动快照与手动版本；选中后预览但**不改动当前文档、不触发自动保存**；「切换到此版本」内联确认后 `recoverBackup` → 若恢复文本与当前文档文本相同则不标脏不写盘（toast「已切换到该版本」），不同则 `reset()` + `markDirty` 自动保存（toast「已切换到该版本，将自动保存」）；「删除此版本」对自动与手动版本均可用，删除后刷新列表并选中相邻/空态，且不触发自动保存。
  - **分页预览**（`features/export/paginated-preview/PaginatedPreview.tsx`，`data-testid="preview-pane"`）：`useMemo(() => paginate(latestScreenplay, US_FEATURE_PRESET, measurer), [screenplayVersion, previewVisible])`（editor onChange 时若预览开启需更新；可用 state 保存最新 screenplay 触发重算；对 100 页需要可接受性能）。渲染：每页 `<div class="sp-page-preview" data-testid="preview-page">` 宽 8.5in 高 11in、白底阴影、`position: relative`；每行绝对定位：`left: xIn in`, `top: yIn in`, `fontFamily`, `fontSize`, `whiteSpace: pre`, `textAlign: alignment`? 由于 `xIn` 已含右对齐修正，直接 `left:xIn; width:widthIn` 左对齐即可（或 right 对齐：left = preset.indents[kind].leftIn; width = 栏宽; textAlign right）；页码：若 `pageNumberText` 非空渲染在右上（`right: preset.pageNumber.rightIn in; top: preset.pageNumber.topIn in`，字号 `pageNumber.fontSizePt`）；页与页之间有间距。预览面板可滚动，宽度不足时允许横向滚动。可选缩放控件（0.75/1.0）不做强制。
  - **打印 HTML**（`features/export/print-view.ts`，纯函数，可单测）：`renderPrintHtml(layout: LayoutDocument, preset: LayoutPreset): string`：输出完整 HTML（`<!doctype html><html><head><meta charset="utf-8"><style>@page { size: ${pageWidthIn}in ${pageHeightIn}in; margin: 0; } html,body{margin:0;padding:0;} .sp-page{position:relative;width:${w}in;height:${h}in;overflow:hidden;page-break-after:always;break-after:page;background:#fff;color:#000;font-family:${font.family};font-size:${font.sizePt}pt;}</style></head><body>…</body></html>`）。每页 `<section class="sp-page">`：每行 `<div class="sp-line sp-kind-${kind}" style="position:absolute;left:${x}in;top:${y}in;font-size:${sizePt}pt;white-space:pre;width:${width}in;">${escapeHtml(text)}</div>`（空文本仍输出但不可见；`escapeHtml` 必须转义 `& < > " '`）；页码 `<div class="sp-page-number" style="position:absolute;top:${topIn}in;right:${rightIn}in;...">${text}</div>`。最后一页去掉 `page-break-after` 可用 `.sp-page:last-child { page-break-after: auto; }`。**禁止 `<script>`、外链、远程资源**。HTML 中不得包含用户标题/元数据（避免泄漏）——只有正文与页码。字体用 preset.font.family（系统字体由 printToPDF 嵌入）。
  - **导出 PDF 流程**：`handleExportPdf`：需要活动文档 `latestScreenplayRef.current`（非空、非修复态）；`const layout = paginate(screenplay, US_FEATURE_PRESET, services.measurer)`；`const html = renderPrintHtml(layout, US_FEATURE_PRESET)`；`suggestedFileName = 去扩展名(fileName) + '.pdf'`；调 `exportPdf` 用例（traceId 新）；成功且 `filePath` 非空 → toast `已导出 PDF：${filePath}`；`filePath === null` → toast "已取消导出"；失败 → 错误横幅/toast（describeAppError 标题+hint+短编号）。导出期间按钮 loading 防重复点击。
  - **诊断信息对话框**（`diagnostics-dialog`）：打开时 `bridge.app.info()` 拉取：显示 appVersion、platform/osVersion、logsDir、userDataDir；最近错误列表（`recentErrors`，最多 20，显示时间/事件/错误码；空则"暂无错误记录"）；设置开关：`远程错误上报（默认关闭）`（`remote-reporting-toggle`）：说明文案——开启后只上报未捕获异常/崩溃/重试后仍失败的保存与导出的白名单字段（指纹、release、OS、traceId、脱敏上下文），绝不含正文/标题/路径；本版本仅写入本地诊断日志、不发送到网络；`调试日志`（`debug-logging-toggle`）；变更即调用 `bridge.app.updateSettings(patch)` 并更新本地 settings 状态（远程上报开关状态供 reporter 读取）；按钮"导出诊断包"（`export-diagnostics-button`）→ `exportDiagnostics` 用例 → toast 路径/已取消/错误。关闭按钮。
  - **快捷键对话框**（`shortcuts-dialog`）：读取 `COMMAND_CATALOG`，按 category 分组或平铺：标题 + `displayShortcuts(meta.shortcuts, platform)`（无快捷键的"转换"命令等仍列出快捷键列，无快捷键显示"—"；help.shortcuts 本身可省略或显示—）；Esc/关闭按钮关闭。
  - **Toast**：简单队列（最多 3 条，自动 4s 消失，`role="status"`），错误 toast 用 `role="alert"` 且不自动消失或 8s。
  - **错误边界**：`AppErrorBoundary`（应用级）与 Editor 级包装：`getDerivedStateFromError` + `componentDidCatch`（调 `services.logger.log({ level:'error', event:'ui.error_boundary', traceId: newTraceId(), errorCode:'SYSTEM_UNEXPECTED', err:{ name: error.name, message: 'renderer_error_boundary' } })` 不写 message 原文）；fallback UI：标题"界面出现异常"、错误短编号/说明、按钮：`复制当前全文`（取 `latestScreenplayRef.current` → `serializeScreenplay` → clipboard）、`重新加载`（丢弃当前并 `openScript(active.fileName)`）、`打开备份`（打开 backups 对话框——editor 级需要壳层回调，可由 fallback 提供 onReset 等；至少实现复制+重新加载）。
  - **菜单命令分发**：`useEffect` 订阅 `services.bridge.events.onMenuCommand(cmd => ...)`（并用 `isCommandId` 过滤）：editor 作用域命令 → `editorRef.current?.executeCommand(cmd)`（无活动编辑器/修复态忽略；`edit.*` 也在 editor 作用域）；app 作用域：`script.save` → `autosave.flushNow()`；`script.new` → 打开新建剧本对话框（仅工作区）；`project.open` → 选择目录并打开新项目（若有未保存内容先 flush，失败则提示）；`file.exportPdf` → 导出流程；`help.shortcuts` → 打开快捷键对话框。若 `window.screenplay` 不存在（浏览器开发模式）则注册 `window` `keydown` 兜底用 `matchesShortcut` 匹配 `scope==='app'` 的快捷键（Electron 中菜单加速器负责，避免重复触发：仅当 `!bridge` 时启用兜底）。打开新项目/返回欢迎页前若有未保存：先 flush，失败则阻止并提示。
  - 视觉与布局（`app/styles.css`）：现代桌面工具观感：浅色主题（或深色侧栏+浅色纸张编辑区）；CSS 变量定义颜色、圆角、阴影；三栏布局（顶栏 52px、左侧 240px、主区自适应、底部状态栏 30px）；响应最小宽度 1080；中文界面文案简洁专业；按钮 focus-visible 清晰；对话框带半透明遮罩、Esc 关闭、`role="dialog" aria-modal="true"`。不要引入外部字体/图片资源（离线可用）。

**测试要求（`tests/component/app/**` jsdom、`tests/unit/renderer/**` node）**
- `tests/unit/renderer/print-view.test.ts`：`renderPrintHtml` 输出含 `@page` 与页面尺寸、每页 section 数量、行定位/字体样式、HTML 转义（`<script>` 文本被转义不产生标签）、页码只在 `pageNumberText` 非空时出现、不含任何外部资源/脚本。
- `tests/unit/renderer/canvas-text-measurer.test.ts`（node 环境无 document → 测估算回退：CJK 宽 > ASCII；单位英寸；空串 0；缓存命中不重复调用假 ctx——可把 canvas 工厂做成可注入）。
- `tests/component/app/status-bar.test.tsx`：对五种状态渲染对应文案/`data-status`、error 状态显示错误码+短编号+重试按钮并可点击、conflict 显示处理按钮。
- `tests/component/app/welcome.test.tsx`：渲染欢迎页；用假 `window.screenplay`（或注入假 services）点击打开项目触发 `dialog.chooseDirectory` + `project.open` 调用；新建项目对话框校验空名称禁用/报错、填写后调用 `project.create` 成功进入工作区（用假 bridge 返回 OpenedProject）；`IPC_UNAVAILABLE` 时显示友好提示。
- `tests/component/app/repair-view.test.tsx`：解析失败文档渲染诊断列表（行/列/错误码）、原文只读、复制按钮调用剪贴板、重新加载按钮触发回调。
- `tests/component/app/conflict-dialog.test.tsx`：三个选项按钮文案与回调；覆盖按钮触发 `script.save` 调用带 `allowOverwrite: true`（用假 services/假 bridge 验证）；另存副本用新文件名调用 `script.create`。
- `tests/component/app/preview.test.tsx`：`PaginatedPreview` 对给定 `LayoutDocument` 渲染 page 数与 line 元素位置样式；页码元素文本。
- `tests/component/app/shortcuts-dialog.test.tsx`：渲染目录中每个有快捷键的命令标题与快捷键文案（从目录推导断言，不手抄）。
- `tests/component/app/backups-dialog.test.tsx`（可选但建议）：列表渲染空态与有数据态、恢复按钮调用 `script.read-backup`。
- 说明：组件测试中不要真实挂载 Part 5 的 ScriptEditor（它是占位或真实 PM）；对工作区相关测试可 mock `@renderer/features/script-editor`（`vi.mock` 返回轻量假组件与 `EditorToolbar`），保证测试独立于 Part 5 进度。不要修改 `features/script-editor/**`。

---

## Part 7 ｜ 文档体系 + 黄金样例校验 + Playwright E2E + README/CHANGELOG（在 Part 1–6 集成后执行）

**Own**
- `README.md`、`CHANGELOG.md`
- `docs/product/scope-and-acceptance.md`、`docs/architecture/overview.md`、`docs/architecture/decisions/ADR-*.md`、`docs/spec/screenplay-format.md`、`docs/spec/us-feature-layout.md`、`docs/spec/editor-and-shortcuts.md`、`docs/ops/observability.md`、`docs/development/contributing.md`
- `tests/e2e/**`、`tests/unit/docs/**`
- 可更新 `docs/development/implementation-parts.md`（把施工状态标为已完成，或保留为历史记录；不得改写 `AGENT.md` 与 `docs/剧本管理工具架构设计.md` 的规范内容）。
- 如需修复 E2E 暴露的产品缺陷：先定位原因；只允许最小修复，且在交付报告中逐条列出改了哪些范围外文件及原因。

**要求**
1. 先读 `AGENT.md`、设计文档与真实代码/测试，文档必须与实现一致（命令/快捷键引用 `src/shared/command-catalog.ts`，格式规则与 `parser.ts/serializer.ts` 一致，版式数值与 `US_FEATURE_PRESET` 一致，错误码引用 `ERROR_CODES`，日志事件从代码中 grep 汇总）。文档中文、代码标识英文、使用 AGENT.md §0 规范关键词（必须/禁止/应当/可以/建议），规则可验证，不写"适当处理/尽量保证"。
2. 文档清单与要点：
   - `README.md`：项目是什么、功能特性、5 分钟启动（Node ≥ 22、`npm install`、`npm run dev`、`npm run build`、`npm start`、`npm test`、`npm run test:e2e`、`npm run verify`）、常用脚本表、目录结构概览、当前状态（MVP 0.1.0，已完成/未做项）、文档索引。不写绝对路径。
   - `docs/product/scope-and-acceptance.md`：一期范围、非目标、可勾选验收清单（与设计 §13 对齐并标注实现情况与验证方式）。
   - `docs/architecture/overview.md`：分层与依赖方向、模块地图、数据流（编辑 → 序列化 → 自动保存 → IPC → 原子写）、端口与适配器表（注明 7 个端口：设计中的 6 类 + `DiagnosticsExporter` 扩展及理由）、IPC 通道清单（与 `IPC_CHANNELS` 一致）、预加载桥、主进程特权边界、测试分层。
   - `docs/architecture/decisions/ADR-0001-desktop-shell-and-editor.md`（Electron + React + ProseMirror，备选 Tauri/纯 Web/contenteditable 的取舍，后果）；`ADR-0002-explicit-tag-format.md`（显式标签 .screenplay 而非 Fountain 直编；扁平模型、派生场次；后果）；`ADR-0003-main-process-persistence-and-observability.md`（单写者主进程原子写 + 备份 + JSONL 日志 + 默认关闭远程上报；诊断端口扩展）。每个一页以内：背景/决定/备选/后果。可加 ADR-0004 关于严格分页只在预览与 PDF。
   - `docs/spec/screenplay-format.md`：完整语法（头部指令、六标签、属性、引号与转义、行首转义、内容块规则、空元素、缺失 id 自动补齐与 `auto_` 规则、`FORMAT_IDS_ASSIGNED` 警告）、标准写回（顺序、空行、LF、末尾换行）、黄金样例（必须与 `examples/night-shift.screenplay` 完全一致——用代码块贴出）、错误码表（每个 FORMAT_* 的触发条件）、迁移策略。**该文档中的示例块会被一条测试解析并校验与黄金样例相等**（在文档里用唯一标记如 `<!-- golden:night-shift -->` 包裹代码块或不加标记直接取名为 `text` 的代码块）。
   - `docs/spec/us-feature-layout.md`：预设数值表（与 `US_FEATURE_PRESET` 一致）、坐标系与单位、行槽模型、换行规则、分页与 keep 规则、页码、跨页拆分边界、PDF 导出流程（打印 HTML → printToPDF，字体嵌入由系统字体保证；`preferCSSPageSize`）、一期边界（编辑区连续流，严格分页只在预览/PDF）、后续 `(MORE)/(CONT'D)` 增强。
   - `docs/spec/editor-and-shortcuts.md`：元素操作语义（转换保留 id/文本/选区；删除/退格规则；移动；Enter 下一类型表；软换行）、快捷键表（从 `COMMAND_CATALOG` 推导生成并保证一致：文档表格中的命令 ID 与键位须与目录匹配，写一条 `tests/unit/docs/*.test.ts` 校验文档中出现的每个命令 ID 都在目录中、目录中每个有快捷键的命令在文档中出现）、右键间隙插入行为（含空文档、失焦保持、Esc/方向键/Enter、撤销一步）、命令注册表单一来源、空文档输入规则。
   - `docs/ops/observability.md`：日志格式与字段、级别、事件名清单（从代码 grep：如 `project.created/opened/create_failed/open_failed`、`script.created/created_failed(s)`、`script.deleted`、`script.renamed`、`script.saved/save_conflict/save_failed`、`script.opened/open_failed`、`script.backup_recovered/backup_failed`、`script.rename_failed`、`format.parse_failed`、`format.ids_assigned`、`export.pdf_completed/pdf_cancelled/pdf_failed/pdf_host_failed`、`export.diagnostics_*`、`ipc.invalid_payload`、`ipc.handler_failed`、`ui.error_boundary`、`renderer.crashed`、`renderer.uncaught_error`、`main.uncaught_exception`、`main.unhandled_rejection`、`error_report.queued` 等——以实际代码为准）、错误码表与用户文案映射说明、`traceId` 关联、隐私红线、本地日志轮转（按天/5MB/7 天）、诊断包内容与脱敏、远程上报默认关闭与白名单、诊断信息页说明。
   - `docs/development/contributing.md`：目录职责红线、分层与依赖规则（ESLint 强制）、代码风格、TS 选项、错误处理、命名、新增第七种元素的变更清单、测试要求与命令、评审/DoD 清单、分片施工记录链接。
   - `CHANGELOG.md`：`## [0.1.0] - 2026-12-26` Added/Changed/Fixed/Security 面向用户。
3. `tests/unit/docs/**`（node 环境）：
   - 从 `docs/spec/screenplay-format.md` 提取黄金样例代码块与 `examples/night-shift.screenplay` 逐字符比较；解析成功并序列化相等。
   - 从 `docs/spec/editor-and-shortcuts.md` 提取所有反引号中的命令 ID（或约定用特定标记），断言全部存在于 `COMMAND_CATALOG`；断言目录中每个 `scope==='editor'` 及有快捷键的 app 命令的 ID 出现在文档中；提取快捷键表对比 `toElectronAccelerator`/`displayShortcuts` 文案（至少校验命令 ID 覆盖与每个命令的按键 token 与目录一致，可用结构化标记）。
   - 从 `docs/ops/observability.md` 提取形如 `xxx.yyy_zzz` 的事件名代码段，断言其中每个都至少在一个源文件中出现（`src/` 下 grep）；从代码中 grep 出的事件至少列在文档？（可反向做较宽松：文档中列出的事件必须存在；实际代码事件全部出现——尽量做到，如难则文档列举后由测试校验双向一致，确保维护一致）。
   - 文档与预设一致性：断言 `us-feature-layout.md` 中出现的关键数值文本（如 `8.5`、`11`、`1.5`、`3.7`、`2.5`、`3.1`、`20`、`7`、`1200`）存在（弱校验即可），以及 `ERROR_CODES` 中每个错误码在 `observability.md` 出现。
4. `tests/e2e/**`（Playwright `_electron`，先 `npm run build`）：
   - 公共 helper（如 `tests/e2e/helpers.ts`）：`createTempProject({ scripts?: Record<string,string> })` 写 `project.json`（schemaVersion 1、id `prj_e2e`、name、preset `us-feature`、autosaveMs 500、createdAt/updatedAt 固定 ISO）+ `scripts/*.screenplay`；`launchApp(env)` 用 `import { _electron as electron } from 'playwright'` 启动 `electron.launch({ args: ['.'], cwd: 仓库根, env: { ...process.env, ...env } })`（根据实际构建产物 `dist/main/main.cjs` 与 `package.json main` 字段；若 launch 参数需调整 `args: [path.join(root,'dist/main/main.cjs')]` 以实际成功为准）；取 `firstWindow()`；afterEach 关闭 app 并清理临时目录。
   - 用例 1「主链路」：种子项目含 1 个空/样例剧本 → 以 `SCREENPLAY_OPEN_PROJECT_DIR=<tempProject>` 启动 → 看到 `project-workspace` → 点击列表项打开剧本 → `editor-surface` 可见 → 在编辑器输入中文+英文文本（`page.keyboard.type`；如 PM 焦点问题先 `page.click('[data-testid="editor-surface"]')`）→ 用快捷键转换为动作/角色名（如 `Control+Alt+3`，注意平台是 win32；Electron 菜单加速器或 PM keymap 任一触发均可，需验证结果）→ 在角色名后 `Enter` 智能新建对白并输入台词 → 在正文中的间隙右键（定位 `.sp-gap[data-gap-index="…"]` 或 `[data-testid="insert-gap"]`，`click({ button:'right' })`）→ 菜单出现且 6 项顺序正确 → 点击 `data-kind="action"` → 新块出现并聚焦 → 输入文本 → 断言保存状态变为 `saved`（`[data-testid="save-status"][data-status="saved"]`）→ 等待防抖自动保存完成 → 读取磁盘文件断言包含新文本与六类标签/元素 id（`parseScreenplay` 或字符串包含）→ 关闭应用 → 重新启动同一项目 → 打开该剧本 → 编辑器文本/window 中元素数量与关闭前一致（用 `editorRef` 不可达，可比较 `editor-surface` 文本内容与磁盘文件）。
   - 用例 2「撤销与移动/转换」：`Control+Alt+1..6` 逐一转换当前块（读取 `.sp-block` 的 class `sp-kind-*` 变化）；`Alt+ArrowDown` 交换顺序；`Control+z` 撤销；间隙插入后一次 `Control+z` 撤销回到插入前。
   - 用例 3「解析失败只读修复视图」：种子一个非法 `.screenplay`（如缺 `%screenplay`）→ 打开 → `repair-view` 可见，显示诊断行号/错误码，编辑器不存在；磁盘文件内容未被修改（等待 1.5s 后比较）。
   - 用例 4「新建项目/新建剧本」：无 `SCREENPLAY_OPEN_PROJECT_DIR` 启动 → `welcome-page` → 点击新建项目 → 填名称与父目录（临时目录路径直接填入 `project-parent-input`）→ 确认 → 进入 `project-workspace` → 新建剧本对话框填标题 → 确认 → 编辑器出现并可输入 → 保存 → 验证 `scripts/<name>.screenplay` 文件存在且含 `%title`。
   - 用例 5「导出 PDF」：打开种子剧本 → 设置 `SCREENPLAY_E2E_SAVE_DIR=<tempOut>` 启动 → 点击 `export-pdf-button` → 等待该目录出现 `.pdf` 文件且以 `%PDF-` 开头、大小 > 1KB；UI 出现导出成功提示。
   - 用例 6（可选）「历史备份」：先编辑保存两次（产生备份）→ 打开备份对话框 → 恢复旧备份 → 等待自动保存后磁盘内容回到旧版本且再次产生备份。
   - E2E 尽量稳健：用 `expect.poll`/`waitFor` 等异步断言；避免依赖固定 sleep（保存防抖需 poll 磁盘文件）。Elecsion/Playwright 在 Windows 上可能需要 `args: ['.']` 与 cwd 正确；如第一次启动失败查看 stderr 调整。若当前机器无法启动 GUI Electron（环境限制），在报告中如实说明哪些 E2E 实际跑通、哪些待验证，不得谎报。
5. 运行验证：`npm run typecheck`、`npm run lint`、`npm run test`、`npm run build`、`npm run test:e2e`（或等价分步命令），全部结果写入交付报告；发现并修复的缺陷逐条列出。

**施工状态（2026-12-26）**：已完成。文档、`tests/unit/docs/**`（4 文件 14 测试）与 `tests/e2e/**`（1 helper + 6 用例）落地；`tsc`、`eslint`、`vitest`、`build`、`test:e2e` 全绿。历史记录保留于此，不再回写规范内容。

---

## 附：分片依赖关系与主控集成

- Part 1（模型/格式）与 Part 2（排版）相互独立，均只依赖 core 契约。
- Part 3 依赖 Part 1 的解析/序列化行为（运行测试时可能需要等 Part 1 落地；契约已在本文固定）。
- Part 4 依赖 Part 1（扫描/解析）与 `shared` 契约；可独立用纯文本夹具测试仓库逻辑。
- Part 5 依赖 `shared/command-catalog`、`core/model`、`core/layout`（仅样式 token）。
- Part 6 依赖 Part 5 的 `@renderer/features/script-editor` 公开接口与 Part 3 的用例签名（桩签名已固定）。
- Part 7 在 1–6 集成后执行。

---

## Round 2：UI 优化 + 项目数据管理系统（实施记录，2026-12-26）

> 详细施工单见 [`docs/development/round2-ui-and-project-data.md`](round2-ui-and-project-data.md)；设计规范见 [`docs/ui/ui-design-system.md`](../ui/ui-design-system.md)。

按 4 个文件所有权尽量不重叠的独立分片并行实施：

- **Part A 数据管理后端竖切**：`src/core/model/word-count.ts`、`ProjectCatalog` 端口/用例（`list/rename/trash/reveal`）、`create/open` best-effort 注册、`<userData>/projects.json` 主进程注册表、`fs-project-catalog.ts`、五条 IPC 通道（`project:list/register/rename/trash/reveal`）与 preload/bridge、`IpcProjectCatalog`、fixtures 与后端文档（ADR-0005、observability、scope、overview、CHANGELOG）。
- **Part B UI 基础设施**：`src/renderer/ui/{tokens.css,base.css,button,icon-button,kbd,icons,menu,dialog,toast,error-banner}` 与 `src/renderer/app/styles.css`（仅聚合 token/base）。
- **Part C 项目首页 / 数据管理 UI**：`src/renderer/pages/project-home/**`（我的项目卡片网格、剧本文件区、新建/打开/重命名/删除到 `.trash`/在文件夹中显示、空态/骨架/失败重试、相对时间 helper）、`App.tsx` 与 `app-store.tsx` 的待处理导航（`pendingScriptFileName` / `pendingDialog` / `CLEAR_PENDING_NAVIGATION`）。
- **Part D 编辑页 UI**：`src/renderer/pages/script-editor/**`（顶栏、可折叠侧栏、项目切换菜单、更多菜单、待处理导航、`EditorStatusBar`）、`features/script-editor/**`（稿纸、间隙插入菜单、空剧本引导、轻量工具栏）、`features/project/**` 弹窗样式适配、`ui/status-bar.tsx`，以及受影响的组件/E2E 测试入口调整。

**施工状态（2026-12-26）**：已完成并集成验收。`npm run verify` 通过（tsc 0 错误、eslint 0 问题、vitest 72 文件 / 467 用例全绿）；`npm run test:e2e` 7 用例全过且退出后残留 Electron 进程为 0；1440×900 与 1024×680 下项目首页（有/无项目）与编辑页（稿纸/空剧本）无横向溢出。集成期修复：`.sp-gap::before` 改为绝对定位热区（原负外边距折叠会压缩行距并导致块中心点击落到间隙）、`.workspace[data-sidebar]` 折叠选择器对齐、工具栏 `sp-toolbar` 样式补齐、`app/styles.css` 与 `workspace.css` 重复 `.repair-actions` 清理。打包（`npm run pack:win`）由主控另行执行。

---

## Round 3 实施记录（2026-12-26）｜编辑页体验优化

> 本轮 E2E 规格与文档同步由独立代理负责：只改 `tests/e2e/**` 与指定文档；编辑页实现（`src/renderer/features/script-editor/**`、`workspace-page.tsx`、组件/单元测试）由并行代理落地。命令目录 `COMMAND_CATALOG` 与快捷键表保持不变。

### A. 行间距与行间插入线

- `gapDecorationPlugin` 给每个 gap 挂件写 `data-next-kind="<下一个块的 kind>"`（gap i 在块 i 之前；末尾 gap 与空文档 gap 无该属性）；widget key 携带 nextKind，随类型刷新。
- `.sp-gap` 流内高度 `calc(var(--sp-line-height) * 1.25)`（≈20px）；`[data-next-kind='parenthetical'|'dialogue']` 压缩为 8px；删除 `::before` 热区；`::after` 朱砂横线与 `.sp-gap-handle` 垂直居中（`top:50%; translateY(-50%)`，hover 显示）。
- 未改 `.sp-block` 左右缩进/宽度与 `US_FEATURE_PRESET`；空态引导新增「右键元素 更改元素类型」，浅提示含「右键两段之间可插入元素 · 右键元素可更改类型」。

### B. 删除编辑页转换工具栏

- 编辑页不再渲染 `EditorToolbar`：无 `[data-testid="editor-toolbar"]`、无 `.sp-toolbar` / `.editor-toolbar`、无「转换为…」按钮；顶栏保存状态、导出 PDF、更多菜单、侧栏开关保留。
- `EditorToolbar` / `EditorToolbarProps` / `Toolbar.tsx` 导出与相关样式（`.sp-toolbar*`、`.editor-toolbar*`）、`toolbar.test.tsx` 删除；工作区组件测试 mock 同步清理。
- `COMMAND_CATALOG` 命令与快捷键不变；`toolbarVisible` 字段保留为元数据（注释说明编辑页不再渲染工具栏）。

### C. 右键元素转换

- 新增 `blockConvertMenuPlugin` / `blockConvertMenuPluginKey`、`BlockConvertMenuState`、`ElementConvertMenu.tsx`（`data-testid="convert-menu"`）；命令 `convertBlockAt` / `convertBlockById`（`commands/convert-kind.ts`）。
- 目标按右键命中块定位（`data-element-id` 优先），与当前选区/光标无关；转换保留 `id`/文本、清空 `number`、`closeHistory` 一步撤销；菜单与插入菜单互斥，只读不拦截。
- 菜单六项固定顺序 `ELEMENT_KINDS`，标签 `ELEMENT_KIND_LABELS`，`data-index="01".."06"`，当前项 `aria-checked="true"` 并带 `data-current="true"`。

### 测试覆盖点

- 无头编辑器：转换保留 id/文本、清空 number、一步撤销、循环切换。
- 组件：转换菜单六项/当前态、键盘 Esc/方向键/Enter、两菜单互斥、只读不拦截。
- E2E（`tests/e2e/editor-convert.spec.ts`）：无工具栏断言、间隙布局实测（块数 +1、上下沿贴合、常规 ≈20px / 紧凑 8px、handle 垂直居中）、右键块转换落盘与重开保持、Esc / 键盘方向键 + Enter / 两菜单互斥。

### 验证结果（集成后，2026-12-26）

- `npm run verify` 通过（exit 0）：tsc 0 错误、eslint 0 问题、vitest **72 文件 / 477 用例**全绿（Round 2 基线 72 / 467，净增 10 条：组件 `element-convert-menu.test.tsx`、扩展 `editor-surface.test.tsx` 与 `convert-kind` 单测；`toolbar.test.tsx` 随组件删除）。
- `npm run test:e2e` 通过：**9 用例**全过（既有 7 条 + 新增 `tests/e2e/editor-convert.spec.ts` 2 条），退出后残留 Electron 进程为 0。
- 集成期修正：① `ElementConvertMenu` 挂载时聚焦当前活动项（初始为当前类型项，焦点环与「当前」标识一致）；Esc 关闭经 `onClose('escape')` 把焦点交回编辑器，外部点击关闭不抢焦点（`onClose('outside')`）。② `editor-convert.spec.ts` 修正相邻块循环边界（`blocks.length - 1`）与菜单项选择器（`[data-testid="convert-menu-item"][data-kind="character"]`）。
- 真机 Electron 布局实测（1440×900，`--user-data-dir` 隔离种子剧本 sceneHeading → action → character → parenthetical → dialogue → transition）：
  - 间隙高度：常规 gap（含首块前、末尾、sceneHeading/action/character/transition 前）= **20px**；`data-next-kind='parenthetical'` 与 `'dialogue'` 前 = **8px**；所有 gap 满足 `gap.top === 上一块.bottom`、`gap.bottom === 下一块.top`（误差 0px）。
  - 横线/手柄居中：`.sp-gap::after` 计算 `top` 为 10px（20px gap）/ 4px（8px gap）+ `translateY(-50%)`；真实鼠标悬停 gap2/gap3 后 `.sp-gap-handle` 中心与 gap 中心完全一致（254/254、284/284），opacity 1。
  - 工具栏：`[data-testid="editor-toolbar"]`、`.sp-toolbar`、`.editor-toolbar` 计数均为 0，`.ws-editor-area button` 为 0；顶栏导出 PDF / 更多 / 侧栏开关仍在；`scrollWidth === innerWidth === 1440` 无横向溢出。
  - 转换菜单：右键第二块（选区停在第一块）弹出 `convert-menu`，标题「转换元素」，六项 01–06，当前项（动作）带「当前」徽标与高亮，Esc 后焦点回到 `.sp-editor`（`ProseMirror-focused`）。
- 未执行 `pack:win`（由主控另行打包）；未改 `tests/剧本/测试1`；未引入新依赖。

---

## Round 4 实施记录（2026-12-27）｜编辑页观感、场号自动排列与粗稿导入

> 本轮由并行 subagent 分片实施；文档整合者只改 Own 文档。预览 UI（Part 2c）由并行代理落地，组件/E2E 测试与最终计数以集成验收记录为准。

### A. Part 1 编辑页观感与场号（N3）

- **当前元素选择框**：`currentBlockPlugin` + `.sp-block.sp-block-current` 浅色高亮（`--ui-color-current-block-bg`）与块左缘外侧 8px 的 `::after` 2px 朱砂竖线（`position: relative; left: -8px; top: 0; bottom: 0; width: 2px; pointer-events: none`）；`.sp-editor:focus,:focus-visible{outline:none}`，删除 `.sp-block:focus`；高亮与竖线跟随光标、右键菜单、IME 输入、撤销/重做与只读状态，同时只标一个块，不引起布局跳动。
- **场景标题粗体**：编辑区、分页预览与打印/PDF 纯 CSS `font-weight: 700`；不改排版测量、分页规则与黄金样例数值。
- **场号自动排列**：`sceneNumberAutoFillPlugin` 空号按出现顺序补齐、保留手写值；`sceneNumberDecorationsPlugin` 给标题块写 `data-scene-number`，编辑区左侧悬挂显示 `1.`，不进入正文与复制；命令 `element.renumberScenes`（「重排场号」）按出现顺序覆盖为 1..N、整次重排一步可撤销；入口为编辑页「更多」菜单（`renumber-scenes-button`）与应用菜单「元素」子菜单；`COMMAND_CATALOG` 新增该命令（`editor` 作用域、`menuVisible: true`、`toolbarVisible: false`、无快捷键）。
- Part 1 相关规范文档已由其代理更新：`docs/spec/editor-and-shortcuts.md`、`docs/spec/screenplay-format.md`、`docs/spec/us-feature-layout.md`、`docs/ui/ui-design-system.md`，本轮不重复修改。
- 测试覆盖：无头编辑器/组件测试与 E2E `tests/e2e/editor-current-block-scene.spec.ts`（3 用例，本轮未执行）；具体计数以最终验收记录为准。

### B. Part 2a core 粗稿解析器

- `src/core/import/**`：`parseRoughDraft` 与 `draft-types.ts`（`DraftSourceFormat` / `DraftElement` / `DraftParseIssue` / `DraftParseStats` / `DraftParseResult` / `DraftParseOptions` / `DraftEnhancer`）、`heuristic-parser.ts`、`normalize.ts`、`build-result.ts`、`index.ts`；纯函数、离线、无 IO、无时间与随机数、无新依赖。
- `DraftEnhancer` 为可选增强器扩展点：默认离线链路不调用；后续接入可选 AI / 规则增强须由调用方显式注入，并在用户明确开启后才允许联网；实现方自行负责隐私告知、输出校验与错误处理。
- 测试：`tests/unit/core/import/` 共 **39 用例**（`parse-rough-draft.test.ts`、`markdown.test.ts`、`edge-cases.test.ts`）。

### C. Part 2b IPC / 端口 / 用例

- 共享类型 `DraftFilePayload`（`@shared/types`）：基础文件名、`format`、`text`、`sizeBytes`、`encoding`；不回传绝对路径。
- IPC 通道 `draft:pick`：请求 `{ traceId }`，响应 `DraftFilePayload | null`；用户取消返回 `null`（取消不是错误）；Zod 契约 `src/main/ipc/contract.ts`，主进程 handler `src/main/ipc/handlers.ts`；E2E 经环境变量 `SCREENPLAY_E2E_PICK_DRAFT` 注入文件路径，绕过原生文件对话框。
- 端口 `src/application/ports/draft-picker.ts`（`DraftPicker`）；渲染进程 `src/renderer/services/draft-picker.ts`（`IpcDraftPicker`）；主进程 `src/main/import/{draft-file.ts,main-draft-picker.ts}`（扩展名白名单、大小上限、编码探测、NUL/二进制拦截、DOCX 提取）。
- 用例：`src/application/use-cases/project/pick-draft.ts`（取消不记错误日志；端口失败记 `draft.pick_failed` warn，仅 `traceId` / `errorCode`）；`import-draft.ts`（标题 ≤200 字符、元素 ≤5000、单元素文本 ≤20000、总文本 ≤2,000,000；类型合法性校验；场景标题按出现顺序编号 1..N；不变量校验；重名自动 -2 / -3；并发 `FS_ALREADY_EXISTS` 重新列表并重算文件名重试一次；成功记 `script.imported`）。
- 新错误码 5 个 `IMPORT_*`（`src/shared/errors.ts`、`src/application/errors/user-messages.ts`）；新日志事件 4 个（`draft.pick_failed`、`script.import_rejected`、`script.import_failed`、`script.imported`，字段与级别见 `docs/ops/observability.md` §2.2 / §2.3）；`uniqueScriptFileName` 下沉 `src/shared/file-name.ts`（renderer `file-name-utils.ts` 保留 re-export）。
- 测试替身：`tests/fixtures/application-fakes.ts` `FakeDraftPicker`；用例测试 `tests/unit/application/project/pick-draft.test.ts`、`import-draft.test.ts`；文件名校验 `tests/unit/shared/file-name.test.ts`。

### D. Part 2c 导入预览 UI（产品层设计，以最终集成为准）

- 入口：编辑页侧栏「导入剧本…」次按钮（`import-draft-button`，位于 `new-script-button` 下方）与顶栏「更多」菜单项（`import-draft-menu-item`）。
- 对话框 `src/renderer/features/project/import-draft-dialog.tsx`：标题「导入粗稿」；来源文件名/格式/统计、剧本标题输入、目标文件名预览（`uniqueScriptFileName`）、可滚动元素列表（序号、六类类型下拉可改、文本、置信度高/中/低、低置信高亮、删除按钮）、issues 提示、取消/「导入并打开」。
- 流程：`pickDraft()` → 取消无动作 → `parseRoughDraft` → 无元素 toast 报错 → 打开预览 → 确认：先 flush 当前文档并做冲突/错误保护 → `importDraft` → 成功刷新列表 → `openScript(newFileName)` 自动打开 → toast「已导入剧本」；失败保留对话框可重试、不切走当前文档；取消不产生文件。
- 组件测试 `tests/component/app/import-draft-dialog.test.tsx`（15 用例）、`workspace-import-draft.test.tsx`（7 用例）；E2E `tests/e2e/import-draft.spec.ts`（3 用例，本轮未执行，由集成验收跑通）。

### 验证结果（本轮）

- `npx vitest run tests/unit/docs` 全绿（4 文件 14 测试；observability 补 4 个事件与 5 个 `IMPORT_*` 错误码）。
- 未运行 typecheck / lint / build / E2E，未执行 `pack:win`；未改源码、测试与 `package.json`，未新增 npm 依赖，未改 `tests/剧本/测试1`。最终全量验证与打包由主控在集成验收阶段执行。

### 集成验收记录（协调方，2026-12-27）

- `npm run verify` 通过（exit 0）：tsc 0 错误、eslint 0 问题、vitest **82 文件 / 597 用例**全绿（Round 3 基线 72 / 477；新增 10 个测试文件：`tests/unit/core/import/` 3 个、`tests/unit/main/draft-file.test.ts`、`tests/unit/application/project/{import-draft,pick-draft}.test.ts`、`tests/unit/editor/{current-block,scene-number}.test.ts`、`tests/component/app/{import-draft-dialog,workspace-import-draft}.test.tsx`）。
- `npm run test:e2e` 通过（exit 0）：**15 用例**全过（Round 3 基线 9 + `editor-current-block-scene.spec.ts` 3 + `import-draft.spec.ts` 3），退出后残留 Electron 进程为 0。
- 集成期修正：① `editor.css` 的 `.sp-editor:focus, :focus-visible` 补 `outline-width: 0`（`outline: none` 只把 style 置为 none，计算宽度仍为 2.4px），实测 `outlineStyle=none`、`outlineWidth=0px`；② `tests/e2e/import-draft.spec.ts` 目标文件名断言由 `toHaveText` 改为 `toContainText`（DOM 文本含「将保存为：」前缀）。
- 真机行为与视觉复核（Playwright Electron，视口 1346×798）：编辑区根无整列 outline；`.sp-block-current` 唯一且与光标块一致（`box-shadow: rgb(168, 68, 46) 2px 0 0 0 inset`）；三个场景标题 `font-weight: 700`，`data-scene-number` 依次为 `1` / `12A` / `2`（空号回落顺序号、手写值保留），伪元素 `"1."` 宽 19.21px、`margin-right` 9.6px，悬在标题左侧（落点 x≈500.4，位于 `.ws-editor-area` 左界 272 之内、不被裁剪），`scrollWidth === innerWidth === 1346`；打开后未编辑时磁盘文件字节不变（不静默写回场号）；分页预览 3 行场景标题权重均为 700、无横向滚动；导入对话框 520×581.6 位于视口内，6 行（场景标题/动作/角色名/对白/表演提示/动作），置信度 高/中/高/高/高/中，元素列表 `clientHeight 280 / scrollHeight 338` 可滚动，标题默认取自文件名「粗稿」，目标文件名预览「将保存为：粗稿.screenplay」；侧栏可见「新建剧本」「导入剧本…」。
- 清理与边界：已删除 Playwright `test-results/` 与临时目录；`git status` 仅包含本轮预期源码/测试/文档改动，无临时文件；未改 `tests/剧本/测试1`；未执行 `pack:win`（由主控统一打包）。复核截图位于 `C:\Users\19612\AppData\Local\Temp\sp-r5-visual\`（`r5-editor-current-block.png`、`r5-preview.png`、`r5-import-dialog.png`）。

### 验收后 UI 调整（R5.1）

**背景**：Round 4 真机复核发现，当前块朱砂竖线原以 `.sp-block.sp-block-current { box-shadow: inset 2px 0 0 var(--ui-color-accent) }` 贴在块左缘，与首字视觉重叠；验收后按用户反馈把竖线移到块外，并补一层轻量浅色高亮。

**改动与最终方案**：

- 新增 token `--ui-color-current-block-bg: rgba(168, 68, 46, 0.06)`（`src/renderer/ui/tokens.css`，位于 accent/selection 一组；一期 light 单主题，暗色为 [P2] 预留）。
- `src/renderer/features/script-editor/editor.css`：删除原 inset `box-shadow`；`.sp-block.sp-block-current` 设 `position: relative`、`background: var(--ui-color-current-block-bg)`、`border-radius: 2px`；`::after` 绝对定位绘制竖线：`left: -8px; top: 0; bottom: 0; width: 2px; background: var(--ui-color-accent); border-radius: 1px; pointer-events: none`。未加 border/padding/margin/位移/额外 DOM，不改变文字位置、宽、缩进、行高、间隙与布局。
- 场景标题既有 `::before` 悬挂场号规则（`right: 100%; margin-right: 0.6em`）保持不变；竖线用 `::after`，二者互不冲突。
- 几何计算：竖线占块左缘 `[-8, -6]px`；场号右缘 = 块左缘 − 0.6em ≈ 块左缘 − 9.6px（12pt = 16px），`-9.6 ≤ -8`，无重叠。未采用 `-10px`（竖线区间 `[-10, -8]` 会与场号右缘 `-9.6` 碰撞 0.4px）。
- 插件逻辑未改：`currentBlockPlugin` 的 Decoration（唯一当前块、跨块只标起始块、空文档无装饰、只读同样指示）保持原样；`.sp-gap::after` 只作用于间隙挂件，与当前块 `::after` 选择器不冲突。
- 涉及文件：`src/renderer/ui/tokens.css`、`src/renderer/features/script-editor/editor.css`、`tests/e2e/editor-current-block-scene.spec.ts`；文档同步 `docs/ui/ui-design-system.md`、`docs/spec/editor-and-shortcuts.md`、`docs/spec/us-feature-layout.md`、`docs/product/scope-and-acceptance.md`、`README.md`、`CHANGELOG.md`、本文件。
- E2E 断言更新：`boxShadow === 'none'`、背景色精确匹配 `rgba(168, 68, 46, 0.06)`、`::after` 为 absolute / 宽 2px / 底色 `rgb(168, 68, 46)` / `left -8px` / `top`、`bottom` 0px / `pointer-events: none`；首字左缘 ≥ 竖线右缘；标题块 `::before` 场号右缘 ≤ 竖线左缘；点击前后编辑区几何不变、动作块宽 6in（576px）、无横向滚动。
- 验证结果（实施者）：本轮仅执行 `tsc --noEmit`、ESLint、Vitest（`tests/unit/editor`、`tests/component/script-editor`、`tests/unit/docs`，15 文件 / 101 用例）与 prettier 检查；最终全量验证与真机复核由协调方执行。

**协调方验收记录（2026-12-27）**：

- `npm run verify` 通过（exit 0）：tsc 0 错误、eslint 0 问题、vitest **82 文件 / 597 用例**全绿（与 Round 4 集成验收基线一致，本轮未增删用例，仅改写 `tests/e2e/editor-current-block-scene.spec.ts` 首条用例断言）。
- `npm run test:e2e` 通过（exit 0）：**15 passed**（含「当前块浅色高亮与块外竖线跟随光标、编辑区无全局 outline、场景标题粗体与悬挂场号」），退出后残留 Electron 进程为 0；已删除 `test-results/` 与临时目录。
- 真机复核（Playwright Electron，视口 1346×798，`C:\Users\19612\AppData\Local\Temp\sp-r6-visual\`）：
  - 动作块为当前块：`.sp-block-current` 唯一（`sp-block sp-kind-action sp-block-current`），`box-shadow: none`、`background-color: rgba(168, 68, 46, 0.06)`、`border-radius: 2px`、`position: relative`；`::after` 计算值 `content ""`、`position: absolute`、`left: -8px`、`top/bottom: 0px`、`width: 2px`、`height: 16px`（= 块高）、`background-color: rgb(168, 68, 46)`、`border-radius: 1px`、`pointer-events: none`；块 `rect.left = 529.2`，竖线占 `[521.2, 523.2]`（块外左侧 8px），首字「白」左缘 529.2 ≥ 竖线右缘 523.2（间距 6px），无重叠。
  - 场景标题为当前块：`data-scene-number = "1"`、`::before` 内容 `"1."`、宽 19.21px、`margin-right: 9.6px`，场号占 `[500.39, 519.6]`，竖线占 `[521.2, 523.2]`，场号右缘 519.6 ≤ 竖线左缘 521.2（间隙 1.6px），无碰撞；首字「I」左缘 529.2。
  - 对白块为当前块：块 `left = 740.4`、宽 336px（3.5in），竖线占 `[732.4, 734.4]`，高亮仅覆盖对白元素块自身范围。
  - 编辑区根 `outline-style: none`、`outline-width: 0px`；`scrollWidth === innerWidth === 1346`；点击切换块前后所有 `.sp-block` 的 `left/top/width/height` 完全一致（布局零位移）；跨块扩选时 `.sp-block-current` 仍唯一且为起始块；打开后未编辑磁盘文件不变。
  - 截图：`r6-action-current.png`（动作块当前：块外竖线 + 浅色高亮）、`r6-sceneheading-current.png` / `r6-sceneheading-zoom.png`（场景标题当前：场号「1.」、“|”竖线、粗体标题，互不碰撞）、`r6-dialogue-current.png`（对白块当前）。

## Round 5 实施记录（2026-12-27）｜版本管理（R6）与长剧本稿纸自动增高修复

> 本轮由并行 subagent 分片实施：Part 1 后端竖切已落盘，Part 2 UI 由并行代理落地，Part 3 文档整合者只改 Own 文档。组件/E2E 测试计数与最终全量验收由协调方在集成阶段统一核对，本记录不编造 verify / E2E 数字与截图路径。

### A. 背景

- 既有链路（Round 5 当时的）只有覆盖前自动备份（`<timestamp>.screenplay`，20 份 / 7 天轮转；**Round 7 已改为唯一自动快照 `autosave.screenplay`，见下文 G**），缺少里程碑式手动版本与统一的版本管理界面；旧备份对话框沿用「历史备份」称谓。
- 长剧本场景下稿纸被 flex 容器压缩，文字溢出白纸外（详见 §E 修复记录）。

### B. Part 1 后端竖切（已落盘）

- **共享契约**：`src/shared/constants.ts` 新增 `MANUAL_VERSION_PREFIX = 'v-'`、`MANUAL_VERSION_META_SUFFIX = '.meta.json'`、`MAX_VERSION_LABEL_LENGTH = 60`；`src/shared/types.ts` 完善 `BackupInfo`（`fileName / savedAtMs / sizeBytes / kind: 'auto' | 'manual' / label`）；`src/shared/file-name.ts` 新增 `isManualVersionFileName`、`isSafeManualVersionMetaFileName`。
- **存储布局**：`.backup/<scriptId>/` 下唯一自动快照 `autosave.screenplay`（Round 7 起；兼容读取历史自动文件名）、手动版本 `v-<sanitizedTimestamp>.screenplay`；sidecar `v-<sanitizedTimestamp>.screenplay.meta.json`，内容 `{ schemaVersion: 1, label: string | null, createdAtMs: number }`（2 空格缩进、末尾换行）。
- **IPC**：`script:version-create`（请求 `{ dir, scriptId, fileName, label: string | null, traceId }`，响应 `BackupInfo`）、`script:version-delete`（请求 `{ dir, scriptId, versionFileName, traceId }`，响应 `null`）；`src/main/ipc/contract.ts` 为 `z.strictObject`，`versionFileName` 经 `isManualVersionFileName` refine，`label` 仅 `z.string().nullable()`；主进程 handler 委托仓库。
- **仓库端口**（`src/application/ports/project-repository.ts`）：`createVersion({ dir, scriptId, fileName, label, traceId }) → Result<BackupInfo>`（读取 `scripts/<fileName>` 当前磁盘字节作为快照，调用前必须已落盘；先原子写快照再原子写 meta，meta 写失败清理残留快照并报错；写错误映射 `FS_*`）；`deleteVersion({ dir, scriptId, versionFileName, traceId }) → Result<null>`（Round 7 起允许自动快照 `autosave.screenplay` / 历史自动名与手动 `v-*.screenplay`；穿越/sidecar 等非法名拒绝；快照不存在 `FS_NOT_FOUND`；手动版本同时删快照与 sidecar，自动版本只删快照）。`readBackup` 统一可读手动/自动快照，`recoverBackup` 复用；`listBackups` 返回混合时间线（按 `savedAtMs` 倒序，相等按 `fileName` 倒序；sidecar 缺失/损坏回退 `label: null`、`savedAtMs: mtimeMs`，列表不失败；`.meta.json` 不单独入列）。
- **应用用例**：`src/application/use-cases/script/create-version.ts`（`createScriptVersion`）、`delete-version.ts`（`deleteScriptVersion`）；标签用例层 trim，空串/仅空白/省略 → `null`，> 60 → `SYSTEM_INVALID_INPUT`；`bindUseCases` 生成 `traceId`；`use-cases/index.ts` 导出，renderer `useCases.createScriptVersion / deleteScriptVersion`。
- **自动快照清理**：`src/main/persistence/backup-rotator.ts` 在 Round 7 重写为 `writeAutoVersion` + `pruneAutoVersions`（只保留唯一 `autosave.screenplay`）；手动版本及其 sidecar 永不被自动快照清理删除（取代原 `rotateBackups` 20 份 / 7 天轮转）。
- **错误映射**：不新增错误码；复用 `SYSTEM_INVALID_INPUT`、`FS_*`、`SAVE_BACKUP_FAILED`。
- **事件**：`script.version_created`（info）、`script.version_rejected`（warn，`SYSTEM_INVALID_INPUT`）、`script.version_create_failed`（warn，`errorCode` 透传）、`script.version_deleted`（info）、`script.version_delete_failed`（warn，`errorCode` 透传）；日志不含标签文本、文件名、目录、正文。
- **测试文件与覆盖点**：`tests/unit/application/script/version-management.test.ts`（标签归一化、成功/拒绝/失败分支、事件级别与字段、日志脱敏）；`tests/unit/main/backup-rotator.test.ts`（轮转隔离）；`tests/integration/fs-project-repository.test.ts`（快照/sidecar 落盘、损坏回退、排序、删除、拒绝、`FS_NOT_FOUND`）；`tests/integration/ipc-contract.test.ts`（两通道 Zod 契约与载荷映射）。

### C. Part 2 UI（P2 并行实施，以最终集成为准）

- **Dialog 宽档位**：`Dialog` 新增 `size: 'confirm' | 'form' | 'wide'`；`--ui-size-dialog-wide-width: 760px`，`.dialog[data-size="wide"]`。
- **VersionsDialog**：`src/renderer/features/project/versions-dialog.tsx` + `versions-dialog.css`（替换旧 `BackupsDialog` / `backups-dialog.tsx`）；标题「版本管理」，宽弹窗；左栏版本列表（手动显示 label 或「手动版本」+「手动」徽标；自动显示「自动保存」+「自动」徽标（列表至多 1 条）；时间、大小；选中高亮；空态「还没有历史版本。编辑并保存后会生成一份自动保存，也可以保存当前版本。」），新建栏（`version-label-input` 可选说明，`maxLength` 60，placeholder「版本说明（可选），例如：第二稿 / 送审版」+ `version-create-button`「保存当前版本」），右栏预览区（只读块级文本、场景标题粗体、字数与场数统计、加载/错误/空态；R6.1 后为固定头部 + 固定操作栏 + 仅内容块区内部滚动，见下文「F. 修复：版本管理无法切换版本」）。
- **testid 清单**：对话框 `versions-dialog`；空态 `versions-empty`；列表项 `version-item`（原生 `<button type="button">`，`data-version-file` / `data-version-kind="auto|manual"` / `data-selected` / `aria-current`）；预览 `version-preview`（`version-preview-loading` / `version-preview-error` / `version-preview-empty`，内容容器 `version-preview-content`，内容块 `version-preview-blocks` / `version-preview-block`）；操作 `version-restore-button`（`version-restore-confirm` / `version-restore-cancel`）、`version-delete-button`（`version-delete-confirm` / `version-delete-cancel`）；入口 `versions-button`（顶栏，`size="sm"`，无 active，无 `scriptId` / 修复视图禁用）、`versions-menu-button`（更多菜单与剧本菜单「版本管理…」）；`app-store` 的 `DialogKind` 由 `'backups'` 更名为 `'versions'`；旧 `BackupsDialog` / `backups-button` 移除。
- **行为语义**：打开对话框不自动 flush 当前未保存编辑；「保存当前版本」先 `prepareToLeaveCurrent()`（冲突/保存失败阻断并中止），再 `createScriptVersion`（快照 = 当前磁盘文件），成功后刷新列表、选中新版本、清空输入并 toast「已保存版本」（对话框保持打开）；「切换到此版本」（`version-restore-button`）内联确认（提示「切换后当前内容将被此版本覆盖，无法撤销（如需保留请先保存当前版本）。」/「确认切换」）后先 `prepareToLeaveCurrent()`，再 `recoverBackup` 载入编辑器（新 `documentKey`；内容与当前文档相同则不标脏、toast「已切换到该版本」；不同则 `reset()` + `markDirty` 自动保存并 toast「已切换到该版本，将自动保存」）；「删除此版本」自动与手动版本均可删（内联确认文案区分手动「删除后不可恢复。」/ 自动「删除后不可恢复，下次编辑保存时会重新生成自动保存。」），成功后刷新列表并选中相邻版本（无剩余进入空态）、toast「已删除版本」，删除本身不触发自动保存；失败错误显示在对话框内（`ErrorBanner`），不关闭对话框、不丢当前文档；预览复用 `recoverBackup` 解析后的 `screenplay`，字数/场数用核心 `countScreenplayWords` 与 `deriveScenes` 计算；Esc/遮罩关闭沿用 `Dialog`。
- **组件/E2E 测试文件**：组件测试与 E2E 由 Part 2 代理落地（旧 `tests/component/app/backups-dialog.test.tsx`、`tests/e2e/backups.spec.ts` 随实现替换），路径与计数以集成验收记录为准。

### D. Part 3 文档（本代理）

- 新增 `docs/spec/version-management.md`（定位与用户故事、数据布局、sidecar JSON 契约、标签规则、保留策略与轮转隔离、IPC 契约、仓库/用例、错误映射、事件与安全边界、UI 交互语义、与 `.screenplay` 格式关系、非目标、测试覆盖清单）。
- 同步：`docs/spec/us-feature-layout.md`（渲染层约定补稿纸自适应增高）、`docs/ui/ui-design-system.md`（Dialog wide 档位与 token、VersionsDialog 组件、顶栏入口、稿纸增高约定）、`docs/architecture/overview.md`（IPC 通道、目录布局、仓库职责）、`docs/ops/observability.md`（5 个新事件与版本标签脱敏边界）、`docs/product/scope-and-acceptance.md`（版本管理与稿纸增高验收项）、`docs/spec/screenplay-format.md`（备份目录补充说明）、`README.md`、`CHANGELOG.md`、本文件。

### E. Bug 修复：长剧本稿纸自动增高

- **根因**：`.ws-editor-area` 是固定视口高度的纵向 flex 容器（`overflow: auto`）；`.sp-editor-host` 作为 flex 子项默认 `flex-shrink: 1`，内容很长时被压缩回 `min-height: 11in`（1056px），而 `.sp-editor-host-inner` 实际内容高度远超（60 场 / 240 块内容约 1 万 px），文字溢出白纸外。
- **修复**：`src/renderer/features/script-editor/editor.css` 给 `.sp-editor-host` 增加 `flex: 0 0 auto;` 与 `height: auto;`，保留 `min-height: 11in`、`padding: 1in 1in 1in 1.5in`；稿纸高度 = `max(11in, 内容高度 + 上下 1in padding)`，纵向滚动由 `.ws-editor-area` 承担；不改宽度、缩进、行高、当前块竖线与高亮、打印与分页测量。短剧本仍至少一页 11in（1056px），稿纸底色（`--ui-color-paper`）覆盖到最后一块底部含 1in 留白。
- **回归测试**：`tests/e2e/long-script-paper.spec.ts`（60 场长剧本断言 host 高度 > 1056px 且 ≈ inner + 192px、最后一块 `bottom + 96 <= host.bottom`、可滚动到底且无横向溢出；短剧本 host 高度 ≈ 1056px）。

### 协调方验收记录（2026-12-27）

- `npm run verify` 通过（exit 0，连续两次）：tsc 0 错误、eslint 0 问题、vitest **85 文件 / 639 用例**全绿（基线 82 文件 / 597 用例；净增 3 个测试文件：删除 `tests/component/app/backups-dialog.test.tsx`，新增 `tests/unit/application/script/version-management.test.ts`、`tests/unit/main/backup-rotator.test.ts`、`tests/component/app/versions-dialog.test.tsx`、`tests/component/app/workspace-versions.test.tsx`，并扩展 `tests/integration/fs-project-repository.test.ts`、`tests/integration/ipc-contract.test.ts`、`tests/unit/shared/file-name.test.ts`）。
- `npm run test:e2e` 通过（exit 0）：**18 passed**（基线 15；删除旧 `tests/e2e/backups.spec.ts`，新增 `tests/e2e/versions.spec.ts` 2 条与 `tests/e2e/long-script-paper.spec.ts` 2 条），退出后残留 Electron 进程为 0；已删除 `test-results/` 与 `%TEMP%\sp-e2e-*`/`sp-r7-*` 临时目录。
- 集成期修正（协调方）：① `tests/e2e/versions.spec.ts` toast 断言改用 `filter({ hasText })`（两条 toast 同时可见时避免 strict mode 冲突）；② `tests/e2e/long-script-paper.spec.ts` 短剧本用例滚动断言改为「滚动范围不超过一页稿纸高度」；③ `tests/component/app/workspace-versions.test.tsx` 为 `findBy*`/`vi.waitFor` 显式设置 5s 超时，消除全量并行负载下的 1s 默认超时抖动（修复前 1/7 用例偶发失败，修复后连续两次全量 verify 全绿）；④ `versions-dialog.css` 为预览块覆盖编辑区 `sp-kind-*` 英寸级分栏（`width: auto; margin-left: 0` + 按 `em` 轻量缩进），消除预览区横向滚动条。
- 真机复核（Playwright Electron，视口 1346×798，`C:\Users\19612\AppData\Local\Temp\sp-r7-visual\`，脚本 `check.mjs`，数据 `out.json` / `out2.json`）：
  - **长剧本稿纸**（60 场、241 块）：`.sp-editor-host` `flex: 0 0 auto`、`min-height: 1056px`、`height: 8168px` = `.sp-editor-host-inner` 7976px + 上下 1in padding 192px（不再被压缩在 1056px）；编辑区背景 `rgb(255, 254, 251)` 覆盖到最后一块：最后一块底 8128px，纸底 8244px，差 116px = 底部 1in 留白 96px + 末尾间隙 20px；`.ws-editor-area` `clientHeight 646 / scrollHeight 8168`、`scrollWidth === clientWidth === 1042`；滚动到底 `scrollTop 7521.6`（max 7522），`hostBottom === areaBottom === 722.4`，最后一块 `[590.4, 606.4]` 完整落在稿纸与可视区内；`document.documentElement.scrollWidth === innerWidth === 1346`。
  - **短剧本稿纸**：`.sp-editor-host` 高 1056px（= 11in），`areaScrollHeight 1056`，无横向溢出。
  - **版本管理对话框**：`data-size="wide"`、宽 760px、高 687.6px（top 55.4 / bottom 743，视口 798 内不溢出），标题「版本管理」；空态文案「还没有历史版本。保存当前版本，或继续编辑产生自动备份后，会显示在这里。」；创建「长剧本第二稿」后手动项显示 label +「手动」徽标 + 时间 + `11.4 KB`，预览标题/徽标「手动」/统计「2368 字 · 61 场」/241 块（60 个场景标题 `font-weight: 700`）；预览滚动容器 `.versions-preview-pane`（clientHeight 528 / scrollHeight 7368），`scrollWidth === clientWidth === 389`（无横向滚动），滚动到底最后一块可见；「恢复此版本」→ 内联确认条（提示含「覆盖前会自动备份」、「确认恢复」/「取消」），取消不触发恢复；再编辑保存后列表自动版本「自动保存」+「自动」置顶选中、手动版本其次；选中自动版本无删除按钮；选中手动版本删除 → 内联确认 → 列表仅剩自动版本且自动选中、toast「已删除版本」、`.backup/sp_r7_long/` 仅剩自动快照文件；页面 `scrollWidth === innerWidth === 1346`。
  - 截图：`r7-long-top.png` / `r7-long-bottom.png`（长剧本稿纸顶部与滚动到底，纸底留白完整）、`r7-short-paper.png`（短剧本一页 11in）、`r7-versions-empty.png`、`r7-versions-label-typed.png`、`r7-versions-manual.png`（手动版本预览）、`r7-versions-preview-bottom.png`（预览滚动到底）、`r7-versions-restore-confirm.png`（恢复内联确认）、`r7-versions-mixed.png`（自动+手动混合列表）、`r7-versions-auto-selected.png`（自动版本无删除按钮）、`r7-versions-delete-confirm.png`（删除内联确认）、`r7-versions-after-delete.png`（删除后仅剩自动版本）。

本轮文档整合者未执行 typecheck / lint / build / E2E / 打包，未改源码、测试与 `package.json`，未新增 npm 依赖，未改 `tests/剧本/测试1`。

### F. 修复：版本管理无法切换版本（R6.1，验收后 Bug 修复）

- **用户反馈**：「版本管理无法切换版本」。
- **根因**：版本项点击后选中态与预览数据其实已切换，但「恢复此版本」按钮位于 `.versions-preview-body` 末尾；`.versions-preview-body` 是普通块容器，`.versions-preview-blocks` 的 `flex: 1; overflow-y: auto` 不生效，整个 `.versions-preview-pane` 成为滚动容器，版本内容越长按钮被推到几千像素之后；用户预览长剧本时看不到操作入口，误以为无法切换版本；切换版本后滚动位置也不重置。既有 E2E 的两个版本内容实际相同，没有断言「切换后预览内容与编辑器内容变化」，漏测。
- **修复（`src/renderer/features/project/versions-dialog.tsx` / `versions-dialog.css` / `workspace-page.tsx`）**：
  - 预览区改为固定头部/操作栏 + 内容块内部滚动：`.versions-columns` 设固定可用高度 `clamp(320px, 50vh, 440px)`；两侧面板 `height: 100%; overflow: hidden`；`.versions-preview-body { display: flex; flex-direction: column; flex: 1; min-height: 0; height: 100% }`，头部、操作栏、确认栏 `flex-shrink: 0`，仅 `.versions-preview-blocks` 真正 `flex: 1; min-height: 0; overflow-y: auto` 滚动；面板 `.versions-preview-pane` 不再滚动。「切换到此版本」/「删除此版本」按钮与内联确认栏始终固定在预览区可见位置；版本列表同样独立滚动。
  - 切换动作更明确：主按钮「切换到此版本」、确认提示「切换后当前内容将被此版本覆盖（覆盖前会自动备份）。」、确认按钮「确认切换」、成功 toast「已切换到该版本，将自动保存」；切换选中版本时预览主体以 `key={readyVersion.fileName}` 重挂载，内容块滚动位置归零，确认栏不沿用上一版本（原有 `handleSelect` 清态逻辑保留）。
  - 左侧版本项改为原生 `<button type="button">`（保留 `data-testid="version-item"` / `data-version-file` / `data-version-kind` / `data-selected` / `aria-current`，CSS 重置默认样式、整行可点、focus-visible 焦点环），支持 Tab 聚焦与 Enter/空格激活切换；预览加载序号丢弃过期响应逻辑不变。
  - 测试与文档同步：`tests/component/app/versions-dialog.test.tsx`（按钮 tag 断言、受控切换后标题/正文实际变化、确认栏不沿用、预览主体结构断言、切换文案/提示/确认按钮文案）、`tests/component/app/workspace-versions.test.tsx`（toast 文案）、`tests/e2e/versions.spec.ts`（两个内容不同的手动版本、点击与聚焦 + Enter 切换、预览标题与正文变化、长内容按钮位于预览面板可视区内且仅内容块区滚动、确认切换后编辑器与磁盘变为旧版本、重启后保留与删除）、`docs/spec/version-management.md` §10 / §13、`docs/ui/ui-design-system.md` VersionsDialog 行、`docs/spec/us-feature-layout.md` §4、`docs/product/scope-and-acceptance.md` 验收表第 13 条、`README.md`、`CHANGELOG.md`。

### R6.1 协调方验收记录

由协调方运行 `npm run verify`、`npm run test:e2e` 并做真机截图复核后追加。本轮未执行 git commit / 未运行 `pack:win`。

- **`npm run verify`**：exit 0，`tsc --noEmit` 0 错误、`eslint` 0 问题、vitest **85 文件 / 641 用例全绿**（含 `tests/component/app/versions-dialog.test.tsx` 19 例、`workspace-versions.test.tsx` 7 例、`tests/unit/docs/*` 4 文件 14 例）。
- **`npm run test:e2e`**：**18 passed（42.2s）**，含新版 `tests/e2e/versions.spec.ts` 两条（两内容不同的手动版本切换 + 长剧本 30 场预览按钮固定可见），结束后 electron 残留 0。说明：本轮一次全量首跑中 `tests/e2e/import-draft.spec.ts:128`「取消导入」因 10s 内未等到 `import-draft-dialog` 超时偶发失败；单独复跑 `import-draft.spec.ts` 连续 3 次全过（3 passed，各约 1.5s/条），随后全量复跑 18 passed，判定为环境抖动，与本次改动无关（未触碰导入链路）。
- **真机视觉复核**（1346×798 视口、760 宽弹窗；脚本与原始测量 `C:\Users\19612\AppData\Local\Temp\sp-r61-visual\check.mjs` / `out.json`）：
  - **长剧本**（30 场、121 块，第一版 / 第二版为内容不同的两个手动版本 + 自动版本）：弹窗 760×557（top 121 / bottom 678）在视口内；`.versions-columns` 高 399（=50vh）；`.versions-preview-pane` `overflow: hidden`，clientHeight 398 = scrollHeight 398（面板自身不滚动）；`.versions-preview-blocks` clientHeight 288 / scrollHeight 2557，横向 clientWidth 371 = scrollWidth 371（无横向溢出），滚到底 scrollTop 2268.8（max 2269）最后一块可见；「切换到此版本」按钮始终位于预览面板内（bottom 644，面板底 653），内容滚到底后位置不变；第一版统计「1228 字 · 31 场」（预览正文 1468 字符）与第二版「1243 字 · 31 场」（1483 字符，含新增句）切换时标题与正文均变化；从滚动到底的第二版切回第一版后 `version-preview-blocks.scrollTop` 归 0；点击「切换到此版本」后内联确认栏（「切换后当前内容将被此版本覆盖（覆盖前会自动备份）。」+「确认切换」/「取消」）固定在面板内可见（按钮 bottom 560，内容区高 204 仍可滚到底），确认切换后弹窗关闭、toast「已切换到该版本，将自动保存」、编辑器与磁盘文件回到第一版内容（不含「第二版新增」、30 场）。
  - **短剧本**（1 场、5 块，短第一版 / 短第二版）：弹窗 760×557 在视口内，`.versions-columns` 399；内容区 clientHeight 288 = scrollHeight 288（不需要内部滚动），按钮固定于面板底部（bottom 644 / 面板底 653）；短第一版「44 字 · 1 场」（48 字符）与短第二版「53 字 · 1 场」（58 字符）切换时标题与正文变化；确认栏固定可见（按钮 bottom 560）。
  - 列表项均为原生 `<button type="button">`，选中项 `data-selected="true"`；整个弹窗与页面无横向溢出（`document.documentElement.scrollWidth === innerWidth === 1346`）。
  - 截图（`C:\Users\19612\AppData\Local\Temp\sp-r61-visual\`）：长剧本 `r61-long-empty.png`、`r61-long-version-a.png`（第一版预览，按钮固定）、`r61-long-mixed.png`、`r61-long-version-b.png`（第二版预览，标题/正文与第一版明显不同）、`r61-long-preview-bottom-2.png`（长内容滚到底，按钮仍固定可见）、`r61-long-before-switch-bottom.png`、`r61-long-switch-confirm.png`、`r61-long-switch-confirm-bottom.png`（确认栏固定可见）、`r61-long-after-switch.png`（切换成功 toast 与恢复后的编辑器）；短剧本 `r61-short-version-a.png`、`r61-short-version-b.png`、`r61-short-back-to-a.png`、`r61-short-confirm.png`。
- **清理**：`test-results/` 与 `%TEMP%\sp-e2e-*` / 临时项目及用户数据目录已清理；`Get-Process electron` 计数 0。
- **未变更**：`.screenplay` 格式、依赖、`tests/剧本/测试1`、日志事件与错误码均未改动；未 `git commit`、未 `npm run pack:win`（由主控统一提交并打包）。

### G. Round 7：自动保存优化（仅真实修改才保存 + 唯一自动快照 + 自动版本可删）

- **用户反馈**：「自动保存优化：仅自动保存当前修改后的版本，现状：不管有没有操作都会触发自动保存，自动保存仅保留一份存档，目前自动保存过多且无法删除」。
- **共享常量（`src/shared/constants.ts`）**：新增 `AUTO_VERSION_FILE_NAME = 'autosave.screenplay'`；移除 `BACKUP_RETENTION_COUNT` / `BACKUP_RETENTION_DAYS`。
- **唯一自动快照（`src/main/persistence/backup-rotator.ts` 重写）**：移除 `writeBackup` / `rotateBackups`；新增 `writeAutoVersion({ backupRoot, scriptId, content })`（确保目录存在，用 `atomicWriteFile` 把**当前修改后的最新文本**写入 `.backup/<scriptId>/autosave.screenplay`，覆盖旧单份，失败向上抛）、`pruneAutoVersions(backupDir, keepFileName?)`（只删非手动旧自动 `.screenplay`，保留指定 / `autosave.screenplay` / mtime 最新一份；手动 `v-*.screenplay` 与 `.meta.json` 永不触碰；删除失败忽略）、`isAutoVersionFileName`；保留 `sanitizeTimestamp`。
- **仓库 `fs-project-repository.ts`**：
  - `saveScript`：冲突校验 → 读旧字节 → **内容幂等兜底**（与 `Buffer.from(text,'utf8')` 相同 → 不写主文件、不更新快照、不改 stamp/mtime，返回 `stamp = stampFromStat(currentStat)`、`backupFileName: null`、`savedAtMs: clock.nowMs()`，不记 `SAVE_BACKUP_FAILED`）→ 先原子写唯一自动快照（内容=新文本；失败 → `SAVE_BACKUP_FAILED` 且不覆盖主文件）→ 原子写主文件 → `pruneAutoVersions(backupDir, AUTO_VERSION_FILE_NAME)` 清理历史多余自动快照 → 返回新 stamp 与 `backupFileName: AUTO_VERSION_FILE_NAME`。
  - `listBackups`：读取前调用 `pruneAutoVersions(backupDir)` 做旧数据迁移清理（已有 `autosave.screenplay` 以它为准；否则保留 mtime 最新 1 份历史自动备份；手动与 sidecar 全保留；清理失败不使列表失败），确保列表至多 1 条 `kind:'auto'`；`readBackup` / `recoverBackup` 保持可读被保留的历史自动文件名。
  - `deleteVersion`：校验改 `isSafeBackupFileName`（允许自动快照含历史自动名与手动版本）；仍拒绝穿越 / sidecar 等非法名（`SYSTEM_INVALID_INPUT`）；手动版本连带删 sidecar，自动版本只删快照；不存在仍 `FS_NOT_FOUND`。
- **用例与 IPC**：`deleteScriptVersion` 校验改 `isSafeBackupFileName`；`script:version-delete` IPC Zod refine 改 `isSafeBackupFileName`；`SAVE_BACKUP_FAILED` 用户文案改为「写入自动保存副本失败 / 自动保存副本写入失败，本次没有覆盖原文件。请检查 .backup 目录权限后重试。」；错误码与日志事件不变、无新事件。
- **渲染层**：
  - `workspace-page.tsx`：`openScript` 去掉 `if (outcome.idAssigned) controller.markDirty(...)`（打开旧文件不标脏、不写盘，状态保持 saved）；`handleRestoreVersion` 比较恢复文本与当前文档文本（`serializeScreenplay(latestScreenplayRef.current ?? current.initialScreenplay)`）：相同 → `reset()` 不标脏、toast「已切换到该版本」；不同 → `reset()` + `markDirty`、toast「已切换到该版本，将自动保存」；`handleDeleteVersion` 去掉仅手动版本前缀限制（删除本身不触发自动保存）。
  - `versions-dialog.tsx`：自动版本也显示「删除此版本」；切换确认提示改「切换后当前内容将被此版本覆盖，无法撤销（如需保留请先保存当前版本）。」；删除确认条文案区分手动「删除后不可恢复。」/ 自动「删除后不可恢复，下次编辑保存时会重新生成自动保存。」；空态文案改「还没有历史版本。编辑并保存后会生成一份自动保存，也可以保存当前版本。」。
  - `command-catalog.ts`：「保存剧本」描述改「立即保存当前未保存的修改（原子写 + 唯一自动保存副本）。」
- **测试**：`tests/unit/main/backup-rotator.test.ts` 重写（9 例：唯一快照多次覆盖、目录占位失败、清理历史多份只留 1 份、保留指定/最新、手动与 sidecar 保留、命名辅助）；`tests/unit/application/script/version-management.test.ts`（自动快照名与历史自动名可删、非法名拒绝）；`tests/integration/fs-project-repository.test.ts`（保存后仅 `autosave.screenplay` 且内容=新文本、连续保存唯一、相同内容 no-op、覆盖写、`listBackups` 迁移清理、`deleteVersion` 自动/手动/拒绝/不存在）；`tests/integration/ipc-contract.test.ts`（`script:version-delete` 接受 `autosave.screenplay`/历史自动名，拒绝穿越/sidecar）；`tests/component/app/versions-dialog.test.tsx`（自动版本可删与确认文案、切换确认提示更新、空态新文案）；`tests/component/app/workspace-versions.test.tsx`（idAssigned 打开不保存、真实编辑才保存、切换相同内容不保存 + toast「已切换到该版本」、切换不同内容保存 + toast「已切换到该版本，将自动保存」、删除自动版本不保存并进入空态）；`tests/e2e/versions.spec.ts` 重写为 3 条（自动版本生命周期 ①-④、手动版本切换/同内容不保存/重启保留/删除、长内容按钮固定与自动版本可删）；`tests/unit/docs/layout-preset.test.ts` 范围文档常量断言改新契约。
- **文档**：同步 `docs/spec/version-management.md`、`docs/architecture/overview.md`、`docs/product/scope-and-acceptance.md`、`docs/spec/us-feature-layout.md`、`docs/ui/ui-design-system.md`、`docs/spec/screenplay-format.md`、`docs/architecture/decisions/ADR-0003-main-process-persistence-and-observability.md`、`docs/ops/observability.md`、`docs/剧本管理工具架构设计.md`、`AGENT.md`、`README.md`、`CHANGELOG.md`、本文件。

### R7 协调方验收记录

- **`npm run verify`**（tsc --noEmit + eslint . + vitest run）：exit 0；ESLint 0 error；Test Files **85 passed (85)**，Tests **656 passed (656)**（基线 641，+15）。
- **`npm run test:e2e`**（build + Playwright，workers=1）：exit 0；**19 passed (52.7s)**（含 `versions.spec.ts` 3 条重写用例全过）；测试后无残留 electron 进程。
- **真机视觉复核**（Electron 真机 + 临时项目，脚本 `%TEMP%\sp-r7-auto-visual\check.mjs`，结果 `%TEMP%\sp-r7-auto-visual\out.json`）：
  - `r7-01-empty.png`：打开剧本静置 > autosaveMs 后打开版本管理 → 空态新文案「还没有历史版本。编辑并保存后会生成一份自动保存，也可以保存当前版本。」，无自动文件。
  - `r7-02-auto-single.png`：短剧本连续编辑保存两次 → 列表恰 1 条「自动保存」；预览含两次修改；「切换到此版本」「删除此版本」均在面板内可见；磁盘 `.backup/sp_r7_short/` 仅 `autosave.screenplay` 且内容 = 主文件。
  - `r7-03-auto-delete-confirm.png`：自动版本点击「删除此版本」→ 确认条「删除后不可恢复，下次编辑保存时会重新生成自动保存。」「确认删除 / 取消」正常显示。
  - `r7-04-after-delete-empty.png`：确认删除后列表进入空态；磁盘自动文件已删；主文件 mtime 不变（删除不触发自动保存）。
  - `r7-05-recreated-single-auto.png`：再次编辑保存 → 重新出现唯一自动版本，预览含最新内容。
  - `r7-06-long-auto-scrolled.png` / `r7-07-long-delete-confirm.png`：长剧本（30 场）预览滚到底时切换/删除按钮固定在面板内可见；自动版本仍仅 1 条，手动版本 `长剧本第一版` 与 sidecar 并存；删除确认条同样固定可见。
- **清理**：`test-results/`、`%TEMP%\sp-e2e-*`、本次视觉复核临时项目与用户数据目录已清理；保留 `%TEMP%\sp-r7-auto-visual\` 截图与 `out.json`。
- **遗留问题**：无阻塞项。视觉脚本中短剧本打字定位落在 transition 块文本内部导致文字交错（仅脚本光标定位问题，非应用缺陷；应用内文本正确、E2E 已用块右缘点击定位验证）。
- 本轮未执行 `git commit` / 未运行 `pack:win`（由主控统一验证、提交、打包）。

### H. Round 8：修复「含空格标题被叠加引号 / 重命名后标题回退」（Bug 修复）

- **用户反馈**：「剧本命名后修改文本内容后剧本名会改变："\"\\\"第1集 前情轮回·天台篇\\\"\""」。
- **根因（叠加）**：
  1. `%title` / `%author` 序列化用 `quoteAttributeValue`（含空格/引号/反斜杠/等号/花括号时加双引号并转义），但 `parser.ts` 的 `parseDirective` 直接取 `rest` 原始整行不做引号还原 → 首次解析标题带外层引号，再保存时继续转义，逐次叠加成 `"\"\\\"…\\\"\""`。
  2. `workspace-page.tsx` `handleRenameScript` 只更新 active `{fileName,title,stamp}` 与列表，未同步 `initialScreenplay` / `latestScreenplayRef` / `screenplay`，且 `EditorSurface` 仅在 `documentKey` 变化时写入 `baseRef.meta` → 重命名后继续编辑仍按旧 `meta.title` 序列化，自动保存把旧标题写回，列表/顶栏回退旧标题。
- **修复 A（格式解析与序列化统一引号/转义规则）**：
  - `src/core/screenplay-format/escape.ts`：新增 `unquoteAttributeValue(value)`（仅完整合法双引号值——以 `"` 开头、以未转义的 `"` 结尾、内部无未转义 `"`——按 `quoteAttributeValue` 逆规则还原 `\"`→`"`、`\\`→`\`，其他反斜杠序列字面保留；未闭合/不完整引号值原样返回）与 `unquoteHeaderValue(value)`（递归解码纯引号包裹值至稳定，上限 16 层，兼容历史重复转义损坏）。
  - `src/core/screenplay-format/parser.ts` `parseDirective`：`%title` → `unquoteHeaderValue(rest)`（`""`/空 → 空串）；`%author` → 解码后非空才设置（`""`/空 → undefined）；`%id` 与诊断规则不变。
  - 序列化保持 `quoteAttributeValue`（与解码互逆、往返稳定）；非损坏文件与黄金样例（`%title 夜班` / `%author 林默`）原样往返不变。
- **修复 B（重命名后完整同步运行时文档与编辑器 meta）**：
  - `workspace-page.tsx` `handleRenameScript` 成功分支：用 `result.value.screenplay` 构造 `renamed`（`fileName = summary.fileName`、`title = screenplay.meta.title || stripScriptExtension(fileName)`、`stamp = result.value.stamp`、`initialScreenplay = result.value.screenplay`），同步 `latestScreenplayRef.current`、`setScreenplay(...)`、`activeRef.current`、`dispatch({ type:'SET_ACTIVE', active: renamed })`；`documentKey` 不变；继续 `refreshScripts()`。
  - `EditorSurface.tsx`：新增文档级 meta 同步 effect（依赖 `props.screenplay.id` / `.meta` / `.schemaVersion`）——更新 `baseRef.current` 与 `latestRef.current` 的 `id/meta/schemaVersion`，保留当前文档元素与撤销历史、不重建 EditorView；`index.tsx` 的 `ScriptEditorProps.screenplay` 注释同步说明。
- **测试**：
  - `tests/unit/core/screenplay-format/parser.test.ts`：含空格标题序列化加引号并连续往返稳定；标题/作者含引号、反斜杠、等号、花括号、逗号组合往返可逆；历史多重转义 `%title "\"\\\"第1集 前情轮回·天台篇\\\"\""` 解析为干净标题且再序列化归一；一层引号包裹、裸写整行、未闭合/不完整引号原样保留、`%title ""` / `%author ""` 边界。
  - `tests/unit/core/screenplay-format/serializer.test.ts`：含空格 / 需引号字符的 title/author 加引号转义；不含需引号字符保持裸写。
  - `tests/unit/application/project/rename-script.test.ts`：含空格新标题 `result.value.screenplay.meta.title` 正确、`result.value.text` 含 `%title "第1集 前情轮回·天台篇"`、重解析标题一致且保留 author、再次序列化稳定。
  - `tests/component/script-editor/editor-surface.test.tsx`：`documentKey` 不变仅 `meta` 更新（旧标题 → 新标题）后 `getScreenplay()` 带新 meta、块 DOM 未重建、继续编辑 `onChange` 回传新标题且保留 author、撤销历史未重置（jsdom 补 `Range.getClientRects/getBoundingClientRect` 兜底）。
  - `tests/component/app/workspace-navigation.test.tsx`：重命名 mock 返回新标题 screenplay/summary，断言编辑器 props.screenplay 已同步新标题与 author；面包屑/顶栏状态/侧边栏显示新标题不回退；重命名后编辑使 `saveScript` 收到新标题、新文件名、保留 scriptId。
  - `tests/integration/fs-project-repository.test.ts`：含空格标题经仓库写盘后 `readScript` / `openProject` 摘要标题为干净标题，再次保存不叠加引号/反斜杠。
  - `tests/e2e/rename-title.spec.ts`（新增 3 条）：场景 1 新建项目→新建含空格标题剧本→编辑保存→再次编辑→重开；场景 2 重命名已有剧本为含空格标题→继续编辑保存→标题不回退旧标题、磁盘规范、重开保持；场景 3 历史重复转义损坏种子文件打开即恢复干净标题、编辑保存后磁盘归一为规范形式。
- **文档**：`docs/spec/screenplay-format.md`（§2 头部指令引号与转义、历史兼容与往返；§3.2 复用说明；§5 写回规则）、本文件 Part 1 / Part 5 / Part 6 与本节、`CHANGELOG.md`、`docs/product/scope-and-acceptance.md`、`README.md`。
- **未变更**：`.screenplay` 其他格式语义、`tests/剧本/测试1`、依赖均未改动；日志不含标题/正文/路径；未新增错误码与日志事件。

### R8 协调方验收记录

- **`npm run verify`**（tsc --noEmit + eslint . + vitest run）：exit 0；ESLint 0 error；Test Files **85 passed (85)**，Tests **672 passed (672)**（基线 656，+16）。
- **`npm run test:e2e`**（build + Playwright，workers=1）：exit 0；**22 passed (1.1m)**（原 19 条全部通过 + 新增 `rename-title.spec.ts` 3 条全过）；测试后无残留 electron 进程。
- **真机视觉复核**（Electron 真机 + 临时项目，脚本 `%TEMP%\sp-r8-title-visual\check.mjs`，数据 `%TEMP%\sp-r8-title-visual\out.json`）：
  - `r8-01-renamed-before-edit.png`：已有剧本「夜班」重命名为 `第1集 前情轮回·天台篇` 后，侧边栏、面包屑、顶栏状态均为 `第1集 前情轮回·天台篇`（无引号/反斜杠）。
  - `r8-02-renamed-after-edit.png` / `r8-03-renamed-after-second-edit.png`：重命名后连续两次编辑保存，侧边栏/面包屑/状态栏仍为干净标题（无回退旧标题）；磁盘 `scripts/第1集-前情轮回·天台篇.screenplay` 每次均为唯一一行 `%title "第1集 前情轮回·天台篇"`，无 `\"` / `\\` 叠加；旧文件已不存在。
  - `r8-04-corrupted-before-open.png` / `r8-05-corrupted-opened-clean.png`：种子文件 `%title "\"\\\"第1集 前情轮回·天台篇\\\"\""` 未打开前侧边栏摘要、打开后面包屑/状态栏标题均为干净 `第1集 前情轮回·天台篇`；仅打开静置不写盘（磁盘保持原样，Round 7 无操作不保存）。
  - `r8-06-corrupted-after-edit.png`：编辑保存后磁盘 `%title` 归一为 `%title "第1集 前情轮回·天台篇"`，无 `\"` / `\\`，正文修改保留。
- **清理**：`test-results/`、`%TEMP%\sp-e2e-*`、本次视觉复核临时项目/用户数据目录已清理；保留 `%TEMP%\sp-r8-title-visual\` 截图与 `out.json`。
- **遗留问题**：已知边界——标题值本身整体以双引号开头并以双引号结尾（如字面 `"hello"`）时，因历史多重转义采用递归解码至稳定，会还原为 `hello`；这是兼容历史损坏数据的取舍，属罕见边界，不影响正常标题（含 `他说"你好"` 这类内含引号、首尾非引号的值往返正确）。无其他遗留问题。
- 本轮未执行 `git commit` / 未运行 `pack:win`（由主控统一验证、提交、打包）。
### I. Round 9（Phase 0 + Phase 1）：编辑器行间距 + P0 编辑器写作效率

- **总体设计（Phase 0）**：`docs/development/round9-p0p1-design.md` 冻结四大块设计——①编辑器体验（行间距、查找替换、场景导航/大纲与整场操作、多选批量、粘贴智能识别、写作统计/每日目标/专注模式/字号缩放）②导出互通（FDX 导入/导出、Fountain 导入/导出、DOCX 导出、导出选项、按版本导出）③版本与数据（版本差异对比、旧版本另存为新剧本、切换前另存手动版本、项目级备份/恢复、回收站恢复/清理、会话恢复、窗口标题保存状态）④快捷键与发布（快捷键自定义/冲突提示、安装版与发布流程、CI verify+E2E、import-draft E2E 抗抖动、百页长剧本性能基准）。每项写清用户流程与测试 ID、数据/存储/`.screenplay` 兼容、IPC 契约、分层、边界错误、撤销语义、日志脱敏、测试计划与文件所有权矩阵。**本轮仅实现编辑器体验**；导出互通与 P1 项（版本数据、快捷键发布）只写入设计文档，留待后续阶段派单。
- **行间距（根因与修复）**：`EditorSurface` 原先把 `US_FEATURE_PRESET.font.lineHeightIn`（`1/6 in ≈ 16px`）直接作为行内 `--sp-line-height` 注入，12pt 中文字形 rect 约 18.4px > 16px，真机实测相邻行间距 −2.4px（重叠感根源）。新增 `src/renderer/features/script-editor/typography.ts`：`EDITOR_LINE_HEIGHT_RATIO = 1.5`、`EDITOR_FONT_SCALES = [90,100,110,120]`、`editorLineHeightPx`（12pt→**24px**）、`editorFontSizePt`、`editorFontStyle(fontScale)`、`normalizeEditorFontScale`、`nextEditorFontScale`；`EditorSurface` 宿主行内样式改用 `editorFontStyle(fontScale)`；`editor.css :root --sp-line-height: 24px` 兜底；紧凑间隙 8px → **10px**（常规间隙 = 24×1.25 = 30px 自动跟随）。真机实测修改后中文多行最小行间距 +5.6px。**未改** `US_FEATURE_PRESET`、分页测量/预览、PDF 黄金值。`tests/unit/editor/typography.test.ts` 与 `tests/component/script-editor/editor-surface.test.tsx`（行内 `--sp-line-height=24px`）、`tests/e2e/editor-convert.spec.ts`（间隙 30px / 10px）更新。
- **共享命令契约**：`src/shared/command-catalog.ts` 新增 `view.find`（editor，`Mod+F`）、`view.toggleSceneNavigator`、`view.toggleFocusMode`（app，`Mod+Shift+F`）、`view.zoomIn`/`view.zoomOut`/`view.zoomReset`（app，`Mod+Alt+=` / `-` / `0`）、`view.writingStats`（app）；`src/main/menu/app-menu.ts`「视图」子菜单加入 `commandItem`；`docs/spec/editor-and-shortcuts.md` §2 快捷键表与 §5 规范同步。无新增 IPC、错误码、日志事件、依赖；`.screenplay` 格式不变。
- **Subagent A（查找替换 / 场景导航 / 整场操作）**：
  - core：`src/core/editor-text/find-replace.ts`（`findTextMatches` / `replaceAllInText` / `countTextMatches`）、`src/core/editor-text/scene-ranges.ts`（`computeSceneRanges`，前言不入场范围）。
  - renderer：`search/{matches.ts,find-plugin.ts}`（`findReplacePluginKey`、装饰 `.sp-find-match`/`.sp-find-match-current`、打开/关闭/查询/大小写/上下跳/替换当前/全部替换事务构造器；单事务 `closeHistory`）、`components/FindReplaceBar.tsx`、`commands/registry.ts` 注册 `view.find`；`operations/block-ops.ts`（冻结导出 `collectDocElementIds` / `createUniqueElementIdFactory` / `blockStartPos` / `reorderTopLevelBlocks` / `cloneBlockWithFreshIds` / `buildTextSelectionInBlock`）、`scene-nav/scene-ops.ts`（`moveScene` / `duplicateScene` / `deleteScene` / `moveSceneTo`）、`components/SceneNavigator.tsx`（HTML5 DnD `application/x-screenplay-scene-index`、落点 `before|after` 与 `is-dragging`/`is-drop-target` 反馈、空态、操作按钮 `stopPropagation`）；`EditorSurface` 注册 find 插件、渲染浮层、新增 handle `moveScene`/`duplicateScene`/`deleteScene`/`moveSceneTo`/`scrollToElement`；`workspace-page.tsx` 增加 `sceneNavOpen`、顶栏 `scene-nav-toggle-button`、更多菜单 `scene-nav-menu-item`、`view.toggleSceneNavigator` 分发与 `SceneNavigator` 渲染；`editor.css` 查找高亮/浮层样式，`workspace.css` 场景导航面板样式。
  - 集成期调整：场景导航行改为**两行式**（第一行完整显示场号+标题+字数，第二行常驻上移/下移/复制/删除/拖拽按钮），避免操作按钮挤压场景标题截断或遮挡点击。
- **Subagent B（多选批量 / 粘贴识别 / 写作统计·专注模式·字号缩放）**：
  - 多选批量：`multiselect/{selection.ts,plugin.ts,batch-ops.ts}`（`getSelectedBlockIndices`、`blockMultiSelectPluginKey`、`moveSelectedBlocks`/`deleteSelectedBlocks`/`convertSelectedBlocks`）、`multiselect/components/BatchToolbar.tsx`；`EditorSurface` 注册插件（Shift+点击/跨块选区派生、`sp-block-multi-selected` 装饰、`Esc` 先清多选、只读隐藏工具条）。
  - 粘贴识别：`src/core/import/paste-recognition.ts`（`recognizePastedText` 复用 `parseRoughDraft`）、`paste/{smart-paste.ts,paste-plugin.ts}`（`buildPasteTransaction`；空文档插入 / 整块或跨块替换 / 空块替换 / 光标块后插入；唯一 id、`sceneHeading.number=null`、单事务一步撤销）、`ScriptEditorProps.onNotify` → workspace `pushToast`（「已识别粘贴 N 个元素」）。
  - 统计/目标/专注/字号：`src/core/stats/daily-writing.ts`（`localDateKey` / `emptyDailyWriting` / `normalizeDailyWriting` / `recordDailyWords` / `normalizeDailyGoal` / `DAILY_GOAL_MIN|MAX|DEFAULT`）、`script-editor/preferences.ts`（localStorage 容错读写：`screenplay.editorFontScale` / `screenplay.dailyWordGoal` / `screenplay.dailyWriting`）、`features/project/writing-stats-panel.tsx`（总字数/场数/页数/元素数/今日字数与目标进度/各场字数/空态；目标 50–5000 校验）；`editor-status-bar.tsx` 新增 `writing-stats-button`、`editor-zoom-button`；`workspace-page.tsx` 增加 `statsOpen`/`fontScale`/`dailyGoal`/`dailyRecord`/`focusMode` 状态与 `view.toggleFocusMode`/`view.writingStats`/`view.zoomIn|zoomOut|zoomReset` 分发、今日字数口径（当日首次打开该剧本以当前总字数建基线，后续净增 `max(0, 当前−基线)`，撤销回退不增、跨日重置）、专注模式 `data-focus-mode="true"` 隐藏规则与 `Esc` 退出、字号传 `fontScale`；`editor.css`（多选高亮/批量工具条）与 `workspace.css`（统计面板、专注模式隐藏规则、zoom 按钮）。
  - 集成期修复：① `openScript` 建立当日基线时显式传入新打开的 `${projectId}:${scriptId}`（原实现使用旧 `active` 派生的 `dailyKey`，会把基线记到上一个剧本）；② 专注模式「退出专注模式」按钮改为仅 `focusMode` 时条件渲染（此前依赖 CSS 隐藏，被 `.btn` 规则覆盖导致普通模式也显示），并在专注模式顶栏补充当前剧本标题 `focus-mode-title`、隐藏侧栏开关按钮。
- **测试**：新增单测/组件/E2E 文件清单见 `CHANGELOG.md` Round 9；组件与 E2E 覆盖各功能的撤销、持久化、空态、键盘、中文长段、只读限制、无操作不标脏。
- **协调方验收记录（Round 9 Phase 1）**：
  - `npm run verify`（tsc --noEmit + eslint . + vitest run）：exit 0；ESLint 0 error；Test Files **101 passed (101)**，Tests **791 passed (791)**（基线 85 文件 / 672 用例）。
  - `npm run test:e2e`（build + Playwright，workers=1）：exit 0；**32 passed (1.5m)**（原 22 条全过 + 新增 10 条：find-replace 1、scene-navigator 2、multiselect 3、smart-paste 2、writing-stats 2）；无残留 electron 进程。
  - 真机视觉复核（Electron 真机 + 临时项目，脚本 `%TEMP%\sp-r9-visual\check.mjs`，数据 `%TEMP%\sp-r9-visual\out.json`）：
    - 行间距：`r9-00-lineheight-before-16px.png`（模拟修复前 16px，中文三行动作字形 rect 18.4px，相邻行间距 −2.4px 重叠）、`r9-01-lineheight-24px.png`（24px，行间距 +5.6px 不重叠，行高变量 24px / 字号 12pt，常规间隙 30px / 紧凑间隙 10px）。
    - 查找替换：`r9-02-find-replace.png`（浮层、查询「店员」计数 1 / 2、两处高亮，当前匹配深色）。
    - 场景导航：`r9-03-scene-nav.png`（2 场列表「INT. 便利店 - 夜 185 字」「EXT. 后巷 - 夜 40 字」、当前场高亮、两行式操作按钮完整可见）。
    - 多选批量：`r9-04-batch-toolbar.png`（Shift 点击 3 块，「已选 3 个元素块」工具条、三块高亮）。
    - 粘贴识别：`r9-05-smart-paste.png`（多行中文文本识别为 6 个元素插入末块后、toast「已识别粘贴 6 个元素」、保存状态转为「待保存」后自动保存）。
    - 写作统计：`r9-06-writing-stats.png`（总字数 268 / 场景 3 / 页数 1 / 元素 16、今日字数 43 进度条、每日目标 500 输入与保存、各场字数列表）。
    - 专注模式：`r9-07-focus-mode.png`（仅保留「退出专注模式」、当前标题「夜班」、保存状态；侧栏/底部状态栏/面包屑/更多按钮隐藏；`Esc` 退出恢复）。
    - 字号缩放：`r9-08-zoom-120.png`（120% 时 `--sp-font-size: 14.4pt`、`--sp-line-height: 29px`、按钮「字号 120%」，循环回 100%）。
  - 清理：`test-results/`、`%TEMP%\sp-e2e-*`、视觉复核临时项目与用户数据目录已清理；保留 `%TEMP%\sp-r9-visual\` 截图与 `out.json`。
  - 未完成项（仅后续阶段）：导出互通（FDX/Fountain/DOCX、导出选项、按版本导出）、版本与数据（差异对比、旧版本另存、切换前另存、项目级备份/恢复、回收站、会话恢复、窗口标题）、快捷键自定义与发布（CI/抗抖动/性能基准）——均已在设计文档冻结，本轮无半成品；未执行 `git commit` / `pack:win`。

### J. 分镜创作台与外部分镜导入（文档阶段记录，2026-12-29）

- **冻结设计**：`docs/development/storyboard-workbench-design.md`（§1–§13，模块划分、`.storyboard` 格式、CSV、场次匹配、追加/替换/备份、磁盘布局、图片规则、端口/用例/IPC、UI 与错误处理、测试计划）。本轮文档代理仅依据该冻结设计写文档，代码与测试由并行实现落地。
- **文档改动**：新增 `docs/spec/storyboard.md`（工作台交互、`.storyboard` 字段表与示例、CSV 列说明与模板、场次匹配规则、追加/替换/备份语义、磁盘布局、图片资产规则、损坏/冲突/缺失图片错误处理）；同步 `docs/architecture/overview.md`（`core/storyboard`、`main/storyboard`、`renderer/features/storyboard` 模块条目，`StoryboardRepository` 端口，6 个 `storyboard:*` IPC 通道，主进程分镜存储/备份/图片边界，测试分层）、`docs/product/scope-and-acceptance.md`（本轮范围条目与验收项 17）、`docs/ops/observability.md`（3 个 `STORYBOARD_*` 错误码、分镜链路 13 个 `storyboard.*` 日志事件、分镜隐私边界）、`CHANGELOG.md`、`README.md`。
- **契约要点**：`.storyboard` v1 UTF-8 JSON、确定性序列化与严格解析诊断；CSV 11 列（导出 BOM/CRLF，解析容忍 BOM/换行/列乱序）；场次匹配优先级 ref → title → ordinal → none；`append` / `replace`，`replace` 落盘前自动备份到 `.backup/<scriptId>/storyboards/`，备份失败不覆盖原文件；图片仅存 basename，规则与大小/张数/总量上限见规范；损坏态、冲突粘滞、缺失图片占位均不静默覆盖。
- **待对齐与未完成项**：src 实现、测试夹具（`fake-bridge` / `fake-services` / `application-fakes`）、单元/集成/组件/E2E 由并行实现落地；错误码、事件名、通道名与载荷以代码最终定义为准，`tests/unit/docs/` 一致性测试需在代码合入后核对通过。本轮未运行全量测试、未 `git commit`、未 `pack:win`。

### K. Round 10 实施记录（2026-12-29）｜分镜 P0 效率包 + P1 剧本联动 + 本地 MCP Server

- **冻结设计**：`docs/development/round10-p0p1-mcp-design.md`（§1 约束、§2 P0、§3 P1、§4 MCP、§5 模块拆分与文件所有权、§6 验收清单）。按模块拆分并行落地，UI P0 与 P1 由同一执行者串行完成以避免同一批 UI 文件冲突。
- **M1 核心领域（`src/core/storyboard/`）**：
  - 新增 `stats.ts`（`formatDurationHuman` / `sumShotDuration` / `storyboardDurationStats` / `UNLINKED_DURATION_KEY='unlinked'`）、`filter.ts`（`StoryboardFilter` / `EMPTY_STORYBOARD_FILTER` / `isStoryboardFilterActive` / `matchesStoryboardFilter` / `filterStoryboardView`）、`script-link.ts`（`sceneScriptLines` / `shotSceneStatus`）、`breakdown.ts`（`ShotCandidate` 含 `shotNo` 字段 / `breakdownScene`）、`xlsx.ts`（`serializeStoryboardXlsx` / `parseStoryboardXlsx`，最小 OOXML + `fflate`）、`clipboard.ts`（`parseClipboardShots`）、`print.ts`（`buildStoryboardPrintHtml`）。
  - `operations.ts` 追加 `moveShotsRelative`；`csv.ts` 抽出共享 `storyboardExportRows` 供 CSV/XLSX 同源行构造；`import.ts` 的 `parseStoryboardImport` 接受 `'xlsx'`（走 CSV 文本路径）；`index.ts` 桶导出新模块。
  - 设计取舍：拆镜运镜「移」映射为 `track`（`CAMERA_MOVES` 无 `dolly`）；对白候选 description 取之前最近动作前 16 字或「对白镜头」；`ShotCandidate` 补 `shotNo` 字段以承载剪贴板「镜号」列。
  - 测试：`tests/unit/core/storyboard/{stats,filter,script-link,breakdown,xlsx,clipboard,print}.test.ts`，`operations.test.ts` 追加 `moveShotsRelative` 5 例、`import.test.ts` 追加 xlsx 1 例。
- **M2 契约/IPC/主进程/应用层**：
  - `StoryboardExportFormat = 'storyboard' | 'csv' | 'xlsx'`（shared types/bridge/ipc、application 端口/用例、renderer services 同步）；`storyboard:export` Zod 枚举增 `'xlsx'`。
  - `fs-storyboard-repository.ts`：`pickImport` 白名单加 `.xlsx`（2 MB 上限、`parseStoryboardXlsx` 转 `csvText`，`severity==='error'` 诊断 → `STORYBOARD_IMPORT_UNSUPPORTED`，`.xlsm` 拒绝）；`exportStoryboard` xlsx 时 `Buffer.from(text,'base64')` 解码后二进制 `atomicWriteFile`，文件名强制 `.xlsx`。
  - 测试：`fs-storyboard-repository.test.ts`（xlsx 识别/损坏与 `.xlsm` 拒绝/导出字节一致）、`ipc-contract.test.ts`（三格式合法/非法）、`export-storyboard.test.ts`（xlsx 透传）、`application-fakes.ts` 签名同步。
- **M3/M4 分镜 UI（同一执行者串行 P0 → P1）**：
  - 新增 `use-storyboard-history.ts`（纯状态机工厂 + React 薄包装，深度 50、800ms 同键合并、重置清空）与 `inline-edit.ts`（字段类型/文本取值/`normalizeDuration`）。
  - `StoryboardWorkbench.tsx`：统一 `persist` 入口接入历史；常驻 `.sb-action-bar` 渲染撤销/重做、搜索、景别/运镜/图片筛选、计数、清空、拆镜、粘贴控件（embedded 与非 embedded 均可用且 testid 唯一）；`onStatsChange` 上抛 `totalSec`；多选拖拽集合化走 `moveShotsRelative`；剪贴板粘贴与 `Ctrl/Cmd+V` 拦截（输入控件内不劫持）；PDF/Excel 导出流程（`flush` → 生成 → `exportPdf` / `exportStoryboard`）；新增 `onOpenScriptScene` 透传。
  - `shot-card.tsx`：8 字段内联编辑（`sb-cell-<field>` / `sb-inline-<field>`，独立 `InlineEditor` 子组件挂载即初始化）；`shot-inspector.tsx`：`sb-script-excerpt`（40 行上限/空态）与 `sb-script-jump-button`；新增 `storyboard-breakdown-dialog.tsx`（`sb-breakdown-*`）。
  - `pages/storyboard/storyboard-page.tsx`：embedded 顶栏 PDF/Excel 按钮、底栏 `sb-duration-summary`、`onOpenScriptScene` 透传；`workspace-page.tsx`：`handleOpenScriptScene`（`flushStoryboardGate` 失败留原页 → `setWorkspaceMode('script')` → rAF 最多 10 帧重试 `scrollToElement`）。
  - 集成期修正 E2E：撤销测试改为「新增镜头后撤销可用、重做不可用」（新建镜头按规格进入历史）；时长测试显式设置 4s + 2s 汇总 6s（`createShot` 默认时长 0）；剧本联动首行断言改为场次标题行且原文含动作行。
- **M5 MCP Server（`src/mcp/**` + `scripts/build-mcp.mjs`）**：
  - `protocol.ts`（行帧/版本协商/响应构造）、`errors.ts`（`NOT_FOUND`/`CONFLICT`/`INVALID_INPUT`/`PARSE_FAILED`/`READ_ONLY`/`UNKNOWN_TOOL`/`FILE_EXISTS`/`WRITE_FAILED`）、`ids.ts`、`project.ts`（项目绑定、stamp 读取、冲突校验、原子写、备份、导出、路径安全）、`tools.ts`（16 工具 Zod 校验 + JSON Schema + 处理器）、`server.ts`（串行 Promise 队列 + stdio）、`main.ts`（CLI/env）。
  - 构建：`scripts/build-mcp.mjs` esbuild（node/cjs/node22/bundle，alias `@core/@application/@shared`）→ `dist/mcp/server.cjs`；`package.json` scripts 增 `build:mcp`/`mcp` 并串联进 `build`；`scripts/pack-app.mjs` 断言 `dist/mcp/server.cjs`；`tsconfig.json`/`vitest.config.ts` 增 `@mcp/*` 别名。
  - 工具数量以设计 §4.3 表格为准共 16 个；设计文档文字中的「17 个」为笔误，按表逐行实现。
  - 测试：`tests/unit/mcp/protocol.test.ts`（15 例）、`tests/integration/mcp-server.test.ts`（30 例，子进程 stdio 全工具落盘/冲突/只读/路径穿越/备份/三格式导出/`FILE_EXISTS`）。
- **集成期新增（组织者）**：为剪贴板粘贴补齐主进程 IPC `clipboard:read-text`（`shared/ipc.ts`、`main/ipc/contract.ts`、`handlers.ts` 依赖 `readClipboardText`、`main.ts` 用 Electron `clipboard.readText()` 并支持 `SCREENPLAY_E2E_CLIPBOARD_TEXT` 覆盖、`preload.ts`/`shared/bridge.ts` 暴露 `clipboard.readText`、`renderer/services/services.ts` 提供 `readClipboardText()`：有 bridge 走 IPC，无 bridge 回退 `navigator.clipboard`；`fake-bridge` 增 `clipboardReadText` 覆盖与默认记录）；`ipc-contract.test.ts` 增 `VALID_PAYLOADS` 与路由断言。
- **文档**：新增 `docs/spec/mcp-server.md`；同步 `docs/spec/storyboard.md` §14、`docs/architecture/overview.md`、`docs/product/scope-and-acceptance.md`（验收 18–20）、`docs/ops/observability.md` §9、`README.md`、`CHANGELOG.md`。
- **协调方验收记录（Round 10）**：
  - `npm run verify`（typecheck + eslint + vitest）：exit 0；Vitest **124 files / 1071 tests passed**。
  - `npm run build`：exit 0；产出 `dist/renderer`、`dist/main/main.cjs`、`dist/preload/preload.cjs`、`dist/mcp/server.cjs`（约 888 KB）。
  - `npx playwright test tests/e2e/storyboard.spec.ts`：**20 passed**（原 10 + P0 5 + P1 5）。
  - `npx playwright test` 全量：**53 passed (3.0m)**，无回归。
  - 未改 `.screenplay` / `.storyboard` 格式、CSV 列定义、美式版式预设与分页/PDF 黄金值；未新增 npm 依赖；未执行 `git commit`；按要求未执行 `npm run pack:win`。
- **已知边界/偏离**：
  - 剪贴板 `Ctrl/Cmd+V` 在非输入控件聚焦时于 keydown 一律 `preventDefault` 后异步读取解析（单行纯文本按单列候选模式尝试解析），输入控件内不拦截。
  - 拆镜对话框未提供备注列编辑（候选 `note` 原样保留）。
  - MCP 导入不复制/校验图片资产文件（仅校验 `image` 文件名合法性）；MCP 损坏分镜在 `list_storyboards` 中 `exists:true` 但标题/计数置空，读取/写入返回 `PARSE_FAILED`。
  - MCP 工具数量按设计表为 16 个；`pack:win` 未在本轮执行（`pack-app.mjs` 已断言收录 `dist/mcp/server.cjs`）。

## L. Agent Phase 0–2 实施记录（2026-12-29）

### L.1 范围

主进程内置 Agent 无头能力层与运行时：OpenAI 兼容 Provider、配置/密钥/会话存储、审批状态机、结构化 Diff 与上下文预算；复用本地 MCP 同一套工具目录。Phase 3（剧本结构化编辑）与 Phase 4（维护硬化）不在本轮。

### L.2 后端落盘

- **共享契约（`src/shared/agent.ts`）**：配置公开视图、会话/消息/工具调用摘要、审批请求、结构化 Diff、`AgentEvent` 事件并集、IPC 入参/返回类型；`AGENT_PROVIDER_ID`、`AGENT_APPROVAL_MODE`、默认步数与步数上限常量。
- **纯策略（`src/core/agent/`）**：`approval-policy.ts`（read 自动、write/destructive/export 逐次批准、`import_storyboard` replace 升级 destructive、取消判定）、`context-budget.ts`（首尾保留 + 截断标记 + 短哈希、工具结果裁剪、循环引用回退）、`diff.ts`（新增/删除/修改/移动、标题变更、时长统计、省略计数、导出 Diff）、`prompt.ts`（系统提示词与提示词版本）。
- **主进程运行时（`src/main/agent/`）**：`runtime.ts`（单飞运行、模型循环、干跑提议、审批挂起、stamp 复核、落盘、取消/失败/步数上限收敛）、`config-store.ts`（非敏感配置原子写、非法值回退）、`secret-store.ts`（safeStorage 加密落盘、不可用仅内存）、`session-store.ts`（Zod 严格校验、损坏跳过、`running`/`pending`/待决工具调用归一化为 interrupted）、`event-bus.ts`、`sse.ts`（SSE 解析 + tool_calls 增量累积）、`tool-execution.ts`（提议、批准执行、结果摘要、stamp 提取）、`providers/errors.ts`（错误分类）、`providers/openai-compatible.ts`（流式 Provider + 连接测试）。
- **端口**：`src/application/agent/ports/chat-model.ts`（`ChatModel.streamChat` 与流式事件类型）；错误码与文案复用 `src/shared/errors.ts`、`application/errors/user-messages.ts`。

### L.3 测试

- **单元（`tests/unit/agent/`）**：`sse.test.ts`（CRLF/多行 data/跨块/注释/flush、工具调用增量拼接与排序）、`approval-policy.test.ts`（风险分级、replace 升级、无自动批准开关）、`context-budget.test.ts`（首尾保留/标记/哈希/短文本、结果裁剪与循环引用回退）、`diff.test.ts`（增删改移/标题/时长/省略/导出/动作描述）、`stores.test.ts`（配置默认与非法回退、会话解析与中断归一化、密钥加密落盘不含明文/清除/不可用仅内存）、`tool-execution.test.ts`（结果摘要、会话摘要、stamp 提取）。
- **集成（`tests/integration/`）**：`agent-mock-http.test.ts`（本地回环 OpenAI 兼容 mock：流式文本、tool_calls 增量拼接、401/403/429/500、超时、非法响应、外部 AbortError、连接测试成功/鉴权/缺 choices）；`agent-runtime.test.ts`（真实运行时 + 临时项目夹具：只读问答无写盘、写审批前零写盘、批准落盘 + 备份 + `document-changed`、拒绝、stale、取消、步数上限、会话重启恢复、401/429/超时错误码映射与日志白名单）。

### L.4 文档

- 新增 `docs/spec/agent.md`（目标/非目标、模块边界、Provider 协议与错误映射、风险表、审批/stamp/备份/上下文预算、配置密钥隐私、会话存储、IPC 通道、日志白名单、测试验收）。
- 新增 `docs/architecture/decisions/ADR-0006-agent-runtime.md`（主进程编排 + Provider 适配器 + 逐次审批的背景、备选、决定与后果）。
- 同步 `docs/ops/observability.md`（§2.8 Agent 事件白名单、`AGENT_*` 错误码表与触发场景）、`docs/architecture/overview.md`（模块地图、Agent IPC 通道与事件、测试分层）、`docs/product/scope-and-acceptance.md`（验收 23）、`docs/development/agent-feature-design.md`（末尾实施结果与取舍）、`README.md`、`CHANGELOG.md`。

### L.5 实施结果与取舍要点

- 首版 Agent 开关默认启用（`enabled: true`），与早期设计稿「默认关闭」不同；隐私说明未确认前运行返回 `AGENT_NOT_CONFIGURED`，开关可在设置中关闭。
- `breakdown_scene` 不写盘（只产出候选），但按 `write` 风险进入审批。
- 导出工具与 `import_storyboard` replace 模式按 destructive/export 策略逐次批准；首版无自动批准开关。
- Phase 0–2 只开放分镜写操作；剧本结构化编辑留待 Phase 3。

## M. 插件系统 Phase 0–2 实施记录（2026-12-29）

### M.1 范围

主进程门面隔离的受控插件系统：内置声明式 / 本地声明式 / 进程型三类扩展；插件报告、Agent 技能提示、Agent 只读工具；安装预览、权限二次确认、启停、卸载、回滚、报告按页面过滤；killSwitch 硬关闭。开放写权限、联网、密钥读取、市场与远程分发不在本轮。

### M.2 分工与落盘

- **共享契约（`src/shared/plugins.ts`，A 负责）**：线类型、权限文案、ID / 协议常量、错误码并集；`src/shared/agent.ts` 工具调用摘要增加可选 `source`。
- **端口与纯策略（B/C 负责）**：`src/application/plugins/plugin-contracts.ts`（`PluginService` / `PluginAgentExtensions`）、`src/core/plugins/`（清单校验、报告节点白名单、内置声明式规则）、`src/main/plugins/`（门面、管理器、进程宿主 JSON-RPC NDJSON、报告服务、工具适配器、内置插件）。
- **D 后端接线**：`src/application/project-workspace/tool-catalog.ts`（工具定义增加可选 `source`）；`src/core/agent/prompt.ts`（`buildSystemPrompt` 接受插件技能，空参保持原提示词不变，非空追加白名单技能段落并截断）；`src/main/agent/runtime.ts`（运行开始实时取技能/工具、去重合并、allTools 查找、summary 写入来源、`PLUGIN_*` 错误不被映射为 `SYSTEM_UNEXPECTED`）；`src/main/agent/session-store.ts`（Zod 可选 `source`）；`src/main/main.ts`（构造门面、注入 Agent 运行时与 deps、`before-quit` dispose）。
- **D 渲染层（`src/renderer/features/plugins/`）**：Provider/共享 store、顶栏入口、管理对话框、安装预览、权限确认、卸载、详情、报告安全视图；Agent 面板技能徽标与工具卡片来源徽标；剧本编辑台与分镜页顶栏接线。

### M.3 测试

- **组件（`tests/component/plugins/plugins-dialog.test.tsx`）**：入口与 killSwitch 隐藏、分组、状态徽章、总开关、停用、待确认权限二次确认、预览权限与令牌、卸载数据选项、回滚、详情、报告按页面过滤、报告安全渲染（HTML 转义、无 `script`/`img`）、错误横幅。
- **E2E（`tests/e2e/plugins.spec.ts`）**：内置报告与技能徽标随启停；声明式安装跑报告后卸载且项目文件未变；进程工具注入 Agent 目录、停用后移除；killSwitch 隐藏入口且主界面可读。
- **集成**：管理器/状态/进程宿主/报告/工具适配器与 Agent 运行时注入移除由 `tests/integration/plugins-*.test.ts` 覆盖；可观测性契约 `tests/unit/docs/observability.test.ts`。

### M.4 文档

- 新增 `docs/spec/plugins.md`（分层、清单字段、权限表、贡献点、存储与状态、进程协议、安全限制、错误码、UI testid、兼容策略、测试矩阵）。
- 新增 `docs/architecture/decisions/ADR-0007-plugin-system.md`（三层扩展 + 门面隔离 + 白名单报告视图的背景、备选、决定与后果）。
- 同步 `docs/ops/observability.md`（插件事件白名单与 `PLUGIN_*` 错误码）、`docs/architecture/overview.md`（插件模块地图与 `plugins:*` 通道）、`docs/product/scope-and-acceptance.md`（验收 24）、`README.md`、`CHANGELOG.md`。

### M.5 取舍要点

- 首版权限仅 `project:read`；插件工具固定 `read`，不进入人工审批链路。
- 进程插件输出经白名单节点校验，渲染层全部 React 文本节点，不使用 HTML 注入。
- 插件技能作为不可信领域提示追加在系统规则之后，不覆盖既有系统规则。
- killSwitch 由管理器内部读取 `SCREENPLAY_DISABLE_PLUGINS`；`SCREENPLAY_E2E_PICK_PLUGIN` 供 E2E 选择本地夹具。


## N. 回收站恢复 + 原生 `.screenplay` 导入实施记录（2026-12-31）

### N.1 范围与分工

- **共享契约（Organizer）**：`src/shared/types.ts` 新增 `TrashedProjectSummary` / `TrashedScriptSummary`，`DraftFilePayload.format` 增加 `'screenplay'`；`src/shared/file-name.ts` 新增 `isSafeScriptTrashFileName` / `isSafeTrashedProjectId`；`src/core/trash/trash-names.ts` 纯解析；4 个 IPC 通道（`project:list-trashed` / `project:restore-trashed` / `script:list-trashed` / `script:restore-trashed`）贯通 `shared/ipc`、main `contract`/`handlers`、preload、`shared/bridge`、application ports/use-cases、renderer IPC 适配器、`use-cases` 绑定与 `tests/fixtures/*` 假实现；4 个回收站用例与脱敏日志事件。
- **A（`.screenplay` 导入修复）**：`main/import/{main-draft-picker,draft-file}.ts`、`core/import/{draft-types,normalize,index,screenplay-draft}.ts`、`renderer/features/project/import-draft-dialog.tsx`、`workspace-page.tsx` 导入分支与对应单测/组件/E2E。
- **B（项目回收站）**：`main/project-registry/project-trash-index.ts`、`fs-project-catalog.ts` 回收站列/恢复与历史扫描、`main.ts` 注入 `<userData>/trash-index.json`、`welcome-page.tsx` + `project-home.css` 回收站入口/对话框、索引单测/目录集成/组件/E2E。
- **C（剧本回收站）**：`main/persistence/fs-project-repository.ts` 的 `listTrashedScripts`/`restoreTrashedScript`、`renderer/features/project/script-trash-dialog.{tsx,css}`、`workspace-page.tsx` 侧栏底部入口与接线、解析单测/仓库集成/组件/E2E。
- **Organizer 集成**：统一契约、补充 `tests/unit/application/project/trash-recovery.test.ts`、更新文档、运行全量门禁。

### N.2 关键实现与取舍

- 回收索引 `<userData>/trash-index.json`：`schemaVersion: 1`，原子写 + 串行 Promise 链，缺失/损坏/schemaVersion 不符/非法条目回退空表；`trashProject` 移动成功后再写索引（索引写失败不撤销已完成的移动）；不写项目内文件、不记录路径日志。
- 项目回收列表合并索引与注册表父目录 `.trash` 历史扫描（`parseProjectTrashName` 推断，`legacy_<sha256 前 24 位>` 作为合法 id）；损坏 `project.json` 显示为不可恢复；索引条目与历史条目按 `deletedAtMs` 降序、`name` 升序排序，返回摘要不含绝对路径。
- 项目恢复：校验源位于父目录 `.trash` 内、`originalDir` 为父目录直接子目录且 `project.json` 合法；目标冲突自动 `<原文件夹名>-恢复` / `-恢复-2`…；注册失败回滚移动并保留索引；成功后重新注册并移除索引（历史条目无索引不动）。
- 剧本回收：扫描 `<项目>/.trash`，`isSafeScriptTrashFileName` + `parseScriptTrashName` 双重过滤（仅安全 `.screenplay` 普通文件），时间优先 base36 stamp 否则 mtime；恢复移回 `scripts/`，冲突 `<base>-恢复.screenplay` / `-恢复-2.screenplay`…（保持长度上限），回读并返回 `ScriptSummary`；不切换当前文档、不触发离开保护。
- `.screenplay` 导入：主进程只做字节读取与文本解码（沿用 UTF-8/UTF-16/GB18030 探测、2 MB 上限、NUL/空拦截）并回传 `format: 'screenplay'`；核心 `convertScreenplayToDraft` 调 `parseScreenplay` 转换元素（保留 kind/text/顺序/标题/统计，`sourceLine` 按标签回标、confidence=1），失败返回可读消息且不回退粗稿解析；预览标签「纸游剧本（.screenplay）」；确认仍走既有 `importDraft`。

### N.3 测试与实跑结果

- 单元/集成/组件/E2E 覆盖见 `docs/spec/trash.md` §7、`docs/spec/draft-import.md` §12 与 `CHANGELOG.md`。
- `npm run verify`：typecheck + eslint + Vitest **153 文件 / 1407 用例**全绿（lint 0 error，2 条既存 `agent-panel` 告警）。
- `npm run build`：renderer / main+preload / MCP 全部成功。
- 全量 Playwright E2E：**69 条全部通过（3.7m）**，含新增 `tests/e2e/project-trash.spec.ts`、`tests/e2e/script-trash.spec.ts`、`tests/e2e/import-draft.spec.ts` 原生 `.screenplay` 用例及原粗稿 3 条回归、分镜/版本/插件/Agent 等既有回归。

### N.4 文档

- 新增 `docs/development/trash-recovery-design.md`、`docs/spec/trash.md`；更新 `docs/spec/draft-import.md`（§12）、`docs/architecture/overview.md`、`docs/ops/observability.md`、`docs/product/scope-and-acceptance.md`（验收 26/27）、`README.md`、`CHANGELOG.md`。

# Round 10：分镜 P0 + P1 优化与 MCP 外部调用设计

> 状态：待实现（冻结设计）。范围：上一轮评审中 P0（效率包）与 P1（剧本-分镜联动）全部条目，以及面向外部 Agent 的本地 MCP Server。`.screenplay` 格式、`.storyboard` 文件格式与排版黄金值保持不变；不新增运行时依赖（复用 `zod`、`fflate`、`esbuild`）。

## 1. 目标与非目标

### 目标

1. **P0 效率包**
   - 分镜撤销 / 重做（覆盖所有分镜编辑操作）。
   - 表格内联编辑（不依赖右侧面板即可改字段）。
   - 分镜搜索与筛选（按文本、景别、运镜、是否有图）。
   - 时长统计（总时长、场均时长、每场时长、每镜时长显示，异常时长仍按既有校验）。
   - 分镜 PDF 导出（可打印分镜表，含缩略图与镜头信息）。
2. **P1 剧本-分镜联动**
   - 单镜头查看所属场次剧本原文，并可跳转到剧本编辑台对应场次。
   - 规则化“剧本拆镜”辅助：从剧本场次生成候选镜头，预览勾选后批量插入。
   - Excel `.xlsx` 导入 / 导出；剪贴板多行批量粘贴为镜头。
   - 多选镜头拖拽：整组拖拽同组排序、跨场插入（保持相对顺序）。
3. **MCP Server**
   - 本地 stdio MCP Server，外部 Agent 可通过工具读取项目/剧本、读写分镜、生成候选镜头、导入导出分镜，不需要启动 Electron UI。

### 非目标（本轮不做）

- 不修改 `.screenplay`、`.storyboard` 数据模型与校验规则（镜头状态/角度/转场等生产字段留待后续版本）。
- 不做云同步、多人协作、AI 生成关键帧、图片长图 PNG 导出。
- MCP 不提供剧本写入与 Electron 原生对话框调用；MCP 只读剧本、读写分镜、导出到项目 `exports/`。
- 不新增 npm 运行时依赖。

---

## 2. P0 规格

### 2.1 撤销 / 重做

- 作用域：同一分镜文件加载后的编辑会话；最大历史深度 50 步，超出丢弃最旧。
- 覆盖操作：新建、插入（间隙/右键/`+`）、复制、删除、上下移、场景/镜号/文本/图片等字段修改、拖拽、跨场移动、批量移动/删除、重排镜号、分镜标题修改、拆镜批量插入、剪贴板粘贴。
- 合并规则：连续输入同一字段、同一镜头的文本修改在 800ms 内的多次 `updateShot` 合并为 1 条历史；其余每次 `persist` 为 1 条。
- 不入历史：首次加载、重新加载、损坏重建、导入（追加/替换）直接重置历史为空栈。
- 撤销/重做通过 `persist(previous/next)` 走现有自动保存与冲突逻辑；若处于 `conflict` 状态允许产生本地变更并继续提示冲突，不静默覆盖磁盘。
- 键盘：`Ctrl/Cmd+Z` 撤销，`Ctrl/Cmd+Shift+Z` 与 `Ctrl/Cmd+Y` 重做；当焦点位于分镜内 `<input>/<textarea>/<select>` 时，不劫持原生文本撤销（`Ctrl+Z` 交给输入框）；内联编辑输入框内同理。
- 工具栏按钮：`sb-undo-button`（撤销）、`sb-redo-button`（重做），带 `disabled` 与 `title`（含快捷键提示）；无历史时禁用。
- 建议实现：`src/renderer/features/storyboard/use-storyboard-history.ts` 或等价 hook，对外暴露 `record(prev,next)`、`undo()`、`redo()`、`canUndo`、`canRedo`、`reset()`；状态快照只读复用 `Storyboard` 对象，不深拷贝。

### 2.2 表格内联编辑

可内联编辑列：镜号、镜名、景别、运镜、时长、画面内容、台词/声音、备注。图片仍通过右侧编辑面板选择/移除。

- 进入编辑：双击单元格进入；已选中行上按 `Enter` 进入首个可编辑单元格（镜号）；景别/运镜也可直接使用下拉编辑。
- 输入控件：
  - 单行：镜号、镜名（`<input>`）；时长（`<input type="number">` 或文本，提交时按 0..3600 规范化）；景别、运镜（`<select>`）。
  - 多行：画面内容、台词/声音、备注（`<textarea>`，高度自适应或固定 2 行）。
  - 提交：单行 Enter / blur；多行 `Ctrl/Cmd+Enter` / blur；景别/运镜 change 即提交；Esc 取消并恢复原值。
  - 打开编辑时 `stopPropagation`，不触发行点击/拖拽；编辑中行仍保持选中并显示右侧面板同步更新。
  - 空值合法（镜号空、镜名空、文本空显示占位）；时长为空按 0；超过 3600 截断 3600，负数归 0，非数字不提交。
- test id：单元格容器 `sb-cell-<field>`；编辑控件 `sb-inline-<field>`（field ∈ `shotNo|title|shotSize|cameraMove|durationSec|description|dialogue|note`）。
- 右侧面板保留，双向一致；内联提交进入撤销历史（文本连续输入合并）。

### 2.3 搜索与筛选

视图状态，不写入文件、不进入撤销历史。

- 工具栏搜索框：`sb-search-input`，placeholder「搜索镜名 / 画面 / 台词 / 备注 / 镜号」，按输入即时过滤（大小写不敏感；trim 后为空表示不过滤）。
- 筛选下拉：
  - 景别 `sb-filter-size`：全部 / 各景别中文标签。
  - 运镜 `sb-filter-move`：全部 / 各运镜中文标签。
  - 图片 `sb-filter-image`：全部 / 有图 / 无图。
- 过滤按镜头行字段判定；表格只显示匹配镜头；没有匹配镜头的场次分组在过滤态隐藏；全部不匹配时显示空态 `sb-filter-empty`「没有符合条件的镜头」。
- 过滤态下左侧场次栏计数保持总镜头数；顶部或底栏显示 `sb-filter-summary`：`显示 X / Y 镜`；提供 `sb-filter-clear-button` 清空搜索与筛选。
- 新建/插入/导入仍可用；新建镜头若被当前筛选隐藏，仍选中它并在右侧面板显示，不强制清空筛选。

### 2.4 时长统计

- 新增纯函数模块 `src/core/storyboard/stats.ts`：
  - `formatDurationHuman(totalSec: number): string`：`0 秒`、`45 秒`、`1 分 05 秒`、`1 小时 02 分 03 秒`（秒补零；负数/非有限数按 0）。
  - `sumShotDuration(shots): number`；`storyboardDurationStats(view): { totalSec, linkedSec, unlinkedSec, sceneDurations: ReadonlyMap<string, number> }`（分组 key 使用 `sceneId` / `unlinked`；空组 0）。
- 展示：
  - 底栏/状态栏在 `N 镜 · M 场` 旁显示 `总时长 <human>`（test id `sb-duration-summary`）。
  - 场次分组标题行计数改为 `N 镜 · <human>`（仍包含 `N 镜`，不破坏现有断言；test id `sb-scene-group-duration`）。
  - 右侧编辑面板显示当前镜头 `时长` 输入（已有）与全片总时长不重复要求。
- 导出 CSV / `.storyboard` 文件格式不变；PDF 中显示总时长与每场时长。

### 2.5 分镜 PDF 导出

- 工具栏新增 `sb-export-pdf-button`「导出 PDF」。
- 纯函数模块 `src/core/storyboard/print.ts`：`buildStoryboardPrintHtml(input: { screenplay, storyboard, assets: ReadonlyMap<string,string> }): string`，输出自包含 HTML（内联 CSS，不含脚本），要求：
  - A4 横向；页边距 ~12mm；标题 + 剧本名 + 导出统计（总镜数 / 总时长 / 场次数）。
  - 按场次分组：场号/场景标题/本场镜头数/本场时长；每镜一块，含镜号、镜名、景别、运镜、时长、画面内容、台词/声音、备注、可选缩略图（`assets` 提供 dataURL；缺失/无图显示占位）。
  - 所有用户文本做 HTML 转义；`break-inside: avoid` 避免镜头跨页撕裂；字体使用系统无衬线/宋体回退，不引用外链。
  - 转义与空值处理；输出体积不超过现有 `export:pdf` 上限 30MB（图片仅 dataURL 时正常）。
- 渲染层调用现有 `services.useCases.exportPdf({ html, suggestedFileName })`，文件名 `${分镜标题}.pdf`（沿用现有文件名净化思路）；用户取消不报错；失败/成功 toast 与日志沿用 `exportPdf` 用例，不新增 IPC。E2E 通过 `SCREENPLAY_E2E_SAVE_DIR` 验证生成 `.pdf` 文件且以 `%PDF` 开头。
- 导出前先 `flush()` 当前保存，与既有导出流程一致。

---

## 3. P1 规格

### 3.1 剧本原文联动与跳转

- 新增纯函数 `src/core/storyboard/script-link.ts`：
  - `sceneScriptLines(screenplay, sceneRef): readonly { kind: ElementKind; text: string }[]`：返回该 `sceneHeading` 及其后至下一个 `sceneHeading` 之前的元素（含 sceneHeading 本身），空场返回仅标题；`sceneRef` 为 null/不存在返回 `[]`。
  - `shotSceneStatus(screenplay, shot): 'linked' | 'missing' | 'unlinked'`（可复用 view 分组信息；`sceneRef===null` 为 `unlinked`，找不到标题为 `missing`）。
- 右侧编辑面板：
  - 新增「剧本原文」折叠区 `sb-script-excerpt`，显示 `sceneScriptLines` 文本（按元素类型前缀或换行呈现；最多显示 40 行并提示省略）；空时显示「该镜头未关联剧本场次」。
  - 显示跳转按钮 `sb-script-jump-button`「定位到剧本」；仅 `linked` 可用；`unlinked/missing` 禁用并给 title 说明。
- 跨页跳转：`StoryboardPage` / `StoryboardWorkbench` 新增可选 prop `onOpenScriptScene?: (sceneId: string) => void | Promise<void>`；`workspace-page.tsx` 提供实现：
  1. 先 `flushStoryboard()` / 等分镜落盘；失败则 toast「分镜尚未保存，已取消切换」并留在分镜页；
  2. 切换 `workspaceMode` 为 `script`；
  3. 等编辑器挂载后调用 `editorRef.current?.scrollToElement(sceneId, true)`（已有方法，可 `requestAnimationFrame` / 短延迟）。
- 跳转不改变当前打开剧本与自动保存状态。

### 3.2 规则化剧本拆镜

- 纯函数 `src/core/storyboard/breakdown.ts`：
  - `breakdownScene(screenplay, sceneRef): readonly ShotCandidate[]`，`ShotCandidate` 字段：`sceneRef, sceneTitle, sceneOrdinal, title, shotSize, cameraMove, durationSec, description, dialogue, note`（不含 id/图片）。
  - 确定性规则（按场景内元素顺序）：
    - `action`：每个非空 action 元素生成 1 个候选；`description` 取原文（trim），`title` 取前 16 个字符 + `…`（空则「动作镜头」），`shotSize` 依据文本关键词推断：`特写`→`closeUp`、`近景`→`mediumCloseUp`、`中景`→`medium`、`全景/远景`→`full`、`空镜`→`empty`，否则 `medium`；`cameraMove` 依据关键词：`推`→`push`、`拉`→`pull`、`摇`→`pan`、`移`→`dolly`、`跟`→`follow`、`升/降`→`crane`、`环绕`→`orbit`，否则 `static`；`durationSec` 默认 3（若文本包含秒数如「4秒」可解析为 4，范围 1..60）。
    - `dialogue`：生成 1 个候选，`description` 取该对白前最近一条 `action` 的前 16 字或「对白镜头」，`dialogue` 取原文，`title`「对白镜头」，`shotSize:'closeUp'`，`cameraMove:'static'`，`durationSec:3`。
    - 其它元素（character/transition/parenthetical 等）不单独生成候选。
    - 单个场景候选上限 50；整份剧本上限 `STORYBOARD_LIMITS.maxShots`；超出截断。
  - `candidateToShotInput`（可选内部）：渲染层用 `services.ids.nextShotId()` + `createShot` + 定位插入，保证走现有领域逻辑。
- 工具栏新增 `sb-breakdown-button`「剧本拆镜」，打开对话框 `sb-breakdown-dialog`：
  - 场次选择 `sb-breakdown-scene-select`（默认当前左侧选中场次；无场景禁用按钮并说明）。
  - 预览候选列表 `sb-breakdown-row`：每行复选框 `sb-breakdown-checkbox` + 候选字段编辑（镜名/景别/运镜/时长/画面/台词）；默认全选。
  - 确认 `sb-breakdown-confirm-button`：把勾选候选按顺序插入所选场次现有镜头之后（同一场末），生成新 id、使用 `createShot` + `reorderShot` 或一次性构造后校验；一次 `persist` 记为 1 条撤销历史；选中首个新镜头；toast「已添加 N 个镜头」；无勾选按钮禁用；取消/关闭不改数据。
  - 只生成候选与插入，不修改剧本。

### 3.3 Excel `.xlsx` 导入 / 导出

- 纯函数 `src/core/storyboard/xlsx.ts`（复用 `fflate` 的 `zipSync` / `unzipSync`；不引第三方 xlsx 库）：
  - `serializeStoryboardXlsx(screenplay, storyboard): Uint8Array`：生成最小合法 OOXML `.xlsx`（`[Content_Types].xml`、`_rels/.rels`、`xl/workbook.xml`、`xl/_rels/workbook.xml.rels`、`xl/worksheets/sheet1.xml`、可选 `xl/sharedStrings.xml` 或使用 `inlineStr`）。首个工作表名「分镜」，表头与 CSV 完全一致（11 列），行顺序同 CSV 导出（按视图分组顺序），枚举输出中文标签，时长输出数字，空值空串。XML 必须正确转义；不需要样式/列宽。
  - `parseStoryboardXlsx(bytes: Uint8Array): { csvText: string; diagnostics: readonly StoryboardImportDiagnostic[] }`：只读第一个工作表；支持 `sharedStrings`、`inlineStr`、数值单元格、空单元格；按单元格引用解析列（A..K）；输出与 CSV 等价的文本（RFC4180 转义），后续复用 `parseStoryboardCsv` 的列映射与行校验；无法解析/无工作表/超限（沿用导入文件 2MB 限制在读取前检查）返回诊断 `XLSX_PARSE_FAILED`（新增诊断码或复用现有文件级诊断，需在 spec 记录）；公式单元格读取缓存值 `v`，没有缓存值视为空。
- 导入链路：
  - 现有 `StoryboardImportPayload.format` 扩展为 `'storyboard' | 'csv' | 'xlsx'`；主进程 `pickImport` 对话框增加 `.xlsx` / `xlsm` 不接受；读取字节后调用 `parseStoryboardXlsx` 转成 `csvText` 返回（`text` 传转换后 CSV；`format:'xlsx'`）；文件字节超 2MB 拒绝。同目录图片复制规则保持：xlsx 的 `图片` 列引用同目录图片文件名。
  - 渲染层 `parseStoryboardImport` 对 `format:'xlsx'` 走 `parseStoryboardCsv(text)`；预览/场次匹配/追加/替换/备份复用现有对话框。
- 导出链路：
  - `StoryboardExportFormat` 扩展 `'storyboard' | 'csv' | 'xlsx'`；工具栏新增 `sb-export-xlsx-button`「导出 Excel」；渲染层用 `serializeStoryboardXlsx` 生成 Uint8Array 后 base64 编码，调用 `exportStoryboard({ fileName, format:'xlsx', text: base64 })`；主进程仓库 `exportStoryboard` 在 `format:'xlsx'` 时先 base64 解码再写二进制（安全文件名/扩展名 `.xlsx` 强制）；其它格式仍按 UTF-8 文本写。IPC contract / 端口类型同步扩展，测试覆盖。
  - `docs/spec/storyboard.md` 与导入模板说明同步。

### 3.4 多选镜头拖拽

- 现有 `dragShotId` 状态扩展为拖拽集合：
  - 若 `onDragStart` 来源镜头在 `multiSelected` 中且多选数量 ≥1，则拖拽集合 = 按当前视图顺序排列的 `multiSelected` 中存在的镜头 id 数组；否则集合 = `[shot.id]`。
  - `dataTransfer.setData(DND_MIME, JSON.stringify(ids))`（兼容单 id 的解析：若旧格式纯字符串则单元素）；`dataTransfer.effectAllowed='move'`。
  - 所有被拖拽行加 `is-dragging`（半透明）；目标行显示 `before/after` 朱砂插入线；`drop` 时若目标属于拖拽集合则忽略。
- 新增核心纯函数 `moveShotsRelative(storyboard, shotIds, targetShotId, position, nowMs): Storyboard | null`：
  - 目标不存在、shotIds 为空、包含目标自身、或没有有效源时返回 `null`。
  - 取出有效源镜头（去重、保持输入顺序），从数组中移除；以剩余数组中的目标镜头为锚点，按 `before/after` 一次插入整组，保持源镜头相对顺序。
  - 目标镜头所在场次与源镜头场次不同（跨场）时：每个源镜头更新为目标镜头所在场次的 `sceneRef/sceneTitle/sceneOrdinal`，镜号为空或与目标组剩余镜头冲突时按目标组顺序重新补号（与 `reorderShot` 跨场规则一致）；同组重排保持原镜号。
  - 目标场次为空（sceneRef 合法）时同组按 ref 判断；未关联组按 `sceneRef===null` 或失联归组规则与现有视图一致。
- 单击拖拽行为不变；多选拖拽后保留 `multiSelected`；一次拖拽 = 一条撤销历史。
- 组件与 E2E 各补测试：多选 2 镜同组重排、多选跨场插入、相对顺序与镜号冲突。

### 3.5 剪贴板批量粘贴

- 纯函数 `src/core/storyboard/clipboard.ts`：`parseClipboardShots(text: string): { candidates: readonly ShotCandidate[]; diagnostics: readonly string[] }`：
  - 支持 Excel 复制的 TSV（制表符分隔）与逗号分隔 CSV；首行若匹配表头（与 CSV 表头同名列或 11 列无表头）则映射；支持部分列时至少包含 `画面描述` 或 `镜名`；每行对应一个候选，枚举支持中文/英文代码；时长默认 3，超过校验报诊断；空行跳过；上限 200 行。
  - 若输入为纯文本多行（无制表符/逗号分隔），每行作为 `description` 一个候选。
- UI：
  - 工具栏新增 `sb-paste-shots-button`「粘贴镜头」；也可在分镜页非输入控件聚焦时按 `Ctrl/Cmd+V` 触发（输入框内保留原生粘贴；若剪贴板包含制表符/多行且焦点不在输入框则拦截）。
  - 读取剪贴板失败/空内容/无有效候选时 toast 错误提示且不改数据。
  - 插入位置：当前选中镜头之后（同组），无选中镜头时插入当前活动场次末尾；批量插入使用新 id + 场次快照 + 自动补镜号；一次 `persist` 记 1 条撤销历史并选中首个新镜头；toast「已粘贴 N 个镜头」。
  - 测试不依赖真实系统剪贴板：优先通过 `navigator.clipboard.readText()`，E2E/测试可将 mock 函数注入或使用 `SCREENPLAY_E2E_CLIPBOARD_TEXT` 环境变量；单测直接测解析纯函数。

---

## 4. MCP Server 设计

### 4.1 定位与运行方式

- 独立 Node.js CLI，stdio 传输（newline-delimited JSON-RPC 2.0），不依赖 Electron、不依赖 UI；直接操作项目目录文件。
- 入口：`src/mcp/main.ts` → esbuild 打包为 `dist/mcp/server.cjs`（Node 22，CJS，bundle `zod`/`fflate`/核心模块，无 Electron external 依赖）。
- npm scripts：
  - `"build:mcp": "node scripts/build-mcp.mjs"`；`build` 一并构建 MCP（或 `build:main` 后构建）。
  - `"mcp": "node dist/mcp/server.cjs"`。
- CLI：`node dist/mcp/server.cjs --project <dir> [--read-only]`；也支持 `PAPER_STUDIO_PROJECT_DIR` / `PAPER_STUDIO_MCP_READ_ONLY=1`。`--project` 缺失或目录无 `project.json` 时 stderr 输出错误并以非零码退出。
- 打包：`scripts/pack-app.mjs` 将 `dist/mcp/server.cjs` 一并复制进 `resources/app/dist/mcp/`；文档给出外部 Agent 配置示例（Node 命令；以及可选 `ELECTRON_RUN_AS_NODE=1` 用便携版 exe 运行）。
- 每次启动只绑定一个项目根目录，所有工具不接受任意根路径，杜绝穿越；MCP 工具不弹系统对话框。

### 4.2 协议要求

- 逐行 JSON；stdout 只输出协议响应，日志/错误只写 stderr。
- 支持请求：
  - `initialize`：返回 `protocolVersion`（优先回显客户端请求且受支持集合 `['2024-11-05','2025-03-26','2025-06-18']` 之一，否则回 `2024-11-05`）、`capabilities: { tools: {} }`、`serverInfo: { name: 'paper-studio-mcp', version: '0.1.0' }`。
  - `notifications/initialized`：无响应。
  - `ping`：`{}`。
  - `tools/list`：返回 `tools` 数组（name/description/inputSchema JSON Schema，`additionalProperties:false`）。
  - `tools/call`：参数 `{name, arguments}`；成功返回 `{ content:[{type:'text',text:<JSON字符串>}], structuredContent:<对象>, isError:false }`；业务错误返回 `isError:true` + text JSON `{ error: { code, message, details? } }`；未知工具 -> `isError:true` 错误码 `UNKNOWN_TOOL`；协议级错误用 JSON-RPC error（`-32700` parse、`-32600` invalid request、`-32601` method not found、`-32602` invalid params）；通知无 id 不返回响应。
- 并发：同一进程内串行处理工具调用（或对一个项目加队列）；每次写入前重新读取当前文件与 stamp。

### 4.3 工具清单（名称固定）

所有输出为 JSON 对象；错误统一 `{ error: { code, message, details? } }`。`expectedStamp` 为 `{mtimeMs:number, size:number} | null`；现有分镜的变更工具必须传读取时返回的 `stamp`，不匹配返回 `CONFLICT`（带 `currentStamp`），不覆盖文件；新建时传 `null`。

| 工具 | 读/写 | 入参（要点） | 输出（要点） |
| --- | --- | --- | --- |
| `project_info` | 读 | `{}` | `project { id, name, preset, schemaVersion }`、`counts { scripts, storyboards }`、`capabilities { readOnly }` |
| `list_scripts` | 读 | `{}` | `scripts[] { fileName, scriptId, title, wordCount, sizeBytes, modifiedAtMs, parseOk, sceneCount, storyboardExists }` |
| `read_script` | 读 | `{ fileName } 或 { scriptId }`（二选一） | `{ fileName, scriptId, title, stamp, text, scenes[] { id, ordinal, displayNumber, heading } }`（不返回大型解析树） |
| `list_storyboards` | 读 | `{}` | `storyboards[] { scriptId, scriptTitle, fileName, exists, stamp, title, shotCount, totalDurationSec }`（不存在也列条目，stamp 为 null） |
| `read_storyboard` | 读 | `{ scriptId }` | `{ scriptId, exists, stamp, storyboard, stats { totalSec, linkedSec, unlinkedSec, sceneDurations[] }, view { groups[] } }`；不存在返回 `exists:false, stamp:null, storyboard:null, stats:null` |
| `create_storyboard` | 写 | `{ scriptId, title?, expectedStamp: null }` | `{ stamp, storyboard }`；已存在返回 `CONFLICT` |
| `set_storyboard_title` | 写 | `{ scriptId, title, expectedStamp }` | `{ stamp, storyboard }` |
| `add_shot` | 写 | `{ scriptId, expectedStamp, shot: { sceneRef?: string\|null, shotNo?, title?, shotSize?, cameraMove?, durationSec?, description?, dialogue?, note? }, position: { mode:'append'\|'sceneEnd' } \| { mode:'before'\|'after', anchorShotId } }` | `{ stamp, shot, storyboard }`；`sceneEnd` 按 `sceneRef` 组末尾追加；默认 `sceneRef:null` 表示未关联；`append` 全局末尾追加（按当前场次） |
| `add_shots` | 写 | `{ scriptId, expectedStamp, sceneRef: string\|null, shots: [...], afterShotId? }`（批量 1..200 条） | `{ stamp, shotIds[], storyboard }`；用于拆镜/批量录入，插入到指定镜头之后或场次末尾 |
| `update_shot` | 写 | `{ scriptId, expectedStamp, shotId, patch: { title?, shotNo?, shotSize?, cameraMove?, durationSec?, description?, dialogue?, note?, sceneRef?, image? } }` | `{ stamp, shot, storyboard }`；不接受修改 `id`；`sceneRef` 改变时同步场次快照并按跨场移动规则处理 |
| `delete_shots` | 写 | `{ scriptId, expectedStamp, shotIds: string[] }` | `{ stamp, deletedIds[], storyboard }` |
| `move_shots` | 写 | `{ scriptId, expectedStamp, shotIds: string[], target: { targetShotId, position:'before'\|'after' } \| { sceneRef: string\|null } }` | `{ stamp, storyboard }`；前者调用多选相对移动；后者移动到指定场末尾 |
| `renumber_shots` | 写 | `{ scriptId, expectedStamp }` | `{ stamp, storyboard }` |
| `breakdown_scene` | 读 | `{ scriptId 或 fileName, sceneRef }` | `{ sceneRef, candidates[] }`（与 UI 拆镜同一核心 `breakdownScene`） |
| `import_storyboard` | 写 | `{ scriptId, expectedStamp, format:'storyboard'\|'csv'\|'xlsx', content:string（storyboard 文本/CSV 文本/ xlsx 为 base64）, mode:'append'\|'replace', sceneChoices?: Record<string,string\|null> }` | `{ stamp, importedCount, storyboard }`；replace 前生成 `.backup`；解析错误返回 `PARSE_FAILED` + diagnostics；xlsx 按 base64 解码 |
| `export_storyboard` | 写（文件系统） | `{ scriptId, format:'storyboard'\|'csv'\|'xlsx', fileName?: string, overwrite?: boolean }` | `{ relativePath, bytes, format }`；固定写到项目 `exports/` 下，文件名净化并强制扩展名；默认不覆盖，`overwrite:true` 才覆盖；目录不存在自动创建 |

补充约定：

- 脚本定位：`scriptId` 由 `.screenplay` 的 `%id` 得出；MCP 内部建立 `scriptId -> scripts/<fileName>` 索引（扫描 `scripts/*.screenplay`，解析失败文件列出但不可用于写入分镜）；找不到返回 `NOT_FOUND`。
- 分镜文件路径：`<project>/storyboards/<scriptId>.storyboard`；不存在时 `read_storyboard` 返回 exists:false；写工具按现有 `createEmptyStoryboard` / `createShot` 等核心函数构造并 `serializeStoryboard`；写盘复用主进程原子写与备份规则（或 MCP 内部等价实现），不写日志到用户数据目录（仅 stderr）。
- 校验：`shotSize`/`cameraMove` 接受核心枚举值（英文代码）；字符串长度与 `STORYBOARD_LIMITS` 一致；超限返回 `INVALID_INPUT`。
- 写操作返回最新 `stamp`；连续写必须用新 stamp。
- `--read-only` 下所有写工具返回 `READ_ONLY`。
- 读取/写入权限边界：只允许绑定项目根目录内部路径；`fileName` 仅 basename 且通过 `isSafeScriptFileName`；`scriptId` 通过 `isSafeOpaqueId`；`export_storyboard` 输出目录固定 `exports/`。
- 测试：协议单测（行帧、错误码、通知）、工具集成测试（临时项目目录真实文件：read/list/add/update/delete/move/renumber/import/export/breakdown/conflict/read-only/路径穿越拒绝），并验证 `npm run build:mcp` 产物存在且可启动。

---

## 5. 模块拆分建议（供并行实现）

1. **核心领域模块**：`stats.ts`、`filter.ts`（或放在 stats）、`script-link.ts`、`breakdown.ts`、`xlsx.ts`、`clipboard.ts`、`print.ts`、`operations.ts` 新增 `moveShotsRelative`；对应 `tests/unit/core/storyboard/*`。
2. **契约 / IPC / 主进程 / 应用层**：`StoryboardImportPayload` / `StoryboardExportFormat` 扩展 xlsx；主进程 pickImport（xlsx 转换）与 exportStoryboard（xlsx base64 解码二进制写盘）；IPC Zod contract；preload/bridge 类型；相关集成测试。
3. **分镜 UI P0**：撤销/重做 hook、内联编辑、搜索筛选、时长统计显示、PDF 导出按钮与 HTML 生成接线；组件测试。
4. **分镜 UI P1**：右侧剧本原文与跳转、剧本拆镜对话框、剪贴板粘贴、多选拖拽；`workspace-page.tsx` 跳转回调；组件测试 + E2E 扩展。
5. **MCP 模块**：`src/mcp/*`、`scripts/build-mcp.mjs`、`package.json` scripts、`pack-app.mjs` 包含 dist/mcp、`docs/spec/mcp-server.md`、README 配置示例、MCP 测试。
6. **集成验收**：全量 `npm run verify`、`npm run build`、完整 E2E（新增 P0/P1 用例 + 既有 10 条分镜用例 + 全量 41+ 用例），修复冲突/回归，更新 `docs/spec/storyboard.md`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/product/scope-and-acceptance.md`、`docs/development/implementation-parts.md`；打包产物验证。

> 实现注意：UI 改动集中在 `StoryboardWorkbench.tsx` / `storyboard.css` / `shot-card.tsx` / `shot-inspector.tsx`，建议 UI P0 与 P1 串行合并或由同一执行者负责，避免并行写同一文件冲突；核心模块（M1）与 MCP（M5）可并行先行。

## 6. 验收清单

- [ ] P0：撤销/重做可恢复新建、字段编辑、删除、移动、拖拽、批量操作；工具栏与快捷键可用；输入框内 Ctrl+Z 不劫持。
- [ ] P0：内联编辑 8 个字段可提交/取消/校验，右侧面板同步。
- [ ] P0：搜索 + 景别/运镜/图片筛选组合生效，清空恢复，空态显示，不写入文件。
- [ ] P0：底栏与场次标题显示总时长/每场时长；纯函数单测覆盖 0/秒/分/小时格式。
- [ ] P0：导出 PDF 生成合法文件，含标题/统计/分组/镜头字段/缩略图，用户取消不报错。
- [ ] P1：右侧显示剧本原文；点击「定位到剧本」先 flush 再跳转并滚动到对应场次；未关联禁用。
- [ ] P1：拆镜对话框可预览勾选/编辑并批量插入到所选场次末尾，一次撤销可回退。
- [ ] P1：`.xlsx` 导入预览匹配并可追加/替换；导出 `.xlsx` 为合法 zip 结构且可被自身解析回读。
- [ ] P1：多选拖拽跨场插入、保持相对顺序与镜号冲突处理；单拖不回归。
- [ ] P1：剪贴板 TSV/CSV/纯文本解析粘贴，失败提示不改数据，一次撤销可回退。
- [ ] MCP：stdio initialize/tools/list/tools/call 正常；全部工具在临时项目真实落盘；冲突、只读、路径穿越、未知工具错误正确；stderr 日志不污染 stdout；`dist/mcp/server.cjs` 构建成功并被便携版收录；文档含外部 Agent 配置示例。
- [ ] 门禁：`npm run verify`、`npm run build`、分镜与全量 E2E 全部通过；原有 `.screenplay` 格式、`.storyboard` 格式与排版黄金值无改动。
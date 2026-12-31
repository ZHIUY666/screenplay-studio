# Round 9 设计文档：P0 + P1 优化总体设计与分模块规格

> 状态：**已冻结**（Phase 0 产出；Phase 1 按本文契约实施，后续阶段按第 3–5 节计划推进）。
> 基线：`0ea806a`（Round 8 已提交）。本轮（Phase 1）只实施：编辑器行间距微调 + P0 编辑器写作效率三组功能；
> P0 导出互通、P1 版本与数据、快捷键发布仅冻结设计，不写实现。
>
> 全局约束（所有模块必须遵守）：
> - 不新增 npm 依赖（FDX/DOCX/zip 复用已有 `fflate`；其余只用现有库）；不改 `.screenplay` 格式语义；不改 `tests/剧本/测试1`、`examples/night-shift.screenplay`、`US_FEATURE_PRESET` 与分页/PDF 黄金值。
> - 不新增 IPC 通道，除非纯 renderer/核心无法完成；必须新增时走 `shared/ipc.ts` → `main/ipc/contract.ts`（Zod `strictObject`）→ `main/ipc/handlers.ts` → `preload` → `shared/bridge.ts` → `renderer/services/*` 全链路最小白名单，不新增错误码/日志事件，日志永远不含正文/标题/作者/文件名/绝对路径。
> - 纯算法放 `src/core/**`（无 DOM、无 IO、无时间随机数，除非显式传参），应用编排放 `src/application/**`，ProseMirror 适配与 React 组件放 `src/renderer/features/**`；壳层流程放 `src/renderer/pages/script-editor/workspace-page.tsx`。
> - 所有结构类编辑（移动/删除/转换/整场操作/批量/粘贴识别/替换全部）必须**单事务**（`closeHistory` 隔离，一次撤销恢复原状）；不得产生重复 id；不变量通过（`validateScreenplayInvariants` 思路）。
> - 文本编辑工具（查找替换、场景导航、多选、统计、专注、缩放）不得在无真实内容变化时标脏：沿用 Round 7「仅真实修改才触发自动保存 + 保存幂等」。
> - 不执行 `git commit` / `npm run pack:win`（由主控统一提交打包）。
> - 每个 subagent 只改本文「文件所有权矩阵」分配的文件；不修改别人拥有的新文件；不修改文档（由主控统一同步 `CHANGELOG.md`、`docs/development/implementation-parts.md`、`README.md`、`docs/product/scope-and-acceptance.md` 等）。

---

## 1. 范围与批次

| 批次 | 内容 | 本轮状态 |
| --- | --- | --- |
| Phase 0 | 本设计文档 + 冻结共享契约（命令目录、类型、测试 ID） | **本轮完成** |
| Phase 1 | 行间距微调；查找替换；场景导航/大纲 + 整场操作；多选批量；粘贴智能识别；写作统计/每日目标/专注模式/字号缩放 | **本轮完成**（Subagent A + Subagent B） |
| 后续阶段 A | P0 导出互通：FDX 导入/导出、Fountain 导入/导出、DOCX 导出、导出选项、按版本导出 | 设计冻结，后续派单 |
| 后续阶段 B | P1 版本与数据：版本差异对比、旧版本另存为新剧本、切换前另存手动版本、项目级备份/恢复、回收站恢复/清理、会话恢复、窗口标题保存状态 | 设计冻结，后续派单 |
| 后续阶段 C | P1 快捷键与发布：快捷键自定义/冲突提示、安装版与发布流程、CI `verify+E2E`、import-draft E2E 抗抖动、百页长剧本性能基准 | 设计冻结，后续派单 |

---

## 2. P0-1 编辑器体验（Phase 1 实施）

### 2.0 共享冻结：命令目录新增项（主控预先落盘，A/B 不再改 `command-catalog.ts`）

新增 `CommandMeta`（`src/shared/command-catalog.ts`，`COMMAND_IDS` 同步新增）：

| 命令 ID | 标题 | scope | 快捷键 | 菜单 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `view.find` | 查找与替换 | `editor` | `Mod+F` | 视图菜单 | 打开编辑区查找替换浮层（由 ProseMirror 编辑器插件处理） |
| `view.toggleSceneNavigator` | 显示/隐藏场景导航 | `app` | 无 | 视图菜单 + 顶栏按钮 + 更多菜单 | 开关右侧场景导航/大纲面板 |
| `view.toggleFocusMode` | 专注模式 | `app` | `Mod+Shift+F` | 视图菜单 + 更多菜单 | 进入/退出专注模式（隐藏侧栏与非必要 chrome） |
| `view.zoomIn` | 增大编辑字号 | `app` | `Mod+Alt+=` | 视图菜单 | 字号档位 90→100→110→120 |
| `view.zoomOut` | 减小编辑字号 | `app` | `Mod+Alt+-` | 视图菜单 | 字号档位反向 |
| `view.zoomReset` | 重置编辑字号 | `app` | `Mod+Alt+0` | 视图菜单 | 回到 100% |
| `view.writingStats` | 写作统计 | `app` | 无 | 视图菜单 + 状态栏「写作统计」按钮 | 开关写作统计面板 |
| `edit.findNext`? | —— | —— | —— | —— | 不新增：查找上下跳转由浮层内 Enter / Shift+Enter 与按钮处理，不进命令目录 |

`src/main/menu/app-menu.ts` 的「视图」子菜单在开发工具项前追加：`view.find`、`view.toggleSceneNavigator`、`view.writingStats`、`view.toggleFocusMode`、`view.zoomIn`、`view.zoomOut`、`view.zoomReset`（均用 `commandItem(id, deps)` 从目录取标题/快捷键）。以上命令经 `menu:command` → `workspace-page` 的 `dispatchCommand` 分发：`editor` 作用域走 `editorRef.current.executeCommand(cmd)`，`app` 作用域在 `dispatchCommand` 内新增 case。测试：`tests/unit/shared/command-catalog.test.ts` 自动覆盖唯一性与快捷键冲突；勿在别处手抄快捷键。

### 2.1 行间距微调（Phase 1，主控先做）

**现状与根因**：`editor.css` 的 `:root { --sp-line-height: 22px }` 实际被 `EditorSurface.tsx` 的行内 `presetStyle` 覆盖为 `US_FEATURE_PRESET.font.lineHeightIn`（`1/6 in ≈ 16px`）。12pt 字号 = 16px，行框 16px，中文字形贴近上下行造成重叠感。

**冻结方案**（仅编辑区观感，不触碰 preset/分页/PDF）：
- `EditorSurface.tsx` 引入常量 `EDITOR_LINE_HEIGHT_RATIO = 1.5`（12pt 的 1.5 倍），行内样式改算：`--sp-line-height: ${Math.round(96 * US_FEATURE_PRESET.font.lineHeightIn * EDITOR_LINE_HEIGHT_RATIO)}px`（= `24px`）；`--sp-font-size` 仍 `12pt`（字号缩放下按第 2.6 节换算）。`US_FEATURE_PRESET` 保持不变（分页每页 55 行等黄金值不受影响）。
- `editor.css`：`:root --sp-line-height: 24px` 与行内值一致并加注释（避免误以为是死变量）；`.sp-gap` 高度仍 `calc(var(--sp-line-height) * 1.25)`（24px → 30px 自动跟随）；紧凑间隙 `.sp-gap[data-next-kind='parenthetical'|'dialogue']` 从 `8px` 调到 `10px`（24px 行高下保留「紧凑但不挤压」；真机复核若仍挤可再微调，最终值记录到实施记录）。
- 真机复核：中文多行动作/对白、场景标题粗体、角色名-表演提示-对白紧凑组，修改前后截图对比；确认无重叠、不过度松散。
- 测试：组件测试断言 `[data-testid="editor-surface"]` 行内 `--sp-line-height` 为 `24px`；`tests/unit/core/layout` 分页/PDF 黄金测试必须原样通过（不改）。

### 2.2 查找替换（Phase 1，Subagent A）

**用户流程 / UI 交互（testid 冻结）**
1. `Mod+F`、视图菜单「查找与替换」、或 `executeCommand('view.find')` → 打开浮层 `find-replace-bar`（`role="search"`，`aria-label="查找与替换"`，定位在编辑区右上角，绝对定位不挤压稿纸）。
2. 浮层内容：`find-input`（查找，即时匹配）、`find-count`（`当前序号 / 总数`，如 `2 / 5`；无查询时 `0 / 0`）、`find-empty-hint`（查询非空且 0 匹配时显示「未找到匹配内容」）、`find-prev-button`、`find-next-button`、`find-case-toggle`（`Aa` 区分大小写开关，`aria-pressed`）、`find-replace-input`、`find-replace-one-button`（替换当前）、`find-replace-all-button`（全部替换）、`find-close-button`。
3. 输入即时高亮全部匹配（ProseMirror `Decoration.inline`，class `sp-find-match`；当前活动匹配 `sp-find-match-current`）。打开时若编辑器有非空单行文本选区，用选中文字预填 `find-input`；否则保留上次查询。查询变化后活动匹配重置为第一个。
4. 键盘：`find-input` / `find-replace-input` 内 `Enter` = 下一个、`Shift+Enter` = 上一个（仅查找框内；不跨块）；`Escape`（浮层任意焦点）→ 关闭浮层并 `editor.focus()` 恢复编辑器焦点。按钮 `find-prev-button` / `find-next-button` 循环跳转。
5. 跳转：把活动匹配设为编辑器选区并滚动居中（优先 `view.coordsAtPos` 计算相对滚动容器 `.ws-editor-area` 的居中位置，夹在合法范围；无布局信息时退回 `tr.scrollIntoView()`，jsdom 不抛错）。
6. 替换当前：用 `find-replace-input` 文本替换当前活动匹配（可为空串 = 删除该段文字）；替换后重新计算匹配并把活动索引指向原位置之后的下一个匹配；替换内容与原文相同 → 不产生事务、不标脏。
7. 全部替换：一次事务内替换文档中全部匹配（从后往前替换避免位置漂移），整次替换**一步撤销**（`closeHistory` 隔离）；0 匹配时不产生事务。
8. 关闭浮层（`find-close-button` 或 `Escape`）清除高亮装饰（不改变文档，不标脏）。切换剧本（`documentKey` 变化）时浮层关闭、查询清空。
9. 无真实内容变化时不触发自动保存；替换导致 `docChanged` → 走既有 `onChange` → `markDirty`，保存仍走 R7 幂等。

**数据模型 / 存储**：不改变 `.screenplay`、不落盘、无 IPC。查找状态只存在于 ProseMirror 插件状态（`findReplacePluginKey`）：`{ open, query, replacement, caseSensitive, activeIndex }`（`activeIndex` 归一化在 `[0, total-1]`，`total===0` 时为 0）。高亮完全由装饰派生，不进入模型、不进复制文本。

**分层**
- `src/core/editor-text/find-replace.ts`（纯函数，冻结）：
  ```ts
  export interface FindTextOptions { readonly caseSensitive?: boolean }
  export interface TextMatch { readonly start: number; readonly end: number } // 文本偏移，end 开区间
  export function findTextMatches(text: string, query: string, options?: FindTextOptions): readonly TextMatch[];
  export function replaceAllInText(text: string, query: string, replacement: string, options?: FindTextOptions): string;
  export function countTextMatches(texts: readonly string[], query: string, options?: FindTextOptions): number;
  ```
  语义：字面量（非正则）子串匹配；默认不区分大小写（按 `toLocaleLowerCase` 对等长度映射——实现需保证大小写折叠不改变索引：用逐字符 `toLowerCase` 等长比较，避免某些 Unicode 变长问题；若折叠长度变化则该字符按原样比较）；`query === ''` 返回 `[]`；空文本返回 `[]`；不重叠匹配（找到后从 `end` 继续）。`replaceAllInText` 用单次扫描拼装（不用 `String.replace` 的 `$` 语义）。
- `src/renderer/features/script-editor/search/matches.ts`：`collectEditorMatches(doc, query, options): readonly { blockIndex: number; from: number; to: number }[]`。仅在各顶层块的文本内匹配（块文本由 `textBetween(0, size, '\n', hard_break→'\n')` 得到；文本偏移与文档位置一一对应：`from = blockStart + 1 + start`，`to = blockStart + 1 + end`）。**匹配不跨顶层块**；块内软换行视作 `\n` 可被匹配（查找/替换输入框为单行，不含换行）。
- `src/renderer/features/script-editor/search/find-plugin.ts`：`findReplacePlugin`（state 存上述状态；`decorations(state)` 生成 `sp-find-match` / `sp-find-match-current`；导出 `findReplacePluginKey`、`openFindBarCommand`、`closeFindBarCommand`、`setFindQuery`、`nextMatch`、`prevMatch`、`replaceCurrentMatch`、`replaceAllMatches`、`collectEditorMatches` 包装；`replace*` 为纯 `(state) => Transaction | null` 便于单测）。`replaceAllMatches` 在单个事务内从后往前替换，并在替换前 `closeHistory` 保证独立成步（不合并到之前的输入）。
- `src/renderer/features/script-editor/components/FindReplaceBar.tsx`：受控展示组件，由 `EditorSurface` 根据插件状态渲染；props 均为回调（onQueryChange / onReplacementChange / onToggleCase / onPrev / onNext / onReplaceOne / onReplaceAll / onClose / onEnterKey 方向）。
- `EditorSurface.tsx`：注册 `findReplacePlugin`；`handleUpdate` 同步 `findState` 到 React state；`executeCommand('view.find')` 走 `executeEditorCommand` 的 `view.find` case（调用 `openFindBarCommand`）→ 通过插件元数据打开；Esc 在浮层内由浮层处理（阻止冒泡到编辑器 keymap 的 Esc 失焦）；`documentKey` 重建时 `findState` 重置。`script-editor/index.tsx` 注释同步，不新增必需 handle 方法（`view.find` 走 `executeCommand`）。

**边界与错误**：空查询不高亮、不显示「未找到」；查询仅空白也按字面匹配；`find-input` 空串按 0 匹配；替换文本为 `$&`/`$1` 等按字面插入；文档只读（`readOnly`）时浮层只可查找跳转，替换按钮禁用、替换命令返回 false；空文档打开浮层正常（0 匹配）；匹配在空块不产生（空文本无匹配）。替换产生的文档仍需通过 `elementIntegrityPlugin`（id 不变、不新增块）；不破坏硬换行（匹配含 `\n` 时替换文本只能单行，替换会移除该硬换行——符合「替换选中区间」语义）。

**撤销语义**：替换当前 = 自成一个撤销步（`closeHistory`）；全部替换 = 单事务一步撤销；查找/跳转/高亮/开关浮层不进撤销历史（无 doc 变化）。

**日志脱敏**：纯渲染层，不写日志，不携带正文。

**测试计划（A 负责）**
- 单测 `tests/unit/core/editor-text/find-replace.test.ts`：字面量、不重叠、大小写开关、空查询、中文/emoji、`$&` 字面替换、`replaceAllInText` 与 `countTextMatches`。
- 单测 `tests/unit/editor/find-replace.test.ts`（PM 无头）：`collectEditorMatches` 跨块位置正确、块内软换行、替换当前 1 步撤销、全部替换 1 步撤销、替换保持块 id/kind、0 匹配无事务。
- 组件 `tests/component/script-editor/find-replace.test.tsx`：`view.find` 打开浮层、输入高亮与计数（含 0 匹配提示）、Enter/Shift+Enter/按钮跳转、替换当前/全部替换、撤销恢复、Esc 关闭并恢复焦点、只读禁用替换、打开浮层不改模型/不触发 onChange；中文长文本替换。
- E2E `tests/e2e/find-replace.spec.ts`：打开种子剧本 → Ctrl+F 浮层出现 → 输入命中文案显示计数与 `.sp-find-match` 高亮 → Enter 跳转 → 替换当前 → 全部替换（断言编辑器文本与磁盘）→ Ctrl+Z 一次撤销全部替换 → Esc 关闭浮层焦点回到编辑器；0 匹配显示提示且不产生保存。

### 2.3 场景导航 / 大纲 + 整场操作（Phase 1，Subagent A）

**用户流程 / UI 交互（testid 冻结）**
1. 入口：顶栏按钮 `scene-nav-toggle-button`（文本「场景导航」，`aria-pressed={sceneNavOpen}`）、更多菜单项 `scene-nav-menu-item`、视图菜单命令 `view.toggleSceneNavigator`。开关状态只保存在当前会话（不持久化）；切换剧本时自动保持当前开关。
2. 面板：右侧停靠 `<aside class="ws-scene-nav" data-testid="scene-nav-panel" aria-label="场景导航">`，位于 `.ws-body` 内、`<main>` 之后（分页预览在更右侧或并列，窄屏 `<1180px` 变为右侧固定浮层带阴影与关闭按钮，不挤压编辑区；标准窗口 1280×720 下编辑区仍可用）。面板头部：标题「场景导航」、计数 `scene-nav-count`（如 `3 场`）、关闭按钮 `scene-nav-close-button`。列表区独立滚动。
3. 列表：按文档顺序列出所有 `sceneHeading` 顶层块（每个场景范围 = 该场景标题到下一个场景标题之前）。每行：
   ```html
   <div class="scene-nav-row" data-testid="scene-nav-row" draggable="true"
        data-scene-index="<顶层块索引>" data-scene-number="<显示编号>" data-active="true|false">
     <button type="button" data-testid="scene-nav-item" aria-current="true|false">
       <span class="scene-nav-num">1</span>
       <span class="scene-nav-title">INT. 便利店 - 夜</span>
       <span class="scene-nav-words">42 字</span>
     </button>
     <span class="scene-nav-actions">
       <button data-testid="scene-item-move-up" aria-label="上移该场" />
       <button data-testid="scene-item-move-down" aria-label="下移该场" />
       <button data-testid="scene-item-duplicate" aria-label="复制该场" />
       <button data-testid="scene-item-delete" aria-label="删除该场" />
       <button data-testid="scene-nav-drag-handle" aria-label="拖拽调整场序" />
     </span>
   </div>
   ```
   显示编号规则与编辑区悬挂场号一致（`sceneNumberEntries`：持久 `number` 优先，空则顺序号 1..N）；标题为空显示「（空场景）」；字数 = 该场范围内所有元素 `text` 去掉空白后的 code point 数（与 `countScreenplayWords`/`deriveScenes.characterCount` 同口径）。`scene-item-move-up` 在第一场禁用、`scene-item-move-down` 在最后一场禁用。
4. 空态：无活动剧本或未打开文档 → `scene-nav-empty` 文案「打开剧本后显示场景」；当前文档没有任何 `sceneHeading` → `scene-nav-empty` 文案「还没有场景标题。把元素转换为「场景标题」后会在这里列出。」。
5. 定位与当前场高亮：点击 `scene-nav-item` → 调用 `editorRef.current?.scrollToElement(headingId, true)`（把选区放到该场景标题块开头、滚动居中并聚焦编辑器，整段不产生事务/不改文档）。当前高亮：`selection.elementId` 落在某场景范围（含前言：若光标在首个场景标题之前的前言块 → 无高亮）。高亮使用 `data-active="true"` + 左侧朱砂竖线样式；不抢焦点、不改选区。
6. 整场操作（按钮均 `stopPropagation` 不触发跳转；操作后编辑器获得焦点、大纲自动刷新）：
   - **上移/下移**：与相邻场景整场交换位置（范围块整体移动，保持各块 id/文本/手写 `number` 不变；空号由现有 `sceneNumberAutoFillPlugin` 在同一次文档变更后补齐）。边界（第一场上移/最后场下移）为禁用且命令无事务。
   - **复制**：在源场景范围之后立即插入该场景的全部块副本；副本所有块使用**全新唯一 id**；副本场景标题 `number` 置空（`null`，由自动补号按新顺序补上）；正文/类型/软换行原样保留；一步撤销。
   - **删除**：删除整个场景范围（标题 + 内容）；若删除后文档为空合法（空文档）；光标移到删除位置后的相邻块，无相邻块则放到上一块或空。一步撤销。
   - **拖拽调整场序（HTML5 DnD）**：从 `scene-nav-row`（或拖拽手柄）`dragstart` 开始，`dataTransfer.setData('application/x-screenplay-scene-index', String(startIndex))`、`effectAllowed='move'`；被拖行加 `is-dragging` 类（半透明）；拖到另一行 `dragover` 时 `preventDefault()`、`dropEffect='move'`，按鼠标 Y 相对目标行中点决定落点 `before`/`after`，目标行加 `is-drop-target` 类与 `data-drop-position="before|after"`（CSS `::before`/`::after` 2px 朱砂落点线）；`drop` 时按 `moveSceneTo(fromStartIndex, targetStartIndex, position)` 重排整场块组（一个事务、一步撤销）；`dragend`/`dragleave` 清除反馈。拖到自身无效。**前言块**（首个场景标题之前的块）不参与任何场景范围、不参与拖拽与整场操作，位置永远保持在最前；没有场景标题时无场景项。
   - **移动/删除保持手写场号**：任何整场操作不主动改写已有非空 `number`；复制出的标题 `number` 置空由自动补号填充（不强行重排其他手写数字）。
7. 入口命令不改变文档，不标脏；整场操作/粘贴等文档变化后自动保存沿用现有链路；保存/重开由序列化保证一致。

**数据模型 / 存储 / IPC**：不新增存储、不新增 IPC、不改 `.screenplay`。场景范围与字数、显示号全部从当前 `screenplay` 模型派生（`computeSceneRanges` 纯函数 + 编辑器 `sceneRangesFromDoc`）。`number` 仍走元素属性，不变。

**分层**
- `src/core/editor-text/scene-ranges.ts`（纯函数，冻结；B 的统计面板复用）：
  ```ts
  export interface SceneRange {
    readonly headingIndex: number; // 场景标题在 elements 中的索引（= startIndex）
    readonly startIndex: number; // 含
    readonly endIndex: number; // 不含（下一场景标题或 elements.length）
    readonly displayNumber: string; // 持久 number 优先，否则顺序号（1 起）
    readonly ordinal: number; // 1 起场景顺序号
    readonly title: string; // 场景标题文本
    readonly wordCount: number; // 范围内全部元素非空白字符数（code point）
  }
  export function computeSceneRanges(elements: readonly ScriptElement[]): readonly SceneRange[];
  ```
  `startIndex === headingIndex`；`elements` 中首个 `sceneHeading` 之前的块不进入任何 `SceneRange`。
- `src/renderer/features/script-editor/operations/block-ops.ts`（**A 实现**，B 复用只读；冻结导出）：
  ```ts
  export function collectDocElementIds(doc: PMNode): Set<string>;
  export function createUniqueElementIdFactory(doc: PMNode, createId?: (kind: ElementKind) => string): (kind: ElementKind) => string;
  export function blockStartPos(doc: PMNode, index: number): number; // 第 index 块前位置
  export function reorderTopLevelBlocks(state: EditorState, order: readonly number[]): Transaction | null;
  // order 为原块索引的新顺序（长度 === childCount）；相同顺序返回 null；单事务
  export function cloneBlockWithFreshIds(node: PMNode, nextId: (kind: ElementKind) => string, override?: { number?: string | null }): PMNode;
  export function buildTextSelectionInBlock(tr: Transaction, blockPos: number, textOffset?: number): void;
  ```
- `src/renderer/features/script-editor/scene-nav/scene-ops.ts`（A）：基于 `block-ops` 实现 `moveScene(state, startIndex, direction) => Transaction | null`、`duplicateScene(state, startIndex, createId?) => Transaction | null`、`deleteScene(state, startIndex) => Transaction | null`、`moveSceneTo(state, fromStartIndex, targetStartIndex, position) => Transaction | null`；每个事务 `closeHistory(tr)`、设置合理选区（移动/复制后选区在该场景标题；删除后在相邻块）；无变化/越界返回 null。
- `src/renderer/features/script-editor/components/SceneNavigator.tsx`（A）：展示 + DnD 反馈 + 回调（onJump / onMoveUp / onMoveDown / onDuplicate / onDelete / onReorder / onClose）。
- `workspace-page.tsx`（A）：`sceneNavOpen` state、`view.toggleSceneNavigator` case、顶栏按钮 / 更多菜单项 / 关闭回调；渲染 `<SceneNavigator screenplay={latestScreenplay} activeElementId={selection?.elementId ?? null} .../>`；场景操作调用 `editorRef.current?.moveScene(...)` 等；`SceneNavigator` 直接从 `screenplay` state 读取（`screenplay ?? active.initialScreenplay`），编辑 onChange 已实时更新 `screenplay` state。
- `scripts-editor/index.tsx`（A）：`ScriptEditorHandle` 新增冻结方法：
  ```ts
  moveScene(startIndex: number, direction: 'up' | 'down'): boolean;
  duplicateScene(startIndex: number): boolean;
  deleteScene(startIndex: number): boolean;
  moveSceneTo(fromStartIndex: number, targetStartIndex: number, position: 'before' | 'after'): boolean;
  scrollToElement(elementId: string, focus?: boolean): boolean;
  ```
  `EditorSurface` 的 `useImperativeHandle` 实现（readOnly 下整场操作返回 false；`scrollToElement` 仍可定位只读？只读下允许滚动定位但不聚焦编辑；冻结：readOnly 下定位返回 false 或只滚动均可，实现为仍滚动、不聚焦，测试按非只读覆盖）。

**边界与错误**：`startIndex` 越界/不是 sceneHeading → 返回 false 无事务；删除最后一场剩下前言块 → 前言保留；无场景标题 → 大纲空态，操作不触发；文档为空；场景标题文本为空；手写场号 `12A`/跳号/重复保留；复制大场景性能线性；拖拽落在自身或非法 data → 忽略。无新增错误码与日志。

**撤销语义**：上移/下移/复制/删除/拖拽重排各自单事务 `closeHistory`，一步撤销恢复包括 `number`（自动补号事务不进入历史，与主事务同一 dispatch 回滚）。跳转/高亮/开关大纲无事务、无撤销项。

**日志脱敏**：无日志新增；不携带标题/正文。

**测试计划（A 负责）**
- 单测 `tests/unit/core/editor-text/scene-ranges.test.ts`：前言-场景-场景划分、空场景（连续标题）、手写/空 `number` 显示号、字数（空白/emoji/CJK）、空文档、无标题。
- 单测 `tests/unit/editor/scene-ops.test.ts`：上移/下移边界、复制新 id 唯一且文本/类型保留（heading number 为空）、删除、拖拽 before/after 与跨前言保护、每项单次撤销（undo 后与原 doc 深度相等）、不变量（`validateScreenplayInvariants` 通过）、`block-ops` 基础函数。
- 组件 `tests/component/script-editor/scene-navigator.test.tsx`：渲染列表与计数、场号与字数、空态两种、高亮跟随 `selection.elementId`（含前言不高亮）、点击跳转调用回调、上移/下移禁用边界、按钮操作回调与阻止冒泡、DnD（模拟 dragstart/dragover/drop 与 dataTransfer）产生正确 before/after 与 `is-dragging`/`is-drop-target` 反馈；在 workspace 集成测试（`tests/component/app/workspace-scene-nav.test.tsx`）覆盖开关、切换剧本、操作后刷新列表。
- E2E `tests/e2e/scene-navigator.spec.ts`：种子/长剧本 → 开场景导航显示 N 场与字数 → 点击第二场滚动定位并高亮 → 场景内编辑后字数变化、当前场高亮跟随 → 上移/下移/复制/删除（断言模型、磁盘与撤销一次恢复）→ 拖拽（Playwright `dragTo` 或等价 drag 事件）调整场序 → 关闭重开后顺序/场号保持、手写场号不丢 → 空剧本空态文案。

### 2.4 多选与批量操作（Phase 1，Subagent B）

**交互（冻结）**
- **多选来源**（统一为「已选元素块」集合，按文档顺序）：
  1. **Shift+点击**顶层块：`mousedown`（left + shiftKey，非只读）落在 `.sp-block` 上 → 锚点 = 已有多选的首个块；无多选时锚点 = 当前选区所在块；目标 = 点击块；选中锚点..目标闭区间全部顶层块（保存各块 `elementId` 到多选插件状态）；阻止默认文本选择。
  2. **跨块文本选区自动扩展**：普通拖选/Shift+方向键/全选使 ProseMirror 选区覆盖 ≥2 个顶层块（`$from` 与 `$to` 不同块；若 `$to` 恰在下一块起始位置偏移 0，则边界归属上一块）→ 视为派生多选（不写入显式集合）；选区回到单块时派生多选消失。
  3. 普通点击（无 Shift）、任何 doc 变化（除批量操作自身事务外）、Esc、点击「取消选择」→ 清除显式多选。
- **已选集合读取**（冻结共享函数，`src/renderer/features/script-editor/multiselect/selection.ts`）：`getSelectedBlockIndices(state: EditorState): readonly number[]`（升序、去重；显式集合非空时用显式 id 映射当前文档索引并过滤不存在的；否则用派生范围）。
- **视觉**：选中块装饰 `Decoration.node` → class `sp-block-multi-selected` + `data-multi-selected="true"`（浅底色/描边，不改变块尺寸与当前块高亮逻辑）；多选时当前块高亮仍可存在，不互相清除。
- **批量工具条**：当 `getSelectedBlockIndices(state).length >= 2` 时，在编辑区上方居中显示浮层 `batch-toolbar`（`role="toolbar"`，`aria-label="批量操作"`）：
  - 计数 `batch-count-label`：`已选 N 个元素块`
  - `batch-move-up-button`（上移）、`batch-move-down-button`（下移）、`batch-delete-button`（删除）
  - 六个转换按钮 `batch-convert-sceneHeading`、`batch-convert-action`、`batch-convert-character`、`batch-convert-parenthetical`、`batch-convert-dialogue`、`batch-convert-transition`（文案用 `ELEMENT_KIND_LABELS`）
  - `batch-clear-button`（取消选择）
  - 只读下工具条不显示/按钮禁用。
- **键盘**：`Escape` 在多选存在时先清除多选（返回 true，不失焦）；无多选时沿用现有 Esc。`Delete` 删除显式块选择（含仅 1 块）：仅当多选插件状态中的显式 id 集合非空时触发，复用既有 `deleteSelectedBlocks` 事务与撤销/自动保存链路；跨块文本选区派生的多选不触发，`Delete` 保持原生删字符行为。守卫：只读/修复态、焦点在 `input/textarea/select/contentEditable`、模态对话框（`[role="dialog"]`/`[aria-modal="true"]`）、`Ctrl/Cmd/Alt/Shift` 修饰键、IME 组合态均跳过；编辑区聚焦由 `handleDOMEvents.keydown` 处理，工具条按钮/ body 聚焦由 window keydown 兜底并避免二次触发。
- **操作语义**（基于 A 的 `block-ops.ts`；全部单事务 + `closeHistory`，一步撤销）：
  - **上移/下移**：把选中块作为一组整体与紧邻上/下方的未选中块交换一位（`firstSelected === 0` 不可上移；`lastSelected === childCount-1` 不可下移 → 按钮禁用/无事务）；选中块相对顺序不变，`id`/文本/`number` 不变；移动后仍保持这些 id 被选中（工具条不消失），焦点回到首个选中块。
  - **删除**：单事务删除全部选中块；允许删到空文档；删除后清除多选、光标落到删除位置附近（下一块开头，无则上一块末尾/空文档）。剩余元素 id 不变。
  - **批量转换**：对每个选中块转换为目标类型（已是目标类型跳过）：保留文本与 `id`；非 sceneHeading → sceneHeading 时 `number=null`（同一次变更后自动补号分配）；其他类型清除 `number`（沿用 `convertBlockAt` 规则）；全部转换在**一个事务**内（`setNodeMarkup` 多次），一步撤销；若无块需要变化则不产生事务、不标脏。
  - 不破坏对白组派生（派生由元素序列动态计算，无缓存）；不产生重复 id（保留原 id，转换不换 id）。
- 保存/重开一致：全部通过既有 `onChange`/序列化链路。

**分层**：`src/renderer/features/script-editor/multiselect/{selection.ts,plugin.ts,commands.ts}`（`blockMultiSelectPlugin`、`batch-ops.ts`：`convertSelectedBlocks(state, kind): Transaction|null`、`deleteSelectedBlocks(state): Transaction|null`、`moveSelectedBlocks(state, dir): Transaction|null`，均基于 `getSelectedBlockIndices` + `block-ops`）、`components/BatchToolbar.tsx`；`EditorSurface.tsx` 注册插件、处理 Shift+mousedown、渲染工具条、readOnly 处理。

**边界/撤销/日志**：空文档不显示工具条；只剩 1 块选区不显示；批量操作后 undo 一步还原原 doc（含 number）且多选清除（undo 是 doc 变化）；不新增 IPC/日志/错误码。

**测试计划（B 负责）**
- 单测 `tests/unit/editor/multiselect.test.ts`：Shift+点击范围、跨块选区派生边界（to 在下一块起点）、上移/下移（含不连续选择、首尾边界）、删除到空、批量转换（保留 id/清 number/全为 sceneHeading 补号）、每项一步撤销、undo 后与原 doc 深度相等、不变量。
- 组件 `tests/component/script-editor/batch-toolbar.test.tsx`：工具条出现条件（≥2 块）、计数文案、按钮触发、禁用状态、Esc 清除、取消选择、只读隐藏、中文块文本。
- E2E `tests/e2e/multiselect.spec.ts`：种子剧本 Shift+点击选中 2–3 块 → 工具条「已选 3 个元素块」→ 批量上移/下移 → 批量转换为对白/动作 → 批量删除 → 撤销一步逐项校验 → 跨块拖选出现工具条 → Esc 取消 → 保存磁盘一致。

### 2.5 粘贴智能识别（Phase 1，Subagent B）

**用户流程（冻结）**
- 编辑器内 `Ctrl+V` / 右键粘贴 / 系统菜单粘贴（ProseMirror `handlePaste`）时读取 `event.clipboardData.getData('text/plain')`（忽略 `text/html`，Word/网页富文本被净化为纯文本）。
- **单行**（不含 `\n` 或仅首尾换行归一后单行）→ 不拦截，沿用现有默认内联粘贴（`clipboardTextParser` → hard_break 行内粘贴）。不弹提示。
- **多行** → `recognizePastedText(text)`（`src/core/import/paste-recognition.ts`，冻结）：
  ```ts
  export interface PastedElement { readonly kind: ElementKind; readonly text: string }
  export interface PasteRecognitionResult {
    readonly mode: 'inline' | 'structured';
    readonly elements: readonly PastedElement[]; // mode==='structured' 时非空
    readonly fallback: boolean; // true 表示未识别出足够结构、按普通多段文本拆分
  }
  export function recognizePastedText(raw: string): PasteRecognitionResult;
  ```
  规则：先 `normalize`（统一 `\r\n`/`\r`→`\n`，去 BOM、NBSP→空格、零宽字符、去首尾空行）；空/仅空白 → `{mode:'inline', elements:[], fallback:false}`；归一后不含 `\n` → `inline`；否则调用 `parseRoughDraft(normalized, { format: 'txt' })`：`result.elements.length >= 2` → `structured`，`fallback:false`，取各 `kind` + `text`（丢弃空文本元素）；否则按非空行拆分，每行生成一个 `kind:'action'` 元素 → `structured`, `fallback:true`（≥2 非空行时）；仅 1 个非空行但含换行（例如单段折行）→ 作为单个 `action` 元素（`text` 为 normalized 去首尾空白），`structured`, `fallback:true`；解析抛异常（理论上不会）→ `inline`, `fallback:true` 安全回退。
  覆盖：场景标题（`INT. ...`/`1 EXT.`/中文「内景/外景」由粗稿解析器规则）、角色名+冒号对白/角色行+下一行对白、括号表演提示、转场 `CUT TO:`/`淡出`、普通多段文本。
- **插入语义（PM 层 `paste/smart-paste.ts`）**：
  - 非只读、`mode==='structured'` → `event.preventDefault()`；构造新块：每元素一个顶层节点，`kind` 对应 schema 节点，`id` 用 `createUniqueElementIdFactory(doc)` 生成全新唯一 id，`sceneHeading` 的 `number` 为 `null`（自动补号插件在同一次变更后填充）。
  - 目标位置：
    - 文档为空 → 直接插入全部新块并选中最后一个块末尾；
    - 选区覆盖整块或跨 ≥2 块（`getSelectedBlockIndices` 派生范围与选区完全覆盖块边界：选区 from 在首块起点且 to 在末块终点，或 `NodeSelection` 选中块）→ **替换**这些块为识别结果；
    - 当前块为空块（无文本）→ 替换该空块为识别结果；
    - 否则（光标在非空块内或块内选字）→ 把识别结果**插入当前块之后**（当前块不动；块内选区被手势保留）；
  - 单事务 + `closeHistory(tr)` → 整个粘贴**一步撤销**；选区落在最后一个新块末尾；
  - 成功后通过 `onNotify?: (message: string) => void`（`ScriptEditorProps` 新增可选 prop，冻结）通知 `已识别粘贴 N 个元素`；workspace 传 `(m) => pushToast(m, 'info')`；
  - `onChange` 只触发一次（一次 dispatch）→ 自动保存走既有链路。
- 只读下不拦截（默认不可编辑）。

**分层**：`src/core/import/paste-recognition.ts`（纯函数）+ `src/renderer/features/script-editor/paste/smart-paste.ts`（`buildPasteTransaction(state, text, createId?): { tr: Transaction; count: number; fallback: boolean } | null`，纯函数便于单测）+ `paste/paste-plugin.ts`（`props.handlePaste` 调用它；只做调度）。

**边界**：空粘贴/仅空白 → 不拦截；超长粘贴（≥500 行）不做截断但线性处理（测试 200 行不超时）；重复 id 不可能（工厂避让现有 doc ids）；粘贴后不变量通过；无预览对话框（区别于文件粗稿导入）；不联网；不新增 IPC/日志/错误码。

**撤销语义**：每次结构化粘贴一个事务一步撤销；默认内联粘贴沿用 PM 行为。

**测试计划（B 负责）**
- 单测 `tests/unit/core/import/paste-recognition.test.ts`：单行 inline；标准多段结构（场景/动作/角色/对白/转场 → 与 `parseRoughDraft` 一致）；无结构普通多段 → action 拆分 fallback；单段折行单 action；空/空白/仅换行；Windows `\r\n`、NBSP/零宽；中文场景标题与对白。
- 单测 `tests/unit/editor/smart-paste.test.ts`：`buildPasteTransaction` 光标块后插入、空块替换、跨块选区替换、空文档插入、新 id 唯一、sceneHeading number null、一步撤销、块内选区保留、只读/空粘贴返回 null。
- 组件 `tests/component/script-editor/smart-paste.test.tsx`：dispatch `paste` 事件（DataTransfer text/plain）→ 元素结构、id 唯一、onNotify 提示、onChange 一次、单行不拦截、空粘贴安全、undo 一次恢复。
- E2E `tests/e2e/smart-paste.spec.ts`：打开剧本 → 在末块后粘贴多行中文剧本文本（场景+动作+角色+对白）→ 断言新增元素类型/文本/id 唯一/预览或模型、toast「已识别粘贴 4 个元素」、保存后磁盘元素一致 → Ctrl+Z 一步还原 → 粘贴无结构多段文本按动作拆分 → 粘贴单行文本不拆块。

### 2.6 写作统计 / 每日目标 / 专注模式 / 字号缩放（Phase 1，Subagent B）

**持久化（冻结）**：纯渲染层偏好沿用既有 `localStorage` 模式（同 `screenplay.sidebarCollapsed`），不新增 IPC、不改 `settings.json`、不进日志：
- `screenplay.editorFontScale`：`'90' | '100' | '110' | '120'`，默认 `100`（非法值回退 100）。
- `screenplay.dailyWordGoal`：整数 50..5000，默认 `500`（非法值回退 500）。
- `screenplay.dailyWriting`：`{ date: 'YYYY-MM-DD', entries: Record<string, number> }`，key = `${projectId}:${scriptId}`，value = 当日基线字数（当天打开/首次记录时的当前剧本总字数）。
- 所有读写 try/catch 容错，存储不可用回退内存值不阻塞写作。

**每日字数口径（纯函数 `src/core/stats/daily-writing.ts`，冻结）**：
```ts
export const DAILY_GOAL_MIN = 50;
export const DAILY_GOAL_MAX = 5000;
export const DAILY_GOAL_DEFAULT = 500;
export interface DailyWritingRecord { readonly date: string; readonly baselines: Readonly<Record<string, number>> }
export function localDateKey(nowMs: number): string; // 本地时区 YYYY-MM-DD
export function emptyDailyWriting(date: string): DailyWritingRecord;
export function normalizeDailyWriting(value: unknown, today: string): DailyWritingRecord; // 损坏/跨日 → 新记录
export function recordDailyWords(
  record: DailyWritingRecord,
  input: { readonly today: string; readonly key: string; readonly currentWords: number },
): { readonly record: DailyWritingRecord; readonly todayWords: number };
export function normalizeDailyGoal(value: unknown): number; // 正整数 50..5000，否则默认 500
```
> 实施说明（Phase 1 冻结）：字号档位归一化与行高/字号计算已由 `src/renderer/features/script-editor/typography.ts` 提供（`EditorFontScale`、`EDITOR_FONT_SCALES`、`normalizeEditorFontScale`、`nextEditorFontScale`、`editorLineHeightPx`、`editorFontSizePt`、`editorFontStyle`），`daily-writing.ts` 不再重复实现 `normalizeFontScale`。
口径：今日字数 = `max(0, currentWords - baseline)`；当日首次打开/首次记录某剧本时 `baseline = currentWords`（打开旧文件当天从 0 计）；同日重开沿用已存 baseline；跨日（`localDateKey(Date.now()) !== record.date`）自动滚动为新记录并以当前字数为基线（今日从 0 计）；撤销回退使净增量下降（不低于 0）；不把打开旧文件/切换剧本/切换版本/恢复备份算作新增（基线按当前字数重新对齐：切换文档或 `documentKey` 变化时调用 `recordDailyWords` 记录基线 = 当前字数？——冻结：`documentKey` 变化时若当日该 key 无基线则以当前字数建立基线；若已有则保留旧基线，从而当日重开仍延续净增量；恢复旧版本导致字数下降则净增量为 0）。`recordDailyWords` 每出现符合任务 key 的编辑器变更由 workspace 调用并写回 localStorage。

**写作统计面板（冻结 testid）**
- 入口：底部状态栏右侧新增按钮 `writing-stats-button`（文本「写作统计」，位于「快捷键」左侧）；视图菜单命令 `view.writingStats`；更多菜单项 `writing-stats-menu-item`。
- 面板（非模态浮层，底部状态栏上方右对齐）`writing-stats-panel`（`role="dialog"`，`aria-label="写作统计"`）：头部标题 + 关闭按钮 `writing-stats-close-button`（Esc 与点击面板外关闭）。
  - 总览项：`writing-stats-total-words`（当前剧本总字数，`countScreenplayWords` 口径）、`writing-stats-scenes`（`deriveScenes` 场数）、`writing-stats-pages`（当前分页页数：`paginate(latest, US_FEATURE_PRESET, services.measurer).pages.length`，与分页预览/PDF 同口径；无剧本/解析失败显示 `—`）、`writing-stats-elements`（元素数）。
  - 今日：`writing-stats-today-words`（今日字数 + ` / 目标` 如 `120 / 500 字`）、进度条 `writing-stats-goal-progress`（`role="progressbar"` aria-valuenow/min/max）、目标输入 `writing-stats-goal-input`（`type="number"`，min 50 max 5000 step 50）、保存按钮 `writing-stats-goal-save-button`；非法值显示 `writing-stats-goal-error`「目标需为 50–5000 之间的整数」且不保存；保存成功更新进度并提示（可 toast「已更新每日目标」）。空态：无活动剧本显示 `writing-stats-empty`「打开剧本后查看写作统计」。
  - 各场字数列表：`writing-stats-scene-list`，每项 `writing-stats-scene-item`（显示场号+标题+字数，复用 `computeSceneRanges`），空态同场景导航文案；无场景标题时显示一节「未分场」字数或空列表提示（冻结：无场景标题时显示 `writing-stats-scenes-empty`「还没有场景标题」）。
- 统计只读，不改变文档，不标脏。

**专注模式（冻结）**
- 开关：更多菜单项 `focus-mode-button`（文案「进入专注模式」/「退出专注模式」）、视图菜单 `view.toggleFocusMode`（`Mod+Shift+F`）、专注模式内顶栏按钮 `focus-mode-exit-button`（文本「退出专注模式」）。`workspace` 根节点写入 `data-focus-mode="true|false"`。
- 进入后：隐藏 `.ws-sidebar`（抽屉/遮罩不显示）、隐藏面包屑「纸游的工作站/项目名」（保留当前剧本标题）、隐藏顶栏「版本管理/导出 PDF/更多」与非必要的侧栏开关，仅保留：当前标题、保存状态 `StatusBar`、`focus-mode-exit-button`；隐藏底部 `EditorStatusBar`、隐藏分页预览面板与场景导航面板（保留状态；退出后恢复原布局与之前开关）；`.ws-main` 内边距收窄使稿纸居中。退出：按钮、`Mod+Shift+F`、或 `Escape`（焦点在编辑器外时也监听 window keydown；有模态对话框打开时不拦截）；退出后完全恢复进入前的侧栏折叠/预览/场景导航状态。
- 不持久化（每次启动默认关闭）。不改变文档/不标脏。

**字号缩放（冻结）**
- 档位 `EditorFontScale = 90 | 100 | 110 | 120`（百分比），初始从 localStorage 读取；命令 `view.zoomIn/zoomOut/zoomReset`（app 作用域）与状态栏按钮 `editor-zoom-button`（文案 `字号 100%`，点击按 90→100→110→120→90 循环）；全部入口同步同一状态并写回 localStorage。
- 生效方式：`EditorSurface` 新增可选 prop `fontScale?: number`（默认 100，冻结）；`presetStyle` 计算 `--sp-font-size: ${(sizePt * scale / 100).toFixed(2).replace(/\.?0+$/, '')}pt` 与 `--sp-line-height: ${Math.round(24 * scale / 100)}px`；仅影响编辑区观感（`.sp-editor` 与间隙高度随变量缩放）；不改变 `US_FEATURE_PRESET`、分页预览、PDF 导出与测量。90% 时 12pt→10.8pt / 行高 22px；120% 时 14.4pt / 29px。
- 状态栏 `editor-zoom-button` 显示当前百分比（`字号 100%`）。

**分层**：`src/core/stats/daily-writing.ts`（纯函数）；`src/renderer/features/project/writing-stats-panel.tsx`（面板组件，props：`open, screenplay, pages, todayWords, goal, onSetGoal, onClose`）；`src/renderer/features/script-editor/typography.ts`（`EDITOR_LINE_HEIGHT_RATIO`、`editorFontStyle(fontScale)` 纯函数供 `EditorSurface` 与单测用）；`workspace-page.tsx`（状态：`statsOpen`、`fontScale`、`dailyGoal`、`dailyRecord`、`focusMode`；localStorage 读写 helper 放 `src/renderer/features/script-editor/preferences.ts`）；`EditorStatusBar` 新增 props `onOpenStats`、`fontScale`、`onCycleZoom`；`editor.css`/`workspace.css` 增加面板、专注模式、字号变量样式；`app-store`/`main`/`ipc` 不改。

**边界与错误**：localStorage 损坏/不可用 → 默认值；`dailyWriting` 跨日/换项目/换剧本；页面无测量器时 pages 显示 `—`；目标输入 `abc`/`0`/`99999`/小数 → 错误且不写；缩放循环边界回绕；专注模式下打开版本管理/统计面板仍可用（面板浮于其上）；专注模式 + 窄屏。

**撤销/日志**：统计/专注/缩放均不改文档不触发撤销与自动保存；无日志。

**测试计划（B 负责）**
- 单测 `tests/unit/core/stats/daily-writing.test.ts`：日期 key 本地时区、跨日滚动、同 key 基线保持、负增量夹 0、新 key 基线、损坏记录归一、目标/字号归一（边界 50/5000/小数/字符串）。
- 组件 `tests/component/script-editor/typography` 或 `tests/component/app/writing-stats.test.tsx`：面板打开/关闭/Esc、总数/场数/页数/元素数、今日字数与目标进度、目标非法报错/合法保存并持久化、各场列表与空态；使用假 measurer 与固定日期。
- 组件 `workspace-focus-zoom.test.tsx`：专注模式进入/退出 DOM（侧栏隐藏、退出按钮可见、Esc 退出恢复原状态）、`view.zoomIn/out/reset` 与 `editor-zoom-button` 循环、字号写入 localStorage 并传给编辑器 prop；无操作不触发 saveScript。
- E2E `tests/e2e/writing-stats.spec.ts`：打开剧本 → 状态栏打开写作统计（总字数/场数/页数/今日 0 字）→ 输入新增正文 → 今日字数增加、进度条变化 → 设置目标 100 并非法值报错 → 关闭重开面板/应用后目标与今日字数保留（localStorage）→ 专注模式（更多菜单或 Ctrl+Shift+F）侧栏与底部状态栏隐藏、退出按钮可见、Esc 退出恢复 → 字号缩放（按钮循环与 Ctrl+Alt+=/-/0）编辑区字号变化且分页预览/PDF 布局不受影响（`--sp-font-size` 断言 + 截图）。

### 2.7 快捷键汇总（本轮冻结）

| 快捷键 | 命令 | 作用域 |
| --- | --- | --- |
| `Mod+F` | `view.find` | editor（PM keymap + 视图菜单） |
| `Mod+Shift+F` | `view.toggleFocusMode` | app（应用菜单加速键 + 浏览器兜底） |
| `Mod+Alt+=` / `Mod+Alt+-` / `Mod+Alt+0` | `view.zoomIn` / `view.zoomOut` / `view.zoomReset` | app |
| 无默认键 | `view.toggleSceneNavigator`、`view.writingStats` | app（按钮/菜单入口） |

查找浮层内：`Enter` 下一个、`Shift+Enter` 上一个、`Escape` 关闭。多选：`Shift+点击` 扩展、`Escape` 取消多选、`Delete` 删除显式选中块（派生多选不触发）。专注模式：`Escape` 退出（无模态对话框时）。

---

## 3. P0-2 导出互通（后续阶段，设计冻结，本轮不实现）

> 统一原则：导出/导入全部走 renderer 生成内容 + main 原子写/系统保存对话框；新增 IPC 严格最小白名单并保持 `shared/ipc.ts` 单一契约源；`.screenplay` 始终是唯一真相源，导出不修改当前文档、不触发自动保存；解析/生成核心放 `src/core/**`（纯函数、无 IO、无依赖新增，压缩包用已装的 `fflate`）；日志不含标题/正文/文件名/路径。

### 3.1 FDX 导入 / 导出
- **用户流程**：文件菜单/更多菜单「导出 FDX…」→ main `dialog.showSaveDialog` 原子写 `.fdx`；「导入 FDX…」选文件 → main 读取 + 大小上限（10 MB）→ core 解析为 `Screenplay` → 新建剧本（沿用 import-draft 的标题/重名 `-2`/`-3` 规则），失败给出诊断不产生文件；不覆盖现有剧本（导入总是新建）。
- **UI/测试 ID**：`export-fdx-button` / `import-fdx-menu-item` / `export-fdx-menu-item`；错误 toast。
- **映射**：FDX 为 Final Draft XML：`<FinalDraft><Content><Paragraph Type="Scene Heading|Action|Character|Parenthetical|Dialogue|Transition" Number="…"><Text>…</Text></Paragraph></Content></FinalDraft>`；标题/作者写 `<TitlePage>` 或项目元；导入时按 `Paragraph Type` 映射六类，`Text` 汇总各行，`Number` → sceneHeading.number，忽略未知段落/样式；导出时 XML 转义，省略 `Number` 若空；UTF-8 + XML 声明；导入容错：非法 XML/超大/无段落 → 返回诊断（不抛异常）。
- **数据/兼容**：不改 `.screenplay`；id 在导入时用 `createElementId`-等效确定性唯一 id（core 内不依赖 renderer；生成规则 `fdx_<n>` 经 `IdSource` 注入，应用层用 `ids.nextElementId(kind)`）。
- **IPC 白名单**：`dialog:save-file` 级？复用方式：新增 `export:fdx`（请求 `{ xml, suggestedFileName, traceId }` → `{ filePath: string|null }`，与 `export:pdf` 同形）与 `fdx:pick`（请求 `{ traceId }` → `FdxFilePayload { fileName, xml, sizeBytes } | null`，仿 `draft:pick`）；`contract.ts` Zod strictObject + 大小上限；preload/bridge 同步。
- **分层**：`core/export/fdx/{serialize-fdx.ts,parse-fdx.ts}`（纯函数）+ 单测；`application/use-cases/export/export-fdx.ts`、`application/use-cases/project/import-fdx.ts`（复用 import-draft 的创建流程）；`main/export/fdx-file-exporter.ts`、`main/import/fdx-picker.ts`（`fs.readFile` + `fsp.writeFile(tmp)+rename` 原子写）；renderer services bridge 扩展；workspace 菜单入口 + toast。
- **边界/错误**：空剧本导出仍输出合法空 FDX；非法扩展名/UTF-16 编码检测（BOM 探测，UTF-16 解码）；导入超大拒绝 `DRAFT_TOO_LARGE` 复用既有错误码或 `SYSTEM_INVALID_INPUT`（不新增错误码优先复用）；撤销不适用（导入生成新文件）；日志仅 `script.exported` 事件复用，含 `scriptId/traceId/durationMs`，不含文件名/标题/正文。
- **测试**：`tests/unit/core/export/fdx.test.ts`（往返/转义/未知类型/损坏 XML）、`tests/integration/ipc-contract.test.ts`、`tests/unit/application/export/export-fdx.test.ts`、组件菜单/E2E `tests/e2e/export-fdx.spec.ts`（E2E 环境变量 `SCREENPLAY_E2E_SAVE_DIR` 与 `SCREENPLAY_E2E_PICK_FDX` 注入对话框结果，仿既有模式）。
- **子任务**：D1 core+用例+IPC（1 subagent）；D2 UI/E2E/文档（1 subagent 或主控）。

### 3.2 Fountain 导入 / 导出
- **用户流程**：同上（`.fountain`）。导出 `.fountain` 纯文本；导入解析为 `Screenplay` 新建剧本。
- **映射**：Fountain 语法：场景标题（`INT.`/`EXT.`/`EST.`/`I/E` 大小写或全大写且空行包围）、动作、角色行（全大写且后接对白，可带 `(V.O.)`）、对白、`(parenthetical)`、转场（`CUT TO:`/`FADE OUT.` 等以 `TO:` 结尾或全大写）、`Title:`/`Author:` 标题页、`>` 强制元素（`> CUT TO:` 转场、`.INT.` 强制场景、`!` 强制动作）、`[[注释]]` 忽略、`==` 分页符忽略或分段。导出：`Title:`/`Author:` 头 + 空行分隔块 + 六类标准写法；`#` 场号丢失可接受（Fountain 无标准场号，写 `#`? 不写，文档说明）；保留空元素为空行。
- **数据/兼容**：同 FDX（不改变 `.screenplay`）；往返测试要求「导出→导入」对六类元素文本/类型等价（id 不要求保持）。
- **IPC**：同 FDX 模式：`export:fountain` + `fountain:pick`（或通用 `text:pick`/`text:export` 通道？冻结：为控制表面，新增通用 `export:text`（`{ format: 'fountain', text, suggestedFileName, traceId }`）与 `import:pick` 不合并——为避免与 FDX 重复，设计冻结：**统一 `export:document`** 通道：请求 `{ format: 'fdx' | 'fountain' | 'docx', content: string | base64, suggestedFileName, traceId }`，响应 `{ filePath: string|null }`；导入统一 `import:pick` 请求 `{ formats: ('fdx'|'fountain')[], traceId }` → `ImportFilePayload { fileName, format, text } | null`。仅在这两个通道上扩展格式，contract 用 enum 校验（后续实现时按此最小白名单落地）。
- **分层**：`core/export/fountain/{serialize-fountain,parse-fountain}.ts` 纯函数 + 单测；用例与主进程适配同上。
- **测试**：`tests/unit/core/export/fountain.test.ts`（标题页、强制元素、角色+对白、转场、空行、中文、损坏回退全动作）、E2E `tests/e2e/fountain-io.spec.ts`。

### 3.3 DOCX 导出
- **用户流程**：菜单「导出 DOCX…」→ main 保存对话框 → 生成 `.docx` 原子写。导出沿当前分页/版式（美式剧本：Courier/12pt、场景标题粗体、对白缩进）用 `docx` 风格结构生成 OOXML，**不新增依赖**：手工构造最小 WordprocessingML zip（用 `fflate.zipSync`；`[Content_Types].xml`、`_rels/.rels`、`word/document.xml`、`word/styles.xml`、`word/_rels/document.xml.rels`），段落按元素类型设置 `w:ind`（对不同元素左缩进：对白 1in、角色 2.2in 等，单位 twips 1440/in）与对齐（转场右对齐）、`w:b` 场景标题粗体、`w:rFonts` Courier New、`w:sz` 24 半磅；ASCII/中文 XML 转义；分页用 `w:br w:type="page"`（按 `paginate` 结果每页断页，场号悬挂不作为文本写入或用制表符/留白，文档说明与 PDF 的差异）。
- **UI/测试 ID**：`export-docx-button` / `export-docx-menu-item`。
- **IPC**：`export:document`（`format:'docx'`，`content` 为 base64 zip 或 JSON 指令？冻结：renderer 生成 ZIP 字节不好跨 IPC 传二进制 → 传 `base64` 字符串（上限 50 MB）或传 `{ screenplay }` 由 main 复用 core serializer？更简单且一致：renderer 用纯函数 `buildDocxBytes(screenplay, preset, pages)` 生成 `Uint8Array` → base64 → `export:document`；contract 校验 `content` 最大长度。单一契约源。
- **分层**：`core/export/docx/{build-docx.ts,xml-escape.ts}`（纯函数、`fflate` 依赖在 core 允许？`fflate` 已是依赖；core 目前无第三方依赖原则——冻结：zip 打包放 `src/application/export/docx-zip.ts` 或 `src/core/export/docx` 显式允许 `fflate`（纯 JS 无 IO），并文档记录例外）；用例 `export-docx`；main 复用 `export:document` 原子写。
- **边界**：超长剧本内存/大小上限 10 MB 提示；无元素导出空文档合法；特殊字符（`&<>"`、控制符剔除）；日志脱敏。
- **测试**：`tests/unit/core/export/docx.test.ts`（解压校验 document.xml 段落类型/缩进/转义/分页）、E2E `export-docx.spec.ts`（导出文件存在、zip 可被 `fflate.unzipSync` 解析、document.xml 含标题文本与粗体标记）。

### 3.4 导出选项
- **用户流程**：点击「导出 PDF/DOCX/…」时如已启用选项则弹出 `export-options-dialog`（记忆上次选择，localStorage `screenplay.exportOptions`）；选项：
  - `export-option-titlepage` 标题页（checkbox；开启时 PDF/DOCX 前置标题页：标题、作者、日期；Fountain/FDX 标题页元数据）；
  - `export-option-scene-numbers` 显示场号（checkbox，默认开；关→隐藏悬挂场号前缀/不加 `Number`）；
  - `export-option-page-numbers` 页码（checkbox，默认开；右上/右上角 `1.`、`2.` 等，与美式规范一致）；
  - `export-option-continued` `(CONTINUED)` 开关（checkbox，默认开；对白跨页/场景续页标 `(CONTINUED)` 与 `CONTINUED:`/`CONT'D` 规则，文档明确规则）；
  - 纸张/字体边界说明（只读文案）：`export-options-note`「导出沿用美式电影剧本预设（US Letter / 12pt Courier / 1in 边距）；更改字体与纸张不在导出选项内。」
  - 按钮 `export-options-confirm` / `export-options-cancel`。
- **数据/算法**：`ExportOptions` 纯类型 `{ titlePage: boolean; sceneNumbers: boolean; pageNumbers: boolean; continued: boolean }`；分页测量基于 `US_FEATURE_PRESET` 不变，选项仅影响渲染（`renderPrintHtml(layoutDoc, preset, options)` 与 paginate 的续页标签由渲染层派生，不改 `paginate` 黄金输出——新参数可选默认保持旧行为，旧调用不破坏黄金测试）；标题页与页码在打印 HTML/DOCX 生成层追加；场景号开关控制 `.sp-line-prefix` 是否渲染；`(CONTINUED)` 按页尾/页首检测对白延续生成装饰行，不改模型。
- **兼容**：`renderPrintHtml` 与 `buildDocxBytes` 增加可选 `options` 参数默认值 = 全开（除 titlePage 默认关），已有 PDF E2E/黄金测试不传 options 时输出逐字节不变（黄金测试保证）。
- **IPC**：无新增（export:pdf 已接收 html；export:document 接收内容与 suggestedFileName）；选项只改 html/生成内容。
- **测试**：单测 `tests/unit/export/print-options.test.ts`（默认不变 + 各开关输出断言）；组件 `export-options-dialog.test.tsx`（默认值、切换、确认回调、记忆 localStorage、说明文案）；E2E `export-pdf.spec.ts` 扩展或新增 `export-options.spec.ts`（关闭场号/页码后导出 PDF 文本不含对应内容、标题页开关）。

### 3.5 按版本导出
- **用户流程**：版本管理对话框选中任一版本（自动/手动）时，预览面板操作栏新增「导出此版本…」`version-export-button` → 复选用例 `recoverBackup` 取该版本 `screenplay` → 走导出选项/导出 PDF（或统一导出对话框：PDF/DOCX/Fountain/FDX）保存对话框默认文件名 `${title}-${时间戳}.pdf`；只读预览，不切换当前文档、不改自动保存、不标脏。
- **数据/兼容**：版本快照为 `.screenplay` 文本，直接解析；不新增存储；导出过程不写 `.backup`。
- **IPC**：复用 `export:pdf` / `export:document`（无需新通道）。
- **分层**：`versions-dialog` 增加按钮回调 `onExportVersion(fileName)`；workspace 实现 `handleExportVersion`（`recoverBackup` → `paginate` → `renderPrintHtml`（带导出选项）→ `exportPdf`；DOCX 同理）；错误在对话框内展示。
- **测试**：组件 `versions-dialog.test.tsx`（按钮存在/回调/禁用）、`workspace-versions.test.tsx`（点击不触发 saveScript、调用 exportPdf 且 html 含该版本内容）、E2E `versions.spec.ts` 追加/新文件（手动版本导出 PDF 文件存在且包含该版本文本、当前文档与自动快照未变）。
- **子任务**：E1 导出选项 + 版式渲染（1 subagent）；E2 FDX/Fountain/DOCX（1 subagent，或拆分 E2a FDX/Fountain、E2b DOCX）；E3 按版本导出 + E2E/文档（主控或 1 subagent）。

---

## 4. P1 版本与数据（后续阶段，设计冻结，本轮不实现）

### 4.1 版本差异对比
- **用户流程**：版本管理对话框选中版本时操作栏新增「与当前对比」`version-diff-button`（切换标签/按钮）→ 预览区下方或右侧并排/统一 diff 视图 `version-diff-view`：按元素（以 id 优先、无 id 时按位置+类型）对齐两个 `Screenplay`：新增元素 `diff-line-added`、删除 `diff-line-removed`、修改 `diff-line-changed`（显示类型标签+旧/新文本，块内文字用词级/字符级 LCS 高亮 `diff-word-added`/`diff-word-removed`）；未变块折叠（显示「N 处未变」`diff-unchanged-count`）；统计 `diff-summary`（+新增块数 −删除块数 ~修改块数）。
- **数据/算法**：纯函数 `src/core/diff/screenplay-diff.ts`：`diffScreenplays(current: Screenplay, target: Screenplay): DiffResult`；元素对齐用 id 匹配（`Map`），保留顺序 LCS/Myers 简化按 id 序列 LCS + 同位置兜底；文本词级 diff 用 LCS（中文按字、英文按词，token 化 `Intl.Segmenter` 不可用时回退逐字符）；输出只读，不修改文档。
- **UI/组件**：`VersionDiffView` 复用版本预览面板滚动容器（固定高度 + 内部滚动，沿用 R6.1 布局）；不触发自动保存、不切换当前文档；Esc 关闭对话框。
- **IPC/存储**：无新增（版本内容经现有 `recoverBackup`）；无日志内容/标题。
- **错误/边界**：元素数以千计（百页）diff 需 O(n·m) 可控上限（词级 diff 每块超过 2000 token 先整块替换）；空版本、仅标题差异；当前未保存编辑与版本比较前先 `prepareToLeaveCurrent()`（不改变当前文档）。
- **测试**：`tests/unit/core/diff/screenplay-diff.test.ts`（新增/删除/修改/移动/重命名类型/标题差异/大文本回退）；组件 `version-diff.test.tsx`；E2E `versions-diff.spec.ts`。
- **子任务**：`core/diff` 纯函数 + 单测（subagent）；UI 集成（subagent/主控）。

### 4.2 旧版本另存为新剧本
- **用户流程**：版本预览操作栏「另存为新剧本…」`version-save-as-script-button` → 输入新剧本标题（默认 `${当前标题}（${版本时间}）`）对话框 `version-save-as-dialog`（`version-save-as-input`、`version-save-as-confirm`）→ `recoverBackup` 取版本内容 → `createScript` 用例写入新 `.screenplay`（重名自动 `-2`），刷新列表、toast「已另存为新剧本」，不切换当前文档、不改 `.backup`/不触发自动保存。
- **数据/IPC**：复用 `script:create`（已有 `text` 载荷）；新 id 不需要（版本自带 `%id` 需保留或新分配？冻结：保留原版本 `%id` 会与源剧本重复 → 另存时用全新 scriptId/元素 id？`.screenplay` 中 scriptId 用于 `.backup/<scriptId>/` 隔离，两个剧本同 id 会共享备份目录 → **必须重新分配 scriptId 与所有元素 id**（用 `ids.nextScriptId/nextElementId` 在用例层重建 `Screenplay`），再 `serializeScreenplay`）。用例 `saveVersionAsScript`（application，复用 `createScript` 落盘），无新 IPC 频道。
- **边界/错误**：源剧本不存在/版本被删（`FS_NOT_FOUND`）；创建失败提示不产生半成品（createScript 原子写）；新剧本标题空回退文件名；重名 `-2/-3`。
- **测试**：用例单测 `tests/unit/application/script/save-version-as-script.test.ts`（id 全新且不变量通过、重名、写盘内容）、组件/E2E（另存后列表多一条、打开内容正确、当前文档未变）。

### 4.3 切换版本前可选「另存当前为手动版本」
- **用户流程**：版本管理「切换到此版本」内联确认条增加勾选项 `version-save-before-switch-checkbox`「切换前把当前内容存为手动版本」（默认记住上次选择 localStorage；仅当当前内容与磁盘/目标不同时显示可选或始终显示）；勾选后确认 → 先 `prepareToLeaveCurrent()` → `createScriptVersion`（当前磁盘快照，label 默认 `切换前自动保存`）→ 若成功再执行原切换流程（内容相同则不标脏）；若创建版本失败 → 中止切换、对话框内错误、当前文档不动。toast 组合「已保存当前为手动版本」。
- **数据/IPC**：复用 `script:version-create`、`script:version-delete`、`script:recover-backup`；不改后端；自动快照仍唯一。
- **撤销/日志**：沿用；不新增日志事件。
- **测试**：组件 `versions-dialog.test.tsx`（勾选项、确认条文案、回调携带 saveFirst）、`workspace-versions.test.tsx`（顺序：flush→createVersion→恢复；createVersion 失败中止；内容相同仍可另存？冻结：即使内容相同也允许另存当前为手动版本前不写盘）、E2E `versions.spec.ts` 扩展。

### 4.4 项目级备份 / 恢复
- **用户流程**：首页/项目页操作「备份项目…」`project-backup-button` → 选择保存位置，生成 `.zip`（`<项目名>-backup-YYYYMMDD-HHmmss.zip`），内容 = 项目目录（`project.json`、`scripts/*.screenplay`、`.backup/**`、必要时不含 `.trash`）→ 原子写；「从备份恢复…」`project-restore-button` → 选 zip → 校验并**恢复到新目录**（不覆盖现有项目）→ 注册为项目并打开；非法/损坏 zip/路径穿越（`../`、绝对路径、符号链接）拒绝 `SYSTEM_INVALID_INPUT`；体积上限（如 200 MB）与条目数上限。
- **数据/IPC**：`project:backup`（`{ dir, traceId }` → `{ filePath: string|null }`，main 用 `dialog.showSaveDialog` + `fflate.zipSync` + 原子写）；`project:restore`（`{ traceId }` → `{ dir, project: ManagedProjectSummary } | null`，main 打开选文件对话框、校验 zip 条目白名单、解压到 `dialog` 选定的父目录子文件夹并用原子目录写入（先写临时目录再 rename）→ 注册目录）；或由 `project:restore` 用 `dialog.showOpenDialog` 选 zip + 父目录问询（两步：`restore:choose` + confirm；冻结为单通道 + `SCREENPLAY_E2E_RESTORE_ZIP`/`SCREENPLAY_E2E_CHOOSE_DIR` 测试注入）。白名单校验集中在 `main/persistence/project-archive.ts`（纯函数解包逻辑放 `core`? zip 读写有 IO 放 main；路径校验纯函数放 `core/archive/zip-entry-guard.ts`）。
- **日志**：`project.backup_created` / `project.restored` info（仅 `projectId/traceId/durationMs`）；失败 warn 带 errorCode，无路径/文件名。
- **测试**：单测路径穿越/zip 校验；集成 `fs-project-catalog`/新模块测试；E2E `project-backup.spec.ts`（备份→删除/新目录恢复→打开剧本内容与 `.backup` 存在、版本管理可见）。

### 4.5 回收站恢复 / 清理
- **用户流程**：项目首页「回收站」视图（`project-trash-view`）列出 `.trash` 中的项目与剧本（`project-trash-item`）：恢复 `project-trash-restore`（移回原目录；重名自动 `-恢复`）、彻底删除 `project-trash-purge`（二次确认 `project-trash-purge-confirm`）、清空回收站 `project-trash-empty`（二次确认）；剧本删除也进 `.trash`（现已有），增加「恢复剧本」入口（列表/回收站区）。恢复时若原路径已被占用 → 目标名追加 `-restored` 避免覆盖；`.trash` 目录本身不进备份（或进备份但标记为 trash；冻结：项目备份不含 `.trash`，剧本级备份在项目内 `.backup` 不含 `.trash`）。
- **数据/IPC**：`project:trash-list`（`{ traceId }` → `TrashEntry[]`：`{ id, kind:'project'|'script', originalName, trashedAtMs, projectDir? }`，不含绝对路径给 renderer？renderer 需要 dir 操作，保持现有模式本地目录可下发但不进日志）、`project:trash-restore`、`project:trash-purge`、`project:trash-empty`（均为 main 内 `rename`/`rm` 原子化；`project:trash` 已存在）；剧本级恢复可经 `script:trash-list/restore/purge` 或统一 `trash:*` 通道（冻结：统一 `trash:list`、`trash:restore`、`trash:purge`、`trash:empty`，payload 用 `TrashRef { scope:'project'|'script', id, dir }`）。恢复项目后自动注册目录。
- **日志**：`trash.restored/purged/emptied` info/warn，仅 traceId/durationMs/errorCode，不含名称/路径。
- **测试**：catalog 单测/集成（恢复重名、损坏条目跳过）、组件 `project-trash.test.tsx`（列表/确认/空态）、E2E `trash-restore.spec.ts`。

### 4.6 会话恢复（上次项目 / 剧本 / 光标）与窗口标题保存状态
- **会话恢复**：
  - 数据：`localStorage` 键 `screenplay.lastSession` = `{ dir, fileName, elementId?: string, textOffset?: number, selectionFrom?: number, selectionTo?: number, savedAtMs }`（纯 renderer，无 IPC；按项目目录与文件名记录；仅记录「上次打开」成功且未处于冲突/删除时；退出项目时不清除，删除剧本/项目时清理对应记录）。
  - 启动流程：欢迎页/首页可恢复上次项目？冻结：启动自动打开上次项目与上次剧本（若目录仍存在且 `project.json` 有效，`openProject` 失败则静默回退首页并清记录不弹错——或显示非阻塞提示）；打开剧本后编辑器把选区恢复到元素 id 对应的文本偏移（元素不存在则忽略）；`E2E` 需在独立 userData 下可预测：`SCREENPLAY_E2E_DISABLE_SESSION_RESTORE=1` 时跳过（既有 E2E 注入？为避免既有 22 条 E2E 因为上次会话干扰，每个 E2E 使用独立 userData 目录，天然不串；若同一测试内重启需恢复时会用到，`versions.spec.ts`/`rename-title.spec.ts` 重开断言不依赖自动打开则需确保打开项目后自动打开上次剧本不会破坏其断言——需在实现阶段逐个核对 E2E，必要时 E2E helper 默认禁用自动恢复，仅 session spec 显式开启）。
  - UI/测试 ID：`session-restore-toast` 可选提示「已恢复上次会话」；设置项「启动时恢复上次项目」默认开（`screenplay.sessionRestore` localStorage）。
  - 游标恢复：`EditorSurface` 新 handle `restoreCursor(elementId, offset)` 或 props `initialCursor`；不改 `.screenplay`；恢复不标脏、不写盘、不触发保存。
- **窗口标题保存状态**：
  - main `window.setTitle`：`{title} — {appName}`，保存状态前缀 `●`（dirty）或 `*`；通过新 IPC `window:set-title`（请求 `{ title: string, dirty: boolean, traceId? }`，Zod 限制长度 ≤ 300，不含路径）由 renderer 在 `active/title/saveStatus` 变化时调用（节流 100ms）；退出/无文档回退 `appName`。日志不记录标题。
  - 可选系统托盘/关闭保护沿用 `beforeunload`；文档说明。
- **测试**：单测纯 session 序列化/校验；组件恢复流程；E2E `session-restore.spec.ts`（打开项目/剧本、在第二段放置光标、关闭重开恢复到同项目同剧本同光标、不标脏不产生保存；标题变化断言 `page.title()`/`evaluate(() => document.title)`? Electron 窗口标题需经 main 检查：E2E 可 `app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].getTitle())` 验证 dirty/clean 前缀）。
- **子任务**：F1 会话恢复（renderer）；F2 窗口标题状态（main+IPC+renderer）；F3 回收站/项目备份（main 持久化 + IPC + UI）。

---

## 5. P1 快捷键自定义与发布（后续阶段，设计冻结，本轮不实现）

### 5.1 快捷键自定义 / 冲突提示
- **用户流程**：帮助菜单/设置「键盘快捷键」对话框升级：每行显示命令 + 当前绑定，点击「编辑」`shortcut-edit-button` → 录制按键 `shortcut-recorder`（捕获下一个组合键，Esc 取消）→ 已占用时冲突提示 `shortcut-conflict-hint`「与「{命令}」冲突」并拒绝保存或提供替换确认；「恢复默认」`shortcut-reset-all-button`；持久化到 `settings.json`（`settings:update` 扩展 `shortcuts` 字段：`Record<CommandId, ShortcutBinding[]>`；Zod 校验合法键与长度上限）或 localStorage？冻结：走 `settings.json`（用户级跨项目一致；`settings-store` 原子写已有）；`toElectronAccelerator` 在菜单构建时用自定义覆盖（main 启动读取 settings 并 `Menu.setApplicationMenu` 重建）；渲染层 `shortcut-store` 合并默认目录 + 覆盖；冲突检测复用 `signature`（shared 导出 `shortcutSignature`），保留平台 `onlyOn` 规则；app 作用域浏览器兜底 keydown 用合并后的绑定；PM keymap 需在 `EditorSurface` 用合并绑定构建（`editorKeymapPlugin(getBindings)`，依赖变更时重建/或优先在 keydown 处理器查表）；平台保留键黑名单（系统快捷键不可占用）。
- **数据/边界**：`AppSettings` 新增 `shortcuts?: Record<string, ShortcutBinding[]>`（可选，旧 settings.json 兼容）；非法/未知 CommandId/重键回退默认；录制组合键规范化（key 小写、Mod/Alt/Shift 顺序）；不支持纯修饰键；冲突提示即时；清理缓存不丢默认。
- **测试**：shared 冲突/规范化单测；settings-store 持久化单测；IPC contract；组件录制/冲突/重置；E2E 改绑后触发新键、菜单快捷键更新（若有桥）、重启保留。

### 5.2 安装版与发布流程
- **构建**：`electron-builder` 已存在（`pack:win`）；新增 `dist:win`（NSIS 安装包/便携版），版本号读取 `package.json`；输出 `release/`（勿与本轮混淆）；应用图标/签名占位说明；升级时保留 userData（settings/projects）；不修改 `.screenplay` 关联（可在文档说明）。
- **流程**：`docs/development/release-checklist.md`：版本递增（package.json + CHANGELOG + git tag）→ `npm run verify` → `npm run test:e2e` → `npm run pack:win` / 安装包 → 冒烟（安装/首次启动/打开项目/保存/导出 PDF/版本管理/卸载保留或清理数据说明）。
- **测试**：构建脚本 smoke（校验产物文件存在/版本号一致）；不引入 CI 凭据。

### 5.3 CI 跑 `verify + E2E`
- **设计**：GitHub Actions（或项目仓库所用平台）`.github/workflows/ci.yml`：`windows-latest` 矩阵；步骤：checkout → Node 版本（与开发一致）→ `npm ci` → `npm run verify` → 构建 → `npx playwright test`（E2E 在本机 Electron 无需下载浏览器；注意 Playwright 默认可能尝试下载 chromium，配置 `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` 仅用 Electron）；缓存 npm；上传失败 `test-results/` 产物；超时 30 min；不运行 `pack:win`（发布单独 workflow 手动触发）。
- **测试**：本地模拟 `act` 可选；workflow YAML lint 由人工/脚本校验；文档写明必需环境（Windows、中文文件名、Electron 沙箱）。

### 5.4 import-draft E2E 抗抖动加固
- **根因回顾**：`tests/e2e/import-draft.spec.ts:128`「取消导入」偶发 10s 等 `import-draft-dialog` 超时（历史抖动）。
- **方案**：wait 条件从固定超时改为状态驱动：等待 `pickDraft` 的 IPC 响应（mock 注入有效路径或取消）后再等对话框出现/不出现；把依赖系统文件对话框路径的 `SCREENPLAY_E2E_PICK_DRAFT` 注入改为在测试内显式设置并等待 `expect.poll`；断言对话框在取消时永不出现（用短轮询 + 稳定等待，确认 pick 完成后再判断）；重试仅限该测试（保守不加全局 retries）；记录耗时基线。E2E helper 抽 `waitForDialogSettled`。
- **测试**：连续跑 10 次 `import-draft.spec.ts` 全绿（本地验证脚本）；全量 29+ 条稳定。

### 5.5 百页长剧本性能基准
- **基准数据**：生成 100 页（约 5500 行/≈120 场/≈35,000 字）随机合法 `Screenplay`；脚本 `scripts/bench/long-script.mjs`（或 vitest bench 单独配置，**不进入默认 `npm run verify`**）：测量：解析 `parseScreenplay`（ms）、序列化（ms）、首次 `paginate`（ms）、编辑典型操作（插入块/移动块/输入一字符）在真实 Electron 渲染器内的耗时（E2E benchmark spec 输出到 `performance.json`，非断言或宽松阈值断言防环境抖动）、场景导航打开/滚动、查找全部匹配、写作统计面板打开、自动保存落盘耗时。
- **阈值**：软预算写入文档（如解析 < 50ms、paginate < 200ms、单次编辑事务 < 16ms、面板打开 < 100ms），CI 用 3 倍宽限；内存峰值（process.memoryUsage 采样）记录。
- **优化预案**：若超标：场景范围/字数 memo 化、`sceneNumberEntries` 缓存、装饰仅在 doc 变化时重建、查找匹配分块限流、stats 面板懒计算（打开时才算分页）。
- **测试/文件**：`tests/e2e/perf-long-script.spec.ts`（标记 `@perf`，默认 skip 或由 `PERF=1` 启用，避免拖慢常规 E2E）；`docs/development/perf-baseline.md` 记录结果。
- **子任务**：G1 CI + import-draft 抗抖动；G2 性能基准脚本 + 文档；G3 快捷键自定义；G4 发布流程（多为配置/文档，可派单个 subagent 或主控收尾）。

---

## 6. 文件所有权矩阵（Phase 1）

> 主控（我）在派单前已落盘：`docs/development/round9-p0p1-design.md`、`src/shared/command-catalog.ts`、`src/main/menu/app-menu.ts`、行间距（`editor.css` / `EditorSurface.tsx` 行高相关只读交接）。A 完成后主控审查并向 B 交接共享文件。

| 路径 | 主控 | Subagent A（查找替换 / 场景导航 / 整场） | Subagent B（多选 / 粘贴 / 统计专注缩放） |
| --- | --- | --- | --- |
| `src/core/editor-text/find-replace.ts` |  | **新建** | 只读 |
| `src/core/editor-text/scene-ranges.ts` |  | **新建** | 只读（统计复用） |
| `src/renderer/features/script-editor/search/*` |  | **新建** |  |
| `src/renderer/features/script-editor/scene-nav/*` |  | **新建** |  |
| `src/renderer/features/script-editor/operations/block-ops.ts` |  | **新建**（冻结导出） | 只读（import） |
| `src/renderer/features/script-editor/components/FindReplaceBar.tsx` |  | **新建** |  |
| `src/renderer/features/script-editor/components/SceneNavigator.tsx` |  | **新建** |  |
| `src/renderer/features/script-editor/multiselect/*` |  |  | **新建** |
| `src/renderer/features/script-editor/paste/*` |  |  | **新建** |
| `src/core/import/paste-recognition.ts` |  |  | **新建** |
| `src/core/stats/daily-writing.ts` |  |  | **新建** |
| `src/renderer/features/script-editor/typography.ts` | **新建（行间距阶段已落盘）** | 只读 | 只读（`editorFontStyle(fontScale)` 接入） |
| `src/renderer/features/script-editor/preferences.ts` |  |  | **新建** |
| `src/renderer/features/project/writing-stats-panel.tsx` |  |  | **新建** |
| `src/renderer/features/script-editor/components/EditorSurface.tsx` | 行间距改动（Phase 1 先落盘，后冻结交接） | **修改**（find 插件/浮层、handle 方法） | **修改**（多选/批量/粘贴/onNotify/fontScale，基于 A 后版本） |
| `src/renderer/features/script-editor/index.tsx` |  | **修改**（handle 类型 + find 注释） | **修改**（onNotify/fontScale 类型） |
| `src/renderer/features/script-editor/editor.css` | 行间距 `--sp-line-height` + 紧凑 gap | **修改**（find 高亮样式；勿改行高变量语义） | **修改**（多选高亮、批量工具条、粘贴相关；勿改行高变量语义） |
| `src/renderer/pages/script-editor/workspace.css` |  | **修改**（场景导航面板/窄屏；专注模式样式可留给 B） | **修改**（统计面板、专注模式 `data-focus-mode`、批量工具条若需要、zoom 按钮） |
| `src/renderer/pages/script-editor/workspace-page.tsx` |  | **修改**（场景导航状态/按钮/菜单/命令分发 `view.find`、`view.toggleSceneNavigator` + handle 调用） | **修改**（统计面板/目标/今日字数、专注模式、字号状态与 localStorage、`view.toggleFocusMode`/`view.writingStats`/`view.zoom*` 分发、`onNotify` 传 toast、`fontScale` 传编辑器） |
| `src/renderer/pages/script-editor/editor-status-bar.tsx` |  | 不改 | **修改**（写作统计按钮、字号按钮） |
| `src/renderer/stores/app-store.tsx` |  | 不改 | 不改（本地状态即可） |
| `src/shared/**`、`src/main/**`、`src/application/**` | 全量拥有（本轮 A/B 均不改；无新增 IPC） | 不改 | 不改 |
| 测试：`tests/unit/core/editor-text/*`、`tests/unit/editor/find-replace*`、`tests/unit/editor/scene-ops*`、`tests/unit/editor/block-ops*`、`tests/component/script-editor/find-replace.test.tsx`、`tests/component/script-editor/scene-navigator.test.tsx`、`tests/component/app/workspace-scene-nav.test.tsx`、`tests/e2e/find-replace.spec.ts`、`tests/e2e/scene-navigator.spec.ts` |  | **新建** |  |
| 测试：`tests/unit/core/import/paste-recognition.test.ts`、`tests/unit/core/stats/daily-writing.test.ts`、`tests/unit/editor/multiselect.test.ts`、`tests/unit/editor/smart-paste.test.ts`、`tests/component/script-editor/batch-toolbar.test.tsx`、`tests/component/script-editor/smart-paste.test.tsx`、`tests/component/app/writing-stats.test.tsx`、`tests/component/app/workspace-focus-zoom.test.tsx`、`tests/e2e/multiselect.spec.ts`、`tests/e2e/smart-paste.spec.ts`、`tests/e2e/writing-stats.spec.ts` |  |  | **新建** |
| 既有测试（`tests/component/script-editor/editor-surface.test.tsx`、`tests/unit/editor/*` 等）按需增量（各自涉及处；避免同时改同一文件：A 先改 `editor-surface.test.tsx` 的 find/场景部分，B 再追加） |  | 按需 | 按需 |
| 文档（`CHANGELOG.md`、`docs/development/implementation-parts.md`、`README.md`、`docs/**`） | **全量** | 不改 | 不改 |

**并行策略**：A 与 B 按顺序 dispatch（A 完成 → 主控审查/跑 A 定向测试 → 把 A 的成品与 `block-ops.ts`/`scene-ranges.ts` 交接给 B → B 在其之上集成）。B 派单时会额外收到 A 完成后共享文件的现状摘要（新增 handle 方法、插件注册位置、命令分发 case）。

**集成期裁定（Phase 1 实施后补充，后续阶段沿用同样约束）**：
- 场景导航行采用**两行式**：第一行完整显示场号 + 场景标题 + 字数，第二行常驻上移 / 下移 / 复制 / 删除 / 拖拽手柄（避免操作按钮挤压标题截断或遮挡点击）。
- 专注模式：「退出专注模式」按钮仅在 `data-focus-mode="true"` 时条件渲染（不依赖 CSS 隐藏）；顶栏保留当前剧本标题（`focus-mode-title`）与保存状态，隐藏侧栏开关、面包屑、更多按钮、底部状态栏、预览与场景导航面板。
- 每日字数额外约束：`openScript` 建立当日基线时必须显式传入新打开的 `${projectId}:${scriptId}`（此时 `active` 尚未更新，不能用旧 `dailyKey`）。

---

## 7. Phase 1 验收清单

- [ ] 行间距：编辑区行内 `--sp-line-height` = 24px（12pt × 1.5），`US_FEATURE_PRESET`/分页/PDF 黄金测试不变；真实 Electron 中文长段无重叠，截图前后对比已保存；紧凑间隙最终值记录。
- [ ] 命令目录：新增 7 个 `view.*` 命令；预览/快捷键对话框/应用菜单自动包含；快捷键无冲突；`npm run verify` 通过。
- [ ] 查找替换（A）：即时高亮 + 计数/0 匹配提示 + Enter/Shift+Enter 跳转 + 替换当前/全部（一步撤销）+ Esc 关闭恢复焦点 + 只读限制 + 无变化不标脏；单测/组件/E2E 通过。
- [ ] 场景导航（A）：顶栏/菜单开关、右侧停靠、场号+标题+字数、当前场高亮、点击定位聚焦、空态、前言排除；整场上移/下移/复制/删除/拖拽（单步撤销、新 id 唯一、手写场号保留）；单测/组件/E2E 通过。
- [ ] 多选批量（B）：Shift+点击/跨块选区派生、`batch-toolbar`、批量上移/下移/删除/六类转换、Esc/取消、一步撤销；单测/组件/E2E 通过。
- [ ] 粘贴智能识别（B）：多行结构化粘贴（复用 `parseRoughDraft`）、无结构拆 action、单行默认内联、新 id、一步撤销、toast「已识别粘贴 N 个元素」；单测/组件/E2E 通过。
- [ ] 写作统计/目标/专注/字号（B）：面板（总字数/场数/页数/元素数/今日字数/目标进度/各场字数/空态）、目标校验与持久化、今日口径（打开不算、跨日重置、撤销不增）、专注模式（隐藏侧栏与非必要 chrome、Esc/按钮/快捷键退出并恢复）、字号 90/100/110/120 持久化且不影响导出；单测/组件/E2E 通过。
- [ ] 全量回归：`npm run verify`（tsc + eslint + vitest）全绿；`npm run test:e2e` 原 22 条 + 新增全部通过；真实 Electron 视觉复核截图；清理 `test-results/`、`%TEMP%\sp-e2e-*`、临时项目、残留 electron 进程。
- [ ] 未执行 `git commit` / `pack:win`；未改 `tests/剧本/测试1`；未新增依赖；文档与 CHANGELOG 已同步。
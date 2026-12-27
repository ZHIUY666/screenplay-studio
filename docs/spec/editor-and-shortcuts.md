# 编辑器交互与快捷键规范

本文描述元素操作语义、Enter 规则、快捷键表与右键间隙插入行为。命令 ID、标题、快捷键与作用域的唯一权威定义在 `src/shared/command-catalog.ts`；本文表格与目录由 `tests/unit/docs/` 下的一致性测试双向校验（命令 ID 全覆盖、按键 token 一致）。

## 1. 元素操作语义

### 1.1 类型转换

- 把当前元素转换为目标类型时，保留文本、`id` 与选区；一步撤销。
- 六类转换命令按下标顺序对应 `Mod+Alt+1..6`：场景标题、动作、角色名、表演提示、对白、转场。
- 循环切换在六类之间正向/反向轮换，不改变文本与 `id`。
- 右键「转换元素」菜单以右键命中的块为目标，与当前选区/光标所在块无关（见 §3.2）。

### 1.2 删除与退格

- 光标在块首按 `Backspace`：
  - 空块：非首块删除该块，光标落到前一块末尾；首块且唯一块删除后得到空文档；首块空块不跨块删除。
  - 非空块：非首块把文本合并到前一块末尾（保留前一块的类型、`id` 与属性）；首块不跨块合并。
- 光标不在块首（或存在选区）时，`Backspace` 交还默认删字符行为。
- 结构操作独立成步，可一步撤销；不做隐式“自动清理空块”。

### 1.3 移动

- `Alt+↑` / `Alt+↓` 与相邻块交换位置；首块上移、末块下移时无变化。
- 交换后 `id`、文本与属性完整保留，选区跟随到移动后块内的相同偏移；一步撤销。

### 1.4 Enter 智能新建

- 光标在块尾（含空块）：按下表在块后新建空块；光标放入新块。
- 光标在文本中间：按当前类型拆分，原块保留 `id` 与前段，新块以新 `id` 承载后段。
- 有选区时先删除选区，再按删除处判断。

| 当前类型 | 按 Enter 产生的下一块 |
| --- | --- |
| `sceneHeading` | `action` |
| `action` | `action` |
| `character` | `dialogue` |
| `parenthetical` | `dialogue` |
| `dialogue` | `character` |
| `transition` | `sceneHeading` |

### 1.5 块内软换行

- `Shift+Enter` 在当前元素内插入软换行（`hard_break`），仍是同一个元素，不新建块。

### 1.6 空文档输入规则

- 空文档下点击编辑区或按 `Enter`，创建首个 `action` 块并放入光标。
- 空文档直接输入文本时，首个块为 `action`，文本进入该块。
- 空文档引导层提示：右键两段之间插入任意元素、右键元素更改元素类型、`Ctrl+Alt+1–6` 切换元素类型、`Enter` 新建下一元素；首次输入后仅保留一行浅提示（右键两段之间可插入元素 · 右键元素可更改类型）。

### 1.7 场号自动排列与重排

- 场景标题的 `number` 是持久属性：已有非空手写编号（含 `12A`、跳号、重复值）原样保留；`number` 为空/null 的场景标题在变更事务后由编辑器按出现顺序自动补齐为 `1..N` 顺序号，补齐事务不进入撤销历史。
- 转换类型时 `number` 清空；非场景标题不携带 `number`；转回场景标题后由自动补齐按出现位置获得顺序号。
- 命令 `element.renumberScenes`（重排场号）遍历全部场景标题，按出现顺序覆盖手写编号为 `1..N`，整次重排合并为一步可撤销操作；无场景标题时不产生事务。该命令无默认快捷键，经「更多」菜单与应用菜单入口触发。
- 场号只在编辑区以悬挂伪元素显示；分页预览与 PDF 本轮不展示场号。

### 1.8 当前块与场景标题观感

- 当前光标所在顶层块显示浅色高亮（`--ui-color-current-block-bg`），并在块左缘外侧 8px 处以 `::after` 绘制 2px 朱砂竖线；装饰不占布局盒、不遮挡首字与悬挂场号；选区跨块时只标起始块；空文档 / 只读视图同样按选区指示。编辑区根节点不套全局焦点环，焦点态由当前块高亮与竖线承担。
- 场景标题在编辑区、分页预览与打印/PDF 均为粗体（`font-weight: 700`），纯渲染层样式，不进入排版测量与分页计算。

## 2. 快捷键表

`Mod` 在 macOS 为 `Cmd`，在 Windows/Linux 为 `Ctrl`。下表快捷键文案以 Windows/Linux 平台为准；macOS 由快捷键模型按平台生成提示。

| 命令 ID | 快捷键 | 作用域 |
| --- | --- | --- |
| `element.convert.sceneHeading` | `Ctrl+Alt+1` | editor |
| `element.convert.action` | `Ctrl+Alt+2` | editor |
| `element.convert.character` | `Ctrl+Alt+3` | editor |
| `element.convert.parenthetical` | `Ctrl+Alt+4` | editor |
| `element.convert.dialogue` | `Ctrl+Alt+5` | editor |
| `element.convert.transition` | `Ctrl+Alt+6` | editor |
| `element.cycleKindForward` | `Tab` | editor |
| `element.cycleKindBackward` | `Shift+Tab` | editor |
| `element.smartNew` | `Enter` | editor |
| `element.softBreak` | `Shift+Enter` | editor |
| `element.insertActionBelow` | `Ctrl+Enter` | editor |
| `element.insertBetween` | `Ctrl+Shift+Enter` | editor |
| `element.moveUp` | `Alt+↑` | editor |
| `element.moveDown` | `Alt+↓` | editor |
| `edit.undo` | `Ctrl+Z` | editor |
| `edit.redo` | `Ctrl+Shift+Z / Ctrl+Y` | editor |
| `script.save` | `Ctrl+S` | app |
| `script.new` | `Ctrl+N` | app |
| `project.open` | `Ctrl+O` | app |
| `file.exportPdf` | `Ctrl+Shift+E` | app |
| `help.shortcuts` | 无快捷键 | app |

补充按键规则：

- `Esc` 将焦点移出编辑器（非命令目录命令）。
- `Ctrl+Y` 仅在非 macOS 平台作为重做；macOS 重做使用 `Ctrl+Shift+Z` 对应的 `⌘+⇧+Z`。
- 应用菜单、帮助页与本规范都从命令目录读取，不在各处手抄第二份快捷键表。编辑页不再渲染顶部转换工具栏；命令目录中的 `toolbarVisible` 仅作为元数据保留，不在界面生成按钮。

## 3. 右键交互：间隙插入与元素转换

“两行”指两个元素块之间，不是自动换行后的视觉行。

### 3.1 间隙挂件与行间留白

1. 每两个块之间（含首块前、末块后）放置流内占位的不可编辑间隙挂件；空文档在位置 0 放一个间隙。DOM 顺序为 `gap0, block0, gap1, block1, …, blockN-1, gapN`。
2. 间隙在流内占据真实留白：常规高度为 `calc(var(--sp-line-height) * 1.25)`（约 20px）；当下一个块为 `parenthetical` / `dialogue` 时压缩为 8px；末尾间隙与空文档间隙同样为常规高度。不再使用零高度挂件或负外边距热区。
3. 间隙挂件携带 `data-next-kind`，指向其后第一个块的类型；末尾间隙与空文档间隙无该属性。间隙中的朱砂横线与 `+` 手柄垂直居中于间隙，hover 时显示手柄。
4. 在间隙上右键：阻止默认菜单，记录插入索引 `gapIndex`（`0..elements.length`），弹出六类元素菜单。选择类型后：生成新 `id`、插入空块、把光标放入并滚动可见、关闭菜单；整个动作是一步撤销。
5. 菜单打开后记录的目标间隙不因文档后续变化重算；窗口失焦不关闭，回到窗口后可继续操作。

插入菜单键盘操作：

- `Esc` 关闭菜单；
- `↑` / `↓` 循环高亮项；`Home` / `End` 跳到首项 / 末项；
- `Enter` 选中高亮项。

必须覆盖的场景：空文档、首块前、末块后、连续插入、中间插入、失焦后目标位置保持、一次撤销回到插入前并把焦点还给原块。

### 3.2 右键元素转换

1. 右键任意元素块（含块内文字，非只读）：拦截浏览器默认菜单，弹出「转换元素」菜单；目标是右键命中的块，与当前选区/光标所在块无关。只读文档右键不拦截、不弹菜单。
2. 菜单宽 224px，标题「转换元素」；六项固定顺序为 `ELEMENT_KINDS`（场景标题、动作、角色名、表演提示、对白、转场），标签为 `ELEMENT_KIND_LABELS`；编号 `01–06` 与「当前」徽标由 CSS 渲染，按钮文本仅保留中文标签。当前类型项 `aria-checked="true"` 并带 `data-current="true"`，其余项 `aria-checked="false"`。
3. 选择非当前类型：把命中块转换为目标类型，保留 `id` 与文本、清空 `number`，DOM class 由 `sp-kind-<旧>` 变为 `sp-kind-<新>`；触发 onChange 与自动保存；菜单关闭、焦点回到编辑器；独立一步可撤销。选择当前类型：仅关闭菜单，不改动。
4. 菜单键盘操作：`Esc` 关闭；`↑` / `↓` 循环高亮（初始活动项为当前类型）；`Enter` / `Space` 选中高亮项；外部点击关闭菜单。
5. 与间隙插入菜单互斥：右键块只出现转换菜单，右键间隙只出现插入菜单；打开其一即关闭另一。旧行为「文字内部右键不拦截默认菜单、不打开插入菜单」已废止。

必须覆盖的场景：跨类型转换保留 `id`/文本、`number` 被清空、一步撤销、落盘重开类型保持、Esc 关闭不改类型、键盘方向键 + Enter 转换、两菜单互斥、只读不拦截。

## 4. 命令注册表

- 一个动作一个命令 ID；快捷键映射、应用菜单、帮助页共用同一注册表。编辑页不再渲染顶部转换工具栏，命令目录中的 `toolbarVisible` 仅作为元数据保留；元素转换由右键菜单、快捷键（`Mod+Alt+1–6` 与 `Tab` 循环）与应用菜单/帮助入口完成。
- `editor` 作用域命令由 ProseMirror 编辑器执行；`app` 作用域命令由渲染壳层分发（保存、新建剧本、打开项目、导出 PDF、快捷键帮助）。
- 命令 ID 命名为 domain.action 形态（域.动作），定义与元数据见 `COMMAND_CATALOG`。
- `element.renumberScenes` 为 `editor` 作用域命令：按场景标题出现顺序重排场号为 `1..N`，覆盖手写编号，整次重排一步可撤销；无默认快捷键，由「更多」菜单与应用菜单「元素」子菜单触发。

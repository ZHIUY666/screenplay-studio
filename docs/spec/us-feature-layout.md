# `us-feature` 美式版式规范

本文描述美式电影剧本排版预设 `us-feature` 的数值与规则。预设常量定义在 `src/core/layout/presets/us-feature.ts`，排版算法在 `src/core/layout/`；本文数值与预设由 `tests/unit/docs/` 下的一致性校验核对。

## 1. 坐标系与单位

- 所有坐标与尺寸单位为英寸（in）；排版纯函数不依赖 DOM / Canvas / PDF。
- 坐标原点在页面左上角；`x` 为距左边界距离，`y` 为距顶边界距离。
- 文本测量由 `MeasureText` 接口注入：生产环境用 Canvas 测量，测试用固定字符宽度表，保证快照确定、快速。禁止用 `text.length * 0.1in` 估算中文换行。

## 2. 纸张与边距

| 项目 | 值 |
| --- | --- |
| 纸张宽度 | 8.5 in（US Letter） |
| 纸张高度 | 11 in |
| 上边距 | 1.0 in |
| 下边距 | 1.0 in |
| 左边距 | 1.5 in |
| 右边距 | 1.0 in |
| 内容区高度 | 9.0 in |
| 行高 | 1/6 in（12pt），每页约 54 行 |

## 3. 字体

| 项目 | 值 |
| --- | --- |
| 字号 | 12pt |
| 行高 | 1/6 in |
| 字体族 | `"Courier Prime", "Courier New", "Sarasa Mono SC", "Noto Sans Mono CJK SC", "Microsoft YaHei", monospace` |

拉丁字符走 Courier 等宽字体；中文回退到等宽 CJK 字体；字体族顺序在预设中固定，组件不得手抄第二份。

## 4. 元素缩进与对齐

| 元素 `kind` | 距左边界 | 宽度 | 对齐 |
| --- | --- | --- | --- |
| `sceneHeading` | 1.5 in | 6.0 in | 左对齐 |
| `action` | 1.5 in | 6.0 in | 左对齐 |
| `character` | 3.7 in | 2.3 in | 左对齐 |
| `parenthetical` | 3.1 in | 2.0 in | 左对齐 |
| `dialogue` | 2.5 in | 3.5 in | 左对齐 |
| `transition` | 1.5 in | 6.0 in | 右对齐（内容右边界 7.5 in） |

> 场景标题粗体（编辑区 / 分页预览 / PDF 均为 `font-weight: 700`）属于纯渲染层 CSS，不进入文本测量、缩进宽度、行高与分页计算，黄金分页样本与 LayoutLine 字段不变；本轮预览与 PDF 不展示悬挂场号，场号仅在编辑区显示。

> 编辑区当前块浅色高亮、块外左侧 2px 竖线与场景标题悬挂场号均为纯渲染层叠加（背景色 + 绝对定位伪元素），不改变元素盒几何、行盒、`MeasureStyle` 与分页测量，黄金分页样本数值不变。

> 稿纸随内容自动增高（`.sp-editor-host` 设 `flex: 0 0 auto; height: auto; min-height: 11in`，至少一页 11in）同样是纯渲染层约定：不改宽度、缩进、行高、当前块竖线与高亮，也不改打印与分页测量；纵向滚动由 `.ws-editor-area` 承担，黄金分页样本数值不变。
>
> 版本管理对话框属于应用内 UI（非稿纸版式）：列表栏与预览区在固定可用高度（`.versions-columns` 约 `clamp(320px, 50vh, 440px)`）内各自内部滚动，预览区为固定头部 + 固定操作栏（「切换到此版本」/ 删除 / 内联确认栏）+ 仅内容块区滚动的结构，长剧本预览不会把切换入口推离可见区；自动版本为唯一一份 `autosave.screenplay` 快照，自动与手动版本均可删除、均有内联二次确认；该布局只影响对话框，不参与稿纸版式、分页与导出测量。

段前空行（`spacingBeforeLines`）：

| 元素 `kind` | 段前行数 |
| --- | --- |
| `sceneHeading` | 1 |
| `action` | 1 |
| `character` | 1 |
| `parenthetical` | 0 |
| `dialogue` | 0 |
| `transition` | 1 |

## 5. 行槽与换行规则

- 每个排版行占据一个行槽；行高固定 1/6 in。
- 文本按注入的测量结果在元素宽度内换行；超宽文本在词/字符边界折行。
- 块内软换行保留为独立排版行；段内空行保留。
- 页首不叠加无意义的段前空行。

## 6. 分页与 keep 规则

| 规则 | 预设值 | 含义 |
| --- | --- | --- |
| `minLinesAtPageBottom` | 2 | 块跨页时，页底至少保留 2 行 |
| `minLinesAtPageTop` | 2 | 块跨页时，页顶至少保留 2 行 |
| `headingWithNextLines` | 1 | 场景标题至少与后一个块的首行同页 |
| `characterWithNextLines` | 2 | 角色名与后续台词前两行同页 |
| `parentheticalWithNextLines` | 1 | 表演提示不与后面的对白分开 |

补充规则：

- 不超过 2 行的块不拆分。
- 动作和对白跨页拆分时，页底与页顶都至少保留 2 行。
- 场景标题不能孤零零留在页底。

## 7. 页码

- 从第 2 页开始显示页码；第 1 页不显示。
- 页码位于右上角：距顶 0.5 in，距右 1.0 in，字号 12pt。

## 8. 跨页拆分边界

- 可拆分的最小单元是排版行；对白组（角色名 + 表演提示 + 对白）按 keep 规则尽量保持同页。
- 跨页时不在块内强行切断一个词；续页标记 `(MORE)` / `(CONT'D)` 属于后续增强，一期不输出。

## 9. PDF 导出流程

1. 由领域 `Screenplay` 经 `paginate` 得到 `LayoutDocument`；预览与 PDF 消费同一份结果。
2. `LayoutDocument` 渲染为只读打印视图 HTML。
3. 主进程隐藏窗口加载 HTML，调用 `webContents.printToPDF`，`preferCSSPageSize: true`、`printBackground: true`。
4. 字体由系统字体保证（含 CJK 回退字体）；换机器打开时排版以测量结果为准。

## 10. 一期边界

- 编辑区是连续流 + 样式 token，不做严格分页；严格分页只在预览与导出中体现。
- 后续新增稿件标准只新增或调整预设，不把条件分支写进排版算法。

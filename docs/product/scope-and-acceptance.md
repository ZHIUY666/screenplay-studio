# 产品范围与验收（MVP 0.1.0）

本文对齐《剧本管理工具架构设计》§13 的里程碑与验收清单，标注一期已实现项与对应验证方式。规则关键词遵循 AGENT.md §0：`必须` / `禁止` 为强制，`应当` 为默认执行，`可以` 为可选。

## 1. 一期范围（做什么）

- 一个项目包含多个剧本文件；项目即文件夹 + `project.json`，不引入数据库。
- 项目目录注册表（Round 2 扩展，本地 JSON，非数据库）：`<userData>/projects.json` 缓存 `dir / name / createdAtMs / lastOpenedAtMs`，支持列出、注册、重命名、非破坏性删除（移入父目录 `.trash/`）与在系统文件管理器中显示；剧本数、字数、修改时间列出时由目录扫描派生，不缓存进 `project.json`。
- 六类元素：场景标题、动作、角色名、表演提示、对白、转场；支持新增、修改、删除、类型转换、上下移动、撤销/重做。
- 美式电影剧本排版：编辑区按预设缩进与字体显示；分页预览与 PDF 导出使用同一份排版结果。
- 基础快捷键；任意两个元素块之间可右键插入新元素（含首块前、末块后）；右键元素可转换为任意其他类型（保留 id/文本、一步撤销）；元素间有真实留白，插入线位于两行之间。
- 本地自动保存、手动保存、原子写入、备份；格式解析失败或版本不兼容时不覆盖原文件。
- 本地日志、错误边界、诊断包导出；远程错误监控默认关闭，用户显式开启后才启用。
- Round 4 编辑页观感与场号：当前元素块浅色高亮与块外左侧 2px 朱砂竖线、场景标题粗体、场号自动排列（保留手写编号）与「重排场号」命令。
- Round 4 粗稿导入：从 txt / md / docx 粗稿文件解析为六类元素，预览核对（改类型、删行、改标题）后落盘为新剧本；解析器默认离线运行，预留可选增强器扩展点，不发起网络请求、不引入联网依赖或 API key。
- Round 5 版本管理：唯一自动快照与手动里程碑版本在同一时间线列出；可预览、切换、保存带说明的手动版本、删除自动或手动版本；手动版本长期保留（Round 7 起自动版本只保留一份且可删除）。
- Round 5 稿纸修复：长剧本稿纸随内容自动增高，文字不再溢出稿纸外；短剧本仍至少一页。
- Round 8 标题稳定性修复：`%title` / `%author` 支持属性值引号规则（含空格/引号/反斜杠/等号/花括号时加双引号并转义）且解析端按逆规则还原，解析兼容裸写、一层引号值与历史重复转义损坏（打开即恢复干净标题，写回归一为标准形式），连续保存不会叠加引号/反斜杠；重命名剧本后继续编辑时按新标题保存，侧边栏/面包屑/状态栏标题不回退旧标题。
- Round 7 自动保存优化：仅在真实修改后才触发自动保存（打开/查看/切换预览/关闭对话框不写盘；恢复版本内容与当前相同时不写盘）；每次正常保存前先原子写入唯一自动快照 `.backup/<scriptId>/autosave.screenplay`（内容 = 当前修改后的最新版本，只保留 1 份，不再 20 份 / 7 天轮转）；保存内容与磁盘完全相同时为 no-op；自动版本可删除（下次真实编辑保存时重新生成）。
- 分镜创作台与外部分镜导入（Round 9）：独立分镜页面与剧本编辑台互不嵌套，分镜按剧本场次分组以表格行展示，支持新建/复制/删除/上下移/拖拽排序（含跨场插入）/跨场移动/单选与多选批量删除/移动/镜号重排/标题编辑与可选图片；导出 `.storyboard`、CSV 与 CSV 模板；原生 `.storyboard` 与 CSV 导入，场次按 ref/标题/序号自动匹配并可逐组改派，支持追加与替换（替换前自动备份），缺失图片按告警跳过、镜头保留。
- 分镜 P0 效率包（Round 10）：撤销/重做（历史深度 50、同字段 800ms 合并、输入框内不劫持快捷键）、表格 8 字段内联编辑、搜索 + 景别/运镜/图片筛选（视图态不落盘）、底栏与场次分组时长统计、分镜 PDF 导出（A4 横向打印 HTML，含统计/分组/字段/缩略图）。
- 分镜 P1 剧本联动（Round 10）：右侧「剧本原文」折叠区与「定位到剧本」跳转（先 flush 再切回剧本页并滚动定位，未关联禁用）；规则化剧本拆镜对话框（候选预览/勾选/改字段/批量插入场末，一步撤销）；`.xlsx` 导入导出（最小 OOXML，11 列与 CSV 一致，同走追加/替换/备份链路）；多选拖拽跨场插入；剪贴板 TSV/CSV/纯文本批量粘贴。
- 本地 MCP Server（Round 10）：独立 Node.js stdio JSON-RPC 2.0 服务，绑定单个项目目录，16 个工具覆盖项目/剧本/分镜读取、分镜与镜头写操作、规则拆镜、导入（storyboard/csv/xlsx，append/replace 备份）与导出（storyboard/csv/xlsx 到 `exports/`）；stamp 乐观锁冲突检测、原子写、只读模式、路径安全边界、stderr 诊断不污染 stdout；打包产物 `dist/mcp/server.cjs` 被便携版收录（规范见 `docs/spec/mcp-server.md`）。
- 分镜导出菜单收拢（Round 11）：分镜顶栏去掉并列的 5 个导出按钮，统一为「导出」下拉菜单按钮（`sb-export-menu-button`），菜单项保留原 5 个 testId，支持点击外部 / Esc 关闭、方向键 / Enter / Space 键盘操作与焦点归还；导出取消不报错，原有导出行为不回归。
- 分镜版本管理（Round 11）：顶栏「版本管理」按钮（`sb-versions-button`）打开对话框（`sb-versions-dialog`）；保存当前版本（可选说明，缺省「手动版本」），列出唯一自动快照 `autosave.storyboard`、历史安全备份与手动版本（`sb-v-*` + `.meta.json`，按时间倒序）；只读预览展示标题、统计、场次分组与镜头表格；切换 / 删除均二次确认；切换先 flush、写盘并刷新自动快照、重置撤销/选择/筛选等瞬态；删除自动版本后下次真实保存重建、手动版本连带清理 sidecar；路径穿越与损坏版本拒绝，`.storyboard` 正文件格式与既有安全备份保持兼容。
- 内置 Agent（Phase 0–2）：主进程编排的本地助手，经 OpenAI 兼容协议接入外部模型；复用既有项目工作区工具；只读操作自动执行，写/破坏性/导出逐次人工批准；写前干跑生成 Diff、stamp 乐观锁防覆盖、批准后复用既有备份链路；会话按项目本地持久化、损坏跳过、中断归一化不重放；API Key 仅主进程加密持有、不回显、不进日志（规范见 `docs/spec/agent.md`，决策见 ADR-0006）。
- 受控插件系统（Phase 0–2）：主进程门面隔离的三类扩展（内置声明式 / 本地声明式 / 进程型）；插件清单声明权限与贡献点，首版仅 `project:read`；报告走白名单节点纯文本渲染；已启用插件技能作为不可信领域提示进入 Agent 系统提示，只读工具注入 Agent 目录并带来源徽标；支持安装预览、权限二次确认、启停、卸载（保留/删除数据）、回滚、报告按页面过滤；killSwitch 硬关闭全部插件能力（规范见 `docs/spec/plugins.md`，决策见 ADR-0007）。

## 2. 一期非目标（不做什么）

- 实时协作、云同步、账号体系、多端协同。
- 修订模式（彩色页）、批注、加粗/斜体、多人光标。
- 开放写权限 / 联网 / 密钥读取的插件，以及插件市场、远程分发与自动更新（首版插件仅只读、本地、受控）。
- 直接编辑 `.fdx` 或 `.fountain`；后续只作为导入/导出适配器加入，不作为内部格式。
- 编辑区内真正“所见即所得”的严格分页。一期编辑区是带剧本样式的连续流，严格分页只由预览和导出负责。

## 3. 验收清单

下表对应设计 §13 的 MVP 验收条目。“验证方式”列说明该行为由哪一层测试或 E2E 覆盖。

| # | 验收条目 | 实现状态 | 验证方式 |
| --- | --- | --- | --- |
| 1 | 能创建项目并在项目里新建、打开、重命名、删除多个剧本；文件始终是可读的纯文本 `.screenplay` | 已实现 | 集成测试 `tests/integration/fs-project-repository.test.ts`；组件测试欢迎页/工作区；E2E「新建项目/新建剧本」 |
| 2 | 六类元素都能显式标注、输入、转换、删除、移动和撤销；快捷键与右键菜单行为符合规范；右键块可转换为任意类型（保留 id/文本、清空 number、一步撤销、落盘重开保持） | 已实现 | 无头编辑器测试 `tests/unit/editor/`；命令目录测试 `tests/unit/shared/command-catalog.test.ts`；组件测试转换菜单；E2E「撤销与移动/转换」「右键块转换落盘重开」 |
| 3 | 任意两个元素块之间可右键选择类型插入，新块立刻获得焦点，一次撤销即可撤回；元素间为真实留白，插入线垂直居中于两行之间 | 已实现 | 无头测试 `tests/unit/editor/move-insert.test.ts`；组件测试编辑器表面；E2E「主链路」间隙菜单、「间隙留白布局实测」 |
| 4 | 编辑区呈现美式剧本缩进；预览与 PDF 分页一致，带页码和基本防孤行规则 | 已实现 | 版式黄金测试 `tests/unit/core/layout/paginate-golden.test.ts`；规则测试 `paginate-rules.test.ts`；预览组件测试；E2E「导出 PDF」 |
| 5 | 自动保存与手动保存都原子落盘；解析错误、版本不兼容、外部修改都不会静默覆盖；备份可直接打开 | 已实现 | 集成测试仓库原子写/备份/冲突；用例测试 `tests/unit/application/script/`；E2E「解析失败只读修复视图」 |
| 6 | 未捕获异常有错误边界和本地日志；诊断包可一键导出且不含剧本内容；远程上报默认关闭 | 已实现 | 组件测试错误边界/诊断对话框；集成测试文件日志与诊断包；用例测试错误上报 |
| 7 | 格式往返、排版快照、无头命令测试和“建项目到导出”的 E2E 全部在 CI 通过 | 已实现 | `npm test`（Vitest 全量）；`npm run test:e2e`（Playwright 串行） |
| 8 | 项目目录注册表：列出项目（含可用性状态、剧本数、字数、修改时间）、重命名、移入 `.trash/`、在文件管理器中显示；损坏/缺失条目标记为 `invalid`/`missing` 且不影响其它项目 | 已实现 | 集成测试 `tests/integration/fs-project-catalog.test.ts`、`project-registry-store.test.ts`；用例测试 `tests/unit/application/project/` |
| 9 | 编辑页当前元素选择框：光标所在顶层块显示浅色高亮与块外左侧 2px 朱砂竖线（不遮挡首字与悬挂场号、不引起布局位移）；编辑区根节点不套全局焦点环；高亮与竖线跟随光标、右键菜单、IME 输入、撤销/重做与只读状态，同时只标记一个块，不引起布局跳动 | 已实现 | 无头编辑器测试 `tests/unit/editor/`；组件测试编辑器表面；E2E 编辑页表面 |
| 10 | 场景标题在编辑区、分页预览与打印/PDF 渲染层均为粗体（`font-weight: 700`）；纯渲染层样式，不改排版测量、分页规则与黄金样例数值 | 已实现 | 版式黄金测试 `tests/unit/core/layout/`；预览/PDF 组件测试 |
| 11 | 场号自动排列：空号按出现顺序补齐 1..N 并保留手写编号；编辑区左侧悬挂显示 `1.` 且不进入正文与复制；「重排场号」命令（`element.renumberScenes`）按出现顺序覆盖为 1..N、整次重排一步可撤销，经编辑页「更多」菜单与应用菜单「元素」子菜单触发；状态栏维持派生序号；分页预览与 PDF 本轮不加场号 | 已实现 | 无头编辑器测试；命令目录测试 `tests/unit/shared/command-catalog.test.ts`；组件/菜单测试 |
| 12 | 粗稿导入：支持 txt / md / docx（编码 UTF-8 / UTF-16LE / UTF-16BE / GB18030 回退；文本 2 MB、DOCX 10 MB 上限）；预览对话框可改六类类型、删行、改标题；重名自动追加 -2 / -3 不覆盖；确认导入前先 flush 当前文档并做冲突/错误保护；成功后刷新列表、自动打开新剧本并提示；取消或失败不产生文件、不切走当前文档；默认离线、不发起网络请求，预留 `DraftEnhancer` 扩展点 | 已实现；最终全量验收由主控执行 | 单元测试 `tests/unit/core/import/`（39 用例）；用例测试 `tests/unit/application/project/`（`pick-draft`、`import-draft`）；组件测试 `tests/component/app/import-draft-dialog.test.tsx`、`workspace-import-draft.test.tsx`；E2E `tests/e2e/import-draft.spec.ts` |
| 13 | 版本管理：唯一自动快照（`autosave.screenplay`，最多 1 条）与手动里程碑版本在同一时间线列出（按时间倒序）；可预览任一版本（预览区固定头部与操作栏、仅内容块区内部滚动，长剧本下「切换到此版本」按钮仍固定可见；点击或键盘 Enter 切换版本项时选中态、预览内容随之变化且滚动位置归零）；「保存当前版本」可生成带可选说明（≤60 字）的手动版本；切换版本经内联二次确认（提示「切换后当前内容将被此版本覆盖，无法撤销（如需保留请先保存当前版本）。」、「确认切换」），确认后先 flush 当前编辑再载入快照：内容与当前文档相同则不写盘、toast「已切换到该版本」，不同则自动保存并同步更新唯一自动快照、toast「已切换到该版本，将自动保存」；自动版本与手动版本均可删除（内联二次确认文案区分，删除自动版本不触发保存）；重启后手动版本及其说明保留；打开对话框不自动 flush 当前未保存编辑；失败错误显示在对话框内，不关闭对话框、不丢失当前文档 | 已落盘；组件/E2E 与最终全量验收由主控集成阶段核对 | 用例测试 `tests/unit/application/script/version-management.test.ts`；自动快照测试 `tests/unit/main/backup-rotator.test.ts`；集成测试 `tests/integration/fs-project-repository.test.ts`、`tests/integration/ipc-contract.test.ts`；组件 `tests/component/app/versions-dialog.test.tsx`、`tests/component/app/workspace-versions.test.tsx`；E2E `tests/e2e/versions.spec.ts`（两版内容不同、长内容按钮固定可见、键盘切换） |
| 14 | 长剧本稿纸自动增高：60 场长剧本稿纸高度随内容增长（> 11in / 1056px，稿纸高度 = 内容高度 + 上下 1in 留白），最后一块完整落在稿纸内、可滚动到底且无横向溢出；短剧本稿纸仍至少一页 11in；不改变宽度、缩进、行高与分页测量 | 已落盘；最终全量验收由主控执行 | E2E `tests/e2e/long-script-paper.spec.ts`；版式一致性测试 `tests/unit/docs/` |
| 15 | 自动保存优化：仅真实修改才触发自动保存（打开旧文件补齐内存 id、查看、切换预览、打开/关闭版本对话框、切换相同内容版本、删除版本均不标脏不写盘；真实编辑后才保存）；每次正常保存前先原子写入唯一自动快照 `autosave.screenplay`（内容 = 当前修改后的最新版本），连续保存多次仍只有 1 份；新旧内容完全相同的保存为 no-op（主文件与快照 mtime/内容不变、`backupFileName: null`）；`listBackups` 迁移清理历史多份自动备份只留 1 份且手动版本/sidecar 保留；自动版本可删除，删除后下次真实编辑保存时重新生成 | 已落盘；最终全量验收由主控执行 | 单测 `tests/unit/main/backup-rotator.test.ts`；集成 `tests/integration/fs-project-repository.test.ts`、`tests/integration/ipc-contract.test.ts`；用例 `tests/unit/application/script/version-management.test.ts`；组件 `tests/component/app/workspace-versions.test.tsx`、`versions-dialog.test.tsx`；E2E `tests/e2e/versions.spec.ts`（无操作不保存、唯一自动版本为最新内容、删除自动版本不触发新保存并可重新生成） |

| 16 | 标题稳定性修复：标题/作者含空格或特殊字符（`第1集 前情轮回·天台篇`、`他说"你好"`、`A\B`、`标题=1` 等）经编辑器保存后不再叠加引号/反斜杠；历史重复转义损坏文件打开即恢复干净标题、保存后归一为标准形式；重命名剧本后继续编辑保存，标题不回退旧标题且磁盘 `%title` 规范 | 已落盘；最终全量验收由主控执行 | 单测 `tests/unit/core/screenplay-format/parser.test.ts`、`serializer.test.ts`、`tests/unit/application/project/rename-script.test.ts`；集成 `tests/integration/fs-project-repository.test.ts`；组件 `tests/component/script-editor/editor-surface.test.tsx`、`tests/component/app/workspace-navigation.test.tsx`；E2E `tests/e2e/rename-title.spec.ts` |
| 17 | 分镜创作台与外部分镜导入：`.storyboard` 原生格式（严格解析诊断、确定性序列化、round-trip）；CSV 模板/导出/导入（RFC4180、BOM/CRLF、中文枚举、行级诊断）；场次联动（分组/空场/未关联/手写场号，改场景后跟随或落入未关联）；镜头 CRUD、复制、上下移、拖拽排序、跨场移动、多选批量、重排镜号、标题编辑；图片可选（选图/移除/缺失提示/重开持久化）；保存状态机与冲突处理（不静默覆盖、备份后才覆盖）；损坏态与备份重建；导入预览/匹配/改派、追加/替换、替换前自动备份且备份失败不覆盖；图片随导入复制、缺失告警；导出 `.storyboard`/CSV/模板，文件名净化、取消不是错误；6 个 IPC 通道全链路、无路径穿越 | 已实现 | core 单测 `tests/unit/core/storyboard/`（format/operations/scene-link/csv/import）；应用层 `tests/unit/application/storyboard/`；集成 `tests/integration/fs-storyboard-repository.test.ts`、`tests/integration/ipc-contract.test.ts`；组件 `tests/component/app/`（`storyboard-workbench.test.tsx`、`workspace-storyboard-mode.test.tsx`）；E2E `tests/e2e/storyboard.spec.ts` |
| 18 | 分镜 P0 效率包：撤销/重做覆盖新建/字段编辑/删除/移动/拖拽/批量操作（深度 50、同字段 800ms 合并、导入不入历史、输入框内不劫持快捷键、冲突时仍允许本地编辑）；8 字段内联编辑（双击进入、Enter/blur 提交、Esc 取消、时长规范化、右侧面板同步）；搜索 + 景别/运镜/图片筛选组合、空态、清空恢复、不写入文件、左侧计数保持总数；底栏 `sb-duration-summary` 与场次分组 `sb-scene-group-duration`（含 0 秒/分/小时格式单测）；PDF 导出合法文件（标题/统计/分组/字段/缩略图，取消不报错） | 已实现 | core `tests/unit/core/storyboard/{stats,filter,print}.test.ts`；`tests/unit/renderer/use-storyboard-history.test.ts`；组件 `tests/component/app/storyboard-workbench.test.tsx`（P0 28 例）；E2E `tests/e2e/storyboard.spec.ts`（P0 5 条 + PDF `%PDF` 头） |
| 19 | 分镜 P1 剧本联动：右侧剧本原文（含空态/最多 40 行省略）与「定位到剧本」（linked 可用、unlinked/missing 禁用；先 flush 失败留原页，成功切剧本页并滚动到对应场次）；规则化拆镜对话框（候选默认全选、可编辑/取消、确认插到所选场次末尾、一次撤销可回退、不改剧本）；`.xlsx` 导入预览匹配/追加替换（2 MB 上限、失败复用 `STORYBOARD_IMPORT_UNSUPPORTED`）与导出合法 zip（PK 头、可回读、二进制落盘）；多选拖拽跨场插入保持相对顺序与镜号冲突补号、单拖不回归；剪贴板 TSV/CSV/纯文本解析粘贴（失败提示不改数据、一步撤销） | 已实现 | core `tests/unit/core/storyboard/{script-link,breakdown,xlsx,clipboard,operations}.test.ts`；集成 `tests/integration/fs-storyboard-repository.test.ts`、`ipc-contract.test.ts`；组件 `storyboard-workbench.test.tsx`（P1 12 例）；E2E `tests/e2e/storyboard.spec.ts`（P1 5 条） |
| 20 | 本地 MCP Server：stdio `initialize`/`ping`/`tools/list`/`tools/call`（含通知无响应、协议错误码、未知工具 `UNKNOWN_TOOL`）；16 个工具在临时项目真实落盘；stamp 冲突 `CONFLICT`、只读 `READ_ONLY`、非法输入 `INVALID_INPUT`、缺失 `NOT_FOUND`、解析失败 `PARSE_FAILED`、导出不覆盖 `FILE_EXISTS`；路径穿越/非法文件名/非法 id 被拒；stderr 诊断不污染 stdout；`dist/mcp/server.cjs` 构建成功并被 `pack-app.mjs` 断言收录；`docs/spec/mcp-server.md` 含外部 Agent 配置示例 | 已实现；`pack:win` 未执行（按本轮要求） | `tests/unit/mcp/protocol.test.ts`（15 例）；`tests/integration/mcp-server.test.ts`（30 例，子进程 stdio 全链路）；`node scripts/build-mcp.mjs`；文档 `docs/spec/mcp-server.md` |
| 21 | 分镜导出菜单收拢：顶栏单一 `sb-export-menu-button` 下拉菜单，5 个菜单项保留 `sb-export-button` / `sb-export-xlsx-button` / `sb-export-csv-button` / `sb-export-pdf-button` / `sb-template-button`；打开聚焦首项，方向键 / Enter / Space 可操作，点击外部与 Esc 关闭并归还焦点，再次点击触发按钮仅关闭；5 种导出原有行为与 toast 不回归，取消不报错 | 已实现 | 组件 `tests/component/app/storyboard-versions.test.tsx`、`storyboard-workbench.test.tsx`；E2E `tests/e2e/storyboard.spec.ts`（导出菜单交互与键盘用例 + 既有导出入门用例） |
| 22 | 分镜版本管理：`sb-versions-button` + `sb-versions-dialog`；保存当前版本（可选说明，空白→`null`，缺省显示「手动版本」，空 / 未加载 / 损坏态禁用，先 flush）；列出自动快照 `autosave.storyboard`、历史安全备份 `storyboard-v-*` 与手动版本 `sb-v-*`（`.meta.json` sidecar，时间倒序、标签/时间/大小）；只读预览展示标题、统计、场次分组与镜头表格（空分镜/旧版本正常展示）；切换二次确认（提示不可撤销）→ 先 flush → 覆盖写盘并刷新自动快照 → 重置撤销重做/选择/筛选/拖拽/编辑态 → toast；删除二次确认，自动版本下次真实保存重建，手动版本连带清理元数据；损坏版本拒绝且不改当前；版本文件名白名单 + 路径穿越拒绝；5 个 `storyboard:version*` IPC 全链路 strictObject | 已实现 | 单元 `tests/unit/application/storyboard/versions.test.ts`、`tests/unit/shared/file-name.test.ts`；集成 `tests/integration/fs-storyboard-repository.test.ts`、`tests/integration/ipc-contract.test.ts`；组件 `tests/component/app/storyboard-versions.test.tsx`；E2E `tests/e2e/storyboard.spec.ts`（版本管理全流程用例） |
| 23 | 内置 Agent：配置（Base URL/模型/步数/开关/隐私确认）与密钥本地保存，密钥不回显、不落明文；连接测试区分鉴权/限流/网络/超时/非法响应；只读工具自动执行且不写盘；写/破坏性/导出工具挂审批，批准前零写盘，批准后落盘 + 历史备份 + `document-changed`；拒绝不改盘并回填 `rejected`；stamp 过期不覆盖并回填 `AGENT_APPROVAL_STALE`；运行可取消、挂起审批作废、不计错误；超过最大步数拒绝；会话重启消息保留、`running` 归一化为 `interrupted` 不重放；日志仅白名单字段、不含正文/密钥/路径 | 已实现；`npm run verify`、`npm run build` 与全量 Playwright E2E 均通过 | 单元 `tests/unit/agent/`（47 例）、`tests/unit/application/tool-catalog.test.ts`（8 例）；集成 `tests/integration/agent-mock-http.test.ts`（11 例）、`tests/integration/agent-runtime.test.ts`（10 例）、`tests/integration/fs-project-workspace.test.ts`（12 例）、MCP 回归 45 例；组件 `tests/component/agent/agent-panel.test.tsx`（13 例）；E2E `tests/e2e/agent.spec.ts`（5 条：只读问答、拒绝、取消、批准落盘 + 备份 + UI 重载、stale 不覆盖）；可观测性契约 `tests/unit/docs/observability.test.ts` |
| 24 | 受控插件系统：P0 内置声明式报告（分镜场次概览/镜头检查）与 Agent 技能徽标；本地声明式插件经文件夹/ZIP 安装，预览展示清单、版本、作者、`project:read` 权限与新增权限，待确认权限二次确认后启用；启停、卸载（默认保留数据）、回滚、详情；报告按页面目标过滤（storyboard/script/project），白名单节点纯文本渲染、HTML 转义、无脚本/图片注入。P1 进程型插件经独立 Node 子进程 JSON-RPC 提供报告与只读工具，工具注入 Agent 目录、同名忽略、工具卡片来源徽标；停用后技能/工具/报告按钮同步消失。P2 killSwitch（`SCREENPLAY_DISABLE_PLUGINS=1`）隐藏入口并禁用全部操作；安装包路径穿越/符号链接/体积校验；一次性安装令牌，渲染层不接触绝对路径；日志仅白名单字段，10 个 `PLUGIN_*` 错误码可枚举 | 已实现；`npm run verify`（145 文件 / 1327 用例）、`npm run build` 与全量 Playwright E2E（64 条）均通过 | 单元 `tests/unit/core/plugins/`、清单/报告规则/权限文案；集成 `tests/integration/plugins-*.test.ts`（管理器/状态/进程宿主/报告/工具适配器）、Agent 运行时注入与停用移除；组件 `tests/component/plugins/plugins-dialog.test.tsx`（18 例）；E2E `tests/e2e/plugins.spec.ts`（内置报告与徽标随启停、声明式安装卸载、进程工具注入与停用移除、killSwitch 隐藏入口）；可观测性契约 `tests/unit/docs/observability.test.ts`；规范 `docs/spec/plugins.md`、ADR-0007 |
| 25 | 分镜创作台侧栏：顶栏开关收起/展开（收起后宽度 0、主区占满，偏好持久化到 `screenplay.sidebarCollapsed`，重新挂载恢复）；右缘分隔条拖拽调宽（默认 248px，夹取 200–420px，持久化到 `screenplay.storyboardSidebarWidth`，支持键盘方向键/Home/End），拖拽期间禁止选中文本与锁定光标；窄屏 < 1180px 默认收起，展开为浮层抽屉 + 遮罩，点击遮罩或切换剧本收起，窄屏不响应拖拽；侧栏内剧本/场次列表滚动与布局不受宽度变化影响，顶栏/底栏/主表格不受影响 | 已实现；`npm run verify`（146 文件 / 1334 用例）、`npm run build` 与全量 Playwright E2E（66 条）均通过 | 组件 `tests/component/app/storyboard-sidebar.test.tsx`（7 例）；E2E `tests/e2e/storyboard-sidebar.spec.ts`（2 例）；回归 `tests/e2e/storyboard.spec.ts`（22 例） |
| 26 | 导入剧本支持 `.screenplay`：文件对话框白名单含 `.screenplay`（保留 txt/md/markdown/docx，大小写不敏感）；主进程沿用文本解码与大小限制并回传 `format:'screenplay'`；渲染层用核心 `parseScreenplay`/`convertScreenplayToDraft` 解析并转换为导入预览（标题、元素类型/文本/顺序、统计与文件信息、来源标签「纸游剧本（.screenplay）」），解析失败给出可读错误且不回退粗稿解析；确认仍经 `importDraft` 落盘为唯一命名新剧本并打开；原粗稿路径不回归 | 已实现；`npm run verify`、`npm run build` 与全量 Playwright E2E 均通过 | 单测 `tests/unit/main/draft-file.test.ts`、`tests/unit/core/import/screenplay-draft.test.ts`；组件 `tests/component/app/import-draft-dialog.test.tsx`、`workspace-import-draft.test.tsx`；E2E `tests/e2e/import-draft.spec.ts`（4 条） |
| 27 | 应用内回收站恢复：只恢复不永久清空/清理并兼容历史 `.trash` 条目；项目回收索引 `<userData>/trash-index.json`（schemaVersion 1、原子写、损坏回退空表），`project:list-trashed` / `project:restore-trashed` 校验 `.trash` 内路径与父目录直接子目录，原目录冲突自动 `-恢复`/`-恢复-2` 不覆盖，恢复后重新注册并刷新首页；剧本回收 `script:list-trashed` / `script:restore-trashed` 扫描项目 `.trash`，只接受安全 `.screenplay` 命名，同名冲突自动 `-恢复`/`-恢复-2` 不覆盖，恢复后刷新侧栏且不切换当前文档/不触发离开保护；首页与编辑台均提供回收站入口、列表/空态/加载/错误/重试/恢复/toast，对话框沿用可滚动安全样式；新增 4 个 strictObject IPC 与 6 个脱敏日志事件（不含路径/文件名/标题/正文） | 已实现；`npm run verify`、`npm run build` 与全量 Playwright E2E 均通过 | 单测 `tests/unit/core/trash/trash-names.test.ts`、`tests/unit/main/project-trash-index.test.ts`、`tests/unit/application/project/trash-recovery.test.ts`；集成 `tests/integration/fs-project-repository.test.ts`、`tests/integration/project-trash.test.ts`、`tests/integration/ipc-contract.test.ts`；组件 `tests/component/app/project-trash.test.tsx`、`script-trash-dialog.test.tsx`；E2E `tests/e2e/project-trash.spec.ts`、`tests/e2e/script-trash.spec.ts`；规范 `docs/spec/trash.md` |

> **规则偏离记录（Round 2）**：早期规划把“数据库”列为一期非目标；本轮按用户当前指令新增本地项目目录注册表，采用单文件 JSON（`<userData>/projects.json`）+ 原子写，不引入 SQLite 等数据库依赖，`project.json` 与 `scripts/*.screenplay` 仍是各自唯一真相源。详见 ADR-0005。

## 4. 持久化与备份基线值

下列基线值定义在 `src/shared/constants.ts` 与 `src/core/model/project.ts`，文档不得手抄第二份规则：

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `DEFAULT_AUTOSAVE_MS` | 1200 ms | 最后一次编辑后的默认自动保存防抖延迟；可在 `project.json` 的 `autosaveMs` 覆盖 |
| `AUTO_VERSION_FILE_NAME` | `autosave.screenplay` | 每个剧本唯一一份自动版本快照的文件名（内容 = 最近一次真实保存后的当前修改版本；不保留多份、无 7 天过期） |
| `LOG_MAX_BYTES` | 5 MB | 单个本地日志文件轮转上限 |
| `LOG_RETENTION_DAYS` | 7 天 | 本地日志保留天数 |

## 5. 性能预算（不提前优化，改动不得明显破坏）

- 100 页剧本打开 < 2s；输入到界面响应 P95 < 50ms；自动保存不阻塞输入。
- 耗时通过结构化日志的 `durationMs` 字段观察；一期不搭建远程指标平台。

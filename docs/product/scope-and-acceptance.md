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

## 2. 一期非目标（不做什么）

- 实时协作、云同步、账号体系、多端协同。
- 修订模式（彩色页）、批注、加粗/斜体、多人光标、插件系统。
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

# ADR-0001：桌面壳与编辑器选型（Electron + React + ProseMirror）

状态：已接受（2026-12-26）

## 背景

一期需要一个本地优先的桌面写作工具：编辑内核要支持块级元素（六类剧本元素）、类型转换、间隙插入、撤销/重做，且核心逻辑必须可无头测试。壳层需要文件对话框、原子写、本地日志与菜单等特权能力。

## 决定

- 桌面壳：Electron。渲染层 React；编辑器内核 ProseMirror。
- 分层上 `core` / `application` 不依赖 Electron 与 React；壳可替换为 Tauri 等其他实现而不动核心层。

## 备选方案

- **Tauri**：包体与攻击面更小，但一期团队对 Rust 侧文件/打印/对话框链路不熟悉，且 WebView 字体测量与 PDF 链路需要额外验证；留作后续替换候选，核心层已按端口隔离。
- **纯 Web 应用 + 本地浏览器**：无法获得文件系统原子写、本地日志、菜单与 PDF 打印能力，不符合本地优先目标。
- **`contentEditable` 自管**：块模型、撤销、选区与粘贴行为需要自行维护，长期成本高于使用成熟编辑器；适合做极简单行输入，不适合块级剧本结构。
- **富文本商业内核**：引入重依赖与许可成本，超出一期最小切片。

## 后果

- 收益：ProseMirror 的 transaction 模型天然支持一步撤销、命令注册表与无头测试；React 负责页面与组合根，编辑器类型泄漏被限制在 `features/script-editor/editor/` 适配层内。
- 代价：Electron 包体较大；自定义 schema 有学习成本。编辑器命令、映射、快捷键集中在 `script-editor` 特性内，避免类型泄漏到 `core`/`application`。
- 约束：`core` 不得导入 React / Electron / Node；`renderer` 不得直接使用 Node/Electron API。

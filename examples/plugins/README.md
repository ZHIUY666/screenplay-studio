# 插件示例

本目录包含两个首版插件示例，均只声明 `project:read` 权限，不写回项目、不联网。

## 目录

| 目录 | 类型 | 说明 |
| --- | --- | --- |
| `declarative-scene-report/` | 声明式 | 使用内置 `shot-completeness` 规则生成分镜检查报告，附带只读技能提示。 |
| `process-pacing/` | 进程 | 独立 Node 子进程，按场次统计镜头节奏与时长，提供只读工具与报告。 |

## 权限与边界

- 两个示例都只读取宿主构建的受控只读快照：项目元信息、剧本条目、活动剧本场次与分镜镜头摘要。
- 进程示例不访问项目绝对路径、不读写文件、不发起网络请求；子进程环境变量走最小白名单。
- 报告节点只允许白名单视图类型（标题、文本、键值、表格、列表、徽章、告警），禁止原始 HTML。

## 安装方式

首版仅支持本地安装，来源为本地文件夹或压缩包：

1. 在应用「插件」设置中选择本目录下的示例文件夹（或打包后的 zip）。
2. 确认权限（仅 `project:read`）后启用。
3. 在分镜页面运行对应报告，或在助手对话中调用只读工具。

## 进程示例协议

`process-pacing/dist/main.cjs` 使用 JSON-RPC 2.0 NDJSON：

- `initialize`：握手，返回协议版本与能力列表 `['tools', 'reports']`。
- `invoke`：参数含 `callId`、`contributionType`（`tool` / `report`）、`contributionId`、`input` 与 `context`（只读快照）。
- `cancel`：宿主在超时或取消时发送；进程收到后可退出清理。

## 示例清单

- 声明式报告：`shot-completeness`（分镜检查）。
- 进程报告：`pacing-report`（节奏报告）。
- 进程工具：`analyze_pacing`（节奏分析摘要）。

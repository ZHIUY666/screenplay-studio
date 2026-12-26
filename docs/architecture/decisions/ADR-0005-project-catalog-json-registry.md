# ADR-0005：项目目录注册表采用本地 JSON 缓存，目录扫描为唯一真相源

状态：已接受（2026-12-26）

## 背景

Round 2 需要在启动后直接列出「我的项目」，而不是每次让用户手动选择目录。应用仍然坚持「项目即文件夹 + `project.json` + `scripts/*.screenplay` 纯文本真相源」的一期约束；早期规划把数据库列为非目标。因此需要一个轻量的本地登记入口，既避免每次扫描整个磁盘，又不能让缓存与磁盘状态漂移。

## 决定

- **注册表形态**：`<userData>/projects.json` 单文件 JSON，`schemaVersion` + `projects[]`；每条只缓存 `dir / name / createdAtMs / lastOpenedAtMs`，不缓存剧本数、字数、修改时间。
- **真相源在磁盘**：`ProjectCatalog.listProjects` 逐项 stat 目录、解析 `project.json`、扫描 `scripts/*.screenplay`，派生 `status`（`ok` / `missing` / `invalid`）、剧本摘要、字数与 `modifiedAtMs`（`project.json.updatedAt` 与剧本 `modifiedAtMs` 取最大值，回退 `createdAtMs`）。缓存只用于排序键与已知目录清单。
- **写入约束**：注册表沿用原子写（同目录临时文件 → `rename`）与串行 Promise 链；路径规范化后按不区分大小写去重；文件缺失或损坏回退空表，不抛异常。
- **注册时机**：创建 / 打开项目成功后 best-effort 调用 `registerProject`；注册失败仅记 `project.registry_failed`（warn），不改变主操作的成功结果。
- **重命名**：只改 `project.json` 的 `name` 与 `updatedAt`，不改文件夹名；覆盖前先备份到 `.backup/project-<时间戳>.json`，备份失败中止、不覆盖原文件；注册表同步改名。
- **删除非破坏性**：`trashProject` 把项目目录移动到父目录 `.trash/<文件夹名>-<时间戳>`（冲突追加序号），再移除注册记录；目录本就不存在时仅移除注册、返回 `trashed: false`；移动失败保留注册记录。
- **边界**：不缓存项目正文；日志与错误不携带绝对路径、项目名或正文；`revealProject` 先确认目录存在，再调用注入的 `revealDirectory`（主进程接 `shell.openPath`），失败映射 `FS_READ_FAILED`。

## 备选方案

- **SQLite 等嵌入式数据库**：超出当前最小切片，违背纯文本真相源与零新增依赖约束；目录清单规模很小，单文件 JSON 足够。
- **每次列出都全量扫描磁盘**：启动成本高且无法保留「最近打开」排序；注册表缓存的正是这些跨目录的元数据。
- **把剧本数 / 字数写回 `project.json`**：会让缓存与磁盘扫描结果漂移，也违背 `project.json` 只描述项目元数据的边界。
- **删除即物理删除**：误删风险高；先移入 `.trash/`，一期不做回收站清空 UI。

## 后果

- 收益：启动即可列出已知项目；单条目录缺失 / 损坏不影响其它项目；注册表可清空重建，不影响项目文件本身。
- 代价：注册表可能与磁盘短暂不一致（项目被外部移动 / 删除），靠列出时的 `missing` / `invalid` 状态兜底；一期不做文件系统监听自动同步。
- 扩展：注册表文件损坏回退空表；后续若项目数量增长，可再评估目录索引方案，但 `project.json` 与剧本文件仍是真相源。

# 本地 stdio MCP Server 规范（Round 10 · M5）

本文定义独立运行的本地 MCP（Model Context Protocol）服务器：它以 stdio 传输对外提供 JSON-RPC 2.0 服务，直接读写绑定的项目目录文件，不依赖 Electron 或 UI。核心规则与纯函数复用 `src/core/**`；MCP 自身代码位于 `src/mcp/**`，打包产物为 `dist/mcp/server.cjs`。

## 目录

1. [定位与边界](#1-定位与边界)
2. [运行方式与 CLI 环境变量](#2-运行方式与-cli-环境变量)
3. [协议帧与传输](#3-协议帧与传输)
4. [错误码表](#4-错误码表)
5. [Stamp 与并发冲突模型](#5-stamp-与并发冲突模型)
6. [工具清单与契约](#6-工具清单与契约)
7. [只读模式](#7-只读模式)
8. [路径安全边界](#8-路径安全边界)
9. [备份与原子写规则](#9-备份与原子写规则)
10. [外部 Agent 配置示例](#10-外部-agent-配置示例)
11. [构建、打包与测试](#11-构建打包与测试)

## 1. 定位与边界

- **独立进程**：服务器是一个普通 Node.js CLI，启动后只绑定一个项目根目录；不加载 Electron、不打开窗口、不读写用户数据目录。
- **直接落盘**：工具调用最终读写项目目录下的 `scripts/`、`storyboards/`、`exports/`、`.backup/`，与主进程使用同一套磁盘布局与文件命名规则。
- **复用核心**：场次匹配、镜头操作、不变量校验、CSV/XLSX 序列化与解析全部复用 `src/core/storyboard/`、`src/core/screenplay-format/`；MCP 层只做参数校验、文件 IO、stamp 冲突与协议适配。
- **非目标**：不做工具发现/市场、不做远程网络服务、不做身份认证、不暴露任意路径读写、不写日志文件（诊断只写 stderr）。

## 2. 运行方式与 CLI 环境变量

### 2.1 启动参数

```
node dist/mcp/server.cjs --project <项目目录> [--read-only]
```

| 参数 | 说明 |
| --- | --- |
| `--project <dir>` | 要绑定的项目根目录；也可用 `--project=<dir>` 写法。 |
| `--read-only` | 以只读模式启动；所有写工具与导出工具返回 `READ_ONLY`。 |

### 2.2 环境变量

| 环境变量 | 说明 |
| --- | --- |
| `PAPER_STUDIO_PROJECT_DIR` | 未传 `--project` 时作为项目目录来源。 |
| `PAPER_STUDIO_MCP_READ_ONLY=1` | 值为 `1` 时进入只读模式（与 `--read-only` 等价）。 |

### 2.3 启动校验与退出码

- 项目目录不存在、不是目录、缺少 `project.json`、`project.json` 不是合法 JSON、或解析结果不是 JSON 对象：错误写入 stderr，进程以非零码退出。
- 项目目录 / `--project` 均缺失：stderr 输出启动错误并以非零码退出。
- 启动成功后，stdout 只输出协议响应；所有日志、未处理异常只写 stderr，禁止 `console.log`。

## 3. 协议帧与传输

### 3.1 帧格式

- 传输为 stdio，逐行 newline-delimited JSON-RPC 2.0；行尾兼容 `\r\n`，空行忽略。
- 每条响应必须携带 `jsonrpc: "2.0"` 与对应请求 `id`。
- **通知（无 `id`）**：不返回任何响应，包括 `notifications/initialized`、`notifications/cancelled` 等。

### 3.2 协议方法

| 方法 | 行为 |
| --- | --- |
| `initialize` | 返回 `protocolVersion`、`capabilities: { tools: {} }`、`serverInfo: { name: "paper-studio-mcp", version: "0.1.0" }`。 |
| `ping` | 返回 `{}`。 |
| `tools/list` | 返回 `{ tools: [{ name, description, inputSchema }] }`；`inputSchema` 为 JSON Schema，`additionalProperties: false`。 |
| `tools/call` | 见 [6. 工具清单与契约](#6-工具清单与契约)。 |
| 其他方法 | 协议层返回 `-32601`。 |

### 3.3 协议版本协商

- 客户端 `initialize.params.protocolVersion` 属于 `2024-11-05`、`2025-03-26`、`2025-06-18` 时原样回显；否则回退 `2024-11-05`；非字符串同样回退。

### 3.4 请求结构错误

| 场景 | 错误码 |
| --- | --- |
| 行内容无法解析为 JSON | `-32700`（parse error，`id` 为 null） |
| 不是对象 / 缺 `method` / `jsonrpc` 非 `2.0` | `-32600`（invalid request） |
| `tools/call` 缺 `name`、`arguments` 不是对象 | `-32602`（invalid params） |
| 未知方法 | `-32601` |

> 说明：`tools/call` 的**业务**失败（工具名未知、参数不合法、not found、冲突等）不走协议错误码，而是返回 `isError: true` 的工具结果（见 4.1）；只有请求结构本身非法时才使用 `-32600 / -32602`。

### 3.5 `tools/call` 结果形状

成功：

```json
{
  "content": [{ "type": "text", "text": "<JSON.stringify(structuredContent)>" }],
  "structuredContent": { },
  "isError": false
}
```

业务错误：

```json
{
  "content": [{ "type": "text", "text": "{\"error\":{\"code\":\"CONFLICT\",\"message\":\"...\",\"details\":{}}}" }],
  "structuredContent": { "error": { "code": "CONFLICT", "message": "...", "details": {} } },
  "isError": true
}
```

错误对象为 `{ error: { code, message, details? } }`；`details` 可携带诊断列表、当前 stamp 等，不包含剧本正文与绝对路径。

## 4. 错误码表

### 4.1 业务错误码（tools/call 结果）

| 错误码 | 含义 | 典型场景 |
| --- | --- | --- |
| `NOT_FOUND` | 目标不存在 | 剧本、分镜、镜头、锚点镜头、目标场次不存在。 |
| `CONFLICT` | 版本冲突或资源已存在 | `expectedStamp` 与当前文件 stamp 不匹配；`create_storyboard` 时分镜文件已存在。`details.currentStamp` 为当前文件 stamp。 |
| `INVALID_INPUT` | 参数不合法 | Zod 校验失败；`sceneRef` 指向不存在场次；图片名非法；路径/文件名/ id 越界；枚举、长度、时长越界。 |
| `PARSE_FAILED` | 解析失败 | 剧本、分镜或导入内容解析出错；`details` 为诊断列表。 |
| `READ_ONLY` | 只读模式拒绝写操作 | 只读模式下调用任何写工具或 `export_storyboard`。 |
| `UNKNOWN_TOOL` | 工具名未知 | `tools/call.name` 不在工具清单内。 |
| `FILE_EXISTS` | 导出目标已存在 | `exports/` 下同名文件已存在且未传 `overwrite: true`。 |
| `WRITE_FAILED` | 磁盘写入失败 | 原子写、fsync、rename 失败等 IO 异常。 |

### 4.2 协议错误码（JSON-RPC error）

`-32700` parse error、`-32600` invalid request、`-32601` method not found、`-32602` invalid params、`-32603` 内部错误（未捕获异常）。

## 5. Stamp 与并发冲突模型

### 5.1 Stamp 形状

```ts
type FileStamp = { mtimeMs: number; size: number } | null;
```

- `mtimeMs` 取 `Math.floor(stat.mtimeMs)`，与主进程一致；`size` 为字节数。
- 文件不存在时 stamp 为 `null`。

### 5.2 冲突规则

- 每次写工具都先重新读取当前文件与 stamp，再做比较：
  - 文件存在：`expectedStamp` 必须等于当前 stamp，否则 `CONFLICT`（`details.currentStamp` 为当前 stamp），不覆盖文件。
  - 文件不存在：`expectedStamp` 必须为 `null`。
- `create_storyboard`：文件已存在时返回 `CONFLICT`；`expectedStamp` 必须为 `null`。
- 服务器在同一进程内串行处理工具调用（Promise 队列），避免并发写相互覆盖；每次写入前重新读取，不依赖进程内缓存。
- 写盘成功后重新 `stat` 得到新 stamp，随结果返回；调用方下一次写操作必须携带新 stamp。

## 6. 工具清单与契约

工具清单共 **16** 个。`scriptId` 为不透明 id（`isSafeOpaqueId`）；`fileName` 为安全剧本文件名（`isSafeScriptFileName`）；除特别说明外，写工具均要求 `expectedStamp` 并在冲突时返回 `CONFLICT`。

### 6.1 `project_info`

读取当前项目元信息与计数。

- 参数：无。
- 返回：`{ project: { id, name, preset, schemaVersion }, counts: { scripts, storyboards }, capabilities: { readOnly } }`。

### 6.2 `list_scripts`

扫描 `scripts/*.screenplay` 并返回索引。

- 参数：无。
- 返回：`{ scripts: [{ fileName, scriptId, title, wordCount, sizeBytes, modifiedAtMs, parseOk, sceneCount, storyboardExists }] }`。
- 解析失败的剧本 `parseOk: false`、`scriptId: null`，不可用于分镜写操作。

### 6.3 `read_script`

按 `fileName` 或 `scriptId` 二选一读取剧本。

- 参数：`{ fileName?: string, scriptId?: string }`；二者必须且只能给一个，否则 `INVALID_INPUT`。
- 返回：`{ fileName, scriptId, title, stamp, text, scenes: [{ id, ordinal, displayNumber, heading }] }`。

### 6.4 `list_storyboards`

列出每个剧本对应的分镜条目；分镜不存在也列出。

- 参数：无。
- 返回：`{ storyboards: [{ scriptId, scriptTitle, fileName, exists, stamp, title, shotCount, totalDurationSec }] }`；不存在时 `exists: false`、`stamp: null`、`title: null`。

### 6.5 `read_storyboard`

读取分镜文档、时长统计与分组视图。

- 参数：`{ scriptId }`。
- 返回：`{ scriptId, exists, stamp, storyboard, stats, view }`；不存在时 `storyboard/stats/view` 均为 `null`。
- `stats: { totalSec, linkedSec, unlinkedSec, sceneDurations: [{ sceneId, durationSec }] }`；未关联组 `sceneId` 为 `"unlinked"`，排在场景之后。
- `view: { groups: [...] }`：场景组含 `kind/sceneId/ordinal/displayNumber/heading/shots`；未关联组 `kind: "unlinked"`。

### 6.6 `create_storyboard`

为剧本创建空白分镜。

- 参数：`{ scriptId, title?, expectedStamp: null }`。
- 返回：`{ stamp, storyboard }`。
- 错误：文件已存在 `CONFLICT`；`expectedStamp` 非 `null` `INVALID_INPUT`；剧本不存在 `NOT_FOUND`。

### 6.7 `set_storyboard_title`

修改分镜标题。

- 参数：`{ scriptId, title, expectedStamp }`。
- 返回：`{ stamp, storyboard }`。

### 6.8 `add_shot`

在指定位置添加一个镜头。

- 参数：`{ scriptId, expectedStamp, shot, position }`。
  - `shot`：`{ sceneRef?, shotNo?, title?, shotSize?, cameraMove?, durationSec?, description?, dialogue?, note?, image? }`；`image` 为 `null` 或合法资产文件名。
  - `position`：`{ mode: "append" }`（全局末尾）、`{ mode: "sceneEnd" }`（`sceneRef` 组末尾）、`{ mode: "before" | "after", anchorShotId }`。
- 返回：`{ stamp, shot, storyboard }`。
- 缺省镜号按目标组 `nextShotNo` 自动分配；`sceneRef` 缺省为未关联；锚点不存在 `NOT_FOUND`。

### 6.9 `add_shots`

批量添加镜头（1..200 条）。

- 参数：`{ scriptId, expectedStamp, sceneRef: string | null, shots: ShotInput[], afterShotId? }`。
- `afterShotId` 指定时插到该镜头之后并保持输入顺序；否则追加到 `sceneRef` 组末尾；镜号自动补全并避免与组内已有冲突。
- 返回：`{ stamp, shotIds, storyboard }`。

### 6.10 `update_shot`

更新镜头字段；`patch` 不接受 `id`。

- 参数：`{ scriptId, expectedStamp, shotId, patch }`。
- `sceneRef` 改变时同步 `sceneTitle/sceneOrdinal` 快照；跨场时按目标组重新补号（镜号为空或冲突时）；`image` 为 `null` 或合法资产文件名。
- 返回：`{ stamp, shot, storyboard }`。
- 镜头不存在 `NOT_FOUND`。

### 6.11 `delete_shots`

按 id 删除镜头；缺失 id 忽略。

- 参数：`{ scriptId, expectedStamp, shotIds: string[] }`。
- 返回：`{ stamp, deletedIds, storyboard }`；`deletedIds` 为实际删除的 id 列表（全部缺失时为空数组，调用仍成功）。

### 6.12 `move_shots`

移动镜头。

- 参数：`{ scriptId, expectedStamp, shotIds: string[], target }`。
- `target` 二选一：
  - `{ targetShotId, position: "before" | "after" }`：相对移动到锚点镜头前/后；目标不存在或与源镜头相同 `NOT_FOUND`。
  - `{ sceneRef: string | null }`：移动到指定场次末尾；`sceneRef` 为 `null` 表示未关联；目标场次不存在 `NOT_FOUND`。
- 返回：`{ stamp, storyboard }`。

### 6.13 `renumber_shots`

按视图分组与组内顺序把各组镜号重写为 `1..n`。

- 参数：`{ scriptId, expectedStamp }`。
- 返回：`{ stamp, storyboard }`。

### 6.14 `breakdown_scene`

基于剧本场次生成候选镜头（与 UI 拆镜同一核心规则）。

- 参数：`{ scriptId? | fileName?, sceneRef: string | null }`。
- 返回：`{ sceneRef, candidates }`；候选结构与核心 `ShotCandidate` 一致。

### 6.15 `import_storyboard`

导入分镜，支持 `storyboard` / `csv` / `xlsx`。

- 参数：`{ scriptId, expectedStamp, format: "storyboard" | "csv" | "xlsx", content: string, mode: "append" | "replace", sceneChoices? }`。
- `xlsx` 的 `content` 为 base64；解码后解析得到 CSV 文本再走导入诊断。诊断含 error 时 `PARSE_FAILED`。
- 场次匹配：核心 `matchImportScenes` 自动匹配，`sceneChoices` 可覆盖；可用图片资产列表为空（MCP 不复制图片资产）。
- `replace` 覆盖前先把旧文件原子备份到 `.backup/<scriptId>/storyboards/`。
- 返回：`{ stamp, importedCount, storyboard }`。
- 冲突：文件存在时 `expectedStamp` 必须匹配；不存在时必须为 `null`，否则 `CONFLICT`。

### 6.16 `export_storyboard`

导出分镜到固定 `exports/` 目录。

- 参数：`{ scriptId, format: "storyboard" | "csv" | "xlsx", fileName?, overwrite? }`。
- 文件名默认取分镜标题；净化非法字符 `[\\/:*?"<>|]`，空回退 `storyboard`，强制扩展名 `.storyboard` / `.csv` / `.xlsx`。
- 默认目标已存在返回 `FILE_EXISTS`；`overwrite: true` 才原子覆盖。
- 返回：`{ relativePath, bytes, format }`；`relativePath` 为 `exports/<name>`（正斜杠相对路径，不泄露绝对路径）。
- 不修改分镜文件与 stamp；只读模式下返回 `READ_ONLY`。

## 7. 只读模式

- 启动时带 `--read-only` 或 `PAPER_STUDIO_MCP_READ_ONLY=1`。
- 所有写工具（创建/改标题/加镜头/批量加/改镜头/删镜头/移动/重编号/导入）与 `export_storyboard` 返回 `READ_ONLY`，不触碰文件系统。
- 读工具（项目信息、剧本/分镜读取、列表、拆镜候选）正常返回。

## 8. 路径安全边界

- 服务器只绑定启动时给定的项目根目录；工具参数不接受任意根路径（无 `dir/path` 参数）。
- `fileName` 必须是 basename 且通过 `isSafeScriptFileName`；`scriptId`、`sceneRef`、镜头 id 必须通过 `isSafeOpaqueId`；拒绝 `..`、绝对路径、分隔符穿越。
- 分镜固定读写 `storyboards/<scriptId>.storyboard`；导出固定写到 `exports/`；备份固定写到 `.backup/<scriptId>/storyboards/`。
- 任何拼接结果若越出项目根目录，返回 `INVALID_INPUT`。

## 9. 备份与原子写规则

- **原子写**：同目录临时文件 → 写入 → `fsync` → `rename`；任一步失败 best-effort 删除临时文件，不留半成品。
- **备份**：仅 `import_storyboard` 的 `replace` 模式在覆盖前备份旧分镜；备份文件名沿用主进程规则（`storyboard-v-<时间戳>.storyboard`，冲突追加序号）。普通写工具不额外生成备份，但不破坏既有备份。
- 序列化确定性：固定字段顺序、2 空格缩进、LF、末尾换行，与主进程一致。

## 10. 外部 Agent 配置示例

### 10.1 通过 Node 直接运行

在支持 MCP 的客户端（如 Claude Code、其他 MCP Host）配置：

```json
{
  "mcpServers": {
    "paper-studio": {
      "command": "node",
      "args": [
        "<绝对路径>/dist/mcp/server.cjs",
        "--project",
        "<项目目录绝对路径>"
      ]
    }
  }
}
```

只读模式：

```json
{
  "mcpServers": {
    "paper-studio": {
      "command": "node",
      "args": [
        "<绝对路径>/dist/mcp/server.cjs",
        "--project",
        "<项目目录绝对路径>",
        "--read-only"
      ]
    }
  }
}
```

也可用环境变量传入项目目录与只读标志：

```json
{
  "mcpServers": {
    "paper-studio": {
      "command": "node",
      "args": ["<绝对路径>/dist/mcp/server.cjs"],
      "env": {
        "PAPER_STUDIO_PROJECT_DIR": "<项目目录绝对路径>",
        "PAPER_STUDIO_MCP_READ_ONLY": "1"
      }
    }
  }
}
```

### 10.2 便携版 exe 运行（可选）

若使用打包后的便携版可执行文件，可设置 `ELECTRON_RUN_AS_NODE=1`，让 exe 以纯 Node 方式运行：

```json
{
  "mcpServers": {
    "paper-studio": {
      "command": "<绝对路径>/paper-studio.exe",
      "args": ["dist/mcp/server.cjs", "--project", "<项目目录绝对路径>"],
      "env": {
        "ELECTRON_RUN_AS_NODE": "1"
      }
    }
  }
}
```

## 11. 构建、打包与测试

- 构建脚本：`scripts/build-mcp.mjs`，esbuild 打包 `src/mcp/main.ts` → `dist/mcp/server.cjs`（platform `node`、format `cjs`、target `node22`、bundle `zod`/`fflate` 与核心代码；不 external `electron`；alias `@core` / `@application` / `@shared`）。
- npm scripts：`build:mcp` 执行构建；`mcp` 直接运行产物；`build` 串联 renderer、main、mcp 三段构建。
- 打包断言：`scripts/pack-app.mjs` 校验 `dist/mcp/server.cjs` 存在；现有递归 `cp(distDir, appDir/dist)` 已收录 `dist/mcp`。
- 测试：
  - 协议单测 `tests/unit/mcp/protocol.test.ts`：行帧解析、版本协商、通知无响应、错误码、工具清单与 schema。
  - 集成测试 `tests/integration/mcp-server.test.ts`：临时真实项目，spawn 子进程走 stdio 覆盖全部工具、错误码、stamp 冲突、只读模式、路径穿越与 stdout 洁净度；`beforeAll` 先执行 `build:mcp` 确保产物最新。

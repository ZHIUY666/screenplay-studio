---
name: doubao-project-files
description: 查看、搜索与修改「纸游的工作站」本地项目目录内的 project.json、剧本 .screenplay、分镜 .storyboard、CSV 与导出文本；当用户要求阅读、检索或编辑某个本地纸游项目中的文稿、分镜、统计或导出文件时使用。
license: MIT
metadata:
  version: 1.0.0
  author: paper-studio
---

# 纸游的工作站项目文件读写

本技能配套一个纯 Python 标准库脚本 `scripts/paper_project.py`，在「纸游的工作站」项目根目录范围内安全地读写文件。所有路径均相对于项目根，脚本会拒绝绝对路径、路径穿越、隐藏目录、`node_modules` 与符号链接（含 Windows 目录联接）逃逸。

## 何时使用

- 用户要求查看、搜索、读取、修改「纸游的工作站」项目中的 `project.json`、`scripts/*.screenplay`、`storyboards/*.storyboard`、CSV 或导出文本。
- 用户提供了本地项目目录路径，或当前工作区就是一个包含 `project.json` 的项目目录。

边界：

- 若用户只给了 zip / 文件夹附件而没有本地项目路径，不要假装能修改未落盘的附件；请说明需要本地项目目录路径，或请用户把项目放到当前工作区并提供路径。
- 本技能只读写指定项目目录内的文件，不读取项目外任何内容。

## 执行前确认项目目录

按以下优先级定位项目根目录：

1. 命令行 `--project "<项目根目录>"`；
2. 环境变量 `PAPER_STUDIO_PROJECT_DIR`；
3. 当前工作目录中存在 `project.json`。

每次开始工作前，先运行 `info` 确认是有效项目：

```bash
python scripts/paper_project.py info --project "D:\path\to\project"
```

- Windows 上若没有 `python`，可用 `py -3`；路径含空格必须加引号。
- 脚本退出码：`0` 成功；`2` 参数 / 路径 / 校验错误；`3` 项目缺失或无效；`1` 其它 IO / 运行错误。
- 绝不绕过脚本用其它命令读写项目外文件；脚本报错时如实告知用户并停止，不要尝试绕过错误。

## 工作流程

1. **先了解现状**：用 `info` / `list` / `search` / `read` 查看当前内容，不要上来就改。
2. **只有用户明确要求修改时才写**：用户未授权不要写文件。
3. **小改动优先精准替换**：先 `read` 当前内容；整体重写才用 `write`，局部修改用 `replace` 或 `apply`。
4. **写完复核**：重新 `read` 或再次运行 `info` / JSON 校验，确认结构完好，再向用户报告修改摘要。

## 命令一览

脚本位于技能目录下的 `scripts/paper_project.py`，以下命令在技能目录所在上下文运行。

### info — 项目元信息与统计

```bash
python scripts/paper_project.py info --project "D:\path\to\project"
python scripts/paper_project.py info --json
```

输出项目名称、id、schemaVersion、preset、创建 / 更新时间，以及 `.screenplay` / `.storyboard` / `.csv` 文件数量与文件总数（跳过保护目录与符号链接）。

### list — 列出文件

```bash
python scripts/paper_project.py list --project "D:\path\to\project"
python scripts/paper_project.py list scripts
python scripts/paper_project.py list --json
```

### search — 全文搜索

```bash
python scripts/paper_project.py search "欢迎光临" --project "D:\path\to\project"
python scripts/paper_project.py search "scene" --regex --ignore-case --glob "*.screenplay" --max-results 50
```

输出格式：`相对路径:行号:列号: 行内容`。跳过二进制、大于 2MB 的文件、保护目录与符号链接。

### read — 读取文本

```bash
python scripts/paper_project.py read scripts/1.screenplay --project "D:\path\to\project"
```

### write — 创建或覆写文件

```bash
# 直接给文本
python scripts/paper_project.py write scripts/1.screenplay --content "新的剧本文本" --project "D:\path\to\project"
# 或从标准输入读取
type new_screenplay.txt | python scripts/paper_project.py write scripts/1.screenplay --stdin
# 试运行只看 diff 摘要，不落盘
python scripts/paper_project.py write scripts/1.screenplay --content "..." --dry-run
```

覆写已有文件时，脚本保留原文件的 BOM 是否存在与换行风格（CRLF / LF）；新文件默认无 BOM、LF。

### replace — 字面量精确替换

```bash
python scripts/paper_project.py replace scripts/1.screenplay --old "欢迎光临。" --new "晚上好。"
python scripts/paper_project.py replace scripts/1.screenplay --old "重复句" --new "新句" --all
```

- 默认要求旧文本恰好匹配 1 次；0 次或多次都会报错（多次时提示加长上下文或加 `--all`）。
- 匹配在归一化换行后的文本上进行，CRLF 文件同样可替换；写入后保留原 BOM 与换行风格。

### apply — 批量顺序编辑

```bash
python scripts/paper_project.py apply storyboards/1.storyboard --edits-json "[{\"old\":\"旧标题\",\"new\":\"新标题\"},{\"old\":\"旧描述\",\"new\":\"新描述\",\"all\":false}]"
```

也可以从标准输入读取编辑指令 JSON：

```bash
type edits.json | python scripts/paper_project.py apply storyboards/1.storyboard --stdin
```

- JSON 形态：数组 `[{"old":"...","new":"...","all":false}]`，或对象 `{"edits":[...]}`。
- 每条编辑默认要求恰好匹配 1 次，`"all": true` 可全部替换。
- 任一编辑失败即中止，原文件保持不变；全部成功后才原子写一次。

## 剧本与分镜保护规则

- `.screenplay` 是纯文本剧本文稿（`%` 标记语法）；`.storyboard` 与 `.json` 是 JSON 结构。
- 修改 `.storyboard` / `.json` 前，脚本会做 JSON 合法性校验，非法 JSON 会被拒绝且原文件不变；`.screenplay` 仅校验为合法 UTF-8 文本。
- 保留原有字段名、id、schemaVersion、字段类型与键顺序；不要新增未知字段、不要改动字段类型；优先用 `replace` / `apply` 做精准修改。
- 写后务必复核：重新读取或解析确认结构完好。

## 安全边界

- 只读写当前项目根目录内的文件；不读取 `.git`、`.backup`、`.trash`、隐藏文件、`node_modules` 或任何符号链接/目录联接（脚本会直接拒绝）。
- 不索要、不输出 API key 或凭据；不执行项目外命令。
- 路径必须是项目内相对路径；用户未明确授权不要写文件。
- 脚本错误信息走 stderr，不输出 Python 堆栈；遇到错误如实转述用户并停止。

## 示例

### 示例 1：查看项目并读取剧本

```bash
# 1. 确认项目有效
python scripts/paper_project.py info --project "D:\projects\夜班"

# 2. 列出项目文件
python scripts/paper_project.py list --project "D:\projects\夜班"

# 3. 读取剧本
python scripts/paper_project.py read scripts/1.screenplay --project "D:\projects\夜班"
```

### 示例 2：用户明确要求后精准修改并复核

```bash
# 1. 修改前先读当前内容
python scripts/paper_project.py read scripts/1.screenplay --project "D:\projects\夜班"

# 2. 精准替换一句台词
python scripts/paper_project.py replace scripts/1.screenplay --old "欢迎光临。" --new "晚上好，欢迎光临。" --project "D:\projects\夜班"

# 3. 复核改动
python scripts/paper_project.py read scripts/1.screenplay --project "D:\projects\夜班"
```

若需要一次性改多处，用 `apply`：

```bash
python scripts/paper_project.py apply scripts/1.screenplay --edits-json "[{\"old\":\"A 句\",\"new\":\"B 句\"},{\"old\":\"C 句\",\"new\":\"D 句\"}]" --project "D:\projects\夜班"
```

## 运行环境

- Python 3.9+（开发与验证环境为 Python 3.13），仅使用标准库，无第三方依赖。
- Windows 命令：`python scripts/paper_project.py ...` 或 `py -3 scripts/paper_project.py ...`。
- 查看脚本帮助：`python scripts/paper_project.py --help`、`python scripts/paper_project.py replace --help`。

# `.screenplay` 格式规范

本文是 `.screenplay` 文件格式的权威规范。解析/序列化实现见 `src/core/screenplay-format/`；标签、属性、错误码等单一来源在代码中定义，本文与代码由 `tests/unit/docs/` 下的文档一致性测试双向校验。

## 1. 总体规则

- 一个元素就是一个块，块类型必须由标签显式写出，禁止靠缩进、大小写或 `INT.` 等文本特征推断。
- 文件是唯一真相源；人物表、场次索引、对白分组、分页结果都是派生数据，不写回文件。
- 文件可以手写，也可以用普通文本工具做 diff；解析失败时报精确行列，不猜测、不静默丢弃。
- 编码 UTF-8；解析接受 BOM 与 CRLF；标准写回为无 BOM、LF、末尾换行。
- 项目 `.backup/<scriptId>/` 目录下含唯一自动版本快照 `autosave.screenplay`（内容 = 最近一次真实保存后的当前修改版本，兼容旧数据的历史自动文件名）与手动版本 `v-*.screenplay` 及其 `.meta.json` sidecar；这些是版本管理产物（见 `docs/spec/version-management.md`），不属于剧本正文格式，不影响 `.screenplay` 语法、解析与序列化。

## 2. 头部指令

头部指令每个一行，必须位于所有元素之前；元素之后出现 `%` 指令属于错误。

| 指令 | 是否必填 | 规则 |
| --- | --- | --- |
| `%screenplay 1` | 必填 | 格式主版本，当前仅支持版本 `1`；版本号必须为正整数 |
| `%id sp_...` | 可选 | 剧本稳定 ID；手写可省略，应用首次打开时补齐并写回 |
| `%title ...` | 可选 | 标题；`%title` 后必须有空格分隔；值为空格后整行（允许空串） |
| `%author ...` | 可选 | 作者；规则同 `%title`；空值不写出 |

- 指令名重复属于错误。
- `%id` 值必须非空且不含空白。
- 头部指令在文件中的书写顺序任意；标准写回固定为 `%screenplay 1`、`%id`、`%title`、`%author`。

## 3. 元素标签

标签必须从第 0 列开始。六类元素与标签一一对应：

| 标签 | 领域 `kind` | 界面名称 | 允许的属性 |
| --- | --- | --- | --- |
| `@scene` | `sceneHeading` | 场景标题 | `id`，可选 `number` |
| `@action` | `action` | 动作 | `id` |
| `@character` | `character` | 角色名 | `id` |
| `@parenthetical` | `parenthetical` | 表演提示 | `id` |
| `@dialogue` | `dialogue` | 对白 | `id` |
| `@transition` | `transition` | 转场 | `id` |

### 3.1 属性块

- 属性写成 `{key=value, key="带空格的值"}`，紧跟标签名，属性块后为单个空格或行尾。
- 每个元素必须有 `id`；手写可省略，解析时补齐。
- `id` 字符集为字母、数字、`_`、`.`、`:`、`-`。
- 除 `id` 外，仅场景标题允许 `number` 属性；落盘的 `number` 不能为空。编辑过程中临时为空/null 的场景标题由编辑器在变更后按出现顺序自动补齐为 `1..N`；已有非空手写编号（含 `12A`、跳号、重复值）保留，`element.renumberScenes` 命令再按出现顺序整体重排为 `1..N`。解析/序列化格式不变。
- 未知属性名、重复属性、重复 `id` 都属于错误，不静默忽略。

### 3.2 属性值引号规则

- 裸值：不含空白、逗号、引号、等号、花括号时可以直接书写。
- 含上述字符、为空或需要保留空格时，必须用双引号包裹；引号内反斜杠 `"` 与 `\` 转义。
- 序列化时按上述规则决定裸写或加引号，往返可逆。

### 3.3 内容块

- 标签行 `}` 之后的文本是该元素第一行；之后直到下一个第 0 列的 `@` 或 `%` 行之前，都属于该元素。
- 保留块内软换行与段内空行；去掉块末尾空行。
- 空元素合法，例如 `@action{id=a03}`，序列化原样保留，不自动清理或折叠。

### 3.4 行首转义

内容行若以 `@`、`%` 或 `\` 开头，在行首加一个 `\` 转义：

- 解析时行首 `\\`、`\@`、`\%` 分别还原为 `\`、`@`、`%`；
- 其他位置的反斜杠不做特殊处理；该规则保证任意文本无损往返。

## 4. 缺失 id 补齐

- 文件缺少 `%id` 或元素 `id` 时，解析器不报错；由注入的 ID 来源补齐。
- 未注入来源时使用确定性默认来源：剧本 ID 为 `sp_auto_<n>`，元素 ID 为 `<kind>_auto_<n>`；已占用的 ID 自动跳过避免冲突。
- 发生过 id 补齐时，解析结果带一条 `FORMAT_IDS_ASSIGNED` 警告（severity `warning`，不是错误码）；应用应尽快把补齐后的版本写回文件。

## 5. 标准写回

序列化输出确定性文本，规则固定：

- 头部固定顺序：`%screenplay 1`、`%id`、`%title`（标题非空时）、`%author`（存在且非空时）。
- 元素按 `elements` 顺序输出，元素之间恰有一个空行。
- 属性固定顺序：`id` 在前，`number` 紧随其后。
- 换行 LF；文件末尾有换行；UTF-8 无 BOM。
- 空元素输出 `@tag{id=...}`，不附带尾部空格。

## 6. 黄金样例

下列代码块与 `examples/night-shift.screenplay` 逐字符一致，并被文档测试解析、往返校验：

<!-- golden:night-shift -->

```text
%screenplay 1
%id sp_01J9Z3K2Q7
%title 夜班
%author 林默

@scene{id=s01, number=1} INT. 便利店 - 夜

@action{id=a01} 白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。

@character{id=c01} 店员

@parenthetical{id=p01} （头也不抬）

@dialogue{id=d01} 欢迎光临。

@action{id=a02} 门铃响。没有人进来。

@character{id=c02} 店员

@dialogue{id=d02} ……有人吗？

@transition{id=t01} CUT TO:
```

## 7. 错误诊断码（FORMAT_*）

诊断包含 `severity`、`code`、`message`、`line`、`column`；行列从 1 开始计数。`error` 级诊断存在时进入只读修复视图，禁止自动保存覆盖。

| 错误码 | 触发条件 |
| --- | --- |
| `FORMAT_MISSING_VERSION` | 文件缺少 `%screenplay` 版本声明 |
| `FORMAT_UNSUPPORTED_VERSION` | 版本号高于当前应用支持版本（当前仅支持 `1`） |
| `FORMAT_UNKNOWN_DIRECTIVE` | 出现未知的 `%` 指令名 |
| `FORMAT_INVALID_DIRECTIVE` | 指令重复；`%screenplay` 缺合法正整数版本；`%id` 值为空或含空白；`%title`/`%author` 后缺少空格与值；头部指令出现在元素之后 |
| `FORMAT_UNKNOWN_TAG` | 出现未知的 `@` 标签；元素之前出现无法识别的内容 |
| `FORMAT_INVALID_ATTRIBUTE` | 缺少属性块 `{...}`；属性块后不是单个空格或行尾；`id` 格式非法；属性语法错误（key 为空、缺 `=`、引号未闭合、重复属性、裸值为空等）；`number` 不能为空；属性块缺少 `}` |
| `FORMAT_UNKNOWN_ATTRIBUTE` | `number` 用于非场景标题；出现未声明的属性名 |
| `FORMAT_DUPLICATE_ID` | 同一剧本内元素 id 重复 |
| `FORMAT_MIGRATION_FAILED` | 格式迁移链未能把旧版本迁移到当前版本 |
| `FORMAT_INVALID_SCREENPLAY` | 文档结构或属性未通过校验（用例层兜底映射的错误码） |

## 8. 迁移策略

- `schemaVersion` 是整数；当前仅存在版本 1。
- 破坏性变更必须提升 `%screenplay N`，并在 `src/core/screenplay-format/migrations/` 登记 `N -> N+1` 的纯函数迁移步骤，逐级升级后再解析。
- 迁移前必须先备份；迁移后校验通过才允许写回。
- 高版本文件以只读方式提示升级，不猜测、不丢弃未识别的字段、标签或属性。

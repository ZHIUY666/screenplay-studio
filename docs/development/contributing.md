# 开发指南

本文面向在本仓库贡献代码的开发者：目录职责、分层规则、代码风格、测试要求与评审清单。跨模块长期规则见 `AGENT.md`；本文件只补充落地约定。

## 1. 目录职责红线

| 路径 | 职责 | 禁止 |
| --- | --- | --- |
| `src/core/**` | 领域模型、格式解析/序列化、排版、派生函数 | 导入 React / Electron / Node / `application`；IO；直接取时间或随机数 |
| `src/application/**` | 用例编排、端口定义、错误与用户文案 | 具体适配器、JSX、直接读文件 |
| `src/main/**` | 主进程入口、IPC、文件系统、原子写、备份、日志落盘、应用菜单 | 剧本业务规则、排版逻辑 |
| `src/preload/**` | 最小 `contextBridge` 暴露 | 业务逻辑、通用 `invoke` 透传 |
| `src/renderer/**` | 页面、特性组件、编辑器适配、组合根、UI 原语 | 直接 `fs` / `ipcRenderer`；在组件里拼业务规则 |
| `src/shared/**` | IPC 线类型、`Result` 形状、纯常量 | 领域逻辑、导入 `core` 以外的运行时模块 |
| `docs/`、`examples/`、`tests/**` | 规范、ADR、黄金样例、集成与 E2E 测试 | 密钥、真实用户剧本、过时规范 |

## 2. 分层与依赖规则

- 依赖方向：`core ← application ← renderer`；`main` 只做特权与 IO；`preload` 只做最小桥接；`shared` 只放线类型与纯常量。
- 边界由 ESLint `no-restricted-imports` 强制（`eslint.config.js`）；新增依赖方向前必须先调整规则与评审。
- 影响行为的 `Date.now()`、随机 ID 通过 `Clock`、`IdGenerator` 端口注入；纯函数不直接读系统时间或随机数。
- `core` 禁止导入 React、Electron、Node 内置模块与 IO 模块。

## 3. 代码风格

- TypeScript：`strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`；禁止 `any`；外部输入先用 `unknown` 再经 Zod 校验；领域对象字段 `readonly`。
- 命名：文件/目录 kebab-case；React 组件 PascalCase；类型 PascalCase；函数/变量 camelCase；谓词用 `is` / `has` / `can`；布尔字段正向语义。
- 默认具名导出；公共函数显式标注参数与返回类型；超过两个可选参数用命名 `options` 对象；禁止位置布尔参数。
- 格式：Prettier 单引号、分号、尾逗号、`printWidth 100`；ESLint 管正确性与边界。
- 类型导入必须写 `import type` 或内联 `import { type X }`（`consistent-type-imports`）。
- 注释只写“为什么、约束、不变量、格式语法”，不复述代码；`core` 公开函数写 TSDoc；禁止注释掉的代码与调试输出。

## 4. 错误处理

- 预期失败（格式诊断、权限不足、磁盘满、冲突）返回 `Result<T, E>` 或 `Diagnostic[]`，不抛异常；异常只留给 bug 和意外，在边界统一转成 `AppError`。
- 对 `kind` 等多形态联合的 `switch` 用 `assertNever` 收尾。
- `AppError` 包含 `code`、`message`、`traceId`、`retryable`、`cause?`；`cause` 仅同进程诊断用，不跨 IPC，UI 不展示。
- 新增错误码必须同时：在 `ERROR_CODES` 登记、在 `USER_MESSAGES` 补用户文案、在可观测性文档登记。

## 5. 测试要求

- 测试分层：核心纯函数用黄金样例与随机往返；编辑器命令无头测试；持久化在临时目录做集成测试；组件用 Testing Library；全链路用 Playwright。
- 每个缺陷修复先在能复现它的最低层补回归测试；禁止跳过或删除失败测试来变绿。
- 常用命令见 README「常用脚本」；本地门禁顺序：`typecheck → lint → unit → integration → e2e`。

## 6. 新增第七种元素的变更清单

出现第七种元素时，必须逐项完成（编译器会强制暴露遗漏点）：

1. `core/model`：`ElementKind` 联合、元素类型、不变量；
2. `core/screenplay-format`：标签映射、解析、序列化、转义与诊断；
3. `core/layout`：缩进/宽高、分页与 keep 规则；
4. `renderer/features/script-editor`：ProseMirror schema 与 `mapping.ts`；
5. 命令目录：转换命令、插入菜单顺序、Enter 下一类型表、快捷键标签与冲突检查；
6. 测试：解析往返、排版快照、命令无头测试、E2E 与右键插入用例；
7. 文档：格式、版式、交互规范与黄金样例同步更新。

## 7. 评审清单（DoD）

- [ ] 遵守分层与依赖方向，未破坏公共契约；契约变化已说明兼容与迁移方案。
- [ ] 最低合适层补了测试；缺陷修复有回归测试；相关门禁实际运行并通过。
- [ ] 规范 / ADR / 黄金样例 / CHANGELOG 已同步；文档示例可被测试解析。
- [ ] 错误码、日志、`traceId` 与隐私红线已检查，无敏感信息泄漏。
- [ ] 无无关重构、无隐藏回退、无未说明的新依赖。

## 8. 分片施工记录

本仓库曾按 `docs/development/implementation-parts.md` 分为 7 个分片实施：core 模型与格式、排版、用例、持久化、编辑器、壳层组件、文档体系与 E2E。该文件保留为历史施工记录；当前状态以 README「当前状态」与本文测试结果为准。

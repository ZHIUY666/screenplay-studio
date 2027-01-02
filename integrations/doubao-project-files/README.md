# doubao-project-files 豆包技能包

让豆包（豆包电脑版本地任务）能够在「纸游的工作站」本地项目目录内安全地查看、搜索与修改文件。配套脚本仅使用 Python 3 标准库，无第三方依赖。

## 包结构

```
doubao-project-files/
├── SKILL.md                  # 技能定义（frontmatter + 中文说明）
├── README.md                  # 本说明
├── scripts/
│   └── paper_project.py       # 项目文件读写脚本
└── tests/                    # 单元测试（不进入交付 zip）
```

## 运行环境

- Python 3.9+（验证环境 Python 3.13），标准库实现。
- Windows 用法：

```powershell
python scripts/paper_project.py info --project "D:\path\to\project"
# 若没有 python，可用 py -3：
py -3 scripts/paper_project.py info --project "D:\path\to\project"
```

项目目录定位优先级：`--project` 参数 → 环境变量 `PAPER_STUDIO_PROJECT_DIR` → 当前工作目录含 `project.json`。

## 重新构建 zip

```powershell
python integrations\doubao-project-files\build_zip.py
# 备用扁平布局：
python integrations\doubao-project-files\build_zip.py --flat
```

- 默认输出主交付：`release\doubao-project-files.zip`（仓库根目录的 `release/` 下）。
- `--flat` 输出备用：`release\doubao-project-files-flat.zip`。
- 构建脚本固定 zip 内条目时间戳，重复构建可复现。

## 上传到豆包客户端

1. 打开豆包电脑客户端：**插件·技能·伙伴 → 技能 → + 添加 → 上传技能**。
2. 选择主交付包 `release\doubao-project-files.zip`；也可以直接上传文件夹 `integrations\doubao-project-files`。
3. 上传后技能名称为 `doubao-project-files`，在本地任务中即可按 SKILL.md 中的方式调用脚本。

官方帮助：<https://www.doubao.com/work/docs/zh-cn/articles/081010973544-skills> ，Agent Skills 规范：<https://agentskills.io/specification>。

## 两种 zip 布局

- **主交付（nested）**：解压后为 `doubao-project-files/SKILL.md`、`doubao-project-files/scripts/paper_project.py`、`doubao-project-files/README.md`。这与豆包客户端文件夹上传校验一致（顶层目录下直接放置 `SKILL.md`），优先使用。
- **备用（flat）**：zip 根目录直接放置 `SKILL.md`、`scripts/paper_project.py`、`README.md`，供要求根目录 `SKILL.md` 的其它平台或上传入口使用。

## 校验

- 单元测试：`python -m unittest discover -s integrations/doubao-project-files/tests -v`
- 交付 zip 内仅含 `SKILL.md`、`scripts/paper_project.py`、`README.md`，不含 tests、`__pycache__`、`.DS_Store` 等无关文件。

版本：1.0.0；许可证：MIT。

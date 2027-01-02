#!/usr/bin/env python3
"""可复现打包脚本：把技能目录构建为交付 zip。

默认生成主交付（nested 布局）：解压后为
    doubao-project-files/SKILL.md
    doubao-project-files/scripts/paper_project.py
    doubao-project-files/README.md

--flat 生成备用扁平布局：zip 根目录直接放置 SKILL.md / scripts / README.md。
"""
from __future__ import annotations

import argparse
import hashlib
import sys
import zipfile
from pathlib import Path

SKILL_NAME = "doubao-project-files"
HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
RELEASE_DIR = REPO_ROOT / "release"

NESTED_FILES = [
    ("SKILL.md", f"{SKILL_NAME}/SKILL.md"),
    ("scripts/paper_project.py", f"{SKILL_NAME}/scripts/paper_project.py"),
    ("README.md", f"{SKILL_NAME}/README.md"),
]
FLAT_FILES = [
    ("SKILL.md", "SKILL.md"),
    ("scripts/paper_project.py", "scripts/paper_project.py"),
    ("README.md", "README.md"),
]

# 固定条目时间戳，保证重复构建字节级可复现。
FIXED_DATE = (2024, 1, 1, 0, 0, 0)
FILE_MODE = 0o644


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()


def build(flat: bool, out_path: Path) -> None:
    files = FLAT_FILES if flat else NESTED_FILES
    out_path.parent.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for src_rel, arcname in files:
            src = HERE / src_rel
            if not src.is_file():
                raise FileNotFoundError(f"缺少打包文件：{src}")
            data = src.read_bytes()
            info = zipfile.ZipInfo(arcname, date_time=FIXED_DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (FILE_MODE & 0xFFFF) << 16
            zf.writestr(info, data)


def main() -> int:
    parser = argparse.ArgumentParser(description="构建豆包技能交付 zip（固定时间戳、可复现）。")
    parser.add_argument("--flat", action="store_true", help="生成扁平布局备用 zip")
    parser.add_argument("--out", help="输出 zip 路径（默认 release 目录下按布局命名）")
    args = parser.parse_args()

    if args.out:
        out_path = Path(args.out)
    else:
        name = "doubao-project-files-flat.zip" if args.flat else "doubao-project-files.zip"
        out_path = RELEASE_DIR / name

    build(args.flat, out_path)

    size = out_path.stat().st_size
    digest = sha256_file(out_path)
    with zipfile.ZipFile(out_path) as zf:
        names = zf.namelist()

    print(f"输出：{out_path}")
    print(f"大小：{size} 字节")
    print(f"SHA-256：{digest}")
    print("zip 条目：")
    for n in names:
        print(f"  - {n}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

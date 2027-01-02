#!/usr/bin/env python3
"""纸游的工作站项目文件读写脚本（豆包技能配套工具）。

仅允许读写「纸游的工作站」项目根目录内的文件；所有路径均为项目相对路径。
Python 3 标准库实现，无第三方依赖，跨平台。
"""
from __future__ import annotations

import argparse
import difflib
import json
import os
import re
import stat
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

# ---------------------------------------------------------------------------
# 退出码约定
# ---------------------------------------------------------------------------
EXIT_OK = 0
EXIT_ERROR = 1        # 其它 IO / 运行错误
EXIT_USAGE = 2        # 参数 / 路径 / 校验错误
EXIT_PROJECT = 3      # 项目缺失或无效

PROJECT_FILE_NAME = "project.json"
MAX_SEARCH_FILE_BYTES = 2 * 1024 * 1024

# 写入前需要做 JSON 合法性校验的扩展名（.storyboard 原生分镜为 JSON 结构）。
# 注意：本项目的 .screenplay 是纯文本剧本文稿（% 标记语法），不做 JSON 校验。
JSON_EXTENSIONS = {".json", ".storyboard"}

# 遍历 / 列目录时跳过的保护目录。
PROTECTED_DIR_NAMES = {".git", ".backup", ".trash", "node_modules"}

VERSION = "1.0.0"


class SkillError(Exception):
    """业务错误：携带中文提示与退出码。"""

    def __init__(self, message: str, code: int = EXIT_ERROR):
        super().__init__(message)
        self.message = message
        self.code = code


def fail(message: str, code: int = EXIT_ERROR) -> None:
    raise SkillError(message, code)


def is_link_like(path: Path) -> bool:
    """判断路径是否为符号链接、Windows 目录联接（junction）或其它重解析点。"""
    try:
        if path.is_symlink():
            return True
        is_junction = getattr(path, "is_junction", None)
        if callable(is_junction) and is_junction():
            return True
        if os.name == "nt":
            attrs = getattr(path.lstat(), "st_file_attributes", 0)
            if attrs & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400):
                return True
    except OSError:
        return False
    return False


# ---------------------------------------------------------------------------
# 项目定位与校验
# ---------------------------------------------------------------------------
@dataclass
class Project:
    root: Path
    meta: dict


def resolve_project(cli_project: Optional[str]) -> Project:
    candidate = cli_project
    if not candidate:
        candidate = os.environ.get("PAPER_STUDIO_PROJECT_DIR")
    if not candidate:
        cwd = Path.cwd()
        if (cwd / PROJECT_FILE_NAME).is_file():
            candidate = str(cwd)
    if not candidate:
        fail(
            "未找到项目目录：请用 --project <目录> 指定，或设置环境变量 "
            "PAPER_STUDIO_PROJECT_DIR，或在包含 project.json 的目录下运行。",
            EXIT_PROJECT,
        )

    root = Path(candidate).expanduser()
    if not root.exists() or not root.is_dir():
        fail(f"项目目录不存在或不是目录：{candidate}", EXIT_PROJECT)

    meta_path = root / PROJECT_FILE_NAME
    if not meta_path.is_file() or is_link_like(meta_path):
        fail(f"项目目录缺少有效的 project.json：{root}", EXIT_PROJECT)

    try:
        raw = meta_path.read_bytes().decode("utf-8-sig")
        meta = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        fail(f"project.json 不是合法 JSON：{exc}", EXIT_PROJECT)

    if not isinstance(meta, dict):
        fail("project.json 顶层必须是对象。", EXIT_PROJECT)
    if not meta.get("id") or not meta.get("name"):
        fail("project.json 缺少 id 或 name 字段。", EXIT_PROJECT)

    return Project(root=root.resolve(), meta=meta)


# ---------------------------------------------------------------------------
# 路径安全
# ---------------------------------------------------------------------------
_ABS_RE_WIN_DRIVE = re.compile(r"^[A-Za-z]:[\\/]")


def _split_segments(rel: str) -> list[str]:
    return [seg for seg in re.split(r"[\\/]+", rel.strip()) if seg]


def resolve_safe_path(
    root: Path,
    rel: str,
    *,
    must_exist: bool = False,
    for_write: bool = False,
) -> Path:
    """把项目相对路径解析为项目根内的真实路径；任何越界 / 非法路径直接拒绝。"""
    if rel is None:
        fail("路径不能为空。", EXIT_USAGE)
    if "\x00" in rel:
        fail("路径包含 NUL 字符，已拒绝。", EXIT_USAGE)
    if rel.startswith("~"):
        fail("不允许使用 ~ 主目录展开。", EXIT_USAGE)
    if rel.startswith("/") or rel.startswith("\\"):
        fail(f"不允许绝对路径：{rel}", EXIT_USAGE)
    if _ABS_RE_WIN_DRIVE.match(rel):
        fail(f"不允许 Windows 绝对路径：{rel}", EXIT_USAGE)
    if rel.startswith("\\\\"):
        fail(f"不允许 UNC 路径：{rel}", EXIT_USAGE)

    segments = _split_segments(rel)
    if not segments:
        fail("路径不能为空。", EXIT_USAGE)

    for seg in segments:
        if seg in (".", ".."):
            fail(f"路径包含非法段 {seg}，已拒绝。", EXIT_USAGE)
        if seg.startswith("."):
            fail(f"路径以点开头（隐藏目录 / 文件），已拒绝：{seg}", EXIT_USAGE)
        if seg == "node_modules":
            fail("路径禁止访问 node_modules，已拒绝。", EXIT_USAGE)

    # 逐级检查已存在组件是否为符号链接，防止链接逃逸。
    cur = root
    for seg in segments:
        cur = cur / seg
        if is_link_like(cur):
            fail(f"路径经过符号链接或目录联接，已拒绝：{rel}", EXIT_USAGE)
        if cur.exists() and not (cur.is_dir() or cur.is_file()):
            fail(f"路径不是普通文件或目录：{rel}", EXIT_USAGE)

    resolved = cur.resolve(strict=False)
    try:
        common = os.path.commonpath([str(root), str(resolved)])
    except ValueError:
        common = ""
    if common != str(root):
        fail(f"路径越出项目根目录，已拒绝：{rel}", EXIT_USAGE)

    if for_write:
        parent = resolved.parent
        if parent != root and not parent.exists():
            fail(f"父目录不存在，已拒绝创建：{rel}", EXIT_USAGE)
        if is_link_like(parent):
            fail("父目录是符号链接或目录联接，已拒绝。", EXIT_USAGE)
        if resolved.exists() and resolved.is_dir():
            fail(f"目标是目录，不能写入：{rel}", EXIT_USAGE)
        if is_link_like(resolved):
            fail("目标文件是符号链接或目录联接，已拒绝。", EXIT_USAGE)

    if must_exist and not resolved.is_file():
        fail(f"文件不存在：{rel}", EXIT_USAGE)

    return resolved


# ---------------------------------------------------------------------------
# 编码 / 换行处理
# ---------------------------------------------------------------------------
@dataclass
class TextDoc:
    text: str       # 归一化为 LF、已剥离 BOM 的正文
    has_bom: bool
    newline: str    # "\r\n" 或 "\n"


def normalize_lf(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


def detect_newline(text: str) -> str:
    crlf = text.count("\r\n")
    lf_only = text.count("\n") - crlf
    cr_only = text.count("\r") - crlf
    if crlf > 0 and crlf >= lf_only and crlf >= cr_only:
        return "\r\n"
    return "\n"


def read_doc(path: Path) -> TextDoc:
    raw = path.read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        has_bom = True
        body = raw[3:]
    else:
        has_bom = False
        body = raw

    try:
        text = body.decode("utf-8")
    except UnicodeDecodeError:
        fail(f"文件不是合法 UTF-8 文本（可能为二进制）：{path.name}", EXIT_ERROR)
    if "\x00" in text:
        fail(f"文件包含 NUL 字符，疑似二进制，已拒绝：{path.name}", EXIT_ERROR)

    return TextDoc(normalize_lf(text), has_bom, detect_newline(text))


def atomic_write_text(path: Path, content: str, has_bom: bool, newline: str) -> None:
    """同目录临时文件 + os.replace 原子写；失败时清理临时文件。"""
    data = content.replace("\n", newline)
    if has_bom:
        data = "\ufeff" + data
    payload = data.encode("utf-8")

    fd, tmp_name = tempfile.mkstemp(prefix=".paper_tmp_", dir=str(path.parent))
    tmp = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(payload)
        os.replace(tmp, path)
    except BaseException:
        try:
            if tmp.exists():
                tmp.unlink()
        except OSError:
            pass
        raise


def validate_json_if_needed(path: Path, text: str, allow_invalid: bool) -> None:
    if path.suffix.lower() not in JSON_EXTENSIONS or allow_invalid:
        return
    try:
        json.loads(text)
    except json.JSONDecodeError as exc:
        fail(
            f"写入内容不是合法 JSON（第 {exc.lineno} 行第 {exc.colno} 列：{exc.msg}），"
            f"已拒绝写入：{path.name}",
            EXIT_USAGE,
        )


def diff_summary(old: Optional[str], new: str, display: str) -> str:
    if old is None:
        return f"新文件 {display}（{len(new.encode('utf-8'))} 字节）"
    diff = list(difflib.unified_diff(
        old.splitlines(), new.splitlines(), lineterm="", n=1
    ))
    plus = sum(1 for d in diff if d.startswith("+") and not d.startswith("+++"))
    minus = sum(1 for d in diff if d.startswith("-") and not d.startswith("---"))
    return f"覆写 {display}：+{plus} 行 / -{minus} 行"


# ---------------------------------------------------------------------------
# 项目遍历
# ---------------------------------------------------------------------------
def walk_project(root: Path):
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        kept = []
        for d in dirnames:
            if d in PROTECTED_DIR_NAMES or d.startswith("."):
                continue
            if is_link_like(Path(dirpath) / d):
                continue
            kept.append(d)
        dirnames[:] = kept
        for fn in filenames:
            fp = Path(dirpath) / fn
            if is_link_like(fp):
                continue
            yield fp


def rel_display(root: Path, path: Path) -> str:
    return path.relative_to(root).as_posix()


# ---------------------------------------------------------------------------
# 子命令实现
# ---------------------------------------------------------------------------
def cmd_info(project: Project, args: argparse.Namespace) -> None:
    counts = {"screenplay": 0, "storyboard": 0, "csv": 0, "total": 0}
    for p in walk_project(project.root):
        counts["total"] += 1
        ext = p.suffix.lower()
        if ext == ".screenplay":
            counts["screenplay"] += 1
        elif ext == ".storyboard":
            counts["storyboard"] += 1
        elif ext == ".csv":
            counts["csv"] += 1

    meta = project.meta
    info = {
        "id": meta.get("id"),
        "name": meta.get("name"),
        "schemaVersion": meta.get("schemaVersion"),
        "preset": meta.get("preset"),
        "createdAt": meta.get("createdAt"),
        "updatedAt": meta.get("updatedAt"),
        "counts": counts,
    }

    if args.json:
        print(json.dumps(info, ensure_ascii=False, indent=2))
        return

    print(f"项目：{info['name']}（{info['id']}）")
    print(f"预设：{info['preset']}")
    print(f"schemaVersion：{info['schemaVersion']}")
    print(f"创建时间：{info['createdAt']}")
    print(f"更新时间：{info['updatedAt']}")
    print(f"剧本 .screenplay：{counts['screenplay']}")
    print(f"分镜 .storyboard：{counts['storyboard']}")
    print(f"CSV：{counts['csv']}")
    print(f"文件总数：{counts['total']}")


def cmd_list(project: Project, args: argparse.Namespace) -> None:
    base = project.root
    if args.subpath:
        base = resolve_safe_path(project.root, args.subpath, must_exist=True)
        if not base.is_dir():
            fail(f"子路径不是目录：{args.subpath}", EXIT_USAGE)

    rows = []
    for p in walk_project(project.root):
        try:
            rel = p.relative_to(base)
        except ValueError:
            continue
        st = p.stat()
        rows.append((rel.as_posix(), st.st_size, st.st_mtime))
    rows.sort(key=lambda r: r[0])

    if args.json:
        print(json.dumps(
            [{"path": r[0], "size": r[1], "mtime": r[2]} for r in rows],
            ensure_ascii=False, indent=2,
        ))
        return

    for path, size, mtime in rows:
        from datetime import datetime
        mtime_str = datetime.fromtimestamp(mtime).strftime("%Y-%m-%d %H:%M:%S")
        print(f"{path}\t{size} 字节\t{mtime_str}")


def cmd_search(project: Project, args: argparse.Namespace) -> None:
    keyword = args.keyword
    flags = re.IGNORECASE if args.ignore_case else 0

    if args.regex:
        try:
            pattern = re.compile(keyword, flags)
        except re.error as exc:
            fail(f"非法正则表达式：{exc}", EXIT_USAGE)
    elif args.ignore_case:
        pattern = re.compile(re.escape(keyword), flags)
    else:
        pattern = None

    max_results = args.max_results or 0
    base: Optional[Path] = None
    if args.subpath:
        base = resolve_safe_path(project.root, args.subpath, must_exist=True)

    results: list[str] = []
    for p in walk_project(project.root):
        if base is not None:
            try:
                p.relative_to(base)
            except ValueError:
                continue
        if args.glob and not Path(p.name).match(args.glob):
            continue
        if p.stat().st_size > MAX_SEARCH_FILE_BYTES:
            continue
        try:
            doc = read_doc(p)
        except SkillError:
            continue

        for lineno, line in enumerate(doc.text.splitlines(), 1):
            if pattern is not None:
                m = pattern.search(line)
                if not m:
                    continue
                col = m.start() + 1
            else:
                idx = line.find(keyword)
                if idx < 0:
                    continue
                col = idx + 1
            results.append(f"{rel_display(project.root, p)}:{lineno}:{col}: {line}")
            if max_results and len(results) >= max_results:
                break
        if max_results and len(results) >= max_results:
            break

    if results:
        print("\n".join(results))
    else:
        print("（无匹配结果）")


def cmd_read(project: Project, args: argparse.Namespace) -> None:
    target = resolve_safe_path(project.root, args.path, must_exist=True)
    doc = read_doc(target)
    sys.stdout.write(doc.text)


def _check_write_target(target: Path, project: Project) -> None:
    if not target.parent.exists():
        fail(f"父目录不存在，已拒绝创建：{rel_display(project.root, target)}", EXIT_USAGE)


def cmd_write(project: Project, args: argparse.Namespace) -> None:
    target = resolve_safe_path(project.root, args.path, for_write=True)
    if args.stdin and args.content is not None:
        fail("--content 与 --stdin 互斥，只能提供其一。", EXIT_USAGE)
    if args.stdin:
        content = sys.stdin.read()
    else:
        content = args.content
    if content is None:
        fail("必须提供 --content <文本> 或 --stdin。", EXIT_USAGE)

    new_text = normalize_lf(content)
    old_text: Optional[str] = None
    if target.exists():
        old_doc = read_doc(target)
        old_text = old_doc.text
        bom, newline = old_doc.has_bom, old_doc.newline
    else:
        old_doc = TextDoc("", False, "\n")
        bom, newline = False, "\n"

    validate_json_if_needed(target, new_text, args.allow_invalid_json)

    display = rel_display(project.root, target)
    summary = diff_summary(old_text, new_text, display)

    if args.dry_run:
        print(f"（试运行）{summary}")
        return

    atomic_write_text(target, new_text, bom, newline)
    print(f"已写入：{display}（{target.stat().st_size} 字节）")
    print(summary)


def cmd_replace(project: Project, args: argparse.Namespace) -> None:
    target = resolve_safe_path(project.root, args.path, must_exist=True)
    doc = read_doc(target)

    old_norm = normalize_lf(args.old)
    new_norm = normalize_lf(args.new)
    if old_norm == "":
        fail("--old 文本不能为空。", EXIT_USAGE)

    count = doc.text.count(old_norm)
    if count == 0:
        fail("未找到待替换文本；请检查上下文是否一致。", EXIT_USAGE)
    if count > 1 and not args.all:
        fail(
            f"待替换文本出现 {count} 次；请提供更长上下文，或使用 --all 全部替换。",
            EXIT_USAGE,
        )

    if args.all:
        new_text = doc.text.replace(old_norm, new_norm)
    else:
        new_text = doc.text.replace(old_norm, new_norm, 1)

    validate_json_if_needed(target, new_text, args.allow_invalid_json)

    display = rel_display(project.root, target)
    summary = diff_summary(doc.text, new_text, display)

    if args.dry_run:
        print(f"（试运行）{summary}")
        return

    atomic_write_text(target, new_text, doc.has_bom, doc.newline)
    print(f"已写入：{display}（{target.stat().st_size} 字节）")
    print(summary)


def _parse_edits(raw: str) -> list[dict]:
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        fail(f"编辑指令 JSON 非法：{exc}", EXIT_USAGE)
    if isinstance(data, dict) and "edits" in data:
        data = data["edits"]
    if not isinstance(data, list):
        fail('编辑指令必须是数组或 {"edits": [...]} 对象。', EXIT_USAGE)

    out: list[dict] = []
    for idx, e in enumerate(data):
        if not isinstance(e, dict) or "old" not in e or "new" not in e:
            fail(f"第 {idx + 1} 条编辑必须包含 old 与 new 字段。", EXIT_USAGE)
        out.append({
            "old": str(e["old"]),
            "new": str(e["new"]),
            "all": bool(e.get("all", False)),
        })
    return out


def cmd_apply(project: Project, args: argparse.Namespace) -> None:
    target = resolve_safe_path(project.root, args.path, must_exist=True)
    doc = read_doc(target)

    if args.edits_json and args.stdin:
        fail("--edits-json 与 --stdin 互斥，只能提供其一。", EXIT_USAGE)
    if args.edits_json:
        edits_raw = args.edits_json
    elif args.stdin:
        edits_raw = sys.stdin.read()
    else:
        fail("必须提供 --edits-json <JSON> 或 --stdin。", EXIT_USAGE)

    edits = _parse_edits(edits_raw)
    current = doc.text
    for idx, edit in enumerate(edits):
        if edit["old"] == "":
            fail(f"第 {idx + 1} 条编辑的 old 不能为空。", EXIT_USAGE)
        cnt = current.count(edit["old"])
        if cnt == 0:
            fail(
                f"第 {idx + 1} 条编辑未找到待替换文本，已中止，原文件未改动。",
                EXIT_USAGE,
            )
        if cnt > 1 and not edit["all"]:
            fail(
                f"第 {idx + 1} 条编辑待替换文本出现 {cnt} 次；"
                "请加长上下文或设置 all=true。",
                EXIT_USAGE,
            )
        if edit["all"]:
            current = current.replace(edit["old"], edit["new"])
        else:
            current = current.replace(edit["old"], edit["new"], 1)

    validate_json_if_needed(target, current, args.allow_invalid_json)

    display = rel_display(project.root, target)
    summary = diff_summary(doc.text, current, display)

    if args.dry_run:
        print(f"（试运行）{summary}")
        return

    atomic_write_text(target, current, doc.has_bom, doc.newline)
    print(f"已写入：{display}（{target.stat().st_size} 字节）")
    print(summary)


# ---------------------------------------------------------------------------
# 参数解析
# ---------------------------------------------------------------------------
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="paper_project.py",
        description="读写「纸游的工作站」项目内文件；所有路径均相对于项目根，禁止访问项目外文件。",
    )
    parser.add_argument("--version", action="version", version=f"paper_project.py {VERSION}")

    sub = parser.add_subparsers(dest="command", required=True)

    p_info = sub.add_parser("info", help="查看项目元信息与文件统计")
    p_info.add_argument("--json", action="store_true", help="以 JSON 输出")

    p_list = sub.add_parser("list", help="列出项目文件（可指定子目录）")
    p_list.add_argument("subpath", nargs="?", help="项目内子目录（相对路径）")
    p_list.add_argument("--json", action="store_true", help="以 JSON 输出")

    p_search = sub.add_parser("search", help="在项目文本文件内搜索关键词")
    p_search.add_argument("keyword", help="关键词（默认字面量，--regex 时为正则）")
    p_search.add_argument("subpath", nargs="?", help="限定搜索的项目内子目录")
    p_search.add_argument("--regex", action="store_true", help="关键词按正则表达式处理")
    p_search.add_argument("--ignore-case", action="store_true", help="忽略大小写")
    p_search.add_argument("--glob", help="仅匹配文件名通配模式，如 *.screenplay")
    p_search.add_argument("--max-results", type=int, default=0, help="最多返回结果数")

    p_read = sub.add_parser("read", help="读取项目内文本文件内容")
    p_read.add_argument("path", help="项目内文件相对路径")

    p_write = sub.add_parser("write", help="创建或覆写项目内文本文件")
    p_write.add_argument("path", help="项目内文件相对路径")
    p_write.add_argument("--content", help="要写入的文本（与 --stdin 二选一）")
    p_write.add_argument("--stdin", action="store_true", help="从标准输入读取全部文本")
    p_write.add_argument("--dry-run", action="store_true", help="只打印 diff 摘要，不落盘")

    p_replace = sub.add_parser("replace", help="字面量精确替换文件内文本")
    p_replace.add_argument("path", help="项目内文件相对路径")
    p_replace.add_argument("--old", required=True, help="待替换的旧文本")
    p_replace.add_argument("--new", required=True, help="替换后的新文本")
    p_replace.add_argument("--all", action="store_true", help="替换全部匹配（默认仅允许恰好 1 次）")
    p_replace.add_argument("--dry-run", action="store_true", help="只打印 diff 摘要，不落盘")

    p_apply = sub.add_parser("apply", help="按顺序应用一组字面量编辑")
    p_apply.add_argument("path", help="项目内文件相对路径")
    p_apply.add_argument("--edits-json", help='编辑指令 JSON：[{"old":"...","new":"...","all":false}]')
    p_apply.add_argument("--stdin", action="store_true", help="从标准输入读取编辑指令 JSON")
    p_apply.add_argument("--dry-run", action="store_true", help="只打印 diff 摘要，不落盘")

    return parser


def main(argv: Optional[list[str]] = None) -> int:
    raw_argv = list(sys.argv[1:] if argv is None else argv)

    # 允许 --project / --allow-invalid-json 出现在子命令前后，统一先抽出。
    cli_project: Optional[str] = None
    allow_invalid = False
    cleaned: list[str] = []
    i = 0
    while i < len(raw_argv):
        token = raw_argv[i]
        if token == "--project":
            if i + 1 >= len(raw_argv):
                print("错误：--project 缺少目录参数。", file=sys.stderr)
                return EXIT_USAGE
            cli_project = raw_argv[i + 1]
            i += 2
            continue
        if token.startswith("--project="):
            cli_project = token.split("=", 1)[1]
            i += 1
            continue
        if token == "--allow-invalid-json":
            allow_invalid = True
            i += 1
            continue
        cleaned.append(token)
        i += 1

    parser = build_parser()
    args = parser.parse_args(cleaned)
    args.project = cli_project
    args.allow_invalid_json = allow_invalid

    try:
        project = resolve_project(cli_project)
        dispatch = {
            "info": cmd_info,
            "list": cmd_list,
            "search": cmd_search,
            "read": cmd_read,
            "write": cmd_write,
            "replace": cmd_replace,
            "apply": cmd_apply,
        }
        dispatch[args.command](project, args)
        return EXIT_OK
    except SkillError as exc:
        print(f"错误：{exc.message}", file=sys.stderr)
        return exc.code
    except OSError as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return EXIT_ERROR


if __name__ == "__main__":
    sys.exit(main())

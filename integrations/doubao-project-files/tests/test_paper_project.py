"""paper_project.py 单元测试（Python unittest，标准库）。

运行：
    python -m unittest discover -s integrations/doubao-project-files/tests -v
"""
from __future__ import annotations

import importlib.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILL_DIR = HERE.parent
SCRIPT = SKILL_DIR / "scripts" / "paper_project.py"
BUILD_SCRIPT = SKILL_DIR / "build_zip.py"
REPO_ROOT = SKILL_DIR.parents[1]

# ---------------------------------------------------------------------------
# 加载脚本模块
# ---------------------------------------------------------------------------
spec = importlib.util.spec_from_file_location("paper_project", SCRIPT)
mod = importlib.util.module_from_spec(spec)
sys.modules["paper_project"] = mod
spec.loader.exec_module(mod)


def run_main(argv: list[str], env: dict | None = None, cwd: str | None = None):
    """调用脚本 main()，返回 (退出码, stdout, stderr)。"""
    old_env = os.environ.copy()
    old_cwd = os.getcwd()
    if env is not None:
        os.environ.clear()
        os.environ.update(env)
    if cwd is not None:
        os.chdir(cwd)
    out, err = io.StringIO(), io.StringIO()
    try:
        with redirect_stdout(out), redirect_stderr(err):
            code = mod.main(argv)
    finally:
        os.environ.clear()
        os.environ.update(old_env)
        os.chdir(old_cwd)
    return code, out.getvalue(), err.getvalue()


def make_project(root: Path) -> None:
    root.mkdir(parents=True, exist_ok=True)
    (root / "project.json").write_text(json.dumps({
        "schemaVersion": 1,
        "id": "prj_test_001",
        "name": "测试项目",
        "preset": "us-feature",
        "createdAt": "2026-01-01T00:00:00.000Z",
        "updatedAt": "2026-01-01T00:00:00.000Z",
    }, ensure_ascii=False), encoding="utf-8")
    (root / "scripts").mkdir(exist_ok=True)
    (root / "scripts" / "1.screenplay").write_text(
        "%screenplay 1\n%title 测试\n\n@action{id=a1} 白炽灯亮着。\n"
        "@dialogue{id=d1} 欢迎光临。\n",
        encoding="utf-8",
    )
    (root / "storyboards").mkdir(exist_ok=True)
    (root / "storyboards" / "1.storyboard").write_text(
        json.dumps({"format": "screenplay-storyboard", "version": 1,
                    "id": "sb1", "shots": []}, ensure_ascii=False),
        encoding="utf-8",
    )
    (root / "exports").mkdir(exist_ok=True)
    (root / "exports" / "notes.csv").write_text("镜头,说明\n1,开场\n", encoding="utf-8")
    # 保护目录与隐藏文件，遍历时应被跳过
    (root / ".backup").mkdir(exist_ok=True)
    (root / ".backup" / "old.screenplay").write_text("旧稿", encoding="utf-8")
    (root / ".trash").mkdir(exist_ok=True)
    (root / "node_modules").mkdir(exist_ok=True)
    (root / "node_modules" / "pkg.js").write_text("var x = 1;", encoding="utf-8")


class TestProjectResolution(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.project = self.tmp / "project"
        make_project(self.project)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_info_with_project_arg(self):
        code, out, err = run_main(["info", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertIn("测试项目", out)
        self.assertIn("prj_test_001", out)

    def test_info_with_env_var(self):
        env = {"PAPER_STUDIO_PROJECT_DIR": str(self.project)}
        code, out, err = run_main(["info"], env=env)
        self.assertEqual(code, 0, err)
        self.assertIn("测试项目", out)

    def test_info_with_cwd(self):
        code, out, err = run_main(["info"], cwd=str(self.project))
        self.assertEqual(code, 0, err)
        self.assertIn("测试项目", out)

    def test_missing_project_json(self):
        bad = self.tmp / "empty"
        bad.mkdir()
        code, out, err = run_main(["info", "--project", str(bad)])
        self.assertEqual(code, mod.EXIT_PROJECT)
        self.assertIn("project.json", err)

    def test_nonexistent_dir(self):
        code, out, err = run_main(["info", "--project", str(self.tmp / "nope")])
        self.assertEqual(code, mod.EXIT_PROJECT)
        self.assertIn("错误", err)


class TestReadListSearch(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.project = self.tmp / "project"
        make_project(self.project)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_list_skips_protected(self):
        code, out, err = run_main(["list", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertIn("scripts/1.screenplay", out)
        self.assertIn("storyboards/1.storyboard", out)
        self.assertNotIn(".backup", out)
        self.assertNotIn("node_modules", out)

    def test_search_finds_line(self):
        code, out, err = run_main(
            ["search", "欢迎光临", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertIn("scripts/1.screenplay:5:", out)

    def test_search_glob(self):
        code, out, err = run_main(
            ["search", "欢迎", "--glob", "*.csv", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertNotIn("1.screenplay", out)

    def test_read(self):
        code, out, err = run_main(
            ["read", "scripts/1.screenplay", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertIn("欢迎光临。", out)


class TestWriteReplaceApply(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.project = self.tmp / "project"
        make_project(self.project)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_write_new_file(self):
        code, out, err = run_main([
            "write", "exports/new.txt", "--content", "新内容",
            "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertTrue((self.project / "exports" / "new.txt").exists())
        self.assertEqual(
            (self.project / "exports" / "new.txt").read_text(encoding="utf-8"),
            "新内容")

    def test_overwrite_file(self):
        target = self.project / "scripts" / "1.screenplay"
        code, out, err = run_main([
            "write", "scripts/1.screenplay", "--content", "覆写后的文本",
            "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertEqual(target.read_text(encoding="utf-8"), "覆写后的文本")

    def test_replace_single_success(self):
        code, out, err = run_main([
            "replace", "scripts/1.screenplay", "--old", "欢迎光临。",
            "--new", "晚上好。", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertIn("晚上好。",
                      (self.project / "scripts" / "1.screenplay").read_text(encoding="utf-8"))

    def test_replace_zero_match_error(self):
        code, out, err = run_main([
            "replace", "scripts/1.screenplay", "--old", "不存在的句子",
            "--new", "x", "--project", str(self.project)])
        self.assertEqual(code, mod.EXIT_USAGE)
        self.assertIn("未找到", err)

    def test_replace_multiple_default_error(self):
        # 先写一个包含两处相同旧文本的文件
        run_main(["write", "scripts/dup.screenplay", "--content", "重复句\n重复句\n",
                  "--project", str(self.project)])
        code, out, err = run_main([
            "replace", "scripts/dup.screenplay", "--old", "重复句",
            "--new", "新句", "--project", str(self.project)])
        self.assertEqual(code, mod.EXIT_USAGE)
        self.assertIn("2 次", err)

    def test_replace_all_success(self):
        run_main(["write", "scripts/dup.screenplay", "--content", "重复句\n重复句\n",
                  "--project", str(self.project)])
        code, out, err = run_main([
            "replace", "scripts/dup.screenplay", "--old", "重复句",
            "--new", "新句", "--all", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        text = (self.project / "scripts" / "dup.screenplay").read_text(encoding="utf-8")
        self.assertEqual(text.count("新句"), 2)

    def test_apply_multiple_success(self):
        edits = json.dumps([
            {"old": "欢迎光临。", "new": "晚上好。"},
            {"old": "白炽灯亮着。", "new": "日光灯亮着。"},
        ], ensure_ascii=False)
        code, out, err = run_main([
            "apply", "scripts/1.screenplay", "--edits-json", edits,
            "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        text = (self.project / "scripts" / "1.screenplay").read_text(encoding="utf-8")
        self.assertIn("晚上好。", text)
        self.assertIn("日光灯亮着。", text)

    def test_apply_failure_rolls_back(self):
        original = (self.project / "scripts" / "1.screenplay").read_bytes()
        edits = json.dumps([
            {"old": "欢迎光临。", "new": "晚上好。"},
            {"old": "根本不存在的句子", "new": "x"},
        ], ensure_ascii=False)
        code, out, err = run_main([
            "apply", "scripts/1.screenplay", "--edits-json", edits,
            "--project", str(self.project)])
        self.assertEqual(code, mod.EXIT_USAGE)
        self.assertIn("中止", err)
        self.assertEqual((self.project / "scripts" / "1.screenplay").read_bytes(), original)

    def test_apply_object_shape(self):
        edits = json.dumps({"edits": [
            {"old": "欢迎光临。", "new": "你好。"}]}, ensure_ascii=False)
        code, out, err = run_main([
            "apply", "scripts/1.screenplay", "--edits-json", edits,
            "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertIn("你好。",
                      (self.project / "scripts" / "1.screenplay").read_text(encoding="utf-8"))


class TestAtomicWrite(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.project = self.tmp / "project"
        make_project(self.project)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _leftover_temp(self) -> list[Path]:
        return [p for p in self.project.rglob(".paper_tmp_*")]

    def test_success_no_leftover_temp(self):
        code, out, err = run_main([
            "write", "exports/clean.txt", "--content", "abc",
            "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertEqual(self._leftover_temp(), [])

    def test_replace_failure_keeps_original_and_cleans_temp(self):
        target = self.project / "scripts" / "1.screenplay"
        original = target.read_bytes()

        real_replace = os.replace

        def boom(src, dst):
            raise OSError("模拟替换失败")

        os.replace = boom
        try:
            code, out, err = run_main([
                "replace", "scripts/1.screenplay", "--old", "欢迎光临。",
                "--new", "晚上好。", "--project", str(self.project)])
        finally:
            os.replace = real_replace

        self.assertEqual(code, mod.EXIT_ERROR)
        self.assertEqual(target.read_bytes(), original)
        self.assertEqual(self._leftover_temp(), [])


class TestEncoding(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.project = self.tmp / "project"
        make_project(self.project)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_bom_crlf_preserved_on_replace(self):
        target = self.project / "scripts" / "bom.screenplay"
        body = "第一行\r\n第二行\r\n"
        target.write_bytes(b"\xef\xbb\xbf" + body.encode("utf-8"))

        code, out, err = run_main([
            "replace", "scripts/bom.screenplay", "--old", "第二行",
            "--new", "第二行改", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        raw = target.read_bytes()
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"), "BOM 必须保留")
        self.assertIn(b"\r\n", raw)
        text = raw.decode("utf-8-sig")
        self.assertNotIn("第一行\n", text)

    def test_bom_crlf_preserved_on_overwrite(self):
        target = self.project / "scripts" / "bom.screenplay"
        target.write_bytes(b"\xef\xbb\xbf" + "旧\r\n".encode("utf-8"))
        code, out, err = run_main([
            "write", "scripts/bom.screenplay", "--content", "新行\n第二行",
            "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        raw = target.read_bytes()
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"))
        self.assertIn(b"\r\n", raw)

    def test_new_file_no_bom_lf(self):
        code, out, err = run_main([
            "write", "exports/new.txt", "--content", "a\nb\n",
            "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        raw = (self.project / "exports" / "new.txt").read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
        self.assertNotIn(b"\r\n", raw)


class TestPathSafety(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.project = self.tmp / "project"
        make_project(self.project)
        self.outside = self.tmp / "outside.txt"
        self.outside.write_text("外部文件", encoding="utf-8")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_unsafe_paths_rejected(self):
        bad_paths = [
            "../outside.txt",
            "scripts/../../outside",
            "/etc/passwd",
            "C:\\Windows\\win.ini",
            "\\\\server\\share\\x",
            "~",
            ".git/config",
            ".backup/x",
            ".trash/x",
            "node_modules/x",
        ]
        for rel in bad_paths:
            code, out, err = run_main(
                ["read", rel, "--project", str(self.project)])
            self.assertEqual(code, mod.EXIT_USAGE, f"路径未被拒绝：{rel}")
            self.assertTrue(err.startswith("错误："), rel)

    def test_outside_file_untouched(self):
        # 拒绝路径后外部文件内容不得变化
        run_main(["read", "../outside.txt", "--project", str(self.project)])
        self.assertEqual(self.outside.read_text(encoding="utf-8"), "外部文件")

    def test_write_missing_parent_dir_error(self):
        code, out, err = run_main([
            "write", "no/such/dir/file.txt", "--content", "x",
            "--project", str(self.project)])
        self.assertEqual(code, mod.EXIT_USAGE)
        self.assertIn("父目录", err)

    def test_symlink_rejected(self):
        outside_dir = self.tmp / "outside_dir"
        outside_dir.mkdir()
        (outside_dir / "secret.txt").write_text("TOP-SECRET", encoding="utf-8")
        link = self.project / "scripts" / "evil.link"
        try:
            link.symlink_to(outside_dir, target_is_directory=True)
        except OSError:
            # 部分 Windows 环境下失败的 symlink_to 会留下占位项，先清理再退回目录联接（junction）。
            try:
                os.unlink(link)
            except OSError:
                pass
            if os.name != "nt":
                self.skipTest("当前环境无法创建符号链接")
            result = subprocess.run(
                ["cmd", "/c", "mklink", "/J", str(link), str(outside_dir)],
                capture_output=True, text=True,
            )
            if result.returncode != 0:
                self.skipTest("当前环境无法创建符号链接或目录联接")

        code, out, err = run_main(
            ["read", "scripts/evil.link/secret.txt", "--project", str(self.project)])
        self.assertEqual(code, mod.EXIT_USAGE)
        self.assertIn("符号链接", err)
        self.assertNotIn("TOP-SECRET", out)

        code, out, err = run_main([
            "write", "scripts/evil.link/pwn.txt", "--content", "x",
            "--project", str(self.project)])
        self.assertEqual(code, mod.EXIT_USAGE)
        self.assertFalse((outside_dir / "pwn.txt").exists())

        code, out, err = run_main(["list", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertNotIn("evil.link", out)
        self.assertNotIn("secret.txt", out)

        # 清理联接/链接本身，避免 tearDown 在 Windows 上处理重解析点失败。
        if mod.is_link_like(link):
            try:
                link.unlink()
            except OSError:
                os.rmdir(link)


class TestJsonValidation(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.project = self.tmp / "project"
        make_project(self.project)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_invalid_storyboard_rejected(self):
        target = self.project / "storyboards" / "1.storyboard"
        original = target.read_bytes()
        code, out, err = run_main([
            "write", "storyboards/1.storyboard", "--content", "{not json",
            "--project", str(self.project)])
        self.assertEqual(code, mod.EXIT_USAGE)
        self.assertIn("JSON", err)
        self.assertEqual(target.read_bytes(), original)

    def test_valid_storyboard_write_success(self):
        valid = json.dumps({"format": "screenplay-storyboard", "version": 1,
                            "id": "sb2", "shots": []}, ensure_ascii=False)
        code, out, err = run_main([
            "write", "storyboards/2.storyboard", "--content", valid,
            "--project", str(self.project)])
        self.assertEqual(code, 0, err)

    def test_invalid_json_rejected_on_replace(self):
        target = self.project / "storyboards" / "1.storyboard"
        original = target.read_bytes()
        code, out, err = run_main([
            "replace", "storyboards/1.storyboard", "--old", "sb1",
            "--new", "sb\", broken", "--project", str(self.project)])
        self.assertEqual(code, mod.EXIT_USAGE)
        self.assertEqual(target.read_bytes(), original)

    def test_screenplay_plain_text_allowed(self):
        # .screenplay 为本应用纯文本文稿，不做 JSON 校验
        code, out, err = run_main([
            "write", "scripts/plain.screenplay", "--content", "%screenplay 1\n不是 JSON",
            "--project", str(self.project)])
        self.assertEqual(code, 0, err)


class TestZipPackage(unittest.TestCase):
    """打包产物校验：条目、frontmatter、解压冒烟、可复现性。"""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.project = self.tmp / "project"
        make_project(self.project)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _build_module(self):
        spec = importlib.util.spec_from_file_location("build_zip", BUILD_SCRIPT)
        bm = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(bm)
        return bm

    def test_nested_zip_entries_and_frontmatter(self):
        bm = self._build_module()
        out = self.tmp / "doubao-project-files.zip"
        bm.build(False, out)

        with zipfile.ZipFile(out) as zf:
            names = zf.namelist()
            self.assertEqual(names, [
                "doubao-project-files/SKILL.md",
                "doubao-project-files/scripts/paper_project.py",
                "doubao-project-files/README.md",
            ])
            for banned in ("tests/", "__pycache__", ".DS_Store", ".pyc"):
                self.assertFalse(any(banned in n for n in names), banned)

            skill_md = zf.read("doubao-project-files/SKILL.md").decode("utf-8")

        self.assertTrue(skill_md.startswith("---"))
        head = skill_md.split("---", 2)[1]
        name_m = re.search(r"^name:\s*(\S+)", head, re.M)
        desc_m = re.search(r"^description:\s*(.+)$", head, re.M)
        self.assertIsNotNone(name_m)
        self.assertIsNotNone(desc_m)
        name = name_m.group(1)
        desc = desc_m.group(1)
        self.assertEqual(name, "doubao-project-files")
        self.assertRegex(name, r"^[a-z0-9]+(-[a-z0-9]+)*$")
        self.assertTrue(1 <= len(desc) <= 1024)

    def test_flat_zip_entries(self):
        bm = self._build_module()
        out = self.tmp / "flat.zip"
        bm.build(True, out)
        with zipfile.ZipFile(out) as zf:
            self.assertEqual(zf.namelist(), [
                "SKILL.md",
                "scripts/paper_project.py",
                "README.md",
            ])

    def test_reproducible_build(self):
        bm = self._build_module()
        a, b = self.tmp / "a.zip", self.tmp / "b.zip"
        bm.build(False, a)
        bm.build(False, b)
        self.assertEqual(a.read_bytes(), b.read_bytes())

    def test_extracted_script_smoke(self):
        bm = self._build_module()
        out = self.tmp / "pkg.zip"
        bm.build(False, out)
        extract = self.tmp / "extract"
        with zipfile.ZipFile(out) as zf:
            zf.extractall(extract)
        script = extract / "doubao-project-files" / "scripts" / "paper_project.py"
        self.assertTrue(script.is_file())

        # 用解压出的脚本跑 info 与 replace 冒烟
        code, out_s, err = run_main([
            "info", "--project", str(self.project)])
        self.assertEqual(code, 0, err)
        self.assertIn("测试项目", out_s)

        proc = subprocess.run(
            [sys.executable, str(script), "replace", "scripts/1.screenplay",
             "--old", "欢迎光临。", "--new", "冒烟替换。",
             "--project", str(self.project)],
            capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("冒烟替换。",
                      (self.project / "scripts" / "1.screenplay").read_text(encoding="utf-8"))

    def test_zip_size_reasonable(self):
        bm = self._build_module()
        out = self.tmp / "pkg.zip"
        bm.build(False, out)
        self.assertLess(out.stat().st_size, 1 * 1024 * 1024)


if __name__ == "__main__":
    unittest.main()

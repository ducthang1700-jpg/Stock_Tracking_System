"""Chạy toàn bộ kiểm thử song song:  python tests/run_all.py   (cần Python, pytest; có Node thì chạy thêm phần giao diện)."""
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def jobs():
    for f in sorted((ROOT / "tests").glob("test_*.py")):
        script = "sys.exit(" in f.read_text(encoding="utf-8")      # vài file cũ là script tự in PASS/FAIL
        yield f.name, [sys.executable, str(f)] if script else [sys.executable, "-m", "pytest", "-q", str(f)]
    node = shutil.which("node")
    for f in sorted((ROOT / "tests" / "js").glob("test_*.js")) if node else []:
        yield f.name, [node, str(f), "web/index.html"]
    if not node:
        print("Không có Node.js: bỏ qua kiểm thử giao diện (tests/js).")


def run(job):
    name, cmd = job
    p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=600)
    return name, p.returncode, (p.stdout + p.stderr)[-1500:]


if __name__ == "__main__":
    with ThreadPoolExecutor(4) as ex:
        res = list(ex.map(run, list(jobs())))
    for name, code, out in res:
        print(("OK    " if code == 0 else "LỖI   ") + name + ("" if code == 0 else "\n" + out))
    bad = sum(1 for r in res if r[1])
    print(f"{len(res) - bad}/{len(res)} file đạt")
    sys.exit(1 if bad else 0)

"""Kiểm tra app CHỈ dùng dữ liệu thị trường:  python tests/test_readonly.py"""
import ast
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from backend.readonly import ALLOWED_REST, ALLOWED_WS, read_only_rest, read_only_ws  # noqa: E402

ok = []


def check(name, cond, extra=""):
    ok.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra else ""))


# 1) mã nguồn không chứa định danh/đường dẫn giao dịch
BAD = re.compile(r"(place|cancel|modify|amend|submit|create|send)_?orders?\b|\borders?\b|trading_?token|\botp\b|"
                 r"/accounts?\b|/orders?\b|deposit|withdraw|transfer|\bbuying_?power\b|\bportfolio\b|\bloan\b|\bmargin\b", re.I)
hits = []
for f in [*ROOT.glob("backend/**/*.py"), *ROOT.glob("tools/*.py")]:
    tree = ast.parse(f.read_text(encoding="utf-8"))
    doc_ids = set()
    for n in ast.walk(tree):                      # bỏ qua docstring (mô tả bằng lời)
        if isinstance(n, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and n.body and \
                isinstance(n.body[0], ast.Expr) and isinstance(getattr(n.body[0], "value", None), ast.Constant):
            doc_ids.add(id(n.body[0].value))
    for n in ast.walk(tree):
        txt = None
        if isinstance(n, ast.Name):
            txt = n.id
        elif isinstance(n, ast.Attribute):
            txt = n.attr
        elif isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in doc_ids:
            txt = n.value
        elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
            txt = n.name
        if txt and BAD.search(txt) and f.name != "readonly.py":
            hits.append(f"{f.name}:{getattr(n, 'lineno', '?')}:{txt[:40]}")
check("mã nguồn không có định danh/đường dẫn giao dịch", not hits, "; ".join(hits[:5]))

# 2) các hàm SDK mà app gọi nằm trong danh sách cho phép
used = set()
for f in ("backend/app.py", "backend/insight.py", "backend/feeds/history.py"):
    for n in ast.walk(ast.parse((ROOT / f).read_text(encoding="utf-8"))):
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute):
            v = n.func.value
            if (isinstance(v, ast.Name) and v.id in ("c", "client")) or (isinstance(v, ast.Attribute) and v.attr == "client"):
                used.add(n.func.attr)
used -= {"hint"}   # phương thức của lớp Creds, không phải SDK
check("hàm SDK được gọi ⊂ danh sách cho phép", used <= (ALLOWED_REST | ALLOWED_WS), str(sorted(used - (ALLOWED_REST | ALLOWED_WS))))

# 3) lớp bọc thực sự chặn
class Fake:
    def get_ohlc(self, *a): return "ok"
    def place_order(self, *a): return "DANGER"
    def _request(self, *a): return "DANGER"
    def get_orders(self): return "DANGER"
    def subscribe_trades(self, *a): return "ok"
    def create_order(self): return "DANGER"

r, w = read_only_rest(Fake()), read_only_ws(Fake())
check("REST: get_ohlc được phép", r.get_ohlc() == "ok")
for nm in ("place_order", "_request", "get_orders", "create_order"):
    try:
        getattr(r, nm)(); check(f"REST chặn {nm}", False)
    except PermissionError:
        check(f"REST chặn {nm}", True)
check("WS: subscribe_trades được phép", w.subscribe_trades() == "ok")
for nm in ("place_order", "create_order", "get_ohlc"):
    try:
        getattr(w, nm)(); check(f"WS chặn {nm}", False)
    except PermissionError:
        check(f"WS chặn {nm}", True)

# 4) .env.example không có trường giao dịch
env = (ROOT / ".env.example").read_text(encoding="utf-8")
check(".env.example không có trading token/OTP", not re.search(r"TRADING|OTP|ACCOUNT", env, re.I))
print(f"{sum(ok)}/{len(ok)} PASS")
sys.exit(0 if all(ok) else 1)

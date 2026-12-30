"""Kiểm thử mô hình giá (Fibonacci / Wyckoff). Chạy: python tests/test_patterns.py"""
import json, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from backend.analysis import patterns
from backend.feeds import history

res = []
def check(n, c, e=""):
    res.append(bool(c)); print(("PASS " if c else "FAIL ") + n + (f" [{e}]" if e else ""))

def mk(c, vol=None):
    c = np.asarray(c, float)
    return pd.DataFrame({"date": pd.bdate_range(end="2026-11-06", periods=len(c)), "open": c, "high": c * 1.01,
                         "low": c * .99, "close": c, "volume": vol if vol is not None else np.full(len(c), 1e6)})

rng = np.random.default_rng(1)
up = mk(np.r_[np.linspace(100, 60, 250), 60 + np.sin(np.linspace(0, 12, 250)) * 4 + rng.normal(0, .5, 250), np.linspace(62, 85, 200)])
r = patterns.analyze(up)
check("sóng tăng đang chạy: Fibonacci hướng lên, giá ở đỉnh", r["fib"]["ok"] and r["fib"]["direction"] == "up" and r["fib"]["depth"] < 0.1, str(r["fib"].get("depth")))
check("xu hướng tăng rõ = markup", r["wyckoff"]["phase"] == "markup")
lv = {x["r"]: x["price"] for x in r["fib"]["levels"]}
a, b = r["fib"]["from"]["price"], r["fib"]["to"]["price"]
check("mức 61.8% đúng công thức", abs(lv[0.618] - (b - 0.618 * (b - a))) < 1e-6)
check("mức mở rộng 1.618 nằm trên đỉnh", r["fib"]["ext"][1]["price"] > b)
rg = patterns.analyze(mk(np.r_[np.linspace(100, 60, 200), 60 + np.sin(np.linspace(0, 8, 150)) * 3]))
check("đi ngang sau giảm = tích luỹ", rg["wyckoff"]["phase"] == "accumulation" and rg["wyckoff"]["range"]["support"] < rg["wyckoff"]["range"]["resistance"], rg["wyckoff"]["phase"])
c3 = np.r_[np.linspace(100, 60, 200), 60 + np.sin(np.linspace(0, 9, 120)) * 3, [55, 56.5, 59, 60.5]]
d3 = mk(c3); d3.loc[d3.index[-4], "low"] = 54
ev = [e["type"] for e in patterns.analyze(d3)["wyckoff"]["events"]]
check("nhận ra spring", "spring" in ev, str(ev))
check("kết quả JSON hoá được", bool(json.dumps(patterns.analyze(history.demo_history("AAA", 50.0, 800)))))
check("ít dữ liệu không lỗi", patterns.analyze(mk(np.linspace(10, 12, 30)))["ok"] is False)
check("luôn ghi độ tin cậy thấp", rg["wyckoff"]["confidence"] == "thấp")
print(f"{sum(res)}/{len(res)} PASS"); sys.exit(0 if all(res) else 1)

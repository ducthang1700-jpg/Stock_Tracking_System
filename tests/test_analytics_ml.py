"""Kiểm thử không cần mạng/key:  python tests/test_analytics_ml.py   (mất ~1 phút)"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np
import pandas as pd

from backend.analysis import analytics as A
from backend.feeds import history as H
from backend.learning import ml
from backend.feeds import market as M
from backend.analysis import strategy as S

ok = []


def check(name, cond, extra=""):
    ok.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra else ""))


def mk(close, seed=0):
    n = len(close)
    rng = np.random.default_rng(seed)
    o = np.r_[close[0], close[:-1]]
    h = np.maximum(o, close) * (1 + abs(rng.normal(0, .003, n)))
    l = np.minimum(o, close) * (1 - abs(rng.normal(0, .003, n)))
    return pd.DataFrame({"date": pd.bdate_range(end="2026-11-06", periods=n), "open": o, "high": h, "low": l,
                         "close": close, "volume": np.exp(rng.normal(12, .3, n))})


# RSI Wilder: dữ liệu mẫu của StockCharts
c = pd.Series([44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931,
               46.0328, 45.6140, 46.2820, 46.2820, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439])
check("RSI khớp StockCharts", A.rsi(c, 14).dropna().round(2).tolist() == [70.53, 66.32, 66.55, 69.41, 66.36, 57.97])

# parser
check("parse dạng cột t/o/h/l/c/v", len(H.parse_ohlc({"t": [1700000000, 1700086400], "o": [1, 2], "h": [2, 3], "l": [1, 1], "c": [2, 2], "v": [1, 2]})) == 2)
check("parse dạng danh sách dict", len(H.parse_ohlc({"data": [{"time": "2024-01-02T00:00:00+07:00", "open": 1, "high": 2, "low": 1, "close": 2, "volume": 5}]})) == 1)
try:
    H.parse_ohlc({"t": [], "c": []})
    check("phản hồi rỗng báo lỗi", False)
except H.HistoryError:
    check("phản hồi rỗng báo lỗi", True)

# scale guard
d = H.demo_history("VNM", 70000)
check("scale guard ×1000", "quy đổi" in (A.reconcile_scale(d.assign(close=d.close / 1000), 70000)[1] or ""))

# không nhìn trước: cắt dữ liệu không đổi đặc trưng quá khứ
rng = np.random.default_rng(1)
d = mk(50000 * np.exp(np.cumsum(rng.normal(0, .015, 600))))
X1, _ = ml.build_dataset(d)
X2, _ = ml.build_dataset(d.iloc[:450].reset_index(drop=True))
check("đặc trưng không nhìn trước", np.nanmax(np.abs(X1.iloc[:450].to_numpy() - X2.to_numpy())) == 0)

# bước ngẫu nhiên: cổng lợi thế phải (gần như) luôn đóng
fp = 0
for s in range(8):
    rng = np.random.default_rng(100 + s)
    fp += ml.evaluate(mk(50000 * np.exp(np.cumsum(rng.normal(0, .015, 800))), s))["edge"]
check("bước ngẫu nhiên: không có 'lợi thế' giả", fp == 0, f"{fp}/8")

# cấu trúc mạnh (động lượng AR(1) φ=0.7): phải phát hiện được ở đa số trường hợp
det = 0
for s in range(4):
    rng = np.random.default_rng(900 + s)
    e = rng.normal(0, .012, 900)
    r = np.zeros(900)
    for i in range(1, 900):
        r[i] = .7 * r[i - 1] + e[i]
    det += ml.evaluate(mk(50000 * np.exp(np.cumsum(r)), s))["edge"]
check("cấu trúc mạnh: phát hiện ≥ 2/4", det >= 2, f"{det}/4")
check("blend: ML chỉ góp khi đạt cổng", ml.blend(10, {"ok": True, "edge": False, "mlScore": 80})["score"] == 10
      and ml.blend(10, {"ok": True, "edge": True, "mlScore": 80})["score"] == 31.0)
# strategy: chuỗi điểm khớp score_symbol, backtest không cho kết luận "tốt" giả trên bước ngẫu nhiên, kế hoạch hợp lệ
dd = H.demo_history("VNM", 70000, n=700)
ser = S.tech_score_series(dd)
check("điểm chuỗi khớp score_symbol", all(abs(A.score_symbol(dd.iloc[:k + 1].reset_index(drop=True), None)["score"] - ser.iloc[k]) <= 0.11 for k in (300, 450, 699)))
good = 0
for s_ in range(10):
    rng = np.random.default_rng(50 + s_)
    good += S.backtest(mk(50000 * np.exp(np.cumsum(rng.normal(0, .015, 900))), s_)).get("verdictLevel") == "good"
check("backtest: bước ngẫu nhiên không bị kết luận 'có lợi thế'", good == 0, f"{good}/10")
pl = S.make_plan(dd)
check("kế hoạch: cắt lỗ < vào < mục tiêu < mục tiêu 2; hòa vốn > vào", pl["ok"] and pl["stop"] < pl["entry"] < pl["target1"] < pl["target2"] and pl["breakEvenPrice"] > pl["entry"])
# VN-Index: căn ngày, không nhìn trước, sức mạnh tương đối, backtest tách thị trường
rng = np.random.default_rng(5)
n = 900
fac = rng.normal(0.0003, .010, n)
idx = mk(1250 * np.exp(np.cumsum(fac)), 2)
stk = mk(40000 * np.exp(np.cumsum(1.2 * fac + rng.normal(0, .008, n) + 0.0006)), 3)    # beta ≈ 1,2 và vượt trội dần
ctx = M.context(stk, idx)
check("context: có trạng thái thị trường + sức mạnh tương đối", ctx and ctx["regime"] and ctx["rs"] and ctx["rs"]["rs60"] is not None)
check("context: beta ước lượng gần 1,2", ctx["rs"].get("beta") is not None and 0.8 < ctx["rs"]["beta"] < 1.6, str(ctx["rs"].get("beta")))
a1 = M.align_features(stk, idx)
a2 = M.align_features(stk.iloc[:600].reset_index(drop=True), idx.iloc[:600].reset_index(drop=True))
check("đặc trưng thị trường không nhìn trước", np.nanmax(np.abs(a1.iloc[:600].to_numpy() - a2.to_numpy())) < 1e-9)
bt = S.backtest(stk, idx=idx)
bm = bt.get("byMarket")
check("backtest tách thị trường: tổng = số lệnh", bm and bm["up"]["n"] + bm["down"]["n"] + bm["unknown"] == bt["trades"], str(bm))
rr = A.score_symbol(stk, None, lambda d: M.context(d, idx))
check("điểm có thành phần market", any(c["key"] == "market" and c["available"] for c in rr["components"]))
base_score = A.score_symbol(stk, None)["score"]
check("không có chỉ số: điểm vẫn tính", base_score is not None)
check("parse CSV Stooq", len(M.parse_stooq_csv("Date,Open,High,Low,Close,Volume\n2026-11-04,1,2,1,2,100\n2026-11-05,2,3,2,3,200\n")) == 2)
try:
    M.parse_stooq_csv("Exceeded the daily hits limit")
    check("Stooq chặn/không phải CSV báo lỗi", False)
except H.HistoryError:
    check("Stooq chặn/không phải CSV báo lỗi", True)
# ML có đặc trưng thị trường chạy được
res = ml.evaluate(stk, idx=idx)
check("ML nhận đặc trưng thị trường", res["ok"] and res["usesMarket"], str(res.get("auc")))
print(f"{sum(ok)}/{len(ok)} PASS")
sys.exit(0 if all(ok) else 1)

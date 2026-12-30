"""Kiểm chứng các cách phát hiện "gom hàng / dòng tiền vào" dựa trên khối lượng, trên lịch sử thật (data/hist/*_1D.csv).

Giống rulebt.py: vào ở giá mở cửa phiên sau, T+2, trừ phí/thuế/trượt giá, chia 70% trong mẫu / 30% ngoài mẫu, chỉ tin ngoài mẫu.
Mỗi quy tắc được so với MỨC NỀN (mua mọi phiên, cùng cách thoát). Một quy tắc chỉ đáng dùng nếu ngoài mẫu tốt hơn mức nền,
đủ số lệnh (n >= MIN_N) và không chỉ nhờ vài mã.
Dùng: python -m tools.accum_bt [--hist data/hist] [--out data/accum_bt.json]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

from tools import rulebt
from tools.rulebt import load_hist, simulate, summarize, MIN_N, OOS_FRAC

GAP = 5   # cùng một mã, hai tín hiệu cách nhau tối thiểu GAP phiên


def features(df: pd.DataFrame, idx: pd.DataFrame | None) -> pd.DataFrame:
    o, h, l, c, v = (df[k].astype(float) for k in ("open", "high", "low", "close", "volume"))
    f = pd.DataFrame({"date": df["date"]})
    tr = pd.concat([h - l, (h - c.shift()).abs(), (l - c.shift()).abs()], axis=1).max(axis=1)
    f["atr"] = tr.rolling(14).mean()
    f["sma20"], f["sma50"], f["sma200"] = c.rolling(20).mean(), c.rolling(50).mean(), c.rolling(200).mean()
    f["vr"] = v / v.rolling(20).mean().shift()                                    # khối lượng so với trung bình 20 phiên trước
    rng = (h - l).replace(0, np.nan)
    clv = ((c - l) - (h - c)) / rng                                                # vị trí đóng cửa trong biên độ, -1..1
    f["clv"] = clv
    f["cmf20"] = (clv * v).rolling(20).sum() / v.rolling(20).sum()                 # Chaikin Money Flow 20 phiên
    up, dn = v.where(c > c.shift(), 0.0), v.where(c < c.shift(), 0.0)
    f["udv10"] = up.rolling(10).sum() / dn.rolling(10).sum().replace(0, np.nan)    # khối lượng ngày tăng / ngày giảm, 10 phiên
    f["hi20"] = h.rolling(20).max().shift()
    f["close"], f["open"] = c, o
    f["val20"] = (v * c * 1000 / 1e9).rolling(20).median()                          # tỷ đồng/phiên (giá nghìn đồng)
    f["up_day"] = (c > o) & (c > c.shift())
    f["mk_ok"] = True
    if idx is not None:
        ic = idx.set_index("date")["close"].astype(float)
        m = (ic > ic.rolling(50).mean()).reindex(df["date"]).ffill()
        f["mk_ok"] = m.fillna(False).to_numpy()
    return f


RULES = {
    "0. Mức nền (mọi phiên)": lambda f: pd.Series(True, index=f.index),
    "1. Dòng tiền vào (CMF20 > 0,10) + trên SMA50": lambda f: (f.cmf20 > 0.10) & (f.close > f.sma50),
    "2. Bùng nổ khối lượng: KL ≥ 1,8x, nến tăng, đóng gần đỉnh, trên SMA20": lambda f: (f.vr >= 1.8) & f.up_day & (f.clv > 0.4) & (f.close > f.sma20),
    "3. Như 2 + xu hướng lớn tăng (SMA50 > SMA200)": lambda f: (f.vr >= 1.8) & f.up_day & (f.clv > 0.4) & (f.close > f.sma20) & (f.sma50 > f.sma200),
    "4. Gom hàng: KL ngày tăng ≥ 1,5x ngày giảm (10 phiên) + CMF > 0,05 + trong 5% đỉnh 20 phiên": lambda f: (f.udv10 >= 1.5) & (f.cmf20 > 0.05) & (f.close >= f.hi20 * 0.95),
    "5. Vượt đỉnh 20 phiên kèm khối lượng ≥ 1,5x": lambda f: (f.close > f.hi20) & (f.vr >= 1.5),
    "6. Gom hàng (4) + thanh khoản ≥ 5 tỷ": lambda f: (f.udv10 >= 1.5) & (f.cmf20 > 0.05) & (f.close >= f.hi20 * 0.95) & (f.val20 >= 5),
    "7. Gom hàng (4) + VN-Index trên SMA50": lambda f: (f.udv10 >= 1.5) & (f.cmf20 > 0.05) & (f.close >= f.hi20 * 0.95) & f.mk_ok.astype(bool),
}
EXITS = {   # (bội số ATR cho cắt lỗ, bội số ATR cho chốt lời hoặc None, số phiên giữ tối đa)
    "cắt lỗ 2 ATR, chốt 4 ATR, giữ ≤ 20": (2.0, 4.0, 20),
    "cắt lỗ 3 ATR, chốt 6 ATR, giữ ≤ 20": (3.0, 6.0, 20),
    "cắt lỗ 3 ATR, không chốt, giữ ≤ 20": (3.0, None, 20),
    "chỉ giữ 10 phiên": (None, None, 10),
}


def run(hist: Path, step: int = 1) -> dict:
    files = sorted(hist.glob("*_1D.csv"))
    idx = load_hist(hist / "IDX_VNINDEX_1D.csv") if (hist / "IDX_VNINDEX_1D.csv").exists() else None
    data = {}
    for p in files:
        sym = p.name[:-7]
        if sym.startswith("IDX_"):
            continue
        df = load_hist(p)
        if df is not None:
            data[sym] = (df, features(df, idx))
    dates = sorted({d for df, _ in data.values() for d in df["date"]})
    split = dates[int(len(dates) * (1 - OOS_FRAC))]
    out = {"split": str(split.date()), "syms": len(data), "rules": {}}
    for rn, rf in RULES.items():
        out["rules"][rn] = {}
        for en, (sm, tm, hold) in EXITS.items():
            trades = []
            for sym, (df, f) in data.items():
                ok = rf(f).fillna(False).to_numpy()
                last = -999
                for t in range(rulebt.WARM, len(df) - hold - 3, step):
                    if not ok[t] or t - last < GAP or not (f.atr.iat[t] > 0):
                        continue
                    px = f.close.iat[t]
                    stop = px - sm * f.atr.iat[t] if sm else None
                    tgt = px + tm * f.atr.iat[t] if tm else None
                    r = simulate(df, t, stop, tgt, hold)
                    if r:
                        r.update(sym=sym, date=df["date"].iat[t]); trades.append(r); last = t
            out["rules"][rn][en] = summarize(trades, split)
    return out


def report(res: dict) -> str:
    L = [f"Kiểm chứng tín hiệu khối lượng trên {res['syms']} mã; ngoài mẫu từ {res['split']}. Số liệu đã trừ phí, thuế, trượt giá."]
    pc = lambda x: "  –  " if x is None else f"{x * 100:+.2f}%"
    for en in EXITS:
        L.append(f"\n== Thoát: {en}")
        base = res["rules"]["0. Mức nền (mọi phiên)"][en].get("oos", {}).get("mean")
        for rn, ex in res["rules"].items():
            o, i = ex[en].get("oos", {}), ex[en].get("is", {})
            if not o.get("n"):
                L.append(f"  {rn[:70]:<70} ngoài mẫu: không có lệnh"); continue
            flag = "" if o["n"] >= MIN_N else " (n nhỏ, không kết luận)"
            L.append(f"  {rn[:70]:<70} trong mẫu n={i.get('n', 0):>5} {pc(i.get('mean'))} | ngoài mẫu n={o['n']:>5} TB {pc(o['mean'])} vs nền {pc(base)} thắng {o['win'] * 100:.0f}% PF {o['pf'] or 0:.2f} dừng lỗ {o['stop'] * 100:.0f}% p10 {pc(o['p10'])}{flag}")
    return "\n".join(L)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--hist", default="data/hist")
    ap.add_argument("--out", default="data/accum_bt.json")
    a = ap.parse_args()
    r = run(Path(a.hist))
    print(report(r))
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(r, ensure_ascii=False, default=str), encoding="utf-8")

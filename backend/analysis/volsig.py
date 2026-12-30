"""Đọc các phiên GIẢM GIÁ kèm khối lượng lớn: gom hàng (giảm nhẹ, có người đỡ) hay wash out (giảm mạnh, bán tháo).

Khối lượng so với trung bình 20 phiên TRƯỚC đó. Chạy `python -m backend.analysis.volsig` để kiểm tra lịch sử xem dấu hiệu có báo trước giá hay không.
"""
from __future__ import annotations

import json
from pathlib import Path

from backend.paths import ROOT

import numpy as np
import pandas as pd

GOM_VR, GOM_MIN = 1.5, -0.03      # gom: giảm dưới 3%, khối lượng từ 1,5 lần
WASH_VR, WASH_RET = 2.0, -0.04    # wash out: giảm từ 4%, khối lượng từ 2 lần
LOOK = 10                         # chỉ nhìn 10 phiên gần nhất


def kinds(close: pd.Series, volume: pd.Series):
    """(nhãn từng phiên: gom | wash | drop | "", % thay đổi, tỷ lệ khối lượng)."""
    c, v = close.astype(float), volume.astype(float)
    r = c / c.shift(1) - 1
    vr = v / v.rolling(20).mean().shift(1).replace(0, np.nan)
    e = 1e-9
    k = np.select([(r <= WASH_RET + e) & (vr >= WASH_VR), (r < -e) & (r > GOM_MIN) & (vr >= GOM_VR), (r <= GOM_MIN) & (vr >= GOM_VR)], ["wash", "gom", "drop"], "")
    return pd.Series(k, index=c.index), r, vr


def bt_load() -> dict | None:
    try:
        return json.loads((ROOT / "data" / "volsig_bt.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def read(df: pd.DataFrame) -> dict | None:
    """Dấu hiệu mới nhất trong LOOK phiên: loại, ngày, mức giảm, khối lượng, đáy phiên đó còn giữ không."""
    if df is None or len(df) < 40:
        return None
    df = df.reset_index(drop=True)
    k, r, vr = kinds(df["close"], df["volume"])
    n, t = len(df), k.tail(LOOK)
    out = {"gom": int((t == "gom").sum()), "wash": int((t == "wash").sum()), "k": None}
    hit = t[t != ""]
    if not len(hit):
        return out
    i = int(hit.index[-1])
    low, px, c0 = float(df["low"].iloc[i]), float(df["close"].iloc[-1]), float(df["close"].iloc[i])
    after = df["low"].astype(float).iloc[i + 1:]
    out.update(k=str(hit.iloc[-1]), d=pd.Timestamp(df["date"].iloc[i]).strftime("%Y-%m-%d"), ago=n - 1 - i, r=round(float(r.iloc[i]) * 100, 2), vr=round(float(vr.iloc[i]), 2),
               low=round(low, 2), since=round((px / c0 - 1) * 100, 2), held=None if not len(after) else bool(after.min() >= low - 1e-9))
    return out


def backtest(hist: dict[str, pd.DataFrame], min_val: float = 5.0) -> dict:
    """Mua ở giá mở cửa phiên sau dấu hiệu, bán ở giá đóng cửa sau 5/10/20 phiên; chưa trừ phí. `ex` = hơn/kém trung bình mọi mã cùng ngày."""
    H = {s: d.assign(date=pd.to_datetime(d["date"])).drop_duplicates("date").set_index("date") for s, d in hist.items()}
    C, O, L, V = (pd.DataFrame({s: d[c].astype(float) for s, d in H.items()}).sort_index() for c in ("close", "open", "low", "volume"))
    K = pd.DataFrame({s: kinds(H[s]["close"], H[s]["volume"])[0] for s in H}).reindex(C.index)
    liq = (C * V / 1e6).rolling(20, min_periods=15).median() >= min_val
    cut, buy = C.index[len(C) // 2], O.shift(-1)
    out = {"from": str(C.index[0].date()), "to": str(C.index[-1].date()), "cut": str(cut.date()), "syms": len(H), "r": {}}
    for h in (5, 10, 20):
        f = (C.shift(-h) / buy - 1).where(liq)
        ex = f.sub(f.mean(axis=1), axis=0)
        dd = L[::-1].rolling(h, min_periods=h).min()[::-1].shift(-1) / buy - 1
        for k in ("gom", "wash", "any"):
            m = liq if k == "any" else (K == k) & liq
            for p, q in (("all", C.index == C.index), ("h1", C.index < cut), ("h2", C.index >= cut)):
                a, b, w = (x[q].where(m[q]).to_numpy().ravel() for x in (f, ex, dd.where(f.notna())))
                a, b, w = a[~np.isnan(a)], b[~np.isnan(b)], w[~np.isnan(w)]
                out["r"][f"{k}_{h}_{p}"] = {"n": int(len(a)), "avg": round(float(a.mean()), 4), "win": round(float((a > 0).mean()), 3), "ex": round(float(b.mean()), 4), "dd5": round(float((w <= -0.05).mean()), 3)} if len(a) else {"n": 0}
    return out


if __name__ == "__main__":
    import sys
    base = ROOT / "data"
    d = Path(sys.argv[1]) if len(sys.argv) > 1 else base / "hist"
    b = backtest({p.name[:-7]: pd.read_csv(p) for p in sorted(d.glob("*_1D.csv")) if not p.name.startswith("IDX_")})
    base.mkdir(exist_ok=True)
    (base / "volsig_bt.json").write_text(json.dumps(b, ensure_ascii=False), encoding="utf-8")
    for k, v in b["r"].items():
        print(k, v)

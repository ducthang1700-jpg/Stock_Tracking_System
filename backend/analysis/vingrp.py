"""Tác động của nhóm Vingroup (VIC, VHM, VRE, VPL) lên VN-Index và chỉ số khi bỏ nhóm này ra.

Cách tính: tỉ trọng mã = giá × số cổ phiếu niêm yết ÷ vốn hóa HOSE; điểm đóng góp = tỉ trọng phiên trước × % thay đổi giá × VN-Index phiên trước.
Vốn hóa HOSE từng phiên suy từ VN-Index và các mốc HOSE công bố (ANCHORS), nên tỉ trọng là ước tính.
KHI MỘT MÃ TĂNG SỐ CỔ PHIẾU (thưởng, phát hành) hoặc có số vốn hóa mới, hãy sửa SHARES / ANCHORS bên dưới.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from backend.analysis import zones

SHARES = {"VIC": 7762.0, "VHM": 8215.0, "VRE": 2272.0, "VPL": 1793.0}      # triệu cổ, theo báo cáo ETF của ACBS 03/12/2026
SHARES_DATE = "12/2026"
ANCHORS = [("2024-12-31", 5.20e6), ("2025-12-31", 8.31e6), ("2026-10-30", 8.42e6), ("2026-11-30", 8.01e6)]   # vốn hóa HOSE, tỷ đồng
OLD_BASE = "2024-12-31"                                                    # trước nhịp tăng mạnh của nhóm Vin


def _s(df, col="close"):
    s = pd.Series(df[col].astype(float).to_numpy(), index=pd.to_datetime(df["date"]).dt.normalize())
    return s[~s.index.duplicated(keep="last")].sort_index()


def compute(idx: pd.DataFrame, hist: dict[str, pd.DataFrame]):
    """(bảng theo phiên: idx, ex_ret; tỉ trọng; điểm đóng góp). Cắt ở phiên cuối mà mọi mã đều có nến."""
    px = {s: _s(hist[s]) for s in SHARES if hist.get(s) is not None and len(hist[s]) >= 20}
    if idx is None or len(idx) < 80 or "VIC" not in px or "VHM" not in px:
        return None
    ix = _s(idx)
    ix = ix[ix.index <= min(p.index[-1] for p in px.values())]
    P = pd.DataFrame(px).reindex(ix.index).ffill()
    a = [(pd.Timestamp(d), c) for d, c in ANCHORS]
    a = [(d, np.log(c / ix.asof(d))) for d, c in a if ix.index[0] <= d <= ix.index[-1]]
    if not a:
        return None
    t = lambda x: pd.DatetimeIndex(x).to_numpy().astype("datetime64[D]").astype(float)      # noqa: E731
    cap = ix * np.exp(np.interp(t(ix.index), t([d for d, _ in a]), [k for _, k in a]))       # tỷ đồng
    W = P.mul(pd.Series({s: SHARES[s] for s in P})).div(cap, axis=0)                         # nghìn đồng × triệu cổ = tỷ đồng
    r, ri, W1 = ix.pct_change(), P.pct_change(fill_method=None), W.shift(1)
    part = (W1 * ri).fillna(0.0)
    w_in = W1.where(ri.notna()).fillna(0.0).sum(axis=1)                                      # ngày mã mới lên sàn chưa có lợi suất
    out = pd.DataFrame({"idx": ix, "ex": (r - part.sum(axis=1)) / (1 - w_in)})
    return out, W, part.mul(ix.shift(1), axis=0), P


def view(idx, hist) -> dict:
    R = compute(idx, hist)
    if R is None:
        return {"ok": False, "msg": "Chưa có đủ lịch sử VN-Index, VIC và VHM để tính. App đang tải nền, thử lại sau ít phút."}
    t, W, C, P = R
    f = lambda x, n=2: None if x is None or not np.isfinite(x) else round(float(x), n)       # noqa: E731
    last = t.index[-1]
    ytd = t.index[t.index.year < last.year]
    bases = {"old": t.index.asof(pd.Timestamp(OLD_BASE)), "ytd": ytd[-1] if len(ytd) else None}
    bases = {k: d for k, d in bases.items() if d is not None and not pd.isna(d)}
    chain = (1 + t["ex"].fillna(0)).cumprod()
    B = {}
    for k, d in bases.items():
        lvl = chain / chain[d] * t["idx"][d]
        con = C[C.index > d].sum()
        zd = zones.detail(pd.DataFrame({"date": lvl.index, "close": lvl.to_numpy()}), look=1250)
        B[k] = {"d": d.strftime("%Y-%m-%d"), "idx0": f(t["idx"][d]), "idxRet": f(t["idx"].iloc[-1] / t["idx"][d] - 1, 4), "ex": f(lvl.iloc[-1]), "exRet": f(lvl.iloc[-1] / t["idx"][d] - 1, 4),
                "sub": f(t["idx"].iloc[-1] - con.sum()), "con": f(con.sum()), "z": zd,
                "chart": [[x.strftime("%Y-%m-%d"), f(i), f(e)] for x, i, e in zip(t.index[t.index >= d], t["idx"][t.index >= d], lvl[t.index >= d])]}
    rows = []
    for s in SHARES:
        if s not in P:
            continue
        rows.append({"s": s, "px": f(P[s].iloc[-1]), "w": f(W[s].iloc[-1], 4), "cap": f(P[s].iloc[-1] * SHARES[s], 0), "c1": f(C[s].iloc[-1]), "c5": f(C[s].tail(5).sum()), "c20": f(C[s].tail(20).sum()),
                     **{"c_" + k: f(C[s][C.index > d].sum()) for k, d in bases.items()}, **{"r_" + k: f(P[s].iloc[-1] / P[s].asof(d) - 1, 4) for k, d in bases.items()},
                     "p1": f(W[s].iloc[-1] * t["idx"].iloc[-1] * 0.01), "z": zones.detail(hist[s])})
    di = t["idx"].diff()
    k20 = t["idx"].iloc[-1] / t["idx"].iloc[-21] - 1
    return {"ok": True, "date": last.strftime("%Y-%m-%d"), "idx": f(t["idx"].iloc[-1]), "w": f(W.iloc[-1].sum(), 4), "d1": f(di.iloc[-1]), "d5": f(di.tail(5).sum()), "d20": f(di.tail(20).sum()),
            "r1": f(t["idx"].pct_change().iloc[-1], 4), "e1": f(t["ex"].iloc[-1], 4), "r20": f(k20, 4), "e20": f((1 + t["ex"].tail(20)).prod() - 1, 4),
            "rows": rows, "miss": [s for s in SHARES if s not in P], "bases": B, "zi": zones.detail(idx[pd.to_datetime(idx["date"]).dt.normalize() <= last], look=1250),
            "sharesDate": SHARES_DATE, "anchor": ANCHORS[-1][0]}

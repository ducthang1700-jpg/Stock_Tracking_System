"""Vùng giá chi tiết: các vùng hỗ trợ / kháng cự gần nhất kèm số lần chạm, lần chạm cuối, tỷ lệ khối lượng đã khớp trong vùng.

Chỉ mô tả lịch sử giá theo quy tắc cố định; một vùng từng giữ được giá không có nghĩa là lần sau sẽ giữ được."""
from __future__ import annotations

import numpy as np
import pandas as pd

K = 5            # đỉnh/đáy: cao/thấp nhất trong 5 phiên trước và 5 phiên sau


def _r(x, n=2):
    return None if x is None or not np.isfinite(x) else round(float(x), n)


def detail(df: pd.DataFrame, look: int = 500, n: int = 3) -> dict | None:
    """df có date, close và nếu có thì high/low/volume (chuỗi chỉ có giá đóng cửa vẫn dùng được)."""
    if df is None or len(df) < 80:
        return None
    df = df.reset_index(drop=True)
    c = df["close"].astype(float).to_numpy()
    h = df["high"].astype(float).to_numpy() if "high" in df else c
    l = df["low"].astype(float).to_numpy() if "low" in df else c
    v = df["volume"].astype(float).fillna(0).to_numpy() if "volume" in df else None
    day = pd.to_datetime(df["date"])
    px, N = float(c[-1]), len(c)
    if not px > 0:
        return None
    pc = np.r_[c[0], c[:-1]]
    atr = float(np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc)))[-14:].mean()) or px * 0.01
    pts = []                                                       # (giá, vị trí)
    for i in range(max(K, N - look), N - K):
        if h[i] == h[i - K:i + K + 1].max():
            pts.append((h[i], i))
        if l[i] == l[i - K:i + K + 1].min():
            pts.append((l[i], i))
    tol, groups = min(max(0.8 * atr, 0.008 * px), 0.02 * px), []
    for p, i in sorted(pts):
        if groups and p - groups[-1][0][0] <= tol:                 # bề rộng một vùng không vượt quá tol
            groups[-1].append((p, i))
        else:
            groups.append([(p, i)])
    w = slice(max(0, N - 250), N)
    vt = float(v[w].sum()) if v is not None else 0.0
    typ = (h + l + c) / 3
    zs = []
    for g in groups:
        ps = [p for p, _ in g]
        lo, hi = min(ps), max(ps)
        pad = max(0, 0.3 * tol - (hi - lo)) / 2                    # vùng chỉ có một điểm chạm vẫn cần bề rộng
        lo, hi = lo - pad, hi + pad
        vs = float(v[w][(typ[w] >= lo - 0.25 * atr) & (typ[w] <= hi + 0.25 * atr)].sum() / vt) if vt > 0 else None
        zs.append({"lo": lo, "hi": hi, "n": len(g), "last": day.iloc[max(i for _, i in g)].strftime("%Y-%m-%d"), "vol": _r(vs, 3)})
    out = lambda z, d: {**z, "lo": _r(z["lo"]), "hi": _r(z["hi"]), "d": _r(d * 100, 1)}   # noqa: E731
    inz = [out(z, 0.0) for z in zs if z["lo"] <= px <= z["hi"]]
    sup = [out(z, z["hi"] / px - 1) for z in reversed(zs) if z["hi"] < px][:n]
    res = [out(z, z["lo"] / px - 1) for z in zs if z["lo"] > px][:n]
    ma = {k: _r(c[-k:].mean()) for k in (20, 50, 200) if N >= k}
    hi1, lo1 = float(h[-250:].max()), float(l[-250:].min())
    below = np.nonzero(c[:-1] < px)[0]                             # phiên gần nhất từng đóng cửa thấp hơn hiện tại
    d = np.diff(c[-15:])
    up, dn = d[d > 0].sum(), -d[d < 0].sum()
    m50, m200 = ma.get(50), ma.get(200)
    trend = "giảm" if m50 and m200 and px < min(m50, m200) else "tăng" if m50 and m200 and px > max(m50, m200) else "đi ngang"
    return {"px": _r(px), "date": day.iloc[-1].strftime("%Y-%m-%d"), "atr": _r(atr / px * 100, 2), "in": inz, "sup": sup, "res": res, "ma": ma,
            "hi1": _r(hi1), "lo1": _r(lo1), "fromHi": _r((px / hi1 - 1) * 100, 1), "fromLo": _r((px / lo1 - 1) * 100, 1), "pos": _r((px - lo1) / (hi1 - lo1) * 100, 0) if hi1 > lo1 else None,
            "rsi": _r(100 * up / (up + dn), 0) if up + dn > 0 else None, "trend": trend, "lowSince": day.iloc[below[-1]].strftime("%Y-%m-%d") if len(below) else None,
            "from": day.iloc[max(0, N - look)].strftime("%Y-%m-%d")}

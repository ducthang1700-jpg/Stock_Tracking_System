"""Dòng tiền toàn thị trường, tính từ nến ngày của các mã app đang có và khối lượng VN-Index.

Đây là ƯỚC LƯỢNG từ giá và khối lượng (mỗi giao dịch luôn có một người mua và một người bán), không phải số tiền nạp vào thị trường.
Chạy `python -m backend.analysis.flowmkt` để kiểm tra lịch sử: điểm dòng tiền có báo trước được VN-Index hay không.
"""
from __future__ import annotations

import json
from pathlib import Path

from backend.paths import ROOT

import numpy as np
import pandas as pd

MIN_SYMS = 8          # ít mã hơn thì không kết luận
MIN_COVER = 0.6       # một phiên phải có ít nhất 60% số mã đã có nến
HI, LO = 25, -25      # ngưỡng kết luận tiền vào / tiền ra
BT_FILE = ROOT / "data" / "flowmkt_bt.json"


def _panel(hist: dict[str, pd.DataFrame], bars: int | None):
    cols = {k: {} for k in ("high", "low", "close", "volume")}
    for s, df in hist.items():
        if df is None or len(df) < 60:
            continue
        d = df.tail(bars) if bars else df
        i = pd.to_datetime(d["date"]).dt.normalize()
        for k in cols:
            x = pd.Series(d[k].astype(float).to_numpy(), index=i)
            cols[k][s] = x[~x.index.duplicated(keep="last")]
    return {k: pd.DataFrame(v).sort_index() for k, v in cols.items()}


def series(hist: dict[str, pd.DataFrame], idx: pd.DataFrame | None, bars: int | None = None):
    """Trả về (bảng theo phiên, giá trị giao dịch từng mã, dòng tiền từng mã, giá đóng cửa); None nếu quá ít mã."""
    P = _panel(hist, bars)
    c = P["close"]
    if c.shape[1] < MIN_SYMS:
        return None
    ok = c.notna().sum(axis=1) >= np.maximum(MIN_SYMS, MIN_COVER * c.notna().rolling(20, min_periods=1).max().sum(axis=1))
    P = {k: v[ok] for k, v in P.items()}
    h, l, c, v = P["high"], P["low"], P["close"], P["volume"]
    val = c * v / 1e6                                     # tỷ đồng (giá nghìn đồng × cổ phiếu)
    rng = (h - l).where(h > l)
    mf = (((c - l) - (h - c)) / rng).fillna(0.0).where(c.notna()) * val
    ret = c.pct_change(fill_method=None)
    out = pd.DataFrame(index=c.index)
    out["val"], out["mf"] = val.sum(axis=1), mf.sum(axis=1)
    out["n"] = c.notna().sum(axis=1)
    out["cmf20"] = out["mf"].rolling(20).sum() / out["val"].rolling(20).sum()
    out["cmf5"] = out["mf"].rolling(5).sum() / out["val"].rolling(5).sum()
    up, dn = val.where(ret > 0).sum(axis=1), val.where(ret < 0).sum(axis=1)
    out["upsh1"] = up / (up + dn)
    out["upsh5"] = up.rolling(5).sum() / (up + dn).rolling(5).sum()
    for k in (20, 50):
        m = c.rolling(k, min_periods=k).mean()
        out[f"br{k}"] = (c > m).where(m.notna() & c.notna()).astype(float).mean(axis=1)
    out["adv"], out["dec"] = (ret > 0).sum(axis=1), (ret < 0).sum(axis=1)
    if idx is not None and len(idx):
        x = idx.assign(date=pd.to_datetime(idx["date"]).dt.normalize()).drop_duplicates("date", keep="last").set_index("date")
        ic, iv = x["close"].astype(float), x["volume"].astype(float)
        ir = ic.pct_change()
        out["idx"], out["iret"] = ic.reindex(out.index), ir.reindex(out.index)
        out["vr"] = (iv / iv.rolling(20).mean().shift(1)).reindex(out.index)                       # so với 20 phiên TRƯỚC đó
        out["vr5"] = (iv.rolling(5).mean() / iv.rolling(20).mean().shift(5)).reindex(out.index)
        out["dist"] = ((ir <= -0.002) & (iv > iv.shift(1))).astype(float).rolling(25).sum().reindex(out.index)
    s = lambda a, mid, w: ((a - mid) / w).clip(-1, 1)
    parts = pd.DataFrame({"cmf": s(out["cmf20"], 0, 0.15), "cmf5": s(out["cmf5"], 0, 0.25), "up": s(out["upsh5"], 0.5, 0.2), "br": s(out["br20"], 0.5, 0.35)})
    out["score"] = (parts.mean(axis=1, skipna=False) * 100).round(1)
    return out, val, mf, c


def verdict(score: float) -> str:
    return "in" if score >= HI else "out" if score <= LO else "mid"


def view(hist, idx, sector_of, fhist: dict | None = None) -> dict:
    r = series(hist, idx, 160)
    if r is None:
        return {"ok": False, "msg": f"Mới có {sum(1 for d in hist.values() if d is not None and len(d) >= 60)} mã đủ lịch sử, cần ít nhất {MIN_SYMS} mã để đánh giá."}
    t, val, mf, c = r
    t = t[t["score"].notna()]
    if not len(t):
        return {"ok": False, "msg": "Chưa đủ nến ngày để đánh giá dòng tiền."}
    f = lambda x, n=4: None if x is None or not np.isfinite(x) else round(float(x), n)
    z, day = t.iloc[-1], t.index[-1]
    secs = {}
    for s in val.columns:
        secs.setdefault(sector_of(s) or "Khác", []).append(s)
    V, M = val.loc[:day], mf.loc[:day]
    tot5, tot20 = V.tail(5).sum().sum(), V.tail(25).head(20).sum().sum()
    rows = []
    for k, ss in secs.items():
        v5, v20 = V[ss].tail(5).sum().sum(), V[ss].tail(25).head(20).sum().sum()
        px = c[ss].loc[:day].ffill()
        rows.append({"sector": k, "n": len(ss), "net5": f(M[ss].tail(5).sum().sum(), 1), "cmf20": f(M[ss].tail(20).sum().sum() / max(V[ss].tail(20).sum().sum(), 1e-9)),
                     "sh5": f(v5 / tot5 if tot5 else np.nan), "sh20": f(v20 / tot20 if tot20 else np.nan), "ret5": f((px.iloc[-1] / px.iloc[-6] - 1).mean())})
    rows.sort(key=lambda x: -(x["net5"] or 0))
    n5 = M.tail(5).sum().sort_values(ascending=False)
    names = lambda s: [{"s": k, "net5": round(float(x), 1), "ret5": f(c[k].loc[:day].ffill().pipe(lambda q: q.iloc[-1] / q.iloc[-6] - 1))} for k, x in s.items()]
    fr = {}
    for s, d in (fhist or {}).items():
        for dd, x in d.items():
            a = fr.setdefault(dd, [0.0, 0])
            a[0] += (float(x[2]) - float(x[3])) / 1e9
            a[1] += 1
    keep = ["cmf20", "cmf5", "upsh1", "upsh5", "br20", "br50", "vr", "vr5", "dist", "iret", "score", "val", "mf"]
    try:
        bt = json.loads(BT_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        bt = None
    return {"ok": True, "date": day.strftime("%Y-%m-%d"), "n": int(z["n"]), "of": int(val.shape[1]), "verdict": verdict(z["score"]),
            "now": {k: f(z.get(k, np.nan)) for k in keep} | {"adv": int(z["adv"]), "dec": int(z["dec"])},
            "hist": [{"d": d.strftime("%Y-%m-%d"), "mf": f(x["mf"], 1), "score": f(x["score"], 1), "idx": f(x.get("idx", np.nan), 2)} for d, x in t.tail(60).iterrows()],
            "sectors": rows, "top": names(n5[n5 > 0].head(8)), "bot": names(n5[n5 < 0].tail(8).iloc[::-1]),
            "foreign": [{"d": d, "net": round(a[0], 1), "n": a[1]} for d, a in sorted(fr.items())[-10:]], "bt": bt}


def backtest(hist, idx, horizons=(5, 10, 20)) -> dict:
    """Lợi suất VN-Index SAU ngày có điểm, chia theo kết luận; tách nửa đầu và nửa sau để xem có nhất quán không."""
    t = series(hist, idx)[0]
    t = t[t["score"].notna() & t["idx"].notna()]
    cut = t.index[len(t) // 2]
    out = {"from": str(t.index[0].date()), "to": str(t.index[-1].date()), "cut": str(cut.date()), "syms": len(hist), "days": len(t), "h": {}}
    v = t["score"].map(verdict)
    for k in horizons:
        fw = t["idx"].shift(-k) / t["idx"] - 1
        g = {}
        for nm, per in (("all", t.index == t.index), ("h1", t.index < cut), ("h2", t.index >= cut)):
            for lab in ("in", "mid", "out", "any"):
                x = fw[per & ((v == lab) if lab != "any" else True)].dropna()
                g[f"{nm}_{lab}"] = {"n": int(len(x)), "avg": round(float(x.mean()), 4) if len(x) else None, "win": round(float((x > 0).mean()), 3) if len(x) else None}
        q = pd.concat([t["score"], fw], axis=1).dropna()
        g["corr"] = round(float(q.corr(method="spearman").iloc[0, 1]), 3)
        out["h"][str(k)] = g
    return out


if __name__ == "__main__":
    import sys
    d = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / "hist"
    H = {p.name[:-7]: pd.read_csv(p) for p in sorted(d.glob("*_1D.csv")) if not p.name.startswith("IDX_")}
    b = backtest(H, pd.read_csv(d / "IDX_VNINDEX_1D.csv"))
    BT_FILE.parent.mkdir(exist_ok=True)
    BT_FILE.write_text(json.dumps(b, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(b, ensure_ascii=False, indent=1))

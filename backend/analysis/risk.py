"""Hồ sơ rủi ro của một mã từ lịch sử nến ngày (mọi số đều là thống kê QUÁ KHỨ, không phải giới hạn tương lai)."""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from backend.analysis import analytics as A


def _lin(x: float, lo: float, hi: float) -> float:
    """Ánh xạ tuyến tính x từ [lo, hi] sang rủi ro 0..100."""
    if x != x:
        return float("nan")
    return float(np.clip((x - lo) / (hi - lo), 0.0, 1.0) * 100.0)


def beta_corr(df: pd.DataFrame, idx: pd.DataFrame | None, n: int = 250):
    if idx is None or len(idx) < 100:
        return None, None
    a = pd.Series(df["close"].to_numpy(float), index=pd.to_datetime(df["date"]).to_numpy()).pct_change()
    b = pd.Series(idx["close"].to_numpy(float), index=pd.to_datetime(idx["date"]).to_numpy()).pct_change()
    j = pd.concat([a, b], axis=1, join="inner").dropna().tail(n)
    if len(j) < 60:
        return None, None
    va = float(j.iloc[:, 1].var())
    if va <= 0:
        return None, None
    return float(j.iloc[:, 0].cov(j.iloc[:, 1]) / va), float(j.iloc[:, 0].corr(j.iloc[:, 1]))


def profile(df: pd.DataFrame, idx: pd.DataFrame | None = None) -> dict:
    out: dict = {"ok": False}
    if df is None or len(df) < 80:
        out["message"] = "Cần ít nhất 80 phiên lịch sử để tính rủi ro."
        return out
    df = df.reset_index(drop=True)
    c = df["close"].astype(float)
    r = c.pct_change().dropna().tail(250)
    vol = float(r.std(ddof=1) * math.sqrt(252))
    down = float(math.sqrt(float((np.minimum(r, 0) ** 2).mean())) * math.sqrt(252))
    q5 = float(np.percentile(r, 5))
    var95 = -q5
    tail = r[r <= q5]
    cvar95 = -float(tail.mean()) if len(tail) else var95

    def mdd(x: pd.Series) -> float:
        peak = x.cummax()
        return float(-(x / peak - 1).min())

    c250 = c.tail(251)
    dd1 = mdd(c250)
    dd3 = mdd(c.tail(751)) if len(c) > 300 else None
    cur_dd = float(1 - c.iloc[-1] / c250.max())
    gaps = (df["open"].astype(float) / c.shift(1) - 1).tail(250).dropna()
    mu = float(r.mean() * 252)
    sharpe = mu / vol if vol > 0 else float("nan")
    sortino = mu / down if down > 0 else float("nan")
    f = A.features(df)
    atr_pct = float(f["atr_pct"].iloc[-1])
    beta, corr = beta_corr(df, idx)
    vol20 = float(df["volume"].astype(float).tail(20).mean())
    unit = 1000.0 if c.iloc[-1] < 1000 else 1.0
    value = vol20 * float(c.iloc[-1]) * unit          # giá trị giao dịch bình quân/phiên, đồng
    liq_b = value / 1e9
    comps = [
        ("Biến động năm (độ lệch chuẩn)", vol, _lin(vol, 0.20, 0.60), 0.30, f"{vol * 100:.0f}%/năm"),
        ("Sụt giảm tối đa 1 năm", dd1, _lin(dd1, 0.10, 0.50), 0.25, f"-{dd1 * 100:.0f}%"),
        ("Tổn thất đuôi CVaR95 (1 phiên)", cvar95, _lin(cvar95, 0.02, 0.06), 0.20, f"-{cvar95 * 100:.1f}%"),
        ("Beta so với VN-Index", beta if beta is not None else float("nan"), _lin(beta, 0.6, 1.6) if beta is not None else float("nan"), 0.10,
         "–" if beta is None else f"{beta:.2f}"),
        ("Thanh khoản (giá trị GD/phiên)", liq_b, (100.0 * (1 - float(np.clip(math.log10(max(liq_b, 0.01)) / math.log10(50.0), 0, 1)))), 0.15,
         f"{liq_b:,.1f} tỷ đồng"),
    ]
    num = sum(w * pts for _, _, pts, w, _ in comps if pts == pts)
    den = sum(w for _, _, pts, w, _ in comps if pts == pts)
    score = num / den if den else float("nan")
    level = "Thấp" if score < 35 else "Trung bình" if score < 60 else "Cao"
    out.update({
        "ok": True, "score": round(score, 1), "level": level,
        "volAnn": vol, "downDev": down, "var95": var95, "cvar95": cvar95, "maxDD1y": dd1, "maxDD3y": dd3,
        "curDD": cur_dd, "worst1d": float(r.min()), "best1d": float(r.max()),
        "gapMax": float(gaps.abs().max()) if len(gaps) else None, "gaps3": int((gaps.abs() > 0.03).sum()),
        "sharpe": None if sharpe != sharpe else sharpe, "sortino": None if sortino != sortino else sortino,
        "atrPct": atr_pct, "beta": beta, "corr": corr, "avgValueB": liq_b, "avgVol20": vol20,
        "ret1y": float(c.iloc[-1] / c.iloc[max(0, len(c) - 251)] - 1),
        "components": [{"name": n, "value": None if v != v else float(v), "risk": None if p != p else round(p, 0), "weight": w, "text": t}
                       for n, v, p, w, t in comps],
        "note": "Thống kê quá khứ 1 năm. Biên độ giá mỗi phiên bị giới hạn (HOSE ±7%, HNX ±10%, UPCoM ±15%) nên cổ phiếu có thể khó bán "
                "ở giá cắt lỗ khi giảm sàn liên tiếp; cổ phiếu mua T chỉ bán được từ T+2.",
    })
    return out

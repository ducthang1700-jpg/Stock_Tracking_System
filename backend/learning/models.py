"""Hội đồng mô hình: nhiều mô hình quy tắc độc lập nhìn cùng một mã từ các góc khác nhau.

Mỗi mô hình cho điểm -100..+100 cho TỪNG phiên (không nhìn trước), nên ta vừa có điểm hiện tại vừa kiểm chứng được
trên chính lịch sử của mã: "những lần mô hình này dương, 10 phiên sau giá thực tế ra sao so với trung bình?".

TRUNG THỰC: các mô hình dùng chung dữ liệu giá nên KHÔNG độc lập thật sự; đồng thuận cao không đồng nghĩa xác suất cao.
Có ~8 mô hình được thử cùng lúc nên một vài mô hình sẽ "có vẻ hiệu quả" chỉ do ngẫu nhiên; ngưỡng bằng chứng vì vậy đặt chặt.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from backend.analysis import analytics as A
from backend.feeds import market as M

FWD = 10                 # kiểm chứng: lợi suất sau 10 phiên
POS_T = 25               # ngưỡng coi là "nghiêng mua"
NEG_T = -25
EVID_STRONG = 2.5        # t hiệu chỉnh chồng lấn
EVID_WEAK = 1.65

GROUPS = {
    "trend": "Xu hướng", "mom12": "Động lượng", "mom_short": "Động lượng", "meanrev": "Đảo chiều",
    "breakout": "Đột phá", "flow": "Dòng tiền", "quality": "Chất lượng xu hướng", "ichimoku": "Ichimoku",
    "rs": "Sức mạnh tương đối",
}
NAMES = {
    "trend": "Xu hướng (SMA20/50/200)", "mom12": "Động lượng trung hạn (12-1 tháng)",
    "mom_short": "Động lượng ngắn hạn (RSI, 20 phiên)", "meanrev": "Đảo chiều về trung bình (ngược xu hướng)",
    "breakout": "Đột phá kênh giá 55 phiên", "flow": "Dòng tiền (CMF, OBV)",
    "quality": "Chất lượng xu hướng (Kaufman ER)", "ichimoku": "Ichimoku (mây, Tenkan/Kijun)",
    "rs": "Sức mạnh tương đối (VN-Index, ngành)",
}


def _t(x: pd.Series, s: float) -> pd.Series:
    return 100.0 * np.tanh(x / s)


def series(df: pd.DataFrame, idx: pd.DataFrame | None = None, sector_ret60: float | None = None) -> dict[str, pd.Series]:
    """Điểm -100..+100 từng phiên cho từng mô hình."""
    df = df.reset_index(drop=True)
    f = A.features(df)
    c, h, l, v = df["close"].astype(float), df["high"].astype(float), df["low"].astype(float), df["volume"].astype(float)
    out: dict[str, pd.Series] = {}

    # 1) xu hướng
    align = (np.sign(c - f["sma50"]) + np.sign(f["sma50"] - f["sma200"]) + np.sign(f["sma50_slope"])) / 3.0
    out["trend"] = (60 * align + 0.4 * _t(c / f["sma20"] - 1, 0.04)).clip(-100, 100)

    # 2) động lượng 12-1 (bỏ 1 tháng gần nhất để tránh nhiễu đảo chiều ngắn hạn); thiếu 252 phiên thì dùng 126
    look = 252 if len(df) >= 260 else 126
    out["mom12"] = _t(c.shift(21) / c.shift(look) - 1, 0.30)

    # 3) động lượng ngắn hạn: ret20 + RSI, phạt vùng quá mua
    rsi = f["rsi14"]
    ms = 0.6 * _t(f["ret20"], 0.08) + 0.4 * ((rsi - 50) / 20 * 100).clip(-100, 100)
    ms = ms - ((rsi - 75).clip(lower=0) * 3).fillna(0) + ((25 - rsi).clip(lower=0) * 0).fillna(0)
    out["mom_short"] = ms.clip(-100, 100)

    # 4) đảo chiều về trung bình (z-score so với SMA20): quá bán => dương, quá mua => âm
    sd20 = c.rolling(20, min_periods=20).std(ddof=0)
    z = ((c - f["sma20"]) / sd20).where(sd20 > 0)
    out["meanrev"] = -_t(z, 2.0)

    # 5) đột phá kênh Donchian 55 phiên (không tính phiên hiện tại)
    hi55 = h.shift(1).rolling(55, min_periods=40).max()
    lo55 = l.shift(1).rolling(55, min_periods=40).min()
    pos = ((c - lo55) / (hi55 - lo55)).where(hi55 > lo55)
    volr = (v / v.rolling(20, min_periods=10).mean()).where(v.rolling(20, min_periods=10).mean() > 0)
    base = ((pos - 0.5) * 2 * 70).clip(-70, 70)
    bonus = np.where(c > hi55, 30 * np.clip(volr.fillna(1) / 1.2, 0.7, 1.3), np.where(c < lo55, -30 * np.clip(volr.fillna(1) / 1.2, 0.7, 1.3), 0.0))
    out["breakout"] = (base + pd.Series(bonus, index=df.index)).clip(-100, 100)

    # 6) dòng tiền: Chaikin Money Flow 20 + độ dốc OBV
    rng = (h - l).where(h > l)
    mfm = (((c - l) - (h - c)) / rng).fillna(0.0)
    vs = v.rolling(20, min_periods=20).sum()
    cmf = (mfm * v).rolling(20, min_periods=20).sum() / vs.where(vs > 0)
    out["flow"] = (0.7 * _t(cmf, 0.15) + 30 * np.sign(f["obv_slope"].fillna(0))).clip(-100, 100)

    # 7) chất lượng xu hướng: hiệu suất Kaufman 40 phiên x chiều hướng
    ch = (c - c.shift(40)).abs()
    path = c.diff().abs().rolling(40, min_periods=40).sum()
    er = (ch / path.where(path > 0)).clip(0, 1)
    out["quality"] = (np.sign(c - c.shift(40)) * _t(er, 0.25) * 1.0).clip(-100, 100)

    # 8) Ichimoku (9/26/52): vị trí so với mây + Tenkan/Kijun
    tenkan = (h.rolling(9, min_periods=9).max() + l.rolling(9, min_periods=9).min()) / 2
    kijun = (h.rolling(26, min_periods=26).max() + l.rolling(26, min_periods=26).min()) / 2
    spa = ((tenkan + kijun) / 2).shift(26)
    spb = ((h.rolling(52, min_periods=52).max() + l.rolling(52, min_periods=52).min()) / 2).shift(26)
    top, bot = np.maximum(spa, spb), np.minimum(spa, spb)
    cloud = np.where(c > top, 50.0, np.where(c < bot, -50.0, 0.0))
    tk = np.where(tenkan > kijun, 30.0, -30.0)
    cb = np.where(spa > spb, 20.0, -20.0)
    ich = pd.Series(cloud + tk + cb, index=df.index).where(spa.notna() & spb.notna() & kijun.notna())
    out["ichimoku"] = ich.clip(-100, 100)

    # 9) sức mạnh tương đối so với VN-Index và so với trung vị ngành (nếu có)
    rs_parts = []
    if idx is not None and len(idx) >= 100:
        ext = M.align_features(df, idx)
        rs_parts.append(_t(ext["rs60"], 0.10))
        rs_parts.append(_t(ext["rs20"], 0.06))
    if rs_parts:
        rs = pd.concat(rs_parts, axis=1).mean(axis=1, skipna=True)
        if sector_ret60 is not None and sector_ret60 == sector_ret60:
            last = _t(c.pct_change(60) - sector_ret60, 0.10)
            rs = rs.copy()
            rs.iloc[-1] = float(np.nanmean([rs.iloc[-1], last.iloc[-1]])) if rs.iloc[-1] == rs.iloc[-1] else float(last.iloc[-1])
        out["rs"] = rs.clip(-100, 100)
    return out


def _stance(s: float) -> str:
    return "Nghiêng mua" if s >= POS_T else "Nghiêng bán" if s <= NEG_T else "Trung lập"


def _detail(key: str, df: pd.DataFrame, f: pd.DataFrame, idx, sector_ret60) -> str:
    c = df["close"].astype(float)
    x = f.iloc[-1]
    try:
        if key == "trend":
            return (f"Giá so với SMA20 {A._pct(x['dist20'])}, SMA50 {A._pct(x['dist50'])}, SMA200 {A._pct(x['dist200'])}; "
                    f"độ dốc SMA50 (20 phiên) {A._pct(x['sma50_slope'])}")
        if key == "mom12":
            look = 252 if len(df) >= 260 else 126
            r = c.iloc[-22] / c.iloc[-1 - look] - 1 if len(c) > look + 1 else float("nan")
            return f"Lợi suất từ {look} phiên trước tới 1 tháng trước: {A._pct(r)} (bỏ 21 phiên gần nhất)"
        if key == "mom_short":
            return f"Lợi suất 20 phiên {A._pct(x['ret20'])}, RSI14 = {x['rsi14']:.0f}" + (" (quá mua, bị trừ điểm)" if x["rsi14"] > 75 else "")
        if key == "meanrev":
            sd = c.iloc[-20:].std(ddof=0)
            z = (c.iloc[-1] - c.iloc[-20:].mean()) / sd if sd > 0 else float("nan")
            return f"Độ lệch so với SMA20 = {z:+.1f} độ lệch chuẩn (ngược xu hướng: quá bán cho điểm dương, quá mua cho điểm âm)"
        if key == "breakout":
            hi55, lo55 = df["high"].iloc[-56:-1].max(), df["low"].iloc[-56:-1].min()
            pos = (c.iloc[-1] - lo55) / (hi55 - lo55) if hi55 > lo55 else float("nan")
            tag = " · ĐỘT PHÁ lên trên kênh" if c.iloc[-1] > hi55 else " · THỦNG xuống dưới kênh" if c.iloc[-1] < lo55 else ""
            return f"Giá nằm ở {pos * 100:.0f}% bề rộng kênh 55 phiên (0% = đáy, 100% = đỉnh){tag}"
        if key == "flow":
            return f"Khối lượng 5/20 phiên = {x['vol_ratio']:.2f}x, độ dốc OBV {'dương' if x['obv_slope'] > 0 else 'âm'}"
        if key == "quality":
            ch = abs(c.iloc[-1] - c.iloc[-41])
            path = c.diff().abs().iloc[-40:].sum()
            er = ch / path if path > 0 else float("nan")
            return f"Hiệu suất xu hướng 40 phiên (ER) = {er:.2f} ({'đi thẳng, ít nhiễu' if er > 0.35 else 'nhiễu, đi ngang'}), chiều {'tăng' if c.iloc[-1] > c.iloc[-41] else 'giảm'}"
        if key == "ichimoku":
            return "Giá so với mây Ichimoku, Tenkan so với Kijun và màu mây"
        if key == "rs":
            parts = []
            if idx is not None and len(idx) >= 100:
                e = M.align_features(df, idx).iloc[-1]
                parts.append(f"so với {M.INDEX_NAME}: 20 phiên {A._pct(e['rs20'])}, 60 phiên {A._pct(e['rs60'])}")
            if sector_ret60 is not None and sector_ret60 == sector_ret60:
                parts.append(f"so với ngành (60 phiên): {A._pct(c.iloc[-1] / c.iloc[-61] - 1 - sector_ret60)}")
            return "; ".join(parts) or "Chưa có dữ liệu so sánh"
    except Exception:  # noqa: BLE001
        pass
    return ""


def _evidence(sc: pd.Series, close: pd.Series) -> dict:
    """Kiểm chứng ngay trên lịch sử mã: khi mô hình nghiêng mua, lợi suất 10 phiên sau so với trung bình."""
    fwd = close.shift(-FWD) / close - 1.0
    ok = sc.notna() & fwd.notna()
    sc, fwd = sc[ok], fwd[ok]
    base = float(fwd.mean()) if len(fwd) else float("nan")
    out = {"n": 0, "meanFwd": None, "baseFwd": None if base != base else round(base, 5), "hit": None, "excess": None,
           "tAdj": None, "level": "none", "nShort": 0, "meanFwdShort": None}
    sel = fwd[sc >= POS_T]
    short = fwd[sc <= NEG_T]
    out["nShort"] = int(len(short))
    if len(short):
        out["meanFwdShort"] = round(float(short.mean()), 5)
    if len(sel) < 15:
        out["n"] = int(len(sel))
        return out
    n_eff = max(2.0, len(sel) / FWD)          # lợi suất 10 phiên chồng lấn: số mẫu độc lập ~ n/10
    sd = float(fwd.std(ddof=1))
    ex = float(sel.mean()) - base
    t_adj = ex / (sd / math.sqrt(n_eff)) if sd > 0 else 0.0
    out.update({"n": int(len(sel)), "meanFwd": round(float(sel.mean()), 5), "hit": round(float((sel > 0).mean()), 4),
                "excess": round(ex, 5), "tAdj": round(t_adj, 2),
                "level": "good" if t_adj >= EVID_STRONG else "weak" if t_adj >= EVID_WEAK else "none"})
    return out


def council(df: pd.DataFrame, idx: pd.DataFrame | None = None, sector_ret60: float | None = None,
            ml_res: dict | None = None) -> dict:
    """Điểm hiện tại + bằng chứng lịch sử cho từng mô hình, và tổng hợp mức đồng thuận."""
    if df is None or len(df) < 120:
        return {"ok": False, "message": "Cần ít nhất 120 phiên lịch sử để chạy bộ mô hình."}
    df = df.reset_index(drop=True)
    ser = series(df, idx, sector_ret60)
    f = A.features(df)
    close = df["close"].astype(float)
    items = []
    for key, s in ser.items():
        last = s.iloc[-1]
        if last != last:
            items.append({"key": key, "name": NAMES[key], "group": GROUPS[key], "score": None, "stance": "Chưa đủ dữ liệu",
                          "detail": "Chưa đủ lịch sử để tính", "evidence": None})
            continue
        items.append({"key": key, "name": NAMES[key], "group": GROUPS[key], "score": round(float(last), 1),
                      "stance": _stance(float(last)), "detail": _detail(key, df, f, idx, sector_ret60),
                      "evidence": _evidence(s, close)})
    have = [i for i in items if i["score"] is not None]
    scores = np.array([i["score"] for i in have], float)
    up = int((scores >= POS_T).sum())
    dn = int((scores <= NEG_T).sum())
    neu = int(len(scores) - up - dn)
    out = {"ok": True, "models": items,
           "mean": None if not len(scores) else round(float(scores.mean()), 1),
           "median": None if not len(scores) else round(float(np.median(scores)), 1),
           "dispersion": None if len(scores) < 2 else round(float(scores.std(ddof=0)), 1),
           "votes": {"up": up, "neutral": neu, "down": dn, "total": int(len(scores))},
           "agreement": None if not len(scores) else round(max(up, dn) / len(scores), 3),
           "evidenced": [i["key"] for i in have if (i["evidence"] or {}).get("level") == "good"],
           "note": "Các mô hình dùng chung dữ liệu giá nên không độc lập; đồng thuận cao không đồng nghĩa xác suất cao. "
                   "Cột 'Bằng chứng' kiểm tra từng mô hình trên chính lịch sử của mã này (10 phiên sau khi nghiêng mua). "
                   "Vì thử nhiều mô hình cùng lúc nên một vài mô hình có thể 'đẹp' chỉ do ngẫu nhiên."}
    if ml_res and ml_res.get("ok") and ml_res.get("probUp") is not None:
        out["ml"] = {"edge": bool(ml_res.get("edge")), "probUp": ml_res["probUp"], "score": ml_res.get("mlScore"),
                     "models": ml_res.get("modelProbs")}
    return out

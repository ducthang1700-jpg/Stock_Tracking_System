"""Chỉ báo kỹ thuật và chấm điểm bằng quy tắc (giải thích được từng thành phần).

Điểm trong khoảng -100..+100 mô tả TRẠNG THÁI KỸ THUẬT hiện tại của mã (xu hướng, động lượng, dòng tiền,
vị trí giá, cung cầu trong phiên). Đây không phải dự đoán giá và không phải khuyến nghị đầu tư.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

# ------------------------------------------------------------------ chỉ báo


def sma(s: pd.Series, n: int) -> pd.Series:
    return s.rolling(n, min_periods=n).mean()


def ema(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(span=n, adjust=False, min_periods=n).mean()


def _wilder_rsi_value(ag: float, al: float) -> float:
    if al == 0:
        return 100.0 if ag > 0 else 50.0
    return 100.0 - 100.0 / (1.0 + ag / al)


def rsi(close: pd.Series, n: int = 14) -> pd.Series:
    """RSI kiểu Wilder (giá trị đầu tiên là trung bình đơn giản của n phiên đầu)."""
    c = close.to_numpy(float)
    out = np.full(len(c), np.nan)
    if len(c) <= n:
        return pd.Series(out, index=close.index)
    d = np.diff(c)
    g, l = np.where(d > 0, d, 0.0), np.where(d < 0, -d, 0.0)
    ag, al = g[:n].mean(), l[:n].mean()
    out[n] = _wilder_rsi_value(ag, al)
    for i in range(n, len(d)):
        ag = (ag * (n - 1) + g[i]) / n
        al = (al * (n - 1) + l[i]) / n
        out[i + 1] = _wilder_rsi_value(ag, al)
    return pd.Series(out, index=close.index)


def atr(high: pd.Series, low: pd.Series, close: pd.Series, n: int = 14) -> pd.Series:
    """ATR kiểu Wilder."""
    h, l, c = high.to_numpy(float), low.to_numpy(float), close.to_numpy(float)
    out = np.full(len(c), np.nan)
    if len(c) <= n:
        return pd.Series(out, index=close.index)
    tr = np.maximum.reduce([h[1:] - l[1:], np.abs(h[1:] - c[:-1]), np.abs(l[1:] - c[:-1])])
    a = tr[:n].mean()
    out[n] = a
    for i in range(n, len(tr)):
        a = (a * (n - 1) + tr[i]) / n
        out[i + 1] = a
    return pd.Series(out, index=close.index)


def features(df: pd.DataFrame) -> pd.DataFrame:
    """Đặc trưng/chỉ báo cho từng phiên. Toàn bộ chỉ dùng dữ liệu đến hết phiên đó (không nhìn trước)."""
    c, h, l, v = df["close"], df["high"], df["low"], df["volume"]
    f = pd.DataFrame(index=df.index)
    f["date"], f["close"] = df["date"], c
    for n in (1, 5, 10, 20):
        f[f"ret{n}"] = c.pct_change(n)
    f["sma20"], f["sma50"], f["sma200"] = sma(c, 20), sma(c, 50), sma(c, 200)
    f["dist20"], f["dist50"], f["dist200"] = c / f["sma20"] - 1, c / f["sma50"] - 1, c / f["sma200"] - 1
    f["sma_cross"] = f["sma20"] / f["sma50"] - 1
    f["sma50_slope"] = f["sma50"] / f["sma50"].shift(20) - 1
    f["rsi14"] = rsi(c, 14)
    macd = ema(c, 12) - ema(c, 26)
    sig = ema(macd, 9)
    f["macd"], f["macd_sig"], f["macd_hist"] = macd, sig, macd - sig
    f["atr14"] = atr(h, l, c, 14)
    f["atr_pct"] = f["atr14"] / c
    f["macd_hist_n"] = f["macd_hist"] / c
    vs5, vs20 = sma(v, 5), sma(v, 20)
    f["vol_ratio"] = (vs5 / vs20).where(vs20 > 0)
    hi60, lo60 = h.rolling(60, min_periods=30).max(), l.rolling(60, min_periods=30).min()
    rng = (hi60 - lo60).where(hi60 > lo60)
    f["range_pos60"] = (c - lo60) / rng
    sd20 = c.rolling(20, min_periods=20).std(ddof=0)
    f["bb_pctb"] = ((c - (f["sma20"] - 2 * sd20)) / (4 * sd20)).where(sd20 > 0, 0.5)
    obv = (np.sign(c.diff()).fillna(0) * v).cumsum()
    f["obv_slope"] = ((obv - obv.shift(10)) / (vs20 * 10)).where(vs20 > 0)
    f["real_vol20"] = f["ret1"].rolling(20, min_periods=20).std()
    return f.replace([np.inf, -np.inf], np.nan)


# ------------------------------------------------------------ chấm điểm quy tắc

WEIGHTS = {"trend": 0.30, "momentum": 0.25, "flow": 0.15, "position": 0.10, "intraday": 0.20, "market": 0.15}
NAMES = {"trend": "Xu hướng", "momentum": "Động lượng", "flow": "Dòng tiền / khối lượng",
         "position": "Vị trí giá", "intraday": "Cung cầu trong phiên",
         "market": "Thị trường chung & sức mạnh tương đối"}


def squash(x: float, scale: float) -> float:
    return float(100.0 * math.tanh(x / scale)) if x == x else float("nan")


def _mean(xs) -> float:
    xs = [x for x in xs if x == x]
    return sum(xs) / len(xs) if xs else float("nan")


def _pct(x: float, d: int = 1) -> str:
    return f"{x * 100:+.{d}f}%"


def label(score: float) -> str:
    if score >= 40:
        return "Tích cực"
    if score >= 15:
        return "Hơi tích cực"
    if score > -15:
        return "Trung tính"
    if score > -40:
        return "Hơi tiêu cực"
    return "Tiêu cực"


def reconcile_scale(df: pd.DataFrame, live_price: float | None):
    """Lịch sử và realtime có thể khác đơn vị (nghìn đồng vs đồng). Tự quy đổi nếu lệch xấp xỉ 1000 lần."""
    if not live_price or df.empty:
        return df, None
    ratio = live_price / float(df["close"].iloc[-1])
    if 0.8 <= ratio <= 1.25:
        return df, None
    for factor in (1000.0, 0.001):
        if 0.8 <= ratio / factor <= 1.25:
            out = df.copy()
            for col in ("open", "high", "low", "close"):
                out[col] = out[col] * factor
            return out, f"Đã quy đổi đơn vị giá lịch sử ×{factor:g} cho khớp giá realtime"
    return df, (f"Giá lịch sử ({df['close'].iloc[-1]:g}) và giá realtime ({live_price:g}) lệch nhau "
                f"{ratio:.2f} lần: điểm có thể sai, hãy kiểm tra đơn vị giá")


def _with_live_bar(df: pd.DataFrame, live: dict | None):
    """Ghép giá realtime thành nến phiên hiện tại (tạm thời) nếu phiên đó chưa có trong lịch sử."""
    if not live or live.get("price") is None:
        return df, False
    price = float(live["price"])
    today = pd.Timestamp.now(tz="Asia/Ho_Chi_Minh").tz_localize(None).normalize()
    if today.weekday() >= 5:
        return df, False
    last = df.iloc[-1]
    same_close = abs(price - float(last["close"])) <= 1e-9 * max(1.0, price)
    vol = live.get("vol")
    same_vol = vol is None or last["volume"] <= 0 or abs(vol - last["volume"]) / last["volume"] < 0.02
    if last["date"] >= today or (same_close and same_vol):
        return df, False
    hi = max(price, live.get("high") or price)
    lo = min(price, live.get("low") or price)
    row = {"date": today, "open": live.get("open") or price, "high": hi, "low": lo, "close": price,
           "volume": float(vol or 0.0)}
    return pd.concat([df, pd.DataFrame([row])], ignore_index=True), True


def score_symbol(hist: pd.DataFrame | None, live: dict | None = None, market_fn=None) -> dict:
    """Chấm điểm một mã. `hist` là nến ngày, `live` là dòng dữ liệu realtime của bảng giá."""
    warnings: list[str] = []
    res: dict = {"score": None, "label": None, "components": [], "risk": None, "bars": 0,
                 "warnings": warnings, "asOf": None, "usedLive": False}
    if hist is None or len(hist) == 0:
        # vẫn có thể chấm phần cung cầu trong phiên nếu có dữ liệu realtime
        warnings.append("Chưa có lịch sử nến ngày: chỉ chấm được phần cung cầu trong phiên.")
        hist = pd.DataFrame(columns=["date", "open", "high", "low", "close", "volume"])
    df = hist.reset_index(drop=True)
    if len(df) and live and live.get("price"):
        df, note = reconcile_scale(df, float(live["price"]))
        if note:
            warnings.append(note)
        df, used = _with_live_bar(df, live)
        res["usedLive"] = used
    n = len(df)
    res["bars"] = n
    if n:
        res["asOf"] = df["date"].iloc[-1].strftime("%Y-%m-%d")

    comps: dict[str, dict] = {}
    if n >= 30:
        f = features(df)
        x = f.iloc[-1]
        # --- xu hướng
        parts, det = [], []
        for nm, col, sc in (("SMA20", "dist20", 3), ("SMA50", "dist50", 6), ("SMA200", "dist200", 12)):
            if x[col] == x[col]:
                parts.append(squash(x[col] * 100, sc))
                det.append(f"{nm} {_pct(x[col])}")
        if x["sma_cross"] == x["sma_cross"]:
            parts.append(squash(x["sma_cross"] * 100, 3))
            det.append(f"SMA20/50 {_pct(x['sma_cross'])}")
        if x["sma50_slope"] == x["sma50_slope"]:
            parts.append(squash(x["sma50_slope"] * 100, 4))
            det.append(f"độ dốc SMA50 {_pct(x['sma50_slope'])}")
        if parts:
            comps["trend"] = {"score": _mean(parts), "detail": "Giá so với " + ", ".join(det)}
        if n < 200:
            warnings.append(f"Mới có {n} phiên nên chưa tính SMA200.")
        if n < 60:
            warnings.append("Dưới 60 phiên lịch sử: điểm kém tin cậy.")
        # --- động lượng
        mp, md = [], []
        r = x["rsi14"]
        if r == r:
            base = (r - 50) * 2
            if r > 75:
                base -= (r - 75) * 4
            if r < 25:
                base += (25 - r) * 4
            mp.append(max(-100.0, min(100.0, base)))
            md.append(f"RSI14 = {r:.0f}" + (" (quá mua)" if r > 70 else " (quá bán)" if r < 30 else ""))
        if x["macd_hist"] == x["macd_hist"] and x["atr14"] == x["atr14"] and x["atr14"] > 0:
            mp.append(squash(x["macd_hist"] / x["atr14"], 0.4))
            md.append("MACD histogram " + ("dương" if x["macd_hist"] > 0 else "âm"))
        if x["ret10"] == x["ret10"]:
            mp.append(squash(x["ret10"] * 100, 6))
            md.append(f"10 phiên {_pct(x['ret10'])}")
        if mp:
            comps["momentum"] = {"score": _mean(mp), "detail": ", ".join(md)}
        # --- dòng tiền
        if float(df["volume"].sum()) > 0 and x["vol_ratio"] == x["vol_ratio"] and x["vol_ratio"] > 0:
            direction = float(np.sign(x["ret5"])) if x["ret5"] == x["ret5"] else 0.0
            fp = [direction * squash(math.log(x["vol_ratio"]), 0.5)]
            fd = [f"KL 5/20 phiên = {x['vol_ratio']:.2f}x, giá 5 phiên {_pct(x['ret5']) if x['ret5'] == x['ret5'] else '–'}"]
            if x["obv_slope"] == x["obv_slope"]:
                fp.append(squash(x["obv_slope"], 0.5))
                fd.append("OBV " + ("tăng" if x["obv_slope"] > 0 else "giảm"))
            comps["flow"] = {"score": _mean(fp), "detail": ", ".join(fd)}
        else:
            warnings.append("Không có dữ liệu khối lượng nên bỏ qua thành phần dòng tiền.")
        # --- vị trí giá
        pp, pd_ = [], []
        if x["range_pos60"] == x["range_pos60"]:
            p = x["range_pos60"]
            pp.append((p - 0.5) * 100)
            pd_.append(f"vị trí trong biên 60 phiên: {p * 100:.0f}%" + (" (sát đỉnh)" if p >= 0.95 else " (sát đáy)" if p <= 0.05 else ""))
        if x["bb_pctb"] == x["bb_pctb"]:
            pp.append((x["bb_pctb"] - 0.5) * 100)
            pd_.append(f"%B Bollinger {x['bb_pctb']:.2f}")
        if pp:
            comps["position"] = {"score": _mean(pp), "detail": ", ".join(pd_)}
        # --- rủi ro
        ap = f["atr_pct"].dropna().tail(250)
        if len(ap) >= 20 and x["atr_pct"] == x["atr_pct"]:
            pct_rank = float((ap <= x["atr_pct"]).mean() * 100)
            lvl = "Cao" if (pct_rank >= 67 or x["atr_pct"] > 0.04) else "Thấp" if pct_rank < 33 else "Trung bình"
            res["risk"] = {"level": lvl, "atrPct": float(x["atr_pct"] * 100), "percentile": pct_rank}
    else:
        warnings.append(f"Mới có {n} phiên lịch sử (cần ≥ 30) nên chưa chấm các thành phần kỹ thuật.")

    # --- thị trường chung (VN-Index) và sức mạnh tương đối của mã
    if market_fn is not None and n >= 30:
        try:
            mk = market_fn(df)
        except Exception:  # noqa: BLE001
            mk = None
        res["marketCtx"] = mk
        if mk and mk.get("score") is not None:
            comps["market"] = {"score": mk["score"], "detail": mk["detail"]}

    # --- cung cầu trong phiên (cần dữ liệu realtime)
    if live:
        ip, idt = [], []
        bid, off = live.get("bid") or [], live.get("offer") or []
        if bid and off:
            sb, so = sum(q for _, q in bid), sum(q for _, q in off)
            if sb + so > 0:
                imb = (sb - so) / (sb + so)
                ip.append(imb * 100)
                idt.append(f"dư mua/bán 3 bước giá {imb * 100:+.0f}%")
        if live.get("price") and live.get("ref"):
            chg = (live["price"] - live["ref"]) / live["ref"] * 100
            ip.append(squash(chg, 3))
            idt.append(f"so với tham chiếu {chg:+.2f}%")
        if ip:
            comps["intraday"] = {"score": _mean(ip), "detail": ", ".join(idt)}

    if "trend" not in comps and "momentum" not in comps:
        # không có lịch sử thì chỉ còn cung cầu trong phiên: không đủ cơ sở để cho một điểm tổng hợp
        if comps:
            warnings.append("Thiếu lịch sử nên chưa tính điểm tổng hợp (chỉ hiển thị phần cung cầu trong phiên).")
        res_only = {k: v for k, v in comps.items()}
        out_comps = [{"key": k, "name": NAMES[k], "score": round(res_only[k]["score"], 1) if k in res_only else None,
                      "weight": 0, "available": k in res_only,
                      "detail": res_only[k]["detail"] if k in res_only else "Chưa đủ dữ liệu"} for k in WEIGHTS]
        res["components"] = out_comps
        return res

    wsum = sum(WEIGHTS[k] for k in comps)
    out_comps = []
    for k in WEIGHTS:
        if k in comps:
            out_comps.append({"key": k, "name": NAMES[k], "score": round(comps[k]["score"], 1),
                              "weight": round(WEIGHTS[k] / wsum, 3), "available": True, "detail": comps[k]["detail"]})
        else:
            out_comps.append({"key": k, "name": NAMES[k], "score": None, "weight": 0, "available": False, "detail": "Chưa đủ dữ liệu"})
    res["components"] = out_comps
    if comps:
        s = sum(WEIGHTS[k] * comps[k]["score"] for k in comps) / wsum
        res["score"] = round(float(s), 1)
        res["label"] = label(s)
    return res

"""Kiểm chứng lịch sử của tín hiệu điểm số + kế hoạch vào lệnh tham khảo (điểm vào, cắt lỗ, mục tiêu, hòa vốn).

Tất cả chỉ là PHÂN TÍCH trên dữ liệu thị trường. Module này không đặt lệnh và không gọi API giao dịch nào.

Quy tắc giao dịch giả định (cố định từ trước, KHÔNG tối ưu theo dữ liệu của mã):
  - Tín hiệu: điểm kỹ thuật (xu hướng, động lượng, dòng tiền, vị trí giá) cắt LÊN ngưỡng +25 ở giá đóng cửa phiên t.
  - Vào lệnh: giá mở cửa phiên t+1 (cộng trượt giá).
  - Cắt lỗ: vào - 2×ATR14 | Chốt lời: vào + 3×ATR14 (tỷ lệ lời/lỗ 1,5) | Thoát theo thời gian: sau 10 phiên, giá đóng cửa.
  - T+2: cổ phiếu mua ngày T chỉ bán được từ phiên T+2 nên cắt lỗ/chốt lời chỉ có hiệu lực từ phiên đó.
  - Cùng một phiên chạm cả cắt lỗ và chốt lời thì tính là cắt lỗ (bảo thủ). Mở cửa nhảy qua mốc thì khớp ở giá mở cửa.
  - Phí/thuế/trượt giá trừ vào mỗi lệnh (đặt qua biến môi trường FEE_BUY, FEE_SELL, TAX_SELL, SLIPPAGE).
Chưa mô phỏng: biên độ giá trần/sàn, thanh khoản/khối lượng khớp thực tế, lệnh không khớp, cổ tức/quyền.
"""
from __future__ import annotations

import math
import os
import warnings

import numpy as np
import pandas as pd

from backend.analysis import analytics as A
from backend.feeds import market as M

FEE_BUY = float(os.getenv("FEE_BUY", "0.0015"))
FEE_SELL = float(os.getenv("FEE_SELL", "0.0015"))
TAX_SELL = float(os.getenv("TAX_SELL", "0.001"))
SLIPPAGE = float(os.getenv("SLIPPAGE", "0.001"))   # mỗi chiều

T_BUY = 25.0
STOP_ATR = 2.0
TARGET_ATR = 3.0
MAX_HOLD = 10
LOCKOUT = 2        # phiên T+2
MIN_TRADES = 20
N_PERM = 2000
TECH_W = {"trend": 0.30, "momentum": 0.25, "flow": 0.15, "position": 0.10}


# ----------------------------------------------------------- điểm kỹ thuật theo chuỗi
def _sq(x, scale):
    return 100.0 * np.tanh(x / scale)


def tech_score_series(df: pd.DataFrame) -> pd.Series:
    """Điểm kỹ thuật (không gồm cung cầu trong phiên) cho TỪNG phiên, cùng công thức với analytics.score_symbol."""
    return tech_components(df)[0]


def tech_components(df: pd.DataFrame):
    """(điểm, {trend, momentum, flow, position}) cho từng phiên; các thành phần cùng thang -100..100 với điểm."""
    f = A.features(df)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        trend = np.nanmean(np.vstack([
            _sq(f["dist20"] * 100, 3), _sq(f["dist50"] * 100, 6), _sq(f["dist200"] * 100, 12),
            _sq(f["sma_cross"] * 100, 3), _sq(f["sma50_slope"] * 100, 4)]), axis=0)
        rsi = f["rsi14"].to_numpy(float)
        base = (rsi - 50) * 2
        base = np.where(rsi > 75, base - (rsi - 75) * 4, base)
        base = np.where(rsi < 25, base + (25 - rsi) * 4, base)
        base = np.clip(base, -100, 100)
        macd = np.where(f["atr14"] > 0, _sq(f["macd_hist"] / f["atr14"], 0.4), np.nan)
        mom = np.nanmean(np.vstack([base, macd, _sq(f["ret10"] * 100, 6)]), axis=0)
        if float(df["volume"].sum()) > 0:
            vr = f["vol_ratio"].to_numpy(float)
            direction = np.nan_to_num(np.sign(f["ret5"].to_numpy(float)), nan=0.0)
            fl1 = np.where(vr > 0, direction * _sq(np.log(np.where(vr > 0, vr, 1.0)), 0.5), np.nan)
            flow = np.nanmean(np.vstack([fl1, _sq(f["obv_slope"], 0.5)]), axis=0)
            flow = np.where(np.isnan(fl1), np.nan, flow)
        else:
            flow = np.full(len(df), np.nan)
        pos = np.nanmean(np.vstack([(f["range_pos60"] - 0.5) * 100, (f["bb_pctb"] - 0.5) * 100]), axis=0)
    comps = {"trend": trend, "momentum": mom, "flow": flow, "position": pos}
    num = np.zeros(len(df))
    den = np.zeros(len(df))
    for k, v in comps.items():
        ok = ~np.isnan(v)
        num += np.where(ok, TECH_W[k] * np.nan_to_num(v), 0.0)
        den += np.where(ok, TECH_W[k], 0.0)
    has_core = ~np.isnan(trend) | ~np.isnan(mom)
    score = np.where((den > 0) & has_core, num / np.where(den > 0, den, 1.0), np.nan)
    score[:30] = np.nan
    return pd.Series(score, index=df.index), comps


# ------------------------------------------------------------------ mô phỏng
def simulate_from(df_arrays, t: int, atr: float, stop_atr=STOP_ATR, target_atr=TARGET_ATR,
                  max_hold=MAX_HOLD, lockout=LOCKOUT):
    """Một lệnh: tín hiệu ở đóng cửa phiên t, vào mở cửa t+1. Trả về (lợi suất ròng, chỉ số phiên thoát, lý do) hoặc None."""
    o, h, l, c = df_arrays
    e = t + 1
    n = len(c)
    if e >= n or not atr > 0:
        return None
    entry = o[e] * (1 + SLIPPAGE)
    stop = o[e] - stop_atr * atr
    target = o[e] + target_atr * atr
    last = min(e + max_hold, n - 1)
    exit_px, exit_i, why = None, None, None
    for j in range(e + lockout, last + 1):
        if l[j] <= stop:
            exit_px, exit_i, why = min(o[j], stop), j, "stop"
            break
        if h[j] >= target:
            exit_px, exit_i, why = max(o[j], target), j, "target"
            break
    if exit_px is None:
        if e + max_hold > n - 1:
            return None            # lệnh còn đang mở ở cuối dữ liệu: không tính vào thống kê
        exit_px, exit_i, why = c[e + max_hold], e + max_hold, "time"
    net = exit_px * (1 - FEE_SELL - TAX_SELL - SLIPPAGE) / (entry * (1 + FEE_BUY)) - 1.0
    return float(net), int(exit_i), why


def _wilson(k: int, n: int, z: float = 1.96):
    if n == 0:
        return (None, None)
    p = k / n
    d = 1 + z * z / n
    c = p + z * z / (2 * n)
    w = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return ((c - w) / d, (c + w) / d)


def backtest(df: pd.DataFrame, seed: int = 3, idx: pd.DataFrame | None = None) -> dict:
    out: dict = {"ok": False, "params": {"tBuy": T_BUY, "stopAtr": STOP_ATR, "targetAtr": TARGET_ATR, "maxHold": MAX_HOLD,
                                         "lockout": LOCKOUT, "feeBuy": FEE_BUY, "feeSell": FEE_SELL, "taxSell": TAX_SELL,
                                         "slippage": SLIPPAGE}}
    if df is None or len(df) < 260:
        out["message"] = f"Cần ít nhất 260 phiên để kiểm chứng (hiện có {0 if df is None else len(df)})."
        return out
    df = df.reset_index(drop=True)
    sc = tech_score_series(df).to_numpy(float)
    atr = A.atr(df["high"], df["low"], df["close"], 14).to_numpy(float)
    arr = (df["open"].to_numpy(float), df["high"].to_numpy(float), df["low"].to_numpy(float), df["close"].to_numpy(float))
    n = len(df)
    # kết quả nếu vào lệnh ở MỌI phiên (mốc so sánh) - cùng quy tắc thoát
    allres = [None] * n
    for t in range(200, n - 1):          # bỏ 200 phiên đầu để các chỉ báo (SMA200...) ổn định
        if sc[t] == sc[t]:
            allres[t] = simulate_from(arr, t, atr[t])
    valid = [t for t in range(n) if allres[t] is not None]
    if len(valid) < 60:
        out["message"] = "Không đủ phiên hợp lệ để kiểm chứng."
        return out
    prev = np.r_[np.nan, sc[:-1]]
    sig = [t for t in valid if sc[t] >= T_BUY and not (prev[t] >= T_BUY)]
    # lọc lệnh không chồng lấn (chỉ giữ một vị thế)
    trades, free = [], 0
    for t in sig:
        if t + 1 < free:
            continue
        net, xi, why = allres[t]
        trades.append((t, net, xi, why))
        free = xi + 1
    out["period"] = {"from": df["date"].iloc[valid[0]].strftime("%Y-%m-%d"), "to": df["date"].iloc[valid[-1]].strftime("%Y-%m-%d"),
                     "bars": len(valid)}
    allret = np.array([allres[t][0] for t in valid])
    out["baseline"] = {"winRate": float((allret > 0).mean()), "expectancy": float(allret.mean()), "n": int(len(allret))}
    k = len(trades)
    out["trades"] = k
    if k < 5:
        out["message"] = f"Chỉ có {k} lệnh tín hiệu trong {len(valid)} phiên: quá ít để thống kê."
        out["verdict"], out["verdictLevel"], out["ok"] = "Quá ít lệnh để kết luận", "none", True
        return out
    r = np.array([x[1] for x in trades])
    wins, losses = r[r > 0], r[r <= 0]
    wr = len(wins) / k
    avg_w = float(wins.mean()) if len(wins) else 0.0
    avg_l = float(-losses.mean()) if len(losses) else 0.0
    be_wr = avg_l / (avg_w + avg_l) if (avg_w + avg_l) > 0 else None
    eq = np.cumprod(1 + r)
    peak = np.maximum.accumulate(np.r_[1.0, eq])[1:]
    mdd = float(((eq - peak) / peak).min())
    bh = float(df["close"].iloc[valid[-1]] / df["close"].iloc[valid[0]] - 1)
    rng = np.random.default_rng(seed)
    sig_mean = float(r.mean())
    draws = np.array([rng.choice(allret, size=k, replace=False).mean() for _ in range(N_PERM)])
    p_perm = float((1 + (draws >= sig_mean).sum()) / (N_PERM + 1))
    boot = np.array([rng.choice(r, size=k, replace=True).mean() for _ in range(1000)])
    lo, hi = _wilson(len(wins), k)
    half = k // 2
    halves = [{"n": len(h), "winRate": float((h > 0).mean()), "expectancy": float(h.mean())} for h in (r[:half], r[half:]) if len(h)]
    reasons = {w: int(sum(1 for x in trades if x[3] == w)) for w in ("target", "stop", "time")}
    by_market = None
    if idx is not None and len(idx) >= 260:
        up = M.regime_series_up(idx, df["date"])
        grp = {"up": [], "down": []}
        unk = 0
        for (t, net, _xi, _why) in trades:
            u = up[t]
            if u != u:
                unk += 1
            else:
                grp["up" if u > 0.5 else "down"].append(net)
        by_market = {"name": M.INDEX_NAME, "unknown": unk}
        for g_name, v in grp.items():
            a = np.array(v)
            by_market[g_name] = {"n": int(len(a)), "winRate": float((a > 0).mean()) if len(a) else None,
                            "expectancy": float(a.mean()) if len(a) else None}
    gp, gl = float(wins.sum()), float(-losses.sum())
    out.update({
        "ok": True,
        "winRate": wr, "winRateCI": [lo, hi],
        "avgWin": avg_w, "avgLoss": avg_l,
        "payoff": (avg_w / avg_l) if avg_l > 0 else None,
        "breakevenWinRate": be_wr,
        "expectancy": sig_mean, "expectancyCI": [float(np.percentile(boot, 2.5)), float(np.percentile(boot, 97.5))],
        "profitFactor": (gp / gl) if gl > 0 else None,
        "totalReturn": float(eq[-1] - 1), "buyHold": bh, "maxDrawdown": mdd,
        "avgHold": float(np.mean([x[2] - (x[0] + 1) for x in trades])),
        "exits": reasons, "pValue": p_perm, "halves": halves, "byMarket": by_market,
        "lastSignal": df["date"].iloc[trades[-1][0]].strftime("%Y-%m-%d"),
    })
    if k < MIN_TRADES:
        out["message"] = f"Chỉ có {k} lệnh (cần ≥ {MIN_TRADES} để kết luận): các số dưới đây dao động rất mạnh, chỉ để tham khảo."
        out["verdict"], out["verdictLevel"] = "Quá ít lệnh để kết luận", "none"
    elif sig_mean <= 0 or p_perm >= 0.10:
        out["verdict"], out["verdictLevel"] = "Chưa thấy lợi thế so với vào lệnh ngẫu nhiên", "none"
    elif p_perm < 0.05 and k >= 30 and wr > (be_wr or 1):
        out["verdict"], out["verdictLevel"] = "Có dấu hiệu lợi thế trong quá khứ (chưa chắc lặp lại)", "good"
    else:
        out["verdict"], out["verdictLevel"] = "Dấu hiệu lợi thế yếu", "weak"
    return out


# ------------------------------------------------------------- kế hoạch vào lệnh
def _tick(p: float) -> float:
    big = p >= 1000          # đơn vị đồng; ngược lại đơn vị nghìn đồng
    q = p / 1000.0 if big else p
    t = 0.01 if q < 10 else 0.05 if q < 50 else 0.1
    return t * 1000.0 if big else t


def _rd(p: float, up: bool = False) -> float:
    t = _tick(p)
    v = (math.ceil(p / t - 1e-9) if up else math.floor(p / t + 1e-9)) * t
    return round(v, 2)


def _pivots(a: np.ndarray, kind: str, w: int = 3, look: int = 60):
    n = len(a)
    res = []
    for i in range(max(w, n - look), n - w):
        seg = a[i - w:i + w + 1]
        if (kind == "low" and a[i] == seg.min()) or (kind == "high" and a[i] == seg.max()):
            res.append(float(a[i]))
    return res


def break_even(entry: float):
    """Giá hòa vốn: giá bán tối thiểu để lãi ròng = 0 sau phí mua, phí bán, thuế (và trượt giá hai chiều)."""
    return entry * (1 + FEE_BUY + SLIPPAGE) / (1 - FEE_SELL - TAX_SELL - SLIPPAGE)


def make_plan(df: pd.DataFrame, bt: dict | None = None) -> dict:
    """Kế hoạch tham khảo từ nến ngày (đã gồm nến phiên hiện tại nếu có)."""
    out: dict = {"ok": False}
    if df is None or len(df) < 60:
        out["message"] = "Cần ít nhất 60 phiên lịch sử để lập kế hoạch."
        return out
    df = df.reset_index(drop=True)
    f = A.features(df)
    x = f.iloc[-1]
    px = float(df["close"].iloc[-1])
    atr_v = float(x["atr14"]) if x["atr14"] == x["atr14"] else float("nan")
    if not atr_v > 0:
        out["message"] = "Chưa tính được ATR."
        return out
    score = float(tech_score_series(df).iloc[-1])
    lows, highs = df["low"].to_numpy(float), df["high"].to_numpy(float)
    sup_c = [("SMA20", float(x["sma20"])), ("SMA50", float(x["sma50"])), ("đáy 10 phiên", float(lows[-10:].min()))]
    sup_c += [("đáy gần đây", v) for v in _pivots(lows, "low")]
    sup = [(nm, v) for nm, v in sup_c if v == v and v < px - 0.05 * atr_v]
    s_name, s_val = max(sup, key=lambda z: z[1]) if sup else ("giá - 1,5 ATR", px - 1.5 * atr_v)
    res_c = [("đỉnh 20 phiên", float(highs[-20:].max())), ("đỉnh 60 phiên", float(highs[-60:].max()))]
    res_c += [("đỉnh gần đây", v) for v in _pivots(highs, "high")]
    resi = [(nm, v) for nm, v in res_c if v > px + 0.05 * atr_v]
    r_name, r_val = min(resi, key=lambda z: z[1]) if resi else (None, None)

    dist_sma20_atr = (px - float(x["sma20"])) / atr_v if x["sma20"] == x["sma20"] else float("nan")
    extended = dist_sma20_atr > 1.5
    active = score >= T_BUY and not extended
    if score >= T_BUY and extended:
        state, note = "wait_pullback", "Điểm tốt nhưng giá đã chạy xa khỏi SMA20 (> 1,5 ATR): mua đuổi có tỷ lệ lời/lỗ xấu, nên chờ nhịp lùi về vùng hỗ trợ."
    elif score >= T_BUY:
        state, note = "buy_zone", "Điều kiện đạt: có thể cân nhắc vào quanh giá hiện tại hoặc chờ lùi nhẹ về vùng hỗ trợ để lợi thế tốt hơn."
    elif score > 0:
        state, note = "wait", f"Điểm kỹ thuật {score:+.0f} chưa đạt ngưỡng +{T_BUY:.0f}: chưa có tín hiệu vào. Vùng dưới đây là vùng quan sát."
    else:
        state, note = "avoid", f"Điểm kỹ thuật {score:+.0f} (xu hướng/động lượng yếu): chưa có điểm vào mua hợp lý. Vùng dưới đây chỉ để quan sát."

    if state == "wait_pullback" or (state in ("wait", "avoid")):
        z_lo, z_hi = s_val, s_val + 0.5 * atr_v
        entry_ref = s_val + 0.25 * atr_v
    else:
        z_lo, z_hi = s_val, min(px, s_val + 0.5 * atr_v) if px - s_val > 0.5 * atr_v else px
        entry_ref = px
    entry = _rd(entry_ref, up=True)
    stop = _rd(entry - STOP_ATR * atr_v)
    t1 = _rd(entry + TARGET_ATR * atr_v)
    t2 = _rd(entry + 2 * TARGET_ATR * atr_v)
    risk, rew = entry - stop, t1 - entry
    be_px = _rd(break_even(entry), up=True)
    cost_rt = FEE_BUY + FEE_SELL + TAX_SELL + 2 * SLIPPAGE
    L, W = risk / entry + cost_rt, rew / entry - cost_rt
    be_wr = L / (L + W) if (L + W) > 0 and W > 0 else None
    out.update({
        "ok": True, "state": state, "active": active, "note": note, "price": px, "score": round(score, 1),
        "atr": round(atr_v, 4), "atrPct": atr_v / px,
        "entry": entry, "zone": [_rd(z_lo), _rd(z_hi, up=True)],
        "stop": stop, "target1": t1, "target2": t2,
        "riskPct": risk / entry, "rewardPct": rew / entry, "rr": rew / risk if risk > 0 else None,
        "breakEvenPrice": be_px, "breakEvenMovePct": be_px / entry - 1, "costRoundTrip": cost_rt,
        "breakEvenWinRate": be_wr,
        "support": {"name": s_name, "price": _rd(s_val)},
        "resistance": None if r_val is None else {"name": r_name, "price": _rd(r_val, up=True)},
        "distSma20Atr": None if dist_sma20_atr != dist_sma20_atr else round(dist_sma20_atr, 2),
        "wideRisk": risk / entry > 0.10,
    })
    if bt and bt.get("ok") and bt.get("winRate") is not None and be_wr is not None:
        out["histWinRate"] = bt["winRate"]
        out["edgeVsBreakeven"] = bt["winRate"] - be_wr
    return out

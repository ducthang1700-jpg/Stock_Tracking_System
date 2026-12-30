"""Điểm vào lệnh nhiều kịch bản + thống kê lợi nhuận/lỗ tối đa theo lịch sử của chính mã.

Mọi xác suất ở đây là TẦN SUẤT QUÁ KHỨ của chính mã (không phải dự báo): "trong quá khứ, khi vào lệnh kiểu này, bao nhiêu
phần trăm chạm mục tiêu trước khi chạm cắt lỗ". Có tính phí, thuế, trượt giá và quy tắc T+2 (không bán trong 2 phiên đầu).
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view

from backend.analysis import analytics as A
from backend.analysis import strategy as S

LOCK = S.LOCKOUT
HORIZONS = (5, 10, 20)
SIM_HOLD = 20
MIN_SIG = 25


def _costs():
    return S.FEE_BUY, S.FEE_SELL, S.TAX_SELL, S.SLIPPAGE


def net_ret(entry: float, exit_: float) -> float:
    fb, fs, tx, sl = _costs()
    return exit_ * (1 - fs - tx - sl) / (entry * (1 + fb + sl)) - 1.0


def excursions(df: pd.DataFrame, mask: np.ndarray | None = None) -> dict:
    """Phân phối lợi nhuận tối đa (MFE) và lỗ tối đa (MAE) trong H phiên sau khi vào ở giá mở cửa phiên kế tiếp."""
    o, h, l, c = (df[k].to_numpy(float) for k in ("open", "high", "low", "close"))
    n = len(df)
    out: dict = {}
    for H in HORIZONS:
        m = n - H - 1
        if m < 60:
            continue
        entry = o[1:1 + m]
        hw = sliding_window_view(h[1:], H)[:m]
        lw = sliding_window_view(l[1:], H)[:m]
        mfe = hw.max(axis=1) / entry - 1.0
        mae = lw.min(axis=1) / entry - 1.0
        ret = c[H:H + m] / entry - 1.0
        sel = np.ones(m, bool) if mask is None else mask[:m]
        if sel.sum() < 15:
            continue
        a, b, r = mfe[sel], mae[sel], ret[sel]
        out[str(H)] = {
            "n": int(sel.sum()),
            "mfe": {q: round(float(np.percentile(a, q)), 4) for q in (50, 75, 90, 95)},
            "mae": {q: round(float(-np.percentile(b, 100 - q)), 4) for q in (50, 75, 90, 95)},   # lỗ tối đa (số dương)
            "reach": {str(t): round(float((a >= t / 100).mean()), 3) for t in (5, 10, 15, 20)},
            "retMean": round(float(r.mean()), 4), "up": round(float((r > 0).mean()), 3),
        }
    return out


def first_touch(df: pd.DataFrame, atr: np.ndarray, starts: np.ndarray, stop_atr: float, tgt_atr: float, hold: int = SIM_HOLD) -> dict:
    """Mô phỏng: vào ở mở cửa phiên kế tiếp, cắt lỗ/chốt lời theo bội ATR, ai chạm trước tính trước, không bán trong 2 phiên đầu."""
    o, h, l, c = (df[k].to_numpy(float) for k in ("open", "high", "low", "close"))
    n = len(df)
    win = stop = tout = 0
    rets, wins_r, loss_r = [], [], []
    for t in starts:
        e = t + 1
        if e + hold >= n or not atr[t] == atr[t] or atr[t] <= 0:
            continue
        entry = o[e] * (1 + S.SLIPPAGE)
        stp, tgt = entry - stop_atr * atr[t], entry + tgt_atr * atr[t]
        exit_px, kind = None, "t"
        for j in range(e + LOCK, e + hold + 1):
            if o[j] <= stp:
                exit_px, kind = o[j], "s"; break
            if l[j] <= stp:
                exit_px, kind = stp, "s"; break
            if o[j] >= tgt:
                exit_px, kind = o[j], "w"; break
            if h[j] >= tgt:
                exit_px, kind = tgt, "w"; break
        if exit_px is None:
            exit_px = c[e + hold]
        r = net_ret(entry, exit_px)
        rets.append(r)
        if kind == "w":
            win += 1; wins_r.append(r)
        elif kind == "s":
            stop += 1; loss_r.append(r)
        else:
            tout += 1
    k = len(rets)
    if k < 10:
        return {"n": k}
    return {"n": k, "win": round(win / k, 3), "stop": round(stop / k, 3), "timeout": round(tout / k, 3),
            "expectancy": round(float(np.mean(rets)), 4),
            "avgWin": None if not wins_r else round(float(np.mean(wins_r)), 4),
            "avgLoss": None if not loss_r else round(float(np.mean(loss_r)), 4)}


def _tgt(entry, price):
    return {"price": price}


def _scenario(name, key, when, entry_lo, entry_hi, avg_entry, stop, targets, atr, extra, df, atr_arr, starts, basis):
    risk_px = avg_entry - stop
    out_t = []
    for lab, price in targets:
        d = price - avg_entry
        sim = first_touch(df, atr_arr, starts, risk_px / atr, d / atr) if atr > 0 and risk_px > 0 and d > 0 else {"n": 0}
        out_t.append({"label": lab, "price": price, "pct": price / avg_entry - 1, "net": net_ret(avg_entry, price),
                      "rr": d / risk_px if risk_px > 0 else None, "sim": sim})
    return {"key": key, "name": name, "when": when, "entry": [entry_lo, entry_hi], "avgEntry": avg_entry, "stop": stop,
            "riskPct": risk_px / avg_entry, "stopNet": net_ret(avg_entry, stop),
            "breakEven": S._rd(S.break_even(avg_entry), up=True), "targets": out_t, "basis": basis, **extra}


def analyze(df: pd.DataFrame, plan: dict | None, pats: dict | None = None) -> dict:
    """df: nến ngày (đã gồm nến hiện tại nếu có), cùng đơn vị với plan."""
    out: dict = {"ok": False}
    if not plan or not plan.get("ok") or df is None or len(df) < 120:
        out["message"] = "Chưa đủ dữ liệu để lập các kịch bản vào lệnh."
        return out
    df = df.reset_index(drop=True)
    f = A.features(df)
    atr_arr = f["atr14"].to_numpy(float)
    px, atr = float(plan["price"]), float(plan["atr"])
    ts = S.tech_score_series(df).to_numpy(float)
    sig = np.where(np.nan_to_num(ts, nan=-999) >= S.T_BUY)[0]
    sig = sig[sig < len(df) - SIM_HOLD - 2]
    use_sig = len(sig) >= MIN_SIG
    starts = sig[-400:] if use_sig else np.arange(60, len(df) - SIM_HOLD - 2)[-400:]
    basis = (f"{len(starts)} lần có tín hiệu điểm ≥ +{S.T_BUY:.0f}" if use_sig else f"{len(starts)} phiên bất kỳ (ít tín hiệu để thống kê riêng)")
    mask = np.zeros(len(df), bool)
    if use_sig:
        mask[sig] = True
    exc = excursions(df, mask if use_sig else None)

    sup = float(plan["support"]["price"])
    res = plan.get("resistance")
    res_px = float(res["price"]) if res else None
    hi20 = float(df["high"].iloc[-20:].max())
    fib = (pats or {}).get("fib") or {}
    fib_ext = [x for x in fib.get("ext", [])] if fib.get("ok") and fib.get("direction") == "up" else []
    fib_lv = {x["r"]: x["price"] for x in fib.get("levels", [])} if fib.get("ok") else {}

    def near(price: float, w: float = 0.6):
        tags = []
        for nm, v in (("SMA20", float(f["sma20"].iloc[-1])), ("SMA50", float(f["sma50"].iloc[-1])), ("hỗ trợ " + plan["support"]["name"], sup)):
            if v == v and abs(v - price) <= w * atr:
                tags.append(nm)
        for r_, v in fib_lv.items():
            if r_ in (0.382, 0.5, 0.618) and abs(v - price) <= w * atr:
                tags.append(f"Fib {r_ * 100:.1f}%")
        return tags

    scen = []
    # A) mua nhịp lùi / quanh giá hiện tại theo kế hoạch
    e_a = float(plan["entry"])
    stop_a = S._rd(min(float(plan["stop"]), sup - 0.25 * atr))
    t1 = float(plan["target1"]); t2 = float(plan["target2"])
    t3 = S._rd(max(t2 + 1.5 * atr, fib_ext[-1]["price"] if fib_ext else 0.0), up=True)
    zlo, zhi = plan["zone"]
    scen.append(_scenario(
        "Mua nhịp lùi về hỗ trợ" if not plan.get("active") else "Mua quanh giá hiện tại", "pullback",
        "Giá lùi về vùng hỗ trợ rồi có nến giữ giá (đóng cửa trên đáy phiên trước)." if not plan.get("active")
        else "Điều kiện điểm đạt, giá chưa chạy xa SMA20: có thể vào quanh giá hoặc đặt mua thấp hơn một chút.",
        zlo, zhi, e_a, stop_a, [("Mục tiêu 1", t1), ("Mục tiêu 2", t2), ("Mục tiêu 3", t3)], atr,
        {"confluence": near(e_a), "active": bool(plan.get("active"))}, df, atr_arr, starts, basis))
    # B) mua đột phá
    lvl = max(res_px, hi20) if res_px else hi20
    trig = S._rd(lvl + 0.1 * atr, up=True)
    stop_b = S._rd(lvl - 1.0 * atr)
    rb = trig - stop_b
    if rb > 0:
        tg = [("Mục tiêu 1 (1,5R)", S._rd(trig + 1.5 * rb, up=True)), ("Mục tiêu 2 (2,5R)", S._rd(trig + 2.5 * rb, up=True)),
              ("Mục tiêu 3 (4R)", S._rd(trig + 4.0 * rb, up=True))]
        scen.append(_scenario(
            "Mua đột phá", "breakout",
            f"Chỉ vào khi giá đóng cửa trên {lvl:.2f} (đỉnh/kháng cự gần nhất) và khối lượng ≥ 1,2 lần trung bình 20 phiên; "
            "đột phá thiếu khối lượng thường thất bại.",
            trig, trig, trig, stop_b, tg, atr, {"confluence": [], "active": px >= lvl - 0.5 * atr}, df, atr_arr, starts, basis))
    # C) chia 3 lần mua
    lv = [e_a, S._rd((zlo + zhi) / 2), S._rd(zlo, up=True)]
    lv = sorted(set(lv), reverse=True)
    wts = [0.4, 0.3, 0.3][:len(lv)]
    wts = [w / sum(wts) for w in wts]
    avg = sum(w * p for w, p in zip(wts, lv))
    stop_c = S._rd(sup - 0.5 * atr)
    tr = [{"price": p, "weight": round(w, 2)} for w, p in zip(wts, lv)]
    scen.append(_scenario(
        "Chia 3 lần mua", "scale",
        "Mua 40% trước, 30% khi giá lùi vào giữa vùng, 30% ở sát hỗ trợ; một mức cắt lỗ chung dưới hỗ trợ. Giảm rủi ro mua sai đỉnh nhịp lùi, "
        "nhưng nếu giá không lùi thì chỉ mua được phần đầu.",
        lv[-1], lv[0], avg, stop_c, [("Mục tiêu 1", t1), ("Mục tiêu 2", t2), ("Mục tiêu 3", t3)], atr,
        {"tranches": tr, "confluence": near(lv[-1]), "active": bool(plan.get("active"))}, df, atr_arr, starts, basis))

    # lợi nhuận tối đa / lỗ tối đa theo thống kê
    c = df["close"].to_numpy(float)
    run20 = (c[20:] / c[:-20] - 1.0)[-250:]
    ceilings = []
    top250 = float(df["high"].iloc[-250:].max())
    if top250 > px:
        ceilings.append({"name": "Đỉnh 250 phiên", "price": top250, "pct": top250 / px - 1})
    if res_px:
        ceilings.append({"name": "Kháng cự gần nhất (" + res["name"] + ")", "price": res_px, "pct": res_px / px - 1})
    for x in fib_ext:
        if x["price"] > px:
            ceilings.append({"name": f"Fibonacci mở rộng {x['r'] * 100:.1f}%", "price": x["price"], "pct": x["price"] / px - 1})
    ceilings.sort(key=lambda z: z["price"])
    out.update({
        "ok": True, "price": px, "atr": atr, "scenarios": scen, "basis": basis,
        "excursion": exc,
        "bestRun20": float(run20.max()) if len(run20) else None, "worstRun20": float(run20.min()) if len(run20) else None,
        "ceilings": ceilings[:5],
        "unit": 1000.0 if px < 1000 else 1.0, "lot": 100,
        "note": "Xác suất là tần suất quá khứ của chính mã, đã trừ phí/thuế/trượt giá và quy tắc T+2, KHÔNG phải dự báo. "
                "Giá có thể nhảy cách (gap) qua mức cắt lỗ; giảm sàn liên tiếp có thể không bán được.",
    })
    return out

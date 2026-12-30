"""Mô hình giá từ nến ngày: Fibonacci (từ sóng zigzag) và pha Wyckoff dạng quy tắc đơn giản hoá.

LƯU Ý TRUNG THỰC: đây là công cụ vẽ/gợi ý để người dùng quan sát, KHÔNG phải tín hiệu đã được kiểm chứng thống kê.
Wyckoff vốn mang tính diễn giải chủ quan; bản này chỉ dùng các quy tắc cố định (vùng đi ngang, spring/upthrust,
nến vượt vùng kèm khối lượng) nên dễ nhận nhầm. Mọi mức giá trả về theo đơn vị của DataFrame đầu vào.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from backend.analysis import analytics as A

FIB_RET = (0.236, 0.382, 0.5, 0.618, 0.786)
FIB_EXT = (1.272, 1.618)
ZZ_ATR = 2.5          # đảo chiều khi giá lùi quá 2.5 x ATR14 so với đỉnh/đáy đang theo dõi
MIN_LEG = 0.06        # sóng nhỏ hơn 6% giá bị coi là yếu


def zigzag(df: pd.DataFrame, atr: pd.Series, mult: float = ZZ_ATR) -> list[dict]:
    """Các đỉnh/đáy đã xác nhận (đảo chiều >= mult x ATR). Mỗi phần tử: i, date, price, kind ('H'|'L')."""
    hi, lo = df["high"].to_numpy(float), df["low"].to_numpy(float)
    a = atr.to_numpy(float)
    n = len(df)
    if n < 30:
        return []
    piv: list[dict] = []
    direction = 0            # +1 đang lên (theo dõi đỉnh), -1 đang xuống (theo dõi đáy)
    ext_i, ext_p = 0, hi[0]
    lo_i, lo_p = 0, lo[0]
    for i in range(1, n):
        th = mult * a[i] if a[i] == a[i] and a[i] > 0 else 0.05 * (hi[i] + lo[i]) / 2
        if direction >= 0:
            if hi[i] >= ext_p:
                ext_i, ext_p = i, hi[i]
            if direction == 0 and lo[i] <= lo_p:
                lo_i, lo_p = i, lo[i]
            if direction == 0 and hi[i] - lo_p >= th and ext_i > lo_i:
                piv.append({"i": lo_i, "price": lo_p, "kind": "L"}); direction = 1
            elif direction == 0 and ext_p - lo[i] >= th and lo_i > ext_i:
                piv.append({"i": ext_i, "price": ext_p, "kind": "H"}); direction = -1; lo_i, lo_p = i, lo[i]
            elif direction == 1 and ext_p - lo[i] >= th:
                piv.append({"i": ext_i, "price": ext_p, "kind": "H"}); direction = -1; lo_i, lo_p = i, lo[i]
        else:
            if lo[i] <= lo_p:
                lo_i, lo_p = i, lo[i]
            if hi[i] - lo_p >= th:
                piv.append({"i": lo_i, "price": lo_p, "kind": "L"}); direction = 1; ext_i, ext_p = i, hi[i]
    for p in piv:
        p["date"] = df["date"].iloc[p["i"]].strftime("%Y-%m-%d")
    return piv


def _provisional(df: pd.DataFrame, last: dict) -> dict:
    """Điểm cực trị đang hình thành sau pivot đã xác nhận cuối cùng (chưa đủ đảo chiều để xác nhận)."""
    since = df.iloc[last["i"] + 1:]
    if since.empty:
        return last
    if last["kind"] == "L":
        j = int(since["high"].to_numpy(float).argmax())
        return {"i": last["i"] + 1 + j, "price": float(since["high"].iloc[j]), "kind": "H"}
    j = int(since["low"].to_numpy(float).argmin())
    return {"i": last["i"] + 1 + j, "price": float(since["low"].iloc[j]), "kind": "L"}


def fibonacci(df: pd.DataFrame, piv: list[dict]) -> dict:
    out: dict = {"ok": False}
    if len(piv) < 2:
        out["message"] = "Chưa xác định được sóng đủ lớn (cần ít nhất 2 đỉnh/đáy)."
        return out
    px = float(df["close"].iloc[-1])
    b, a = piv[-1], piv[-2]
    leg0 = abs(b["price"] - a["price"])
    depth0 = ((b["price"] - px) if b["kind"] == "H" else (px - b["price"])) / leg0 if leg0 > 0 else 9
    if not -0.05 <= depth0 <= 1.05:      # giá đã đi quá xa sóng cuối đã xác nhận: dùng sóng đang chạy tới cực trị hiện tại
        a, b = b, _provisional(df, b)
    up = b["kind"] == "H"                     # sóng a->b là sóng tăng, giá đang hồi lùi từ đỉnh b
    A_, B_ = a["price"], b["price"]
    leg = abs(B_ - A_)
    if leg <= 0:
        out["message"] = "Sóng gần nhất không có biên độ."
        return out
    a_date = df["date"].iloc[a["i"]].strftime("%Y-%m-%d")
    b_date = df["date"].iloc[b["i"]].strftime("%Y-%m-%d")
    sign = -1 if up else 1
    levels = [{"r": r, "price": B_ + sign * r * leg, "kind": "retr"} for r in FIB_RET]
    ext = [{"r": r, "price": (B_ + (r - 1) * leg) if up else (B_ - (r - 1) * leg), "kind": "ext"} for r in FIB_EXT]
    depth = (B_ - px) / leg if up else (px - B_) / leg
    nearest = min(levels + [{"r": 0.0, "price": B_, "kind": "swing"}, {"r": 1.0, "price": A_, "kind": "swing"}],
                  key=lambda x: abs(x["price"] - px))
    out.update({
        "ok": True, "direction": "up" if up else "down",
        "from": {"date": a_date, "price": float(A_)}, "to": {"date": b_date, "price": float(B_)},
        "legPct": float(leg / max(min(A_, B_), 1e-9)),
        "levels": [{**l, "price": float(l["price"])} for l in levels],
        "ext": [{**l, "price": float(l["price"])} for l in ext],
        "depth": float(depth), "nearest": {"r": nearest["r"], "price": float(nearest["price"])},
        "weak": bool(leg / max(min(A_, B_), 1e-9) < MIN_LEG),
    })
    return out


def _range_stats(df: pd.DataFrame, f: pd.DataFrame, n: int) -> dict | None:
    if len(df) < n + 20:
        return None
    w = df.iloc[-n:]
    hi, lo = float(w["high"].max()), float(w["low"].min())
    atr = float(f["atr14"].iloc[-1])
    if not atr > 0 or hi <= lo:
        return None
    net = abs(float(w["close"].iloc[-1]) - float(w["close"].iloc[0]))
    width_atr = (hi - lo) / atr
    is_range = width_atr <= 10 and net <= 0.5 * (hi - lo)
    # đường biên bỏ qua 15 phiên gần nhất để spring/upthrust còn phá được biên
    base = w.iloc[:-15]
    sup = float(np.percentile(base["low"], 8))
    res = float(np.percentile(base["high"], 92))
    return {"n": n, "hi": hi, "lo": lo, "support": sup, "resistance": res, "widthAtr": width_atr, "isRange": is_range}


def wyckoff(df: pd.DataFrame, f: pd.DataFrame) -> dict:
    out: dict = {"ok": False}
    if len(df) < 120:
        out["message"] = "Cần ít nhất 120 phiên để nhận diện pha Wyckoff."
        return out
    c = df["close"].astype(float)
    close = float(c.iloc[-1])
    sma50, sma200 = float(f["sma50"].iloc[-1]), float(f["sma200"].iloc[-1]) if "sma200" in f else float("nan")
    sma50_prev = float(f["sma50"].iloc[-11]) if len(f) > 11 else sma50
    before_n = min(180, len(df) - 1)
    trend_before = float(c.iloc[-60] / c.iloc[-before_n] - 1) if len(df) > 80 else 0.0
    vol = df["volume"].astype(float)
    avg_v = float(vol.iloc[-60:].mean()) if len(vol) >= 60 else float(vol.mean())

    rng = None
    for n in (90, 60, 45, 30):
        s = _range_stats(df, f, n)
        if s and s["isRange"]:
            rng = s
            break

    events: list[dict] = []
    notes: list[str] = []
    if rng:
        sup, res = rng["support"], rng["resistance"]
        last = df.iloc[-25:].reset_index(drop=True)
        d = last["date"].dt.strftime("%Y-%m-%d")
        for k in range(len(last)):
            lo_k, hi_k, cl_k = float(last["low"][k]), float(last["high"][k]), float(last["close"][k])
            vk = float(last["volume"][k])
            tail = last.iloc[k:k + 4]
            if lo_k < sup and (tail["close"] > sup).any() and k < len(last) - 1:
                events.append({"date": d[k], "type": "spring", "price": lo_k,
                               "text": "Spring: thủng hỗ trợ rồi đóng cửa quay lại trong vùng"})
            if hi_k > res and (tail["close"] < res).any() and k < len(last) - 1:
                events.append({"date": d[k], "type": "upthrust", "price": hi_k,
                               "text": "Upthrust: vượt kháng cự rồi đóng cửa quay lại trong vùng"})
            if cl_k > res and avg_v > 0 and vk > 1.5 * avg_v:
                events.append({"date": d[k], "type": "sos", "price": cl_k,
                               "text": "SOS: đóng cửa vượt vùng, khối lượng > 1.5 lần trung bình"})
            if cl_k < sup and avg_v > 0 and vk > 1.5 * avg_v:
                events.append({"date": d[k], "type": "sow", "price": cl_k,
                               "text": "SOW: đóng cửa thủng vùng, khối lượng > 1.5 lần trung bình"})
        w = df.iloc[-rng["n"]:]
        chg = w["close"].diff()
        v_up = float(w["volume"][chg > 0].mean()) if (chg > 0).any() else float("nan")
        v_dn = float(w["volume"][chg < 0].mean()) if (chg < 0).any() else float("nan")
        if v_up == v_up and v_dn == v_dn and v_dn > 0:
            ratio = v_up / v_dn
            notes.append(f"Trong vùng đi ngang, khối lượng phiên tăng/phiên giảm ≈ {ratio:.2f}"
                         + (" (nghiêng về mua)" if ratio > 1.15 else " (nghiêng về bán)" if ratio < 0.87 else " (cân bằng)"))
        if trend_before <= -0.12 or (sma200 == sma200 and close < sma200):
            phase, name = "accumulation", "Có thể đang tích luỹ (sau xu hướng giảm)"
            desc = "Giá đi ngang sau nhịp giảm. Dấu hiệu xác nhận thường là spring rồi SOS (vượt vùng kèm khối lượng)."
        elif trend_before >= 0.12 or (sma200 == sma200 and close > sma200):
            phase, name = "distribution", "Có thể đang phân phối (sau xu hướng tăng)"
            desc = "Giá đi ngang sau nhịp tăng. Dấu hiệu xác nhận thường là upthrust rồi SOW (thủng vùng kèm khối lượng)."
        else:
            phase, name = "range", "Đi ngang, chưa rõ tích luỹ hay phân phối"
            desc = "Có vùng đi ngang nhưng xu hướng trước đó không đủ rõ để phân loại."
        out.update({"range": {"support": sup, "resistance": res, "bars": rng["n"], "widthAtr": rng["widthAtr"]}})
        pos = (close - sup) / (res - sup) if res > sup else None
        if pos is not None:
            notes.append(f"Giá nằm ở {pos * 100:.0f}% bề rộng vùng (0% = hỗ trợ, 100% = kháng cự)")
    else:
        up = close > sma50 and sma50 > sma200 and sma50 > sma50_prev if sma200 == sma200 else False
        dn = close < sma50 and sma50 < sma200 and sma50 < sma50_prev if sma200 == sma200 else False
        if up:
            phase, name, desc = "markup", "Xu hướng tăng (markup)", "Giá trên SMA50, SMA50 trên SMA200 và đang dốc lên; chưa thấy vùng đi ngang."
        elif dn:
            phase, name, desc = "markdown", "Xu hướng giảm (markdown)", "Giá dưới SMA50, SMA50 dưới SMA200 và đang dốc xuống; chưa thấy vùng đi ngang."
        else:
            phase, name, desc = "transition", "Chuyển tiếp / chưa rõ", "Không đủ điều kiện của vùng đi ngang lẫn xu hướng rõ ràng."
    ded: list[dict] = []     # gộp các sự kiện cùng loại liên tiếp (cách nhau <= 3 ngày) thành một
    for e in events:
        if ded and ded[-1]["type"] == e["type"] and (pd.Timestamp(e["date"]) - pd.Timestamp(ded[-1]["date"])).days <= 4:
            continue
        ded.append(e)
    events = ded
    out.update({"ok": True, "phase": phase, "name": name, "desc": desc, "events": events[-6:], "notes": notes,
                "trendBefore": trend_before,
                "confidence": "thấp"})   # luôn ghi 'thấp': quy tắc đơn giản hoá, chưa kiểm chứng
    return out


def analyze(df: pd.DataFrame | None) -> dict:
    """Trả về {ok, fib, wyckoff, pivots, note} theo đơn vị của df (nên là đơn vị hiển thị)."""
    if df is None or len(df) < 60:
        return {"ok": False, "message": "Cần ít nhất 60 phiên lịch sử để vẽ mô hình giá."}
    df = df.reset_index(drop=True)
    f = A.features(df)
    atr = f["atr14"]
    piv = zigzag(df.tail(500).reset_index(drop=True), atr.tail(500).reset_index(drop=True))
    # chỉ số i của pivot tính theo df cắt -> đổi lại theo df gốc để lấy đúng giá/ngày
    off = len(df) - min(len(df), 500)
    for p in piv:
        p["i"] += off
    fib = fibonacci(df, piv)
    wy = wyckoff(df, f)
    return {"ok": True, "fib": fib, "wyckoff": wy,
            "pivots": [{"date": p["date"], "price": p["price"], "kind": p["kind"]} for p in piv[-8:]],
            "note": "Fibonacci và Wyckoff ở đây là công cụ quan sát theo quy tắc cố định, chưa được kiểm chứng thống kê "
                    "như phần backtest; đừng dùng đơn lẻ để vào lệnh."}

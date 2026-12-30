"""Chấm "vùng giá hấp dẫn" cho từng mã từ nến ngày: giá có đang ở gần hỗ trợ, chưa quá mua, xu hướng không gãy, tỷ lệ lời/lỗ ra sao.
Chỉ dựa trên giá và chỉ báo theo quy tắc; không phải lời khuyên đầu tư."""
from __future__ import annotations

import numpy as np
import pandas as pd

from backend.analysis import analytics
from backend.analysis import volsig


ENTRY_RR = 2.0     # lời/lỗ tối thiểu
ENTRY_UP = 5.0     # lợi nhuận tối thiểu tới kháng cự gần (%)


def _swings(h: np.ndarray, l: np.ndarray, k: int = 5, look: int = 260):
    n = len(h)
    hi, lo = [], []
    for i in range(max(k, n - look), n - k):
        if h[i] == h[i - k:i + k + 1].max():
            hi.append(h[i])
        if l[i] == l[i - k:i + k + 1].min():
            lo.append(l[i])
    return hi, lo


def _zone(levels: list[float], tol: float):
    """Gộp các đỉnh/đáy gần nhau thành vùng; trả về [(trung_bình, số_lần_chạm)]."""
    zs: list[list[float]] = []
    for p in sorted(levels):
        if zs and p - np.mean(zs[-1]) <= tol:
            zs[-1].append(p)
        else:
            zs.append([p])
    return [(float(np.mean(z)), len(z)) for z in zs]


def assess(df: pd.DataFrame, f: float = 1.0) -> dict | None:
    """df: nến ngày có cột date/open/high/low/close/volume; f: hệ số đưa về đơn vị hiển thị."""
    if df is None or len(df) < 80:
        return None
    c = df["close"].astype(float) * f
    h, l = df["high"].astype(float).to_numpy() * f, df["low"].astype(float).to_numpy() * f
    px = float(c.iloc[-1])
    if not px > 0:
        return None
    atr = float(analytics.atr(df["high"].astype(float) * f, df["low"].astype(float) * f, c).iloc[-1])
    if not atr > 0:
        atr = px * 0.02
    rsi = float(analytics.rsi(c).iloc[-1])
    n = len(c)
    m = lambda k: float(c.tail(k).mean()) if n >= k else None  # noqa: E731
    m20, m50, m200 = m(20), m(50), m(200)
    yr = c.tail(250)
    hi1, lo1 = float(max(h[-250:])), float(min(l[-250:]))
    pos = (px - lo1) / (hi1 - lo1) if hi1 > lo1 else 0.5
    tol = max(0.6 * atr, 0.006 * px)
    sh, sl = _swings(h, l)
    sup = next(((p, t) for p, t in sorted(_zone(sl, tol), reverse=True) if p <= px + 0.2 * atr), None)
    res = next(((p, t) for p, t in sorted(_zone(sh, tol)) if p > px + 0.2 * atr), None)
    stop = max(sup[0] - 0.3 * atr, px - 2 * atr) if sup else px - 2 * atr
    risk = px - stop
    rr = (res[0] - px) / risk if res and risk > 0 else None
    d_sup = (px - sup[0]) / atr if sup else None            # khoảng cách tới hỗ trợ, tính theo ATR
    slope50 = (m50 / float(c.iloc[-70:-50].mean()) - 1) if n >= 70 and m50 else 0.0
    if m200 and px < m200 and m50 and px < m50:
        trend = "giảm"
    elif m200 and px > m200 and m50 and px > m50:
        trend = "tăng"
    else:
        trend = "đi ngang"
    sc, why = 40.0, []
    if d_sup is not None:
        if d_sup <= 1.0:
            sc += 22; why.append(f"giá sát hỗ trợ {sup[0]:.2f} ({sup[1]} lần chạm)")
        elif d_sup <= 2.0:
            sc += 10; why.append(f"giá cách hỗ trợ {sup[0]:.2f} khoảng {d_sup:.1f} ATR")
        elif d_sup > 4:
            sc -= 6
    else:
        sc -= 8; why.append("không có vùng hỗ trợ rõ phía dưới")
    if trend == "tăng":
        sc += 15; why.append("xu hướng tăng (trên SMA50 và SMA200)")
    elif trend == "giảm":
        sc -= 25; why.append("xu hướng giảm (dưới SMA50 và SMA200): dễ bắt dao rơi")
    elif slope50 > 0.01:
        sc += 5
    if 30 <= rsi <= 50:
        sc += 12; why.append(f"RSI {rsi:.0f}: đã điều chỉnh, chưa quá bán")
    elif rsi < 30:
        sc += 4; why.append(f"RSI {rsi:.0f}: quá bán, chờ tín hiệu đảo chiều")
    elif rsi >= 70:
        sc -= 20; why.append(f"RSI {rsi:.0f}: quá mua")
    elif rsi >= 60:
        sc -= 6
    if rr is not None:
        if rr >= 2:
            sc += 18; why.append(f"lời/lỗ tiềm năng 1:{rr:.1f}")
        elif rr >= 1.5:
            sc += 10; why.append(f"lời/lỗ tiềm năng 1:{rr:.1f}")
        elif rr < 1:
            sc -= 15; why.append(f"lời/lỗ chỉ 1:{rr:.1f}: sát kháng cự")
    if pos <= 0.4:
        sc += 8
    elif pos >= 0.9:
        sc -= 8
    try:   # thanh khoản: giá trị khớp trung vị 20 phiên (tỷ đồng/phiên), tính theo đơn vị hiển thị (nghìn đồng)
        _tv = (c * df["volume"].astype(float)).tail(20)
        val20 = round(float(_tv.median()) * 1000 / 1e9, 2) if len(_tv) >= 10 and _tv.notna().sum() >= 10 else None
    except Exception:  # noqa: BLE001
        val20 = None
    try:   # dòng tiền / gom hàng theo khối lượng (mô tả, đã backtest bằng accum_bt.py)
        _h, _l, _o, _v = (df[k].astype(float) for k in ("high", "low", "open", "volume"))
        _rng = (_h - _l).replace(0, np.nan)
        _clv = ((df["close"].astype(float) - _l) - (_h - df["close"].astype(float))) / _rng
        _cmf = float(((_clv * _v).rolling(20).sum() / _v.rolling(20).sum()).iloc[-1])
        _dc = df["close"].astype(float).diff()
        _upv, _dnv = float(_v.where(_dc > 0, 0.0).tail(10).sum()), float(_v.where(_dc < 0, 0.0).tail(10).sum())
        _udv = _upv / _dnv if _dnv > 0 else None
        _vr = float(_v.iloc[-1] / _v.iloc[-21:-1].mean()) if _v.iloc[-21:-1].mean() > 0 else None
        _hi20 = float(_h.iloc[-21:-1].max())
        _gom = bool(_udv is not None and _udv >= 1.5 and _cmf > 0.05 and float(df["close"].iloc[-1]) >= 0.95 * _hi20)
        acc = {"cmf": round(_cmf, 3) if _cmf == _cmf else None, "udv": round(min(_udv, 9.99), 2) if _udv is not None else None,
               "vr": round(_vr, 2) if _vr is not None else None, "gom": _gom}
    except Exception:  # noqa: BLE001
        acc = None
    try:   # phiên giảm giá kèm khối lượng lớn: gom hàng hay wash out (không tính vào điểm)
        vs = volsig.read(df if f == 1.0 else df.assign(**{k: df[k].astype(float) * f for k in ("open", "high", "low", "close")}))
    except Exception:  # noqa: BLE001
        vs = None
    sc = int(max(0, min(100, round(sc))))
    if trend == "giảm":
        sc = min(sc, 49)      # xu hướng giảm: không bao giờ xếp là vùng hấp dẫn
    tag = "Hấp dẫn" if sc >= 65 else "Theo dõi" if sc >= 50 else "Chưa"
    up = (res[0] / px - 1) * 100 if res else None          # lợi nhuận tiềm năng tới kháng cự gần
    dn = (px - stop) / px * 100                             # rủi ro tới mức cắt lỗ gợi ý
    # "Điểm vào hợp lý, lợi nhuận cao": nhãn Hấp dẫn + không giảm + sát hỗ trợ + lời/lỗ >= 2 + lợi nhuận tới kháng cự >= 5% + RSI chưa nóng
    entry = bool(tag == "Hấp dẫn" and trend != "giảm" and d_sup is not None and d_sup <= 1.5 and (px / sup[0] - 1) <= 0.03
                 and rr is not None and rr >= ENTRY_RR and up is not None and up >= ENTRY_UP and rsi < 65)
    return {"sc": sc, "tag": tag, "px": round(px, 2), "sup": round(sup[0], 2) if sup else None, "res": round(res[0], 2) if res else None,
            "dSup": round((px / sup[0] - 1) * 100, 1) if sup else None, "dRes": round((res[0] / px - 1) * 100, 1) if res else None,
            "stop": round(stop, 2), "rr": round(rr, 1) if rr is not None else None, "rsi": round(rsi), "pos": round(pos * 100),
            "trend": trend, "why": why, "entry": entry, "val20": val20, "acc": acc, "vs": vs, "up": round(up, 1) if up is not None else None, "dn": round(dn, 1), "date": df["date"].iloc[-1].strftime("%d/%m")}

"""Hiệu suất giao dịch từ nhật ký (thật hoặc giả lập): lãi/lỗ đã chốt theo giá vốn bình quân, đường cong giá trị tài sản theo ngày và so với VN-Index.

Sự kiện: {"d": "YYYY-MM-DD", "s": mã, "side": "B"|"S", "q": số cổ, "p": giá (nghìn đồng như trên app)}.
Giá trị tài sản (NAV) = tiền mặt + giá trị các mã đang giữ theo giá đóng cửa. Tiền mặt ban đầu = `cap0` (đồng). Phí/thuế theo cài đặt.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

UNIT = 1000.0


def stats(events: list[dict], buy_fee: float, sell_fee: float, tax: float) -> dict:
    """Lãi/lỗ đã chốt theo giá vốn bình quân gia quyền (đã gồm phí mua trong giá vốn), thống kê thắng/thua, vị thế còn lại."""
    pos: dict[str, dict] = {}
    trades = []
    for e in sorted(events, key=lambda x: (x["d"], 0 if x["side"] == "B" else 1)):
        s, q, p = e["s"], int(e["q"]), float(e["p"])
        if q <= 0 or p <= 0:
            continue
        st = pos.setdefault(s, {"q": 0, "cost": 0.0})
        if e["side"] == "B":
            st["cost"] = (st["cost"] * st["q"] + p * (1 + buy_fee) * q) / (st["q"] + q)
            st["q"] += q
        else:
            qq = min(q, st["q"])
            if qq <= 0:
                continue
            pnl = qq * (p * (1 - sell_fee - tax) - st["cost"]) * UNIT
            trades.append({"d": e["d"], "s": s, "q": qq, "pnl": round(pnl), "pct": p * (1 - sell_fee - tax) / st["cost"] - 1})
            st["q"] -= qq
            if st["q"] == 0:
                st["cost"] = 0.0
    wins = [t["pnl"] for t in trades if t["pnl"] > 0]
    loss = [-t["pnl"] for t in trades if t["pnl"] <= 0]
    return {"trades": trades, "realized": int(sum(t["pnl"] for t in trades)), "n": len(trades), "win": (len(wins) / len(trades)) if trades else None,
            "avgWin": float(np.mean(wins)) if wins else None, "avgLoss": float(np.mean(loss)) if loss else None,
            "pf": (sum(wins) / sum(loss)) if loss and sum(loss) > 0 else None, "open": {k: v for k, v in pos.items() if v["q"] > 0}}


def equity_curve(events: list[dict], closes: dict[str, pd.Series], idx: pd.Series | None, cap0: float, buy_fee: float, sell_fee: float, tax: float) -> list[dict]:
    """NAV theo ngày giao dịch từ ngày sự kiện đầu tiên. closes: mã -> Series(giá đóng cửa, chỉ số là ngày). idx: VN-Index cùng dạng."""
    if not events or not (cap0 > 0):
        return []
    ev = sorted(events, key=lambda x: x["d"])
    first = pd.Timestamp(ev[0]["d"])
    if idx is not None and len(idx):
        dates = [d for d in idx.index if d >= first]
    else:
        dates = sorted({d for s in closes.values() for d in s.index if d >= first})
    if not dates:
        return []
    cash, hold, k = float(cap0), {}, 0
    out, last_px = [], {}
    base_idx = None
    for d in dates:
        while k < len(ev) and pd.Timestamp(ev[k]["d"]) <= d:
            e = ev[k]; k += 1
            q, p, s = int(e["q"]), float(e["p"]), e["s"]
            if q <= 0 or p <= 0:
                continue
            last_px[s] = p
            if e["side"] == "B":
                cash -= q * p * UNIT * (1 + buy_fee); hold[s] = hold.get(s, 0) + q
            else:
                qq = min(q, hold.get(s, 0))
                cash += qq * p * UNIT * (1 - sell_fee - tax); hold[s] = hold.get(s, 0) - qq
        val = 0.0
        for s, q in hold.items():
            if q <= 0:
                continue
            ser = closes.get(s)
            if ser is not None and d in ser.index:
                last_px[s] = float(ser.loc[d])
            val += q * last_px.get(s, 0.0) * UNIT
        nav = cash + val
        iv = float(idx.loc[d]) if idx is not None and d in idx.index else None
        if base_idx is None and iv:
            base_idx = iv
        out.append({"d": d.strftime("%Y-%m-%d"), "nav": nav / cap0 - 1, "idx": (iv / base_idx - 1) if iv and base_idx else None})
    return out

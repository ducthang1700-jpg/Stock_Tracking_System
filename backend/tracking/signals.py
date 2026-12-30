"""Nhật ký tín hiệu "Điểm vào hợp lý" và kiểm chứng: tín hiệu này sau đó thực tế ra sao?

- Ghi tín hiệu thật: mỗi ngày giao dịch, từ 14:30, nếu mã đang là "điểm vào hợp lý" thì lưu một dòng (giá, mục tiêu, cắt lỗ...).
- Kiểm chứng lịch sử: chạy lại đúng bộ lọc đó trên các nến đã qua, chỉ dùng dữ liệu tới ngày xét (không nhìn trước), rồi xem 5/10/20 phiên sau.
Giới hạn cần nói rõ: kết quả là lợi suất gộp (chưa trừ phí, thuế, trượt giá), ngưỡng bộ lọc do người viết chọn tay trên chính dữ liệu này
(nên có thiên lệch "chọn sau khi thấy"), và số tín hiệu thường ít. Không phải lời khuyên đầu tư."""
from __future__ import annotations

import json
import os
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from backend.paths import ROOT
from typing import Callable

import numpy as np
import pandas as pd

from backend.analysis import valuezone

DIR = Path(os.getenv("DNSE_DATA_DIR", str(ROOT / "data")))
LIVE = DIR / "signals.json"
BT = DIR / "signals_bt.json"
HORIZON = 20          # số phiên theo dõi tối đa
COOLDOWN = 10         # sau một tín hiệu, bỏ qua tín hiệu mới của cùng mã trong ngần này phiên (tránh đếm trùng một cú)
MAX_LIVE = 2000
MIN_N = 30            # dưới ngưỡng này kết luận không có ý nghĩa thống kê
VN = timezone(timedelta(hours=7))
_lock = threading.Lock()


def outcome(px: float, stop: float, target: float, h, l, c, i: int, horizon: int = HORIZON) -> dict:
    """Kết quả của tín hiệu tại nến i (giá vào = px, thường là đóng cửa nến i). Chỉ nhìn các nến SAU i.
    Chạm cắt lỗ trước (hoặc cùng nến với mục tiêu) -> tính lỗ (cách tính thận trọng)."""
    n = len(c)
    res = {"status": "open", "bars": 0, "ret5": None, "ret10": None, "ret20": None, "mfe": None, "mae": None, "r": None}
    last = min(n - 1, i + horizon)
    if last <= i:
        return res
    hi_run, lo_run = px, px
    for j in range(i + 1, last + 1):
        hi_run, lo_run = max(hi_run, float(h[j])), min(lo_run, float(l[j]))
        hit_stop, hit_tgt = float(l[j]) <= stop, float(h[j]) >= target
        if hit_stop or hit_tgt:
            res["status"], res["bars"] = ("loss" if hit_stop else "win"), j - i
            ex = stop if hit_stop else target
            res["exit"] = round(ex, 2)
            res["ret"] = ex / px - 1
            break
    else:
        res["bars"] = last - i
        if last - i >= horizon:
            res["status"] = "expired"
            res["ret"] = float(c[last]) / px - 1
    for k in (5, 10, 20):
        if i + k < n:
            res[f"ret{k}"] = float(c[i + k]) / px - 1
    res["mfe"], res["mae"] = hi_run / px - 1, lo_run / px - 1
    risk = px - stop
    if res.get("ret") is not None and risk > 0:
        res["r"] = (res["ret"] * px) / risk
    return res


def _sig_from(v: dict, date: str) -> dict:
    return {"date": date, "px": v["px"], "sc": v["sc"], "up": v["up"], "dn": v["dn"], "stop": v["stop"], "res": v["res"],
            "rr": v["rr"], "rsi": v["rsi"], "trend": v["trend"]}


def backtest_symbol(df: pd.DataFrame, bars: int = 400, cooldown: int = COOLDOWN, horizon: int = HORIZON) -> tuple[list[dict], dict]:
    """Trượt qua `bars` nến gần nhất; tại mỗi nến chỉ đưa vào bộ lọc dữ liệu tới nến đó. df đã ở đơn vị hiển thị."""
    n = len(df)
    c = df["close"].astype(float).to_numpy()
    h, l = df["high"].astype(float).to_numpy(), df["low"].astype(float).to_numpy()
    dates = df["date"].reset_index(drop=True)
    start = max(80, n - bars)
    out, nxt = [], 0
    for k in range(start, n - 1):
        if k < nxt:
            continue
        v = valuezone.assess(df.iloc[max(0, k + 1 - 600):k + 1], 1.0)
        if not v or not v["entry"] or v["res"] is None:
            continue
        s = _sig_from(v, pd.Timestamp(dates.iloc[k]).strftime("%Y-%m-%d"))
        s.update(outcome(s["px"], s["stop"], s["res"], h, l, c, k, horizon))
        out.append(s)
        nxt = k + cooldown
    base = {}
    for kk in (10, 20):
        r = c[kk:] / c[:-kk] - 1 if n > kk else np.array([])
        r = r[-(max(n - start, 1)):]
        base[f"b{kk}"] = float(np.mean(r)) if len(r) else None
    return out, base


def _mean(xs):
    xs = [x for x in xs if x is not None]
    return float(np.mean(xs)) if xs else None


def summarize(sigs: list[dict], bases: dict[str, dict] | None = None) -> dict:
    """sigs: danh sách tín hiệu có khoá 'sym'. bases: {sym: {b10, b20}} lợi suất nền cùng giai đoạn của từng mã."""
    n = len(sigs)
    st = {k: sum(1 for s in sigs if s.get("status") == k) for k in ("win", "loss", "expired", "open")}
    done = st["win"] + st["loss"] + st["expired"]
    out = {"n": n, **st, "resolved": done,
           "hit": (st["win"] / done) if done else None,                       # tỷ lệ chạm mục tiêu trước cắt lỗ
           "stopRate": (st["loss"] / done) if done else None,
           "avgR": _mean([s.get("r") for s in sigs if s.get("status") in ("win", "loss", "expired")]),
           "ret5": _mean([s.get("ret5") for s in sigs]), "ret10": _mean([s.get("ret10") for s in sigs]), "ret20": _mean([s.get("ret20") for s in sigs]),
           "mfe": _mean([s.get("mfe") for s in sigs if s.get("status") != "open"]), "mae": _mean([s.get("mae") for s in sigs if s.get("status") != "open"]),
           "lowN": n < MIN_N}
    if bases:
        for kk in (10, 20):
            xs = [bases[s["sym"]][f"b{kk}"] for s in sigs if s["sym"] in bases and bases[s["sym"]].get(f"b{kk}") is not None and s.get(f"ret{kk}") is not None]
            out[f"base{kk}"] = _mean(xs)
            out[f"edge{kk}"] = (out[f"ret{kk}"] - out[f"base{kk}"]) if out.get(f"ret{kk}") is not None and out[f"base{kk}"] is not None else None
    return out


# ---------------------------------------------------------------- tín hiệu thật (ghi hằng ngày)
def _load(p: Path):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {} if p is BT else []


def _save(p: Path, data) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, p)


def record_ok(now: datetime | None = None) -> bool:
    """Chỉ ghi khi là ngày thường và từ 14:30 giờ Việt Nam: giá lúc đó gần giá đóng cửa."""
    t = (now or datetime.now(VN)).astimezone(VN)
    return t.weekday() < 5 and (t.hour, t.minute) >= (14, 30)


def live_record(sym: str, v: dict | None, date_iso: str, now: datetime | None = None) -> bool:
    if not v or not v.get("entry") or v.get("res") is None or not record_ok(now):
        return False
    with _lock:
        rows = _load(LIVE)
        if any(r["sym"] == sym and r["date"] == date_iso for r in rows):
            return False
        rows.append({"sym": sym, **_sig_from(v, date_iso), "ts": int(time.time())})
        _save(LIVE, rows[-MAX_LIVE:])
    return True


def live_view(hist: dict[str, pd.DataFrame], factor: Callable[[str, pd.DataFrame], float]) -> list[dict]:
    """Các tín hiệu thật kèm kết quả cập nhật theo nến mới nhất (nếu có dữ liệu)."""
    with _lock:
        rows = _load(LIVE)
    out = []
    for r in rows:
        s = dict(r)
        df = hist.get(r["sym"])
        if df is not None and len(df):
            idx = np.where(df["date"].dt.strftime("%Y-%m-%d").to_numpy() == r["date"])[0]
            if len(idx):
                f = factor(r["sym"], df)
                s.update(outcome(r["px"], r["stop"], r["res"], df["high"].astype(float).to_numpy() * f, df["low"].astype(float).to_numpy() * f,
                                 df["close"].astype(float).to_numpy() * f, int(idx[0])))
        out.append(s)
    return out


def bt_load() -> dict:
    return _load(BT)


def bt_save(data: dict) -> None:
    _save(BT, data)

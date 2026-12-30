"""Theo dõi tín hiệu THỰC TẾ (forward test): mỗi ngày giao dịch ghi lại những mã app gợi ý (MUA, đang gom, dòng tiền vào) cùng toàn bộ mã đang theo dõi,
rồi chấm kết quả sau 5, 10, 20 phiên từ lịch sử giá thật. Khác backtest ở chỗ tín hiệu được ghi TRƯỚC khi biết kết quả.

Cách chấm: vào ở giá mở cửa phiên kế tiếp (cộng trượt giá), thoát ở giá đóng cửa sau h phiên, trừ phí mua/bán, thuế bán và trượt giá.
So với mức nền "all" (mọi mã theo dõi cùng ngày) và với VN-Index cùng kỳ. Dưới MIN_N lệnh thì không kết luận.
"""
from __future__ import annotations

import json
import os
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

from backend.paths import ROOT

import numpy as np
import pandas as pd

DIR = Path(os.getenv("DNSE_DATA_DIR", str(ROOT / "data")))
LOG = DIR / "fwd_log.json"
HORIZONS = (5, 10, 20)
BUY_FEE, SELL_FEE, SELL_TAX, SLIP = 0.0015, 0.0015, 0.001, 0.001
MIN_N = 30
CATS = ("mua", "gom", "dongtien")
CAT_NAMES = {"mua": "MUA (điểm vào theo quy tắc)", "gom": "Đang gom hàng", "dongtien": "Dòng tiền vào (CMF20 > 0,10)", "all": "Mọi mã theo dõi (mức nền)"}
VN = timezone(timedelta(hours=7))
_lock = threading.Lock()


def categorize(v: dict | None) -> list[str]:
    """Các nhóm một mã thuộc về hôm nay, theo cùng định nghĩa với trang Lệnh hôm nay và tab Dòng tiền."""
    if not v:
        return []
    out = []
    near = v.get("dSup") is not None and v["dSup"] <= 3
    if v.get("trend") != "giảm" and (v.get("entry") or (v.get("tag") == "Hấp dẫn" and near)):
        out.append("mua")
    a = v.get("acc") or {}
    if a.get("gom"):
        out.append("gom")
    if a.get("cmf") is not None and a["cmf"] > 0.1:
        out.append("dongtien")
    return out


def record_ok(now: datetime | None = None) -> bool:
    t = (now or datetime.now(VN)).astimezone(VN)
    return t.weekday() < 5 and (t.hour, t.minute) >= (14, 45)


def _load() -> dict:
    try:
        d = json.loads(LOG.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def record(day: str, vz: dict[str, dict | None], now: datetime | None = None) -> bool:
    """Ghi tín hiệu của ngày `day` (một lần mỗi ngày). vz: mã -> kết quả valuezone.assess."""
    if not record_ok(now) or not vz:
        return False
    with _lock:
        d = _load()
        if day in d:
            return False
        rec = {c: [] for c in CATS}
        rec["all"] = []
        for s, v in vz.items():
            if not v:
                continue
            rec["all"].append(s)
            for c in categorize(v):
                rec[c].append(s)
        d[day] = rec
        DIR.mkdir(parents=True, exist_ok=True)
        tmp = LOG.with_suffix(".tmp")
        tmp.write_text(json.dumps(d, ensure_ascii=False, sort_keys=True), encoding="utf-8")
        os.replace(tmp, LOG)
    return True


def _ret(df: pd.DataFrame, i: int, h: int) -> float | None:
    """Lợi suất ròng khi tín hiệu ở phiên i, vào mở cửa i+1, thoát đóng cửa i+1+h. None nếu chưa đủ nến."""
    e, x = i + 1, i + 1 + h
    if x >= len(df):
        return None
    o, c = df["open"].to_numpy(float), df["close"].to_numpy(float)
    if not (o[e] > 0 and c[x] > 0):
        return None
    entry = o[e] * (1 + SLIP)
    ex = c[x] * (1 - SLIP)
    return float(ex * (1 - SELL_FEE - SELL_TAX) / (entry * (1 + BUY_FEE)) - 1)


def evaluate(log: dict, hist: dict[str, pd.DataFrame], idx: pd.DataFrame | None) -> dict:
    pos = {s: {d.strftime("%Y-%m-%d"): i for i, d in enumerate(pd.to_datetime(df["date"]))} for s, df in hist.items() if df is not None and len(df)}
    ipos = {d.strftime("%Y-%m-%d"): i for i, d in enumerate(pd.to_datetime(idx["date"]))} if idx is not None and len(idx) else {}
    res: dict = {"days": len(log), "first": min(log) if log else None, "last": max(log) if log else None, "cats": {}}
    for h in HORIZONS:
        by = {c: [] for c in ("all",) + CATS}
        days_c = {c: set() for c in ("all",) + CATS}
        bench = {c: [] for c in CATS}
        for day, rec in log.items():
            for c in ("all",) + CATS:
                for s in rec.get(c, []):
                    df, i = hist.get(s), pos.get(s, {}).get(day)
                    if df is None or i is None:
                        continue
                    r = _ret(df, i, h)
                    if r is not None:
                        by[c].append((day, r))
                        days_c[c].add(day)
            ii = ipos.get(day)
            if ii is not None and idx is not None and ii + 1 + h < len(idx):
                ic = idx["close"].to_numpy(float)
                io = idx["open"].to_numpy(float) if "open" in idx else ic
                b = ic[ii + 1 + h] / io[ii + 1] - 1
                for c in CATS:
                    if rec.get(c):
                        bench[c].append(b)
        for c in ("all",) + CATS:
            rs = np.array([r for _, r in by[c]]) if by[c] else np.array([])
            base_days = days_c[c]
            base = np.array([r for d, r in by["all"] if d in base_days]) if base_days else np.array([])
            e = res["cats"].setdefault(c, {"name": CAT_NAMES[c], "h": {}})
            e["h"][str(h)] = {
                "n": int(len(rs)), "days": len(base_days),
                "mean": float(rs.mean()) if len(rs) else None, "win": float((rs > 0).mean()) if len(rs) else None,
                "median": float(np.median(rs)) if len(rs) else None,
                "base": float(base.mean()) if len(base) else None,
                "excess": float(rs.mean() - base.mean()) if len(rs) and len(base) else None,
                "idx": float(np.mean(bench[c])) if c in bench and bench[c] else None,
                "ok": bool(len(rs) >= MIN_N),
            }
    return res

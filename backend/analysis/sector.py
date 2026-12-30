"""So sánh một mã với trung bình ngành (các mã cùng ngành trong symbols.csv).

Số liệu ngành lấy từ lịch sử của các mã cùng ngành được nạp nền (tối đa vài mã mỗi ngành). Số mã ít thì "trung bình ngành"
chỉ mang tính tham khảo; kết quả luôn ghi số mã dùng để so sánh.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from backend.learning import models
from backend.analysis import risk
from backend.analysis import strategy

# (khoá, nhãn, true = càng cao càng tốt, định dạng)
METRICS = [
    ("tech", "Điểm kỹ thuật", True, "score"),
    ("council", "Điểm hội đồng mô hình", True, "score"),
    ("ret20", "Lợi suất 20 phiên", True, "pct"),
    ("ret60", "Lợi suất 60 phiên", True, "pct"),
    ("ret250", "Lợi suất 1 năm", True, "pct"),
    ("vol", "Biến động năm", False, "pct"),
    ("maxDD", "Sụt giảm tối đa 1 năm", False, "pct"),
    ("cvar95", "Tổn thất đuôi CVaR95", False, "pct"),
    ("riskScore", "Điểm rủi ro tổng hợp", False, "score"),
]


def metrics(df: pd.DataFrame, idx: pd.DataFrame | None = None) -> dict | None:
    if df is None or len(df) < 130:
        return None
    df = df.reset_index(drop=True)
    c = df["close"].astype(float)
    out: dict = {}
    try:
        out["tech"] = float(strategy.tech_score_series(df).iloc[-1])
    except Exception:  # noqa: BLE001
        out["tech"] = float("nan")
    try:
        ser = models.series(df, None, None)
        vals = [float(s.iloc[-1]) for k, s in ser.items() if s.iloc[-1] == s.iloc[-1]]
        out["council"] = float(np.mean(vals)) if vals else float("nan")
    except Exception:  # noqa: BLE001
        out["council"] = float("nan")
    out["ret20"] = float(c.iloc[-1] / c.iloc[-21] - 1)
    out["ret60"] = float(c.iloc[-1] / c.iloc[-61] - 1)
    out["ret250"] = float(c.iloc[-1] / c.iloc[max(0, len(c) - 251)] - 1)
    rp = risk.profile(df, idx)
    if rp.get("ok"):
        out.update({"vol": rp["volAnn"], "maxDD": rp["maxDD1y"], "cvar95": rp["cvar95"], "riskScore": rp["score"], "atrPct": rp["atrPct"]})
    return out


def compare(own: dict | None, peers: dict[str, dict], sector: str | None) -> dict:
    """Vị trí của mã trong ngành theo từng chỉ số: giá trị, trung vị ngành, xếp hạng phần trăm (cao = tốt hơn)."""
    if not sector:
        return {"ok": False, "message": "Mã này chưa có trong danh sách ngành (symbols.csv) nên chưa so sánh được với ngành."}
    if own is None:
        return {"ok": False, "sector": sector, "message": "Chưa đủ lịch sử của mã để so sánh với ngành."}
    peers = {k: v for k, v in peers.items() if v}
    if len(peers) < 2:
        return {"ok": False, "sector": sector, "n": len(peers),
                "message": f"Ngành {sector}: mới có {len(peers)} mã cùng ngành được nạp nên chưa đủ để so sánh (cần ≥ 2). App đang tải nền, thử lại sau ít phút."}
    rows = []
    for key, label, higher, fmt in METRICS:
        v = own.get(key)
        vals = np.array([p[key] for p in peers.values() if p.get(key) is not None and p[key] == p[key]], float)
        if v is None or v != v or len(vals) < 2:
            continue
        med, mean = float(np.median(vals)), float(vals.mean())
        better = float((vals < v).mean()) if higher else float((vals > v).mean())   # tỷ lệ mã trong ngành mà mã này tốt hơn
        rows.append({"key": key, "label": label, "fmt": fmt, "higherBetter": higher, "own": float(v), "median": med, "mean": mean,
                     "pctBetter": round(better, 3), "n": int(len(vals))})
    top = sorted(((s, p) for s, p in peers.items() if p.get("tech") == p.get("tech")), key=lambda t: -t[1]["tech"])
    table = [{"symbol": s, "tech": round(p["tech"], 0), "ret60": p.get("ret60"), "vol": p.get("vol"), "riskScore": p.get("riskScore")} for s, p in top]
    r60 = [p["ret60"] for p in peers.values() if p.get("ret60") is not None]
    return {"ok": True, "sector": sector, "n": len(peers), "rows": rows, "peers": table,
            "sectorRet60": float(np.median(r60)) if r60 else None,
            "note": f"So với {len(peers)} mã cùng ngành {sector} trong danh sách tham khảo. Ít mã nên trung bình ngành chỉ mang tính tham khảo."}

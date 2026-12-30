"""Điều chỉnh giá lịch sử theo sự kiện doanh nghiệp (cổ tức tiền/cổ phiếu, thưởng, chia tách, phát hành thêm).

Vì sao cần: nếu nến ngày không được điều chỉnh thì ngày giao dịch không hưởng quyền có "gap" giả,
làm méo SMA, RSI, backtest và học máy. App KHÔNG biết chắc DNSE đã điều chỉnh hay chưa, nên:
  1. dò những khoảng nhảy giá vượt biên độ sàn (không thể xảy ra nếu không có sự kiện) và báo "nghi vấn";
  2. cho người dùng xác nhận/nhập sự kiện với hệ số chính xác (máy tính trong giao diện);
  3. áp hệ số lên mọi giá trước ngày giao dịch không hưởng quyền: chấm điểm, chỉ báo, backtest, ML đều dùng chuỗi đã điều chỉnh.
Cổ tức tiền nhỏ hơn biên độ sàn (vd 3%) KHÔNG dò tự động được vì lẫn với biến động thật; phải nhập tay.
Cache trên đĩa luôn giữ giá thô; điều chỉnh chỉ áp khi nạp vào bộ nhớ nên gỡ sự kiện là về nguyên trạng.
"""
from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path

from backend.paths import ROOT

import pandas as pd

log = logging.getLogger("board")
DATA = Path(os.getenv("DNSE_DATA_DIR", str(ROOT / "data")))
STORE = DATA / "adjust.json"
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
BANDS = {"HOSE": 0.07, "HNX": 0.10, "UPCOM": 0.15}
KINDS = {"cash": "Cổ tức tiền", "stock": "Cổ tức/thưởng cổ phiếu", "rights": "Phát hành thêm", "split": "Chia/gộp cổ phiếu", "other": "Khác"}


def _read() -> dict:
    try:
        if STORE.exists():
            d = json.loads(STORE.read_text(encoding="utf-8"))
            return d if isinstance(d, dict) else {}
    except Exception as e:  # noqa: BLE001
        log.warning("Không đọc được %s: %s", STORE.name, e)
    return {}


def _write(d: dict) -> None:
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = STORE.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(STORE)


def events(sym: str) -> list[dict]:
    return sorted(_read().get(sym, {}).get("events", []), key=lambda e: e["date"])


def band(sym: str) -> str:
    b = _read().get(sym, {}).get("band", "HOSE")
    return b if b in BANDS else "HOSE"


def band_setting(sym: str) -> str | None:
    """Sàn do người dùng đặt tay cho mã (None nếu chưa đặt)."""
    b = _read().get(sym, {}).get("band")
    return b if b in BANDS else None


def set_band(sym: str, b: str) -> None:
    if b not in BANDS:
        raise ValueError("Sàn không hợp lệ")
    d = _read()
    d.setdefault(sym, {}).setdefault("events", [])
    d[sym]["band"] = b
    _write(d)


def add_event(sym: str, date: str, factor: float, kind: str = "other", note: str = "", src: str = "") -> None:
    if not DATE_RE.match(date or ""):
        raise ValueError("Ngày phải dạng YYYY-MM-DD")
    f = float(factor)
    if not (0.05 <= f <= 20) or abs(f - 1) < 1e-4:
        raise ValueError("Hệ số phải khác 1 và nằm trong 0,05–20")
    d = _read()
    s = d.setdefault(sym, {"events": []})
    kind = kind if kind in KINDS else "other"
    evs = [e for e in s.setdefault("events", []) if not (e["date"] == date and e["kind"] == kind)]   # cùng ngày có thể có cả tiền lẫn cổ phiếu
    evs.append({"date": date, "factor": round(f, 6), "kind": kind, "note": str(note)[:120], **({"src": src} if src else {})})
    s["events"] = sorted(evs, key=lambda e: e["date"])
    _write(d)


def del_event(sym: str, date: str, kind: str | None = None) -> None:
    d = _read()
    s = d.get(sym)
    if s:
        s["events"] = [e for e in s.get("events", []) if not (e["date"] == date and (kind is None or e["kind"] == kind))]
        _write(d)


# ---------------------------------------------------------------- đề xuất từ tin tức
PROP = DATA / "adjust_proposals.json"


def _read_props() -> dict:
    try:
        if PROP.exists():
            d = json.loads(PROP.read_text(encoding="utf-8"))
            return d if isinstance(d, dict) else {}
    except Exception as e:  # noqa: BLE001
        log.warning("Không đọc được %s: %s", PROP.name, e)
    return {}


def proposals(sym: str | None = None) -> list[dict]:
    out = [p for p in _read_props().values() if sym is None or p["sym"] == sym]
    return sorted(out, key=lambda p: (p["date"], p["id"]), reverse=True)


def merge_proposals(new: list[dict]) -> list[dict]:
    """Thêm đề xuất chưa có (giữ nguyên trạng thái của những đề xuất đã có). Trả về danh sách vừa thêm."""
    d = _read_props()
    added = []
    for p in new:
        if p["id"] not in d:
            d[p["id"]] = {**p, "status": "new", "note": ""}
            added.append(d[p["id"]])
    if added:
        cut = sorted(d.values(), key=lambda p: p["date"])[:-300]      # giữ tối đa 300 đề xuất
        for p in cut:
            d.pop(p["id"], None)
        _write_props(d)
    return added


def _write_props(d: dict) -> None:
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = PROP.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(PROP)


def set_proposal(pid: str, **kw) -> dict | None:
    d = _read_props()
    if pid not in d:
        return None
    d[pid].update(kw)
    _write_props(d)
    return d[pid]


def auto_enabled() -> bool:
    return bool(_read().get("_settings", {}).get("auto", True))


def set_auto(on: bool) -> None:
    d = _read()
    d.setdefault("_settings", {})["auto"] = bool(on)
    _write(d)


def apply(df: pd.DataFrame | None, evs: list[dict]) -> pd.DataFrame | None:
    """Nhân giá các phiên TRƯỚC ngày không hưởng quyền với hệ số (cộng dồn). Khối lượng giữ nguyên."""
    if df is None or df.empty or not evs:
        return df
    out = df.copy()
    dates = out["date"].dt.tz_localize(None) if getattr(out["date"].dt, "tz", None) is not None else out["date"]
    fac = pd.Series(1.0, index=out.index)
    for e in evs:
        fac[dates < pd.Timestamp(e["date"])] *= float(e["factor"])
    for c in ("open", "high", "low", "close"):
        out[c] = out[c] * fac
    return out


def detect(df: pd.DataFrame | None, sym: str, evs: list[dict] | None = None) -> list[dict]:
    """Những phiên có khoảng nhảy giá so với đóng cửa hôm trước vượt biên độ sàn (+0,5% dung sai) trên GIÁ THÔ."""
    if df is None or len(df) < 3:
        return []
    lim = BANDS[band(sym)] + 0.005
    done = {e["date"] for e in (evs if evs is not None else events(sym))}
    out = []
    d = df.reset_index(drop=True)
    for i in range(1, len(d)):
        pc, o, c = float(d.at[i - 1, "close"]), float(d.at[i, "open"]), float(d.at[i, "close"])
        if pc <= 0 or o <= 0:
            continue
        go, gc = o / pc - 1, c / pc - 1
        if abs(go) > lim or abs(gc) > lim:
            ds = pd.Timestamp(d.at[i, "date"]).strftime("%Y-%m-%d")
            out.append({"date": ds, "prevClose": pc, "open": o, "close": c, "gapOpen": go, "gapClose": gc,
                        "handled": ds in done, "impliedFactor": round(o / pc if abs(go) >= abs(gc) else c / pc, 4)})
    return out[-30:]


def summary(sym: str, raw: pd.DataFrame | None) -> dict:
    evs = events(sym)
    return {"type": "adjust", "symbol": sym, "band": band(sym), "bandPct": round(BANDS[band(sym)] * 100), "events": evs,
            "props": proposals(sym), "auto": auto_enabled(),
            "suspects": detect(raw, sym, evs), "kinds": KINDS, "rawBars": 0 if raw is None else len(raw)}

"""Danh sách mã tham khảo (tên, ngành) cho gợi ý khi gõ và so sánh theo ngành.

Nguồn: file symbols.csv đi kèm (do người dùng chỉnh được: cột symbol,name,sector,vn30). Danh sách chỉ mang tính tham khảo
và có thể lỗi thời (mã đổi tên/hủy niêm yết, ngành phân loại gần đúng); mã không có trong danh sách vẫn thêm được bình thường.
"""
from __future__ import annotations

import csv
import os
import unicodedata
from pathlib import Path

PATH = Path(os.getenv("DNSE_SYMBOLS_FILE", str(Path(__file__).parent / "symbols.csv")))
_ITEMS: list[dict] = []
_BY: dict[str, dict] = {}


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFD", s.replace("đ", "d").replace("Đ", "D"))
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower()


def load() -> None:
    _ITEMS.clear()
    _BY.clear()
    try:
        with open(PATH, encoding="utf-8", newline="") as f:
            for i, r in enumerate(csv.DictReader(f)):
                s = (r.get("symbol") or "").strip().upper()
                if not s or s in _BY:
                    continue
                it = {"symbol": s, "name": (r.get("name") or "").strip(), "sector": (r.get("sector") or "").strip(),
                      "vn30": (r.get("vn30") or "0").strip() == "1", "pos": i}
                it["_n"] = _norm(it["name"])
                _ITEMS.append(it)
                _BY[s] = it
    except OSError:
        pass


load()


def info(sym: str) -> dict | None:
    it = _BY.get(sym.upper())
    return None if it is None else {k: v for k, v in it.items() if not k.startswith("_") and k != "pos"}


def sector_of(sym: str) -> str | None:
    it = _BY.get(sym.upper())
    return it["sector"] if it else None


def peers(sym: str, limit: int = 10) -> list[str]:
    """Các mã cùng ngành (không gồm chính nó), ưu tiên VN30 rồi theo thứ tự trong file (xấp xỉ thanh khoản)."""
    sec = sector_of(sym)
    if not sec:
        return []
    cand = [x for x in _ITEMS if x["sector"] == sec and x["symbol"] != sym.upper()]
    cand.sort(key=lambda x: (not x["vn30"], x["pos"]))
    return [x["symbol"] for x in cand[:limit]]


def suggest(q: str, limit: int = 8) -> list[dict]:
    """Gợi ý theo tiền tố mã trước, rồi chứa trong mã, rồi theo tên công ty/ngành (không phân biệt dấu)."""
    q = (q or "").strip()
    if not q:
        return []
    qs, qn = q.upper(), _norm(q)
    scored = []
    for it in _ITEMS:
        s = it["symbol"]
        if s == qs:
            r = 0
        elif s.startswith(qs):
            r = 1
        elif qs in s:
            r = 2
        elif it["_n"].startswith(qn) or any(w.startswith(qn) for w in it["_n"].split()):
            r = 3
        elif qn in it["_n"] or qn in _norm(it["sector"]):
            r = 4
        else:
            continue
        scored.append((r, not it["vn30"], it["pos"], it))
    scored.sort(key=lambda t: t[:3])
    return [{k: v for k, v in t[3].items() if not k.startswith("_") and k != "pos"} for t in scored[:limit]]

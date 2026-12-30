"""Tìm sự kiện doanh nghiệp ảnh hưởng giá (cổ tức tiền, cổ tức/thưởng cổ phiếu, quyền mua, chia tách) trong tin tức.

Chỉ ĐỀ XUẤT: tin có thể sai, thiếu hoặc mơ hồ nên mỗi đề xuất ghi mức tin cậy và những gì còn thiếu. Việc tự áp dụng
(adjust_auto trong insight.py) chỉ xảy ra khi giá thật trong lịch sử cũng cho thấy đúng cú nhảy tương ứng.
"""
from __future__ import annotations

import hashlib
import re
from datetime import date, datetime, timedelta, timezone

VN = timezone(timedelta(hours=7))
SEP = r"[/\-.]"
D = rf"(\d{{1,2}}){SEP}(\d{{1,2}})(?:{SEP}(\d{{2,4}}))?"
D2 = r"(\d{1,2})\s*tháng\s*(\d{1,2})(?:\s*(?:năm)?\s*(\d{4}))?"
GAP = r"[^\d]{0,45}?"
RX_EX = [re.compile(rf"(?:giao dịch không hưởng quyền|gdkhq|không hưởng quyền){GAP}(?:{D}|{D2})"),]
RX_RECORD = [re.compile(rf"(?:đăng ký cuối cùng|đkcc|chốt (?:danh sách|quyền)|ngày chốt){GAP}(?:{D}|{D2})"),]
RX_KIND = [
    ("stock", re.compile(r"cổ tức bằng cổ phiếu|cổ phiếu thưởng|thưởng (?:bằng )?cổ phiếu|chia thưởng|phát hành cổ phiếu (?:để )?(?:trả cổ tức|thưởng)")),
    ("cash", re.compile(r"cổ tức bằng tiền|bằng tiền|cổ tức tiền|trả cổ tức|chi trả cổ tức|tạm ứng cổ tức|đồng\s*/\s*(?:cp|cổ phiếu|cổ phần)")),
    ("rights", re.compile(r"quyền mua|phát hành thêm|chào bán cho cổ đông hiện hữu|cổ đông hiện hữu")),
    ("split", re.compile(r"chia tách cổ phiếu|tách cổ phiếu|gộp cổ phiếu")),
]
RX_VND = re.compile(r"(\d[\d.,]*)\s*(?:đồng|đ|vnd)\s*/\s*(?:cp|cổ phiếu|cổ phần)")
RX_PCT = re.compile(r"tỷ lệ(?: thực hiện)?\s*:?\s*(\d+(?:[.,]\d+)?)\s*%")
RX_RATIO = re.compile(r"(\d+)\s*:\s*(\d+)")
RX_PRICE = re.compile(r"giá (?:phát hành|chào bán)[^\d]{0,25}(\d[\d.,]*)\s*(?:đồng|đ|vnd)")
PAR = 10_000.0     # mệnh giá phổ biến của cổ phiếu Việt Nam; dùng để đổi "% cổ tức tiền" ra đồng/cp (cần xác nhận)


def _num(t: str) -> float | None:
    t = t.strip().rstrip(".,")
    if not t:
        return None
    if "." in t and "," in t:
        t = t.replace(".", "").replace(",", ".") if t.rfind(",") > t.rfind(".") else t.replace(",", "")
    elif "." in t:
        t = t.replace(".", "") if re.fullmatch(r"\d{1,3}(\.\d{3})+", t) else t
    elif "," in t:
        t = t.replace(",", "") if re.fullmatch(r"\d{1,3}(,\d{3})+", t) else t.replace(",", ".")
    try:
        return float(t)
    except ValueError:
        return None


def _date(m: re.Match, pub: date) -> date | None:
    g = [x for x in m.groups() if x is not None]
    # nhóm: (d, m, y?) từ D hoặc (d, m, y?) từ D2; lấy 2-3 số đầu tiên khác None theo thứ tự
    nums = [int(x) for x in g]
    if len(nums) < 2:
        return None
    d, mo = nums[0], nums[1]
    y = nums[2] if len(nums) > 2 else None
    if y is not None and y < 100:
        y += 2000
    try:
        if y is None:
            y = pub.year
            cand = date(y, mo, d)
            if (pub - cand).days > 120:          # tin cuối năm nói về ngày đầu năm sau
                cand = date(y + 1, mo, d)
            return cand
        return date(y, mo, d)
    except ValueError:
        return None


def prev_business_day(d: date) -> date:
    d -= timedelta(days=1)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def _first(rxs, t: str, pub: date):
    for rx in rxs:
        for m in rx.finditer(t):
            dt = _date(m, pub)
            if dt:
                return dt
    return None


def parse(title: str, summary: str, ts: float, syms: list[str]) -> list[dict]:
    """Trả về các đề xuất điều chỉnh từ một tin. Chỉ nhận mã xuất hiện ngay trong tiêu đề (tránh tin tổng hợp nhiều mã)."""
    blob = f"{title}. {summary or ''}"
    low = blob.lower()
    pub = datetime.fromtimestamp(ts, VN).date()
    ex = _first(RX_EX, low, pub)
    basis = "GDKHQ"
    if ex is None:
        rec = _first(RX_RECORD, low, pub)
        if rec is None:
            return []
        ex, basis = prev_business_day(rec), "ĐKCC lùi 1 ngày làm việc"
    head = title.upper()
    mine = [s for s in syms if re.search(rf"(?<![A-Z0-9]){re.escape(s)}(?![A-Z0-9])", head)]
    if not mine:
        return []
    kinds = [k for k, rx in RX_KIND if rx.search(low)]
    # "cổ tức bằng cổ phiếu" cũng chứa "cổ tức": không tính là tiền mặt nếu không có dấu hiệu tiền
    if "stock" in kinds and "cash" in kinds and not re.search(r"bằng tiền|tiền mặt|đồng\s*/\s*(?:cp|cổ phiếu)", low):
        kinds.remove("cash")
    out = []
    for kind in kinds[:2]:
        p: dict = {"kind": kind}
        conf, missing = "cao", []
        if kind == "cash":
            m = RX_VND.search(low)
            v = _num(m.group(1)) if m else None
            if v and v >= 100:
                p["vnd"] = v
            else:
                m = RX_PCT.search(low)
                pc = _num(m.group(1)) if m else None
                if pc and 0 < pc <= 100:
                    p["vnd"] = pc / 100 * PAR
                    conf = "trung bình"
                    missing.append(f"đổi {pc:g}% sang tiền theo mệnh giá 10.000đ")
                else:
                    continue
        elif kind in ("stock", "split"):
            m = RX_PCT.search(low)
            pc = _num(m.group(1)) if m else None
            if kind == "stock":
                if pc and 0 < pc <= 300:
                    p["pct"] = pc
                else:
                    m = RX_RATIO.search(low)
                    if not m or int(m.group(1)) == 0:
                        continue
                    p["pct"] = int(m.group(2)) / int(m.group(1)) * 100
                    conf = "trung bình"
            else:
                m = RX_RATIO.search(low)
                if not m or int(m.group(1)) == 0 or int(m.group(2)) == 0:
                    continue
                p["ratio"] = int(m.group(2)) / int(m.group(1))     # 1 cp cũ thành bao nhiêu cp mới
                conf = "trung bình"
        else:   # rights
            m = RX_RATIO.search(low)
            if not m or int(m.group(1)) == 0:
                continue
            p["q"] = int(m.group(2)) / int(m.group(1))
            pm = RX_PRICE.search(low)
            pr = _num(pm.group(1)) if pm else None
            if pr:
                p["price"] = pr
                conf = "trung bình"
            else:
                conf = "thấp"
                missing.append("thiếu giá phát hành")
        for s in mine[:1]:
            pid = hashlib.sha1(f"{s}|{ex.isoformat()}|{kind}".encode()).hexdigest()[:12]
            out.append({"id": pid, "sym": s, "kind": kind, "date": ex.isoformat(), "basis": basis, "params": p, "confidence": conf,
                        "missing": missing, "title": title[:200], "ts": ts})
    return out

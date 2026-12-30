"""Tin tức thị trường (RSS công khai) + ước lượng tác động lên cổ phiếu.

CHỈ đọc tin. Không gọi API giao dịch nào.

Quy trình
  1. Đọc nhiều nguồn RSS (cấu hình bằng biến môi trường NEWS_FEEDS="Tên|URL,Tên|URL"; mặc định gồm CafeF, VnExpress, Vietstock).
     Nguồn nào lỗi chỉ bị đánh dấu lỗi trên giao diện, không ảnh hưởng nguồn khác. URL mặc định CHƯA được kiểm chứng
     trên máy bạn: nếu nguồn lỗi, hãy đặt NEWS_FEEDS trong .env.
  2. Gắn tin với mã (mã viết hoa đúng từ, hoặc tên doanh nghiệp trong symbols.csv) và với ngành (tên ngành).
  3. Chấm cảm xúc bằng từ điển từ khóa tiếng Việt/Anh (có xử lý phủ định) và phân loại sự kiện.
     ĐÂY LÀ PHƯƠNG PHÁP THÔ: chỉ nhìn từ khóa, không hiểu ngữ cảnh, không biết tin đã được thị trường "biết trước" hay chưa.
  4. Đo PHẢN ỨNG GIÁ THỰC TẾ sau tin (so với VN-Index) từ lịch sử giá, và tổng hợp theo loại cảm xúc từ các tin đã lưu.
     Số tin đã lưu ban đầu rất ít nên thống kê chỉ có ý nghĩa sau nhiều tuần chạy.
"""
from __future__ import annotations

import asyncio
import hashlib
import html as _html
import json
import logging
import os
import re
import time
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from pathlib import Path

from backend.paths import ROOT

import numpy as np
import pandas as pd

from backend.feeds import symbols

log = logging.getLogger("news")

DEFAULT_FEEDS = [
    ("CafeF · Chứng khoán", "https://cafef.vn/thi-truong-chung-khoan.rss"),
    ("CafeF · Doanh nghiệp", "https://cafef.vn/doanh-nghiep.rss"),
    ("VnExpress · Kinh doanh", "https://vnexpress.net/rss/kinh-doanh.rss"),
    ("Vietstock · Cổ phiếu", "https://vietstock.vn/830/chung-khoan/co-phieu.rss"),
    ("Vietstock EN · Stocks", "https://en.vietstock.vn/36/vietnam-stocks.rss"),
    ("Vietstock EN · Companies", "https://en.vietstock.vn/52011/vietnam-companies.rss"),
]
POLL_SECONDS = max(60, int(os.getenv("NEWS_POLL", "180") or 180))
KEEP_DAYS = 14
MAX_ITEMS = 900
MAX_BYTES = 3_000_000
STORE = Path(os.getenv("NEWS_STORE", str(ROOT / ".cache" / "news.json")))
TZ_VN = 7 * 3600

# Từ viết hoa 3 chữ cái trùng mã nhưng KHÔNG phải mã trong tin tức
STOP_TICKERS = {"CEO", "CFO", "USD", "VND", "GDP", "CPI", "PMI", "EPS", "ETF", "IPO", "FED", "ECB", "VAT", "ESG", "TTCK", "HOSE", "HNX",
                "UPCOM", "OTC", "EVN", "SBV", "NHNN", "WTO", "IMF", "EUR", "JPY", "CNY", "OPEC", "NFT", "AI", "FDI", "ODA", "BOT", "PPP",
                "QDII", "ROE", "ROA", "NIM", "NPL", "CAR", "LDR", "TPCP", "EBITDA", "KQKD", "ĐHCĐ", "HĐQT", "BCTC", "UBCK", "SSC", "VSD",
                "TTCP", "DNNN", "SXKD", "VNĐ", "KCN", "BĐS", "CTCP", "TNHH", "VPS", "FTSE", "MSCI", "NYSE", "CNBC"}
# vài mã trùng từ thông dụng: chỉ nhận khi đứng riêng và viết hoa (đã đúng) nhưng cẩn thận với "ONE", "ALL"…
STOP_TICKERS |= {"ALL", "ONE", "TOP", "NEW", "AND", "FOR", "THE", "CAN", "ARE", "NOW", "TAX", "WAR", "OIL"}


# ------------------------------------------------------------------ làm sạch / đọc RSS
_TAG = re.compile(r"<[^>]+>")
_WS = re.compile(r"\s+")


def clean(text: str, limit: int = 400) -> str:
    t = _html.unescape(_TAG.sub(" ", text or ""))
    t = _WS.sub(" ", t).strip()
    return t[:limit]


def _ts(s: str | None) -> float | None:
    if not s:
        return None
    s = s.strip()
    if re.search(r"(?:^|\s)[-+]0000$", s):   # RFC 2822: "-0000" nghĩa là UTC (formatdate của Python, một số feed)
        try:
            return parsedate_to_datetime(s[:-5].strip() + " +0000").timestamp()
        except Exception:  # noqa: BLE001
            pass
    try:
        dt = parsedate_to_datetime(s)
        if dt.tzinfo is None:
            return dt.timestamp() - TZ_VN   # RSS không ghi múi giờ: coi là giờ Việt Nam
        return dt.timestamp()
    except Exception:  # noqa: BLE001
        pass
    try:
        t = pd.Timestamp(s)
        if t.tzinfo is None:
            return t.timestamp() - TZ_VN
        return t.timestamp()
    except Exception:  # noqa: BLE001
        return None


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower()


def parse_feed(text: str, source: str, now: float | None = None) -> list[dict]:
    """RSS 2.0 hoặc Atom. Trả về danh sách tin thô (title, link, ts, summary, source)."""
    now = now or time.time()
    text = (text or "").lstrip("﻿ \r\n\t")
    if not text.startswith("<"):
        raise ValueError("phản hồi không phải XML (có thể bị chặn hoặc đổi địa chỉ)")
    root = ET.fromstring(text.encode("utf-8", "replace"))
    out: list[dict] = []
    for el in root.iter():
        if _local(el.tag) not in ("item", "entry"):
            continue
        d: dict[str, str] = {}
        for ch in el:
            k = _local(ch.tag)
            if k == "link":
                d["link"] = (ch.attrib.get("href") or ch.text or "").strip() or d.get("link", "")
            elif k in ("title", "description", "summary", "content", "pubdate", "published", "updated", "date", "encoded"):
                d.setdefault(k, ch.text or "")
        title = clean(d.get("title", ""), 300)
        link = d.get("link", "").strip()
        if not title or not link:
            continue
        ts = _ts(d.get("pubdate") or d.get("published") or d.get("updated") or d.get("date")) or now
        summ = clean(d.get("description") or d.get("summary") or d.get("content") or d.get("encoded") or "", 400)
        out.append({"title": title, "link": link, "ts": float(min(ts, now + 600)), "summary": summ, "source": source})
    if not out:
        raise ValueError("không tìm thấy bài viết trong nguồn")
    return out


# ------------------------------------------------------------------ cảm xúc / phân loại
# (cụm từ, trọng số). Khớp trên chữ thường. Đây là từ điển thô để xếp loại, KHÔNG phải mô hình hiểu ngữ nghĩa.
POS = [("lợi nhuận tăng", 2), ("lãi tăng", 2), ("tăng trưởng", 1), ("lãi kỷ lục", 3), ("kỷ lục", 1.5), ("vượt kế hoạch", 2.5), ("vượt kỳ vọng", 2.5),
       ("hoàn thành vượt", 2), ("cổ tức", 1), ("chia thưởng", 1.5), ("cổ phiếu thưởng", 1.5), ("mua vào", 1), ("mua ròng", 1.5), ("tăng mua", 1.5),
       ("nâng dự báo", 2), ("nâng mục tiêu", 2), ("khuyến nghị mua", 2), ("tăng giá", 1), ("bứt phá", 1.5), ("hồi phục", 1.2), ("phục hồi", 1.2),
       ("hưởng lợi", 1.5), ("trúng thầu", 2), ("ký hợp đồng", 1.5), ("ký kết", 1), ("hợp tác chiến lược", 1.5), ("mở rộng", 0.8), ("đột phá", 1.5),
       ("được chấp thuận", 1.5), ("được cấp phép", 1.5), ("nâng hạng", 2), ("triển vọng tích cực", 2), ("tích cực", 1), ("khởi sắc", 1.2),
       ("thành công", 1), ("mua lại cổ phiếu", 1.5), ("tăng vốn thành công", 1), ("lãi suất giảm", 1), ("hạ lãi suất", 1.2),
       ("record profit", 3), ("profit up", 2), ("profit rises", 2), ("beats", 2), ("upgrade", 1.5), ("dividend", 1), ("net buying", 1.5), ("wins contract", 2), ("surge", 1.2)]
NEG = [("lợi nhuận giảm", 2), ("lãi giảm", 2), ("sụt giảm", 1.8), ("giảm mạnh", 1.5), ("lỗ", 2), ("báo lỗ", 2.5), ("lỗ ròng", 2.5), ("thua lỗ", 2.5),
       ("bán ra", 1), ("bán ròng", 1.5), ("bán tháo", 2), ("thoái vốn", 1), ("đăng ký bán", 1.2), ("xử phạt", 2.5), ("vi phạm", 2), ("thanh tra", 1.5),
       ("khởi tố", 3), ("bắt tạm giam", 3), ("bị bắt", 3), ("điều tra", 2), ("nợ xấu", 1.8), ("hủy niêm yết", 3), ("cảnh báo", 1.2), ("đình chỉ", 2.5),
       ("kiểm soát đặc biệt", 3), ("tạm ngừng", 1.5), ("giảm giá", 1), ("lao dốc", 2), ("giảm sâu", 1.8), ("pha loãng", 1.5), ("phát hành thêm", 0.8),
       ("chậm trả", 2.5), ("mất khả năng", 2.5), ("rủi ro", 0.8), ("tiêu cực", 1), ("áp lực", 0.8), ("hạ dự báo", 2), ("hạ mục tiêu", 2),
       ("khuyến nghị bán", 2), ("hạ hạng", 2), ("không đạt kế hoạch", 2.5), ("thiếu hụt", 1), ("đình công", 1.5), ("cháy", 1.5), ("sự cố", 1.5),
       ("tăng lãi suất", 1.2), ("nâng lãi suất", 1.2), ("thuế quan", 1), ("thuế đối ứng", 1.5),
       ("loss", 2), ("net loss", 2.5), ("profit falls", 2), ("profit drops", 2), ("plunge", 2), ("downgrade", 1.5), ("net selling", 1.5), ("fine", 1.2), ("probe", 1.5), ("default", 2.5)]
NEGATORS = ("không", "chưa", "hạn chế", "khó", "chẳng", "no ", "not ", "without")

CATS = [
    ("Kết quả kinh doanh", r"lợi nhuận|doanh thu|kết quả kinh doanh|lãi ròng|\bquý [1-4i]+\b|earnings|profit|revenue|kqkd|báo lỗ|lỗ ròng"),
    ("Cổ tức & cổ phiếu thưởng", r"cổ tức|chia thưởng|cổ phiếu thưởng|dividend|bonus share"),
    ("Phát hành & huy động vốn", r"phát hành|chào bán|tăng vốn|huy động vốn|trái phiếu|private placement|capital increase|bond issu"),
    ("Giao dịch cổ đông lớn/nội bộ", r"cổ đông lớn|người nội bộ|đăng ký (mua|bán)|thoái vốn|insider|major shareholder|bán ra cổ phiếu|mua vào cổ phiếu"),
    ("Pháp lý & vi phạm", r"xử phạt|vi phạm|khởi tố|thanh tra|bắt tạm giam|bị bắt|kiểm soát đặc biệt|đình chỉ|hủy niêm yết|điều tra|probe|fined"),
    ("M&A, hợp tác, hợp đồng", r"sáp nhập|thâu tóm|mua lại|m&a|hợp tác|ký kết|trúng thầu|hợp đồng|acquisition|merger|contract"),
    ("Vĩ mô & chính sách", r"lãi suất|tỷ giá|lạm phát|gdp|ngân hàng nhà nước|\bfed\b|chính sách|\bthuế\b|tín dụng|\bcpi\b|nghị định|thông tư|interest rate|inflation"),
    ("Thị trường chung", r"vn-?index|thị trường chứng khoán|khối ngoại|thanh khoản|nâng hạng|ftse|msci"),
    ("Hàng hóa & quốc tế", r"giá dầu|giá vàng|giá thép|giá gạo|giá cà phê|xuất khẩu|nhập khẩu|thuế quan|thuế đối ứng|trung quốc|\bmỹ\b|tariff|oil price"),
]
CAT_NOTE = {
    "Kết quả kinh doanh": "Thường là loại tin có phản ứng giá rõ nhất, nhưng điều quan trọng là so với KỲ VỌNG của thị trường, không chỉ tăng hay giảm.",
    "Cổ tức & cổ phiếu thưởng": "Giá thường điều chỉnh về ngày giao dịch không hưởng quyền; tin có thể đã được phản ánh từ trước.",
    "Phát hành & huy động vốn": "Phát hành thêm có thể pha loãng cổ phiếu; huy động để đầu tư hiệu quả có thể là tích cực. Cần xem mục đích và giá phát hành.",
    "Giao dịch cổ đông lớn/nội bộ": "Người nội bộ mua thường được xem là tín hiệu tốt hơn người nội bộ bán, nhưng bán có thể vì lý do cá nhân.",
    "Pháp lý & vi phạm": "Thường gây áp lực giá mạnh và kéo dài do rủi ro niềm tin; mức ảnh hưởng tùy quy mô vi phạm.",
    "M&A, hợp tác, hợp đồng": "Ảnh hưởng tùy quy mô hợp đồng so với doanh thu doanh nghiệp và việc tin đã lộ trước hay chưa.",
    "Vĩ mô & chính sách": "Tác động lên cả ngành (lãi suất, tỷ giá, tín dụng) hơn là một mã riêng lẻ.",
    "Thị trường chung": "Tác động lên tâm lý chung; các mã beta cao biến động mạnh hơn.",
    "Hàng hóa & quốc tế": "Tác động lên các ngành nhạy với giá hàng hóa/xuất khẩu.",
}
# Quy tắc định tính (kiến thức chung, KHÔNG phải thống kê rút ra từ dữ liệu của bạn)
MACRO = [
    (r"(tăng|nâng)[^.]{0,30}lãi suất|lãi suất[^.]{0,25}(tăng|tăng mạnh|neo cao)", "Lãi suất tăng", -1,
     ["Bất động sản", "Chứng khoán", "Xây dựng và hạ tầng"], "Chi phí vốn tăng thường gây áp lực lên bất động sản, chứng khoán; ngân hàng có thể tăng biên lãi nhưng rủi ro nợ xấu cũng tăng."),
    (r"(giảm|hạ)[^.]{0,30}lãi suất|lãi suất[^.]{0,25}(giảm|hạ)", "Lãi suất giảm", 1,
     ["Bất động sản", "Chứng khoán", "Xây dựng và hạ tầng", "Ngân hàng"], "Chi phí vốn giảm thường hỗ trợ bất động sản, chứng khoán và nhu cầu tín dụng."),
    (r"tỷ giá[^.]{0,25}(tăng|vượt|căng thẳng)|usd/vnd[^.]{0,20}tăng", "Tỷ giá USD tăng", -1,
     ["Hàng không và vận tải", "Hóa chất và phân bón"], "Doanh nghiệp vay nợ/nhập khẩu bằng USD bị lỗ tỷ giá; nhóm xuất khẩu (thủy sản, dệt may) có thể được lợi."),
    (r"giá dầu[^.]{0,20}(tăng|leo)|oil price[^.]{0,20}(rise|jump)", "Giá dầu tăng", 1,
     ["Dầu khí"], "Nhóm dầu khí thượng nguồn thường được lợi; hàng không, vận tải chịu chi phí nhiên liệu cao hơn."),
    (r"giá dầu[^.]{0,20}(giảm|lao dốc|rơi)|oil price[^.]{0,20}(fall|drop)", "Giá dầu giảm", -1,
     ["Dầu khí"], "Nhóm dầu khí thượng nguồn thường chịu áp lực; hàng không, vận tải được giảm chi phí."),
    (r"giá thép[^.]{0,20}(tăng|tăng mạnh)|thép[^.]{0,20}(tăng giá)", "Giá thép tăng", 1,
     ["Thép và vật liệu"], "Biên lợi nhuận nhóm thép thường cải thiện nếu giá đầu ra tăng nhanh hơn giá nguyên liệu."),
    (r"thuế đối ứng|thuế quan|tariff", "Thuế quan/hàng rào thương mại", -1,
     ["Thủy sản", "Dệt may và da giày", "Công nghệ và viễn thông"], "Nhóm xuất khẩu sang thị trường áp thuế thường bị ảnh hưởng tiêu cực."),
    (r"tín dụng[^.]{0,25}(tăng|tăng trưởng)|nới (room|hạn mức) tín dụng", "Tín dụng tăng trưởng", 1,
     ["Ngân hàng", "Bất động sản", "Chứng khoán"], "Tăng trưởng tín dụng thường hỗ trợ thu nhập lãi của ngân hàng và dòng tiền vào thị trường."),
    (r"nâng hạng thị trường|ftse russell[^.]{0,40}nâng|msci[^.]{0,30}nâng", "Nâng hạng thị trường", 1,
     ["Chứng khoán", "Ngân hàng"], "Kỳ vọng dòng vốn ngoại thường hỗ trợ nhóm vốn hóa lớn và chứng khoán; thường đã được phản ánh một phần trước."),
]


def sentiment(text: str) -> tuple[float, list[str]]:
    """Điểm cảm xúc -1..+1 và các cụm từ khóa đã khớp."""
    t = " " + (text or "").lower() + " "
    pos = neg = 0.0
    hits: list[str] = []
    for lex, sign in ((POS, 1), (NEG, -1)):
        for ph, w in lex:
            for m in re.finditer(r"(?<![\wÀ-ỹ])" + re.escape(ph) + r"(?![\wÀ-ỹ])", t):
                pre = t[max(0, m.start() - 14):m.start()]
                neg_ctx = any(n in pre for n in NEGATORS)
                s = (-sign if neg_ctx else sign) * w * (0.7 if neg_ctx else 1.0)
                if s > 0:
                    pos += s
                else:
                    neg += -s
                hits.append(("−" if neg_ctx else "") + ph)
                break
    tot = pos + neg
    if tot == 0:
        return 0.0, []
    score = (pos - neg) / (tot + 1.5)       # +1.5: tin ít từ khóa không bị đẩy lên cực trị
    return float(max(-1.0, min(1.0, score))), hits[:6]


def label_of(score: float) -> str:
    return "Tích cực" if score >= 0.25 else "Tiêu cực" if score <= -0.25 else "Trung tính"


def categorize(text: str) -> list[str]:
    t = (text or "").lower()
    return [n for n, rx in CATS if re.search(rx, t)][:3]


def macro_effects(text: str) -> list[dict]:
    t = (text or "").lower()
    out = []
    for rx, topic, direction, sectors, note in MACRO:
        if re.search(rx, t):
            out.append({"topic": topic, "dir": direction, "sectors": sectors, "note": note})
    return out[:3]


_ALIAS_CACHE: dict = {"sig": None, "alias": [], "tick": set(), "sect": []}
_GENERIC_NAMES = {"vietnam", "viet nam", "tong cong ty", "ngan hang", "chung khoan", "bat dong san", "dau khi", "thep", "dien"}


def _alias_table() -> dict:
    sig = len(symbols._ITEMS)
    if _ALIAS_CACHE["sig"] == sig:
        return _ALIAS_CACHE
    alias, tick, sect = [], set(), set()
    for it in symbols._ITEMS:
        tick.add(it["symbol"])
        if it["sector"]:
            sect.add(it["sector"])
        nm = it["name"].strip()
        if len(nm) >= 6 and symbols._norm(nm) not in _GENERIC_NAMES and nm.upper() != it["symbol"]:
            alias.append((nm.lower(), it["symbol"]))
    _ALIAS_CACHE.update(sig=sig, alias=alias, tick=tick, sect=sorted(sect))
    return _ALIAS_CACHE


def match_symbols(text: str, extra: set[str] | None = None) -> list[str]:
    """Mã được nhắc trong tin: mã viết HOA đứng riêng (trừ danh sách từ loại trừ) hoặc tên doanh nghiệp."""
    tb = _alias_table()
    universe = set(tb["tick"]) | {s.upper() for s in (extra or set())}
    found: dict[str, int] = {}
    for m in re.finditer(r"(?<![\w])([A-Z][A-Z0-9]{2,3})(?![\w])", text or ""):
        s = m.group(1)
        if s in universe and s not in STOP_TICKERS:
            found[s] = found.get(s, 0) + 2
    low = (text or "").lower()
    for nm, s in tb["alias"]:
        if nm in low:
            found[s] = found.get(s, 0) + 1
    return [s for s, _ in sorted(found.items(), key=lambda kv: -kv[1])][:6]


def match_sectors(text: str) -> list[str]:
    low = (text or "").lower()
    return [s for s in _alias_table()["sect"] if s.lower() in low][:3]


def enrich(raw: dict, extra: set[str] | None = None) -> dict:
    blob = raw["title"] + ". " + raw.get("summary", "")
    sc_title, h1 = sentiment(raw["title"])
    sc_all, h2 = sentiment(blob)
    sc = 0.65 * sc_title + 0.35 * sc_all if h1 else sc_all
    syms = match_symbols(blob, extra)
    secs = match_sectors(blob)
    return {"id": hashlib.sha1(raw["link"].encode("utf-8", "replace")).hexdigest()[:16], "title": raw["title"], "link": raw["link"],
            "source": raw["source"], "ts": raw["ts"], "summary": raw.get("summary", ""), "syms": syms, "secs": secs,
            "sent": round(sc, 3), "label": label_of(sc), "hits": (h1 + [x for x in h2 if x not in h1])[:6],
            "cats": categorize(blob), "macro": macro_effects(blob)}


# ------------------------------------------------------------------ phản ứng giá thực tế
def _vn_dt(ts: float) -> pd.Timestamp:
    return pd.Timestamp(ts + TZ_VN, unit="s")


def reaction(df: pd.DataFrame | None, idx: pd.DataFrame | None, ts: float) -> dict | None:
    """Lợi suất (và vượt trội so với VN-Index) 1 phiên, 3 phiên và đến nay kể từ giá chuẩn trước tin.

    Giá chuẩn: tin ra trước 15:00 → đóng cửa phiên TRƯỚC ngày tin; ra sau 15:00 hoặc cuối tuần → đóng cửa phiên gần nhất đến ngày tin.
    """
    if df is None or df.empty or "date" not in df:
        return None
    dt = _vn_dt(ts)
    day = dt.normalize()
    dates = pd.to_datetime(df["date"]).dt.normalize().reset_index(drop=True)
    closes = df["close"].astype(float).reset_index(drop=True)
    after_close = dt.hour >= 15 or dt.dayofweek >= 5
    if after_close:
        base_i = int(dates.searchsorted(day, side="right")) - 1
    else:
        base_i = int(dates.searchsorted(day, side="left")) - 1
    if base_i < 0 or base_i >= len(dates) - 1:
        return None
    if (day - dates.iloc[base_i]).days > 8:   # lịch sử không phủ tới thời điểm tin
        return None
    b = float(closes.iloc[base_i])

    def ret(series, dts, i0, k):
        j = i0 + k
        if j >= len(series):
            return None
        return float(series.iloc[j] / series.iloc[i0] - 1)

    out = {"base": str(dates.iloc[base_i].date()), "n": len(dates) - 1 - base_i}
    ic = None
    ix0 = None
    if idx is not None and not idx.empty:
        id_ = pd.to_datetime(idx["date"]).dt.normalize().reset_index(drop=True)
        ic = idx["close"].astype(float).reset_index(drop=True)
        ix0 = int(id_.searchsorted(dates.iloc[base_i], side="right")) - 1
        if ix0 < 0 or ix0 >= len(id_):
            ic = None
    for key, k in (("d1", 1), ("d3", 3), ("now", len(dates) - 1 - base_i)):
        r = ret(closes, dates, base_i, k)
        out[key] = r
        if r is not None and ic is not None and ix0 is not None and ix0 + k < len(ic):
            out[key + "x"] = r - float(ic.iloc[ix0 + k] / ic.iloc[ix0] - 1)
        else:
            out[key + "x"] = None
    if b <= 0:
        return None
    return out


def stats_by_label(rows: list[tuple[str, dict]]) -> list[dict]:
    """Gộp phản ứng (vượt trội 1 phiên) theo nhãn cảm xúc. rows = [(label, reaction)]."""
    out = []
    for lab in ("Tích cực", "Trung tính", "Tiêu cực"):
        v = [r["d1x"] for l, r in rows if l == lab and r and r.get("d1x") is not None]
        if not v:
            out.append({"label": lab, "n": 0})
            continue
        a = np.array(v, float)
        out.append({"label": lab, "n": int(len(a)), "mean": float(a.mean()), "median": float(np.median(a)),
                    "pos": float((a > 0).mean()), "sd": float(a.std(ddof=1)) if len(a) > 1 else None})
    return out


# ------------------------------------------------------------------ lưu trữ + nạp nguồn
def feeds_from_env() -> list[tuple[str, str]]:
    raw = os.getenv("NEWS_FEEDS", "").strip()
    if not raw:
        return list(DEFAULT_FEEDS)
    out = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        if "|" in part:
            n, u = part.split("|", 1)
        else:
            n, u = part, part
        if u.strip().startswith("http"):
            out.append((n.strip(), u.strip()))
    return out or list(DEFAULT_FEEDS)


def fetch(url: str, timeout: float = 12.0) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; dnse-board-news/1.0)", "Accept": "application/rss+xml, application/xml, text/xml, */*"})
    ctx = None
    try:
        import ssl

        import certifi
        ctx = ssl.create_default_context(cafile=certifi.where())
    except Exception:  # noqa: BLE001
        ctx = None
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:   # noqa: S310 (https/http cố định do người dùng cấu hình)
        data = r.read(MAX_BYTES)
    return data.decode("utf-8", "replace")


class NewsStore:
    def __init__(self, path: Path = STORE):
        self.path = path
        self.items: dict[str, dict] = {}
        self.status: dict[str, dict] = {}
        self.load()

    def load(self) -> None:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            for it in data.get("items", []):
                if it.get("id"):
                    self.items[it["id"]] = it
        except (OSError, ValueError):
            pass

    def save(self) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"items": list(self.items.values())}, ensure_ascii=False), encoding="utf-8")
            tmp.replace(self.path)
        except OSError as e:
            log.warning("không lưu được tin: %s", e)

    def prune(self) -> None:
        cut = time.time() - KEEP_DAYS * 86400
        for k in [k for k, v in self.items.items() if v["ts"] < cut]:
            del self.items[k]
        if len(self.items) > MAX_ITEMS:
            for k, _ in sorted(self.items.items(), key=lambda kv: kv[1]["ts"])[: len(self.items) - MAX_ITEMS]:
                del self.items[k]

    def add(self, raws: list[dict], extra: set[str] | None = None) -> list[dict]:
        new = []
        titles = {re.sub(r"\W+", "", v["title"].lower())[:80] for v in self.items.values()}
        for r in raws:
            key = re.sub(r"\W+", "", r["title"].lower())[:80]
            it = enrich(r, extra)
            if it["id"] in self.items or key in titles:
                continue
            self.items[it["id"]] = it
            titles.add(key)
            new.append(it)
        if new:
            self.prune()
            self.save()
        return new

    def recent(self, limit: int = 60, sym: str | None = None, sector: str | None = None, market: bool = False) -> list[dict]:
        vals = sorted(self.items.values(), key=lambda v: -v["ts"])
        if sym:
            vals = [v for v in vals if sym in v["syms"]]
        elif sector:
            vals = [v for v in vals if sector in v["secs"] and not v["syms"]]
        elif market:
            vals = [v for v in vals if not v["syms"]]
        return vals[:limit]


def poll_once(store: NewsStore, feeds: list[tuple[str, str]], extra: set[str] | None = None) -> list[dict]:
    """Đọc tuần tự các nguồn (chạy trong thread). Nguồn lỗi chỉ ghi trạng thái lỗi."""
    new: list[dict] = []
    for name, url in feeds:
        st = {"name": name, "url": url, "ts": time.time()}
        try:
            raws = parse_feed(fetch(url), name)
            added = store.add(raws, extra)
            new.extend(added)
            st.update(ok=True, n=len(raws), new=len(added))
        except Exception as e:  # noqa: BLE001
            st.update(ok=False, err=f"{type(e).__name__}: {str(e)[:160]}")
        store.status[name] = st
    return new


def compact(it: dict) -> dict:
    return {k: it[k] for k in ("id", "title", "link", "source", "ts", "syms", "secs", "sent", "label", "cats", "hits", "macro")} | {"summary": it.get("summary", "")[:220]}

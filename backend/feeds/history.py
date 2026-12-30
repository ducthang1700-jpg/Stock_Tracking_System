"""Nạp, cache và kiểm tra lịch sử nến ngày từ REST DNSE.

LƯU Ý: định dạng phản hồi của /price/ohlc chưa được xác nhận bằng tài liệu chính thức, nên bộ đọc ở đây
chấp nhận nhiều dạng (cột kiểu TradingView t/o/h/l/c/v, danh sách dict, danh sách mảng) và báo lỗi rõ ràng
nếu không nhận ra. Đặt LOG_RAW=1 để in phần đầu phản hồi thật ra console.
"""
from __future__ import annotations

import json
import logging
import os
import re
import time
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path

from backend.paths import ROOT

import numpy as np
import pandas as pd

log = logging.getLogger("history")

HIST_DIR = Path(os.getenv("DNSE_DATA_DIR", str(ROOT / "data"))) / "hist"
DERIV_RE = re.compile(r"^(VN30F|VN100F|41I)")
COLS = ["date", "open", "high", "low", "close", "volume"]

_ALIASES = {
    "t": "time", "time": "time", "timestamp": "time", "date": "time", "tradingdate": "time",
    "o": "open", "open": "open", "openprice": "open",
    "h": "high", "high": "high", "highprice": "high",
    "l": "low", "low": "low", "lowprice": "low",
    "c": "close", "close": "close", "closeprice": "close",
    "v": "volume", "volume": "volume", "vol": "volume", "totalvolume": "volume",
}


VN_TZ = timezone(timedelta(hours=7))
CLOSE_MIN = 14 * 60 + 50           # HOSE khớp lệnh xong lúc 14:45; sau 14:50 coi phiên trong ngày đã đóng cửa và nến ngày đã chốt


HOLIDAY_FILE = Path(os.getenv("DNSE_DATA_DIR", str(ROOT / "data"))) / "holidays.json"
SEED_HOLIDAYS = {"2026-11-24"}     # do người dùng báo là ngày nghỉ; các ngày nghỉ khác thêm bằng nút trong khung cảnh báo hoặc sửa data/holidays.json (danh sách "YYYY-MM-DD")


def holidays() -> set[str]:
    out = set(SEED_HOLIDAYS)
    try:
        out |= {str(x) for x in json.loads(HOLIDAY_FILE.read_text(encoding="utf-8")) if re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(x))}
    except (OSError, ValueError, TypeError):
        pass
    return out


def add_holiday(day: str) -> bool:
    """Ghi thêm một ngày nghỉ (ngày thường không có phiên). Chỉ nhận ngày dạng YYYY-MM-DD."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day or ""):
        return False
    cur = sorted(holidays() | {day} - SEED_HOLIDAYS)
    HOLIDAY_FILE.parent.mkdir(parents=True, exist_ok=True)
    HOLIDAY_FILE.write_text(json.dumps(cur), encoding="utf-8")
    return True


def prune_holidays(df) -> list[str]:
    """Nếu lịch sử có nến của một ngày đã bị ghi nhầm là ngày nghỉ thì ngày đó có giao dịch: xoá khỏi data/holidays.json (không đụng tới ngày mặc định)."""
    try:
        have = {pd.Timestamp(d).date().isoformat() for d in df["date"].tail(400)}
        cur = {str(x) for x in json.loads(HOLIDAY_FILE.read_text(encoding="utf-8"))}
    except (OSError, ValueError, TypeError, KeyError):
        return []
    bad = sorted((cur & have) - SEED_HOLIDAYS)
    if bad:
        HOLIDAY_FILE.write_text(json.dumps(sorted(cur - set(bad))), encoding="utf-8")
        log.warning("Gỡ khỏi danh sách ngày nghỉ vì DNSE có nến giao dịch: %s", ", ".join(bad))
    return bad


def expected_session(now: float | None = None):
    """Ngày (giờ VN) của phiên gần nhất ĐÃ đóng cửa: sau 14:50 ngày giao dịch là hôm nay, trước đó là ngày giao dịch trước,
    bỏ qua cuối tuần và các ngày nghỉ đã biết (xem holidays())."""
    vn = datetime.fromtimestamp(now if now is not None else time.time(), VN_TZ)
    d, hol = vn.date(), holidays()
    off = lambda x: x.weekday() >= 5 or x.isoformat() in hol
    if not off(d) and vn.hour * 60 + vn.minute < CLOSE_MIN:
        d -= timedelta(days=1)
    while off(d):
        d -= timedelta(days=1)
    return d


def behind(last_date, fetched_at: float, now: float | None = None) -> bool:
    """Chuỗi nến (ngày cuối = last_date, tải lúc fetched_at) còn thiếu phiên đã đóng cửa gần nhất và đáng tải lại không."""
    now = now if now is not None else time.time()
    exp = expected_session(now)
    if last_date is None or pd.Timestamp(last_date).date() >= exp:
        return False
    close_dt = datetime(exp.year, exp.month, exp.day, CLOSE_MIN // 60, CLOSE_MIN % 60, tzinfo=VN_TZ).timestamp()
    if fetched_at < close_dt:
        return True                    # lần tải trước diễn ra trước giờ đóng cửa nên chắc chắn thiếu
    # đã tải sau giờ đóng cửa mà vẫn chưa có: REST có thể chậm, thử lại mỗi 15 phút trong 6 giờ; ngoài ra (ngày lễ) dừng
    return now - fetched_at > 900 and now < close_dt + 6 * 3600


class HistoryError(Exception):
    pass


def _describe(obj) -> str:
    if isinstance(obj, dict):
        return "dict keys=" + ",".join(list(map(str, obj))[:12])
    if isinstance(obj, list):
        first = obj[0] if obj else None
        return f"list len={len(obj)} first={type(first).__name__}" + (
            f" keys={','.join(list(map(str, first))[:12])}" if isinstance(first, dict) else "")
    return type(obj).__name__


def _columnar(d) -> bool:
    if not isinstance(d, dict):
        return False
    keys = {_ALIASES.get(str(k).lower()): v for k, v in d.items() if str(k).lower() in _ALIASES}
    return isinstance(keys.get("time"), list) and isinstance(keys.get("close"), list)


def parse_ohlc(obj, intraday: bool = False) -> pd.DataFrame:
    """Chuẩn hoá phản hồi nến về DataFrame [date, open, high, low, close, volume], ngày theo giờ Việt Nam."""
    if isinstance(obj, (str, bytes)):
        obj = json.loads(obj)
    frame = None
    cand = obj
    for _ in range(4):
        if _columnar(cand):
            frame = pd.DataFrame({_ALIASES[str(k).lower()]: v for k, v in cand.items()
                                  if str(k).lower() in _ALIASES and isinstance(v, list)})
            break
        if isinstance(cand, list) and cand and isinstance(cand[0], dict):
            frame = pd.DataFrame(cand)
            break
        if isinstance(cand, list) and cand and isinstance(cand[0], (list, tuple)) and len(cand[0]) >= 5:
            frame = pd.DataFrame([list(r)[:6] for r in cand])
            frame.columns = ["time", "open", "high", "low", "close", "volume"][:frame.shape[1]]
            break
        if isinstance(cand, dict):
            nxt = next((cand[k] for k in ("data", "result", "ohlc", "candles", "items") if k in cand), None)
            if nxt is None:
                break
            cand = nxt
            continue
        break
    if frame is None or frame.empty:
        if isinstance(obj, (dict, list)) and not frame_has_rows(obj):
            raise HistoryError("Phản hồi không có nến nào")
        raise HistoryError(f"Không nhận ra định dạng dữ liệu nến ({_describe(obj)})")
    frame = frame.rename(columns=lambda c: _ALIASES.get(str(c).lower(), c))
    frame = frame.loc[:, ~frame.columns.duplicated()]
    if "time" not in frame or "close" not in frame:
        raise HistoryError(f"Thiếu cột thời gian/giá đóng cửa (cột có: {','.join(map(str, frame.columns))})")

    t = frame["time"]
    if pd.api.types.is_numeric_dtype(t):
        tt = t.astype(float).to_numpy()
        tt = np.where(tt > 1e12, tt / 1000.0, tt)
        ts = pd.to_datetime(tt, unit="s", utc=True)
        ts = pd.Series(ts, index=frame.index)
    else:
        ts = pd.to_datetime(t, utc=True, errors="coerce")
    date = ts.dt.tz_convert("Asia/Ho_Chi_Minh").dt.tz_localize(None)
    if not intraday:
        date = date.dt.normalize()          # nến ngày: chỉ giữ ngày; nến phút/giờ (intraday=True) giữ nguyên giờ

    out = pd.DataFrame({"date": date})
    for col in ("open", "high", "low", "close", "volume"):
        out[col] = pd.to_numeric(frame[col], errors="coerce") if col in frame else np.nan
    out = out.dropna(subset=["date", "close"])
    out = out[out["close"] > 0]
    for col in ("open", "high", "low"):
        out[col] = out[col].fillna(out["close"])
    out["high"] = out[["open", "high", "low", "close"]].max(axis=1)
    out["low"] = out[["open", "high", "low", "close"]].min(axis=1)
    out["volume"] = out["volume"].fillna(0.0)
    out = out.sort_values("date").drop_duplicates("date", keep="last").reset_index(drop=True)
    if out.empty:
        raise HistoryError("Không còn nến hợp lệ sau khi làm sạch")
    return out[COLS]


def frame_has_rows(obj) -> bool:
    if isinstance(obj, list):
        return len(obj) > 0
    if isinstance(obj, dict):
        for v in obj.values():
            if isinstance(v, list) and len(v) > 0:
                return True
            if isinstance(v, (dict, list)) and frame_has_rows(v):
                return True
    return False


def market_type(symbol: str) -> str:
    return "DERIVATIVE" if DERIV_RE.match(symbol) else "STOCK"


def fetch_daily(client, symbol: str, years: float = 3.0, pause: float = 0.15, bar_type: str | None = None) -> pd.DataFrame:
    """Lấy nến ngày theo từng cửa sổ 1 năm (tránh bị cắt bớt nếu server giới hạn số dòng mỗi lần)."""
    now = int(time.time())
    start = now - int(years * 365 * 86400)
    step = 365 * 86400
    frames = []
    lo = start
    first = True
    while lo < now:
        hi = min(lo + step, now)
        status, body = client.get_ohlc(bar_type or market_type(symbol),
                                       {"symbol": symbol, "resolution": "1D", "from": lo, "to": hi})
        if os.getenv("LOG_RAW") == "1" and first:
            log.info("OHLC raw %s: status=%s body[:300]=%r", symbol, status, (body or "")[:300])
        if status != 200:
            raise HistoryError(f"HTTP {status}: {(body or '')[:200]}")
        try:
            frames.append(parse_ohlc(body))
        except HistoryError as e:
            if "không có nến" not in str(e):  # cửa sổ rỗng (trước ngày niêm yết) thì bỏ qua
                raise
        first = False
        lo = hi
        time.sleep(pause)
    if not frames:
        raise HistoryError(f"Không có dữ liệu lịch sử cho {symbol}")
    df = pd.concat(frames).sort_values("date").drop_duplicates("date", keep="last").reset_index(drop=True)
    return df[COLS]


# ------------------------------------------------------------------ cache
def cache_path(symbol: str) -> Path:
    return HIST_DIR / f"{symbol}_1D.csv"


def load_cached(symbol: str) -> pd.DataFrame | None:
    p = cache_path(symbol)
    try:
        if p.exists():
            df = pd.read_csv(p, parse_dates=["date"])
            return df[COLS].dropna(subset=["close"]).reset_index(drop=True)
    except Exception as e:  # noqa: BLE001
        log.warning("Không đọc được cache %s: %s", p.name, e)
    return None


def save_cache(symbol: str, df: pd.DataFrame) -> None:
    HIST_DIR.mkdir(parents=True, exist_ok=True)
    df.to_csv(cache_path(symbol), index=False)


def delete_cache(symbol: str) -> None:
    cache_path(symbol).unlink(missing_ok=True)


# ----------------------------------------------------------- dữ liệu demo
def _demo_noise(name: str, n: int, base: float) -> np.ndarray:
    """Lợi suất ngẫu nhiên có biến động thay đổi theo thời gian; hạt giống cố định theo tên nên chạy lại ra cùng kết quả."""
    rng = np.random.default_rng(zlib.crc32(name.encode()))
    sig, out = base, []
    for z, w in zip(rng.normal(size=n), rng.normal(size=n)):
        sig = 0.9 * sig + 0.1 * base + 0.1 * base * abs(w) - 0.08 * base
        out.append(z * sig)
    return np.array(out)


def demo_history(symbol: str, last_price: float, n: int = 800) -> pd.DataFrame:
    """Lịch sử GIẢ LẬP chỉ dùng cho chế độ demo, không ghi cache: nhịp chung của thị trường + nhịp riêng của mã."""
    rng = np.random.default_rng(zlib.crc32((symbol + "#").encode()))
    dates = pd.bdate_range(end=pd.Timestamp.now().normalize(), periods=n)
    mkt = _demo_noise("MARKET", n, 0.008) + 0.0004
    if symbol == "VNINDEX":
        rets = mkt
    else:
        rets = np.clip(rng.uniform(0.6, 1.3) * mkt + _demo_noise(symbol, n, 0.012), -0.068, 0.068)
    close = last_price * np.exp(np.cumsum(rets) - rets.sum())
    open_ = np.r_[close[0], close[:-1]] * (1 + rng.normal(0, 0.002, n))
    high = np.maximum(open_, close) * (1 + np.abs(rng.normal(0, 0.004, n)))
    low = np.minimum(open_, close) * (1 - np.abs(rng.normal(0, 0.004, n)))
    vol = np.exp(rng.normal(14.5, 0.35, n) + 20 * np.abs(rets))
    return pd.DataFrame({"date": dates, "open": open_, "high": high, "low": low, "close": close, "volume": vol})[COLS]


def fetch_session_bar(client, symbol: str, day, res: str = "5") -> dict | None:
    """Dựng nến ngày TẠM của phiên `day` từ nến trong ngày (5 phút) khi máy chủ lịch sử chưa có nến ngày đó.
    Mở = nến đầu, cao/thấp = cực trị, đóng = nến cuối, KL = tổng. Trả None nếu không có nến nào của ngày đó."""
    d0 = datetime(day.year, day.month, day.day, tzinfo=VN_TZ)
    t0, t1 = int(d0.timestamp()), int(min(d0.timestamp() + 86400, time.time()))
    status, body = client.get_ohlc(market_type(symbol), {"symbol": symbol, "resolution": res, "from": t0, "to": t1})
    if status != 200:
        raise HistoryError(f"HTTP {status}: {(body or '')[:200]}")
    try:
        d = parse_ohlc(body, intraday=True)
    except HistoryError as e:
        if "không có nến" in str(e):
            return None
        raise
    d = d[(d["date"] >= pd.Timestamp(day)) & (d["date"] < pd.Timestamp(day) + pd.Timedelta(days=1))].sort_values("date")
    if d.empty:
        return None
    return {"date": pd.Timestamp(day), "open": float(d["open"].iloc[0]), "high": float(d["high"].max()), "low": float(d["low"].min()),
            "close": float(d["close"].iloc[-1]), "volume": float(d["volume"].sum()), "bars": int(len(d))}

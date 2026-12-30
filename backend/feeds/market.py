"""Bối cảnh thị trường chung (VN-Index): trạng thái thị trường + sức mạnh tương đối của mã so với chỉ số.

Chỉ dùng dữ liệu thị trường. Lịch sử chỉ số thử lấy từ REST DNSE trước (loại "INDEX", rồi "STOCK"), nếu không được thì
dùng Stooq (CSV công khai, mã mặc định ^vnindex). CẢ HAI NGUỒN CHƯA ĐƯỢC KIỂM CHỨNG VỚI DỮ LIỆU THẬT: định dạng được đọc
phòng thủ và lỗi được báo rõ trên giao diện.
"""
from __future__ import annotations

import io
import os
import urllib.request

import numpy as np
import pandas as pd

from backend.analysis import analytics as A
from backend.feeds import history as H

INDEX_NAME = os.getenv("MARKET_INDEX", "VNINDEX").strip() or "VNINDEX"
STOOQ_SYMBOL = os.getenv("STOOQ_INDEX", "^vnindex").strip()
STOOQ_ENABLED = os.getenv("STOOQ_FALLBACK", "1") != "0"
CACHE_KEY = "IDX_" + INDEX_NAME

EXT_COLS = ["rs20", "rs60", "rs_ratio", "mkt_dist50", "mkt_dist200", "mkt_ret20"]


# ------------------------------------------------------------------ nạp dữ liệu
def parse_stooq_csv(text: str) -> pd.DataFrame:
    head = (text or "").strip()[:200].lower()
    if not head.startswith("date"):
        raise H.HistoryError(f"Stooq không trả CSV nến (đầu phản hồi: {head[:80]!r})")
    raw = pd.read_csv(io.StringIO(text))
    raw.columns = [c.strip().lower() for c in raw.columns]
    if "date" not in raw or "close" not in raw:
        raise H.HistoryError("CSV Stooq thiếu cột Date/Close")
    out = pd.DataFrame({"date": pd.to_datetime(raw["date"], errors="coerce").dt.normalize()})
    for col in ("open", "high", "low", "close", "volume"):
        out[col] = pd.to_numeric(raw[col], errors="coerce") if col in raw else np.nan
    out = out.dropna(subset=["date", "close"])
    out = out[out["close"] > 0]
    for col in ("open", "high", "low"):
        out[col] = out[col].fillna(out["close"])
    out["volume"] = out["volume"].fillna(0.0)
    out = out.sort_values("date").drop_duplicates("date", keep="last").reset_index(drop=True)
    if out.empty:
        raise H.HistoryError("CSV Stooq không có dòng hợp lệ")
    return out[H.COLS]


def fetch_stooq(years: float = 5.0, timeout: float = 15.0) -> pd.DataFrame:
    url = f"https://stooq.com/q/d/l/?s={urllib.request.quote(STOOQ_SYMBOL, safe='')}&i=d"
    req = urllib.request.Request(url, headers={"User-Agent": "dnse-board/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:   # noqa: S310 (URL cố định, https)
        text = r.read(5_000_000).decode("utf-8", "replace")
    df = parse_stooq_csv(text)
    cutoff = pd.Timestamp.now().normalize() - pd.Timedelta(days=int(years * 366))
    return df[df["date"] >= cutoff].reset_index(drop=True)


def fetch_index(client, years: float = 5.0):
    """Trả về (DataFrame, nguồn). Thử DNSE REST rồi Stooq; lỗi thì ném HistoryError gộp mọi lý do."""
    errs = []
    if client is not None:
        for typ in ("INDEX", "STOCK"):
            try:
                df = H.fetch_daily(client, INDEX_NAME, years, bar_type=typ)
                if len(df) >= 60:
                    return df, f"DNSE REST ({typ})"
                errs.append(f"DNSE {typ}: chỉ {len(df)} phiên")
            except Exception as e:  # noqa: BLE001
                errs.append(f"DNSE {typ}: {e}")
    if STOOQ_ENABLED:
        try:
            df = fetch_stooq(years)
            if len(df) >= 60:
                return df, "Stooq"
            errs.append(f"Stooq: chỉ {len(df)} phiên")
        except Exception as e:  # noqa: BLE001
            errs.append(f"Stooq: {e}")
    raise H.HistoryError("; ".join(errs) or "Không có nguồn lịch sử chỉ số")


# ------------------------------------------------------------------ tính toán
_FEAT_CACHE: dict = {}


def _idx_feat(idx: pd.DataFrame) -> pd.DataFrame:
    key = (len(idx), str(idx["date"].iloc[-1]), round(float(idx["close"].iloc[-1]), 4), round(float(idx["close"].iloc[0]), 4))
    if key in _FEAT_CACHE:
        return _FEAT_CACHE[key]
    f = A.features(idx)
    f["ret60"] = idx["close"].pct_change(60)
    f["dd250"] = idx["close"] / idx["close"].rolling(250, min_periods=60).max() - 1
    if len(_FEAT_CACHE) > 6:
        _FEAT_CACHE.clear()
    _FEAT_CACHE[key] = f
    return f


def align_features(df: pd.DataFrame, idx: pd.DataFrame) -> pd.DataFrame:
    """Đặc trưng thị trường + sức mạnh tương đối cho TỪNG phiên của mã (chỉ dùng dữ liệu đến hết phiên đó)."""
    fi = _idx_feat(idx)
    right = pd.DataFrame({"date": idx["date"], "i_close": idx["close"], "i_ret20": fi["ret20"], "i_ret60": fi["ret60"],
                          "mkt_dist50": fi["dist50"], "mkt_dist200": fi["dist200"], "mkt_ret20": fi["ret20"]}).sort_values("date")
    right["date"] = pd.to_datetime(right["date"]).astype("datetime64[ns]")   # nguồn khác nhau có thể khác độ chính xác thời gian (s/us)
    left = pd.DataFrame({"date": pd.to_datetime(df["date"]).to_numpy().astype("datetime64[ns]"), "close": df["close"].to_numpy(), "_i": np.arange(len(df))})
    m = pd.merge_asof(left.sort_values("date"), right, on="date", direction="backward", tolerance=pd.Timedelta(days=5)).sort_values("_i")
    out = pd.DataFrame(index=df.index)
    s_ret20 = df["close"].pct_change(20).to_numpy()
    s_ret60 = df["close"].pct_change(60).to_numpy()
    out["rs20"] = s_ret20 - m["i_ret20"].to_numpy()
    out["rs60"] = s_ret60 - m["i_ret60"].to_numpy()
    ratio = pd.Series(df["close"].to_numpy() / m["i_close"].to_numpy(), index=df.index)
    out["rs_ratio"] = ratio / ratio.rolling(50, min_periods=50).mean() - 1
    out["mkt_dist50"] = m["mkt_dist50"].to_numpy()
    out["mkt_dist200"] = m["mkt_dist200"].to_numpy()
    out["mkt_ret20"] = m["mkt_ret20"].to_numpy()
    return out.replace([np.inf, -np.inf], np.nan)


def _level(score: float) -> tuple[str, str]:
    if score >= 20:
        return "up", "Thuận lợi (thị trường chung đang tăng)"
    if score <= -20:
        return "down", "Bất lợi (thị trường chung đang yếu)"
    return "flat", "Trung tính"


def regime(idx: pd.DataFrame) -> dict | None:
    if idx is None or len(idx) < 60:
        return None
    f = _idx_feat(idx)
    x = f.iloc[-1]
    parts = []
    for col, sc in (("dist50", 4), ("dist200", 8)):
        if x[col] == x[col]:
            parts.append(A.squash(x[col] * 100, sc))
    if x["sma50_slope"] == x["sma50_slope"]:
        parts.append(A.squash(x["sma50_slope"] * 100, 3))
    if x["ret20"] == x["ret20"]:
        parts.append(A.squash(x["ret20"] * 100, 6))
    if not parts:
        return None
    sc = float(np.mean(parts))
    lv, lab = _level(sc)
    g = lambda k: None if x[k] != x[k] else float(x[k])  # noqa: E731
    return {"score": round(sc, 1), "level": lv, "label": lab, "dist50": g("dist50"), "dist200": g("dist200"),
            "slope50": g("sma50_slope"), "ret20": g("ret20"), "ddFromHigh": g("dd250"), "close": float(idx["close"].iloc[-1])}


def context(df: pd.DataFrame, idx: pd.DataFrame | None, name: str = INDEX_NAME) -> dict | None:
    """Gộp trạng thái thị trường và sức mạnh tương đối của mã. None nếu không có lịch sử chỉ số."""
    if idx is None or len(idx) < 60 or df is None or len(df) < 30:
        return None
    rg = regime(idx)
    al = align_features(df, idx)
    last = al.iloc[-1]
    rs_parts, ok_rs = [], False
    if last["rs20"] == last["rs20"]:
        rs_parts.append(A.squash(last["rs20"] * 100, 6))
    if last["rs60"] == last["rs60"]:
        rs_parts.append(A.squash(last["rs60"] * 100, 12))
    if last["rs_ratio"] == last["rs_ratio"]:
        rs_parts.append(A.squash(last["rs_ratio"] * 100, 4))
    rs = None
    if rs_parts:
        ok_rs = True
        rs = {"score": round(float(np.mean(rs_parts)), 1),
              "rs20": None if last["rs20"] != last["rs20"] else float(last["rs20"]),
              "rs60": None if last["rs60"] != last["rs60"] else float(last["rs60"]),
              "ratioDist": None if last["rs_ratio"] != last["rs_ratio"] else float(last["rs_ratio"])}
        # hệ số beta/tương quan 60 phiên (chỉ để tham khảo)
        m = pd.merge(df[["date", "close"]].assign(date=lambda x: pd.to_datetime(x["date"]).astype("datetime64[ns]")), idx[["date", "close"]].assign(date=lambda x: pd.to_datetime(x["date"]).astype("datetime64[ns]")), on="date", suffixes=("", "_i")).tail(61)
        if len(m) >= 40:
            a, b = m["close"].pct_change().dropna().to_numpy(), m["close_i"].pct_change().dropna().to_numpy()
            if b.std() > 0 and a.std() > 0:
                rs["beta"] = float(np.cov(a, b)[0, 1] / b.var(ddof=1))
                rs["corr"] = float(np.corrcoef(a, b)[0, 1])
    parts = [p["score"] for p in (rg, rs) if p]
    if not parts:
        return None
    score = float(np.mean(parts))
    det = []
    if rg:
        det.append(f"{name} {rg['label'].split(' (')[0].lower()} (SMA50 {rg['dist50'] * 100:+.1f}%)" if rg["dist50"] is not None else f"{name} {rg['label'].split(' (')[0].lower()}")
    if rs and rs.get("rs20") is not None:
        det.append(f"20 phiên hơn/kém chỉ số {rs['rs20'] * 100:+.1f} điểm %")
    return {"ok": True, "name": name, "asOf": idx["date"].iloc[-1].strftime("%Y-%m-%d"), "regime": rg, "rs": rs if ok_rs else None,
            "score": round(score, 1), "detail": ", ".join(det)}


def regime_series_up(idx: pd.DataFrame, dates: pd.Series) -> np.ndarray:
    """Với mỗi ngày: thị trường 'thuận' (VN-Index đóng cửa trên SMA50) hay không. NaN nếu chưa có dữ liệu."""
    s = A.sma(idx["close"], 50)
    left = pd.DataFrame({"date": pd.to_datetime(dates).to_numpy().astype("datetime64[ns]"), "_i": np.arange(len(dates))}).sort_values("date")
    right = pd.DataFrame({"date": pd.to_datetime(idx["date"]).astype("datetime64[ns]"), "c": idx["close"], "s": s}).sort_values("date")
    m = pd.merge_asof(left, right, on="date", direction="backward", tolerance=pd.Timedelta(days=5)).sort_values("_i")
    up = np.where(m["s"].isna() | m["c"].isna(), np.nan, (m["c"] > m["s"]).astype(float))
    return up

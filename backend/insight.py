"""Dịch vụ phân tích: nạp lịch sử, chấm điểm quy tắc, chạy ML theo yêu cầu. Chạy nền, không chặn luồng realtime."""
from __future__ import annotations

import asyncio
import logging
import math
import os
import time
import zlib

import pandas as pd

from backend.analysis import analytics
from backend.feeds import history
try:
    from backend.feeds import adjust
except ImportError:   # thiếu file adjust.py: vẫn chạy, chỉ không có điều chỉnh giá
    class adjust:  # noqa: N801
        apply = staticmethod(lambda df, evs: df)
        events = staticmethod(lambda sym: [])
        detect = staticmethod(lambda *a, **k: [])
        summary = staticmethod(lambda sym, raw: {"type": "adjust", "symbol": sym, "band": "HOSE", "bandPct": 7, "events": [], "suspects": [], "kinds": {}, "rawBars": 0, "error": "Thiếu file adjust.py trong thư mục dnse-board"})
        add_event = del_event = set_band = staticmethod(lambda *a, **k: (_ for _ in ()).throw(ValueError("Thiếu file adjust.py")))
from backend.feeds import market
from backend.learning import ml
from backend.learning import models
from backend.analysis import patterns
from backend.analysis import recommend
from backend.analysis import risk
from backend.analysis import sector
try:
    from backend.feeds import corpact
except ImportError:   # thiếu file corpact.py: vẫn chạy, chỉ không đọc được sự kiện từ tin
    corpact = None
try:
    from backend.feeds import news as newsmod
except ImportError:   # thiếu file news.py: vẫn chạy, chỉ không có tin tức
    newsmod = None
from backend.feeds import symbols
from backend.analysis import trade
from backend.tracking import signals
from backend.analysis import flowmkt
from backend.tracking import fwdlog
from backend.tracking import perf
from backend.analysis import valuezone
from backend.analysis import vingrp
from backend.analysis import zones
from backend.analysis import strategy
from backend.readonly import read_only_rest

log = logging.getLogger("insight")

REST_URL = os.getenv("DNSE_REST_URL", "https://openapi.dnse.com.vn").strip().rstrip("/")
API_VERSION = os.getenv("DNSE_API_VERSION", "2026-07-23").strip()
BAND_BY_MARKET = {"STO": "HOSE", "HOSE": "HOSE", "STX": "HNX", "HNX": "HNX", "UPX": "UPCOM", "UPCOM": "UPCOM"}


def tick_size(px: float, band: str) -> float:
    """Bước giá (nghìn đồng): HOSE theo 3 bậc giá, HNX/UPCOM 100 đồng."""
    if band != "HOSE":
        return 0.1
    return 0.01 if px < 10 else 0.05 if px < 50 else 0.1


def price_limits(ref: float, band: str) -> tuple[float, float]:
    """(trần, sàn) từ giá tham chiếu theo biên độ của sàn, làm tròn về bước giá hợp lệ (trần xuống, sàn lên)."""
    b = adjust.BANDS[band]
    hi, lo = ref * (1 + b), ref * (1 - b)
    th, tl = tick_size(hi, band), tick_size(lo, band)
    return round(math.floor(hi / th + 1e-9) * th, 2), round(math.ceil(lo / tl - 1e-9) * tl, 2)


HIST_YEARS = float(os.getenv("HIST_YEARS", "5"))
CACHE_TTL = 6 * 3600          # làm mới lịch sử nếu cache cũ hơn 6 giờ
RETRY_AFTER = 600             # thử lại sau lỗi tải lịch sử: 10 phút
SCORE_EVERY = 15              # giây giữa hai lần chấm lại toàn bộ danh mục


def _num(x):
    return None if x is None or x != x else x


class Insight:
    def __init__(self, hub, price_div: float = 1.0) -> None:
        self.hub = hub
        self.price_div = float(price_div or 1.0)
        self.hist: dict[str, pd.DataFrame] = {}
        self._vz: dict[str, tuple] = {}
        self._sf_cache: dict[str, tuple] = {}
        self.vin_hist: dict[str, pd.DataFrame] = {}      # nhóm Vingroup ngoài bảng giá
        self._vin_ts: dict[str, float] = {}
        self._mvin: tuple | None = None
        self._mflow: tuple | None = None         # (khoá, kết quả) dòng tiền toàn thị trường
        self.hist_info: dict[str, dict] = {}     # state: loading|ok|error ; source ; msg ; ts
        self.ml_cache: dict[str, dict] = {}      # sym -> kết quả ml.evaluate
        self.ml_busy: set[str] = set()
        self.ml_prog: dict[str, dict] = {}
        self._last_scores: dict[str, dict] = {}
        self._loading: set[str] = set()
        self._ml_sem = asyncio.Semaphore(1)
        self._bt_cache: dict[str, tuple] = {}
        self._gen = 0                            # tăng mỗi lần đổi nguồn dữ liệu để bỏ kết quả tải dở dang
        self._wake = asyncio.Event()
        self.idx_hist: pd.DataFrame | None = None
        self.idx_info: dict = {"state": "loading", "source": None, "ts": 0, "msg": f"Đang chờ tải lịch sử {market.INDEX_NAME}…"}
        self._idx_loading = False
        self._idx_live_cache: tuple | None = None
        self.peer_hist: dict[str, pd.DataFrame] = {}     # lịch sử các mã cùng ngành (chỉ để so sánh ngành)
        self.peer_stats: dict[str, dict] = {}
        self._peer_fail: dict[str, float] = {}
        self._peer_pause = 0.0
        self._ext_cache: dict[str, tuple] = {}
        self._own_cache: dict[str, tuple] = {}

    # ------------------------------------------------------------ vòng đời
    def reset(self) -> None:
        """Đổi nguồn dữ liệu (vd demo <-> live): bỏ lịch sử trong bộ nhớ và kết quả ML."""
        self._gen += 1
        self.hist.clear()
        self.hist_info.clear()
        self.ml_cache.clear()
        self._bt_cache.clear()
        self._last_scores.clear()
        self.peer_hist.clear()
        self.vin_hist.clear()
        self._vin_ts.clear()
        self.peer_stats.clear()
        self._peer_fail.clear()
        self._ext_cache.clear()
        self._own_cache.clear()
        self.idx_hist = None
        self._idx_live_cache = None
        self.idx_info = {"state": "loading", "source": None, "ts": 0, "msg": f"Đang chờ tải lịch sử {market.INDEX_NAME}…"}
        self._wake.set()

    def raw_hist(self, sym: str):
        """Giá thô (chưa điều chỉnh) từ cache đĩa; chế độ demo thì không có sự kiện nên dùng chuỗi trong bộ nhớ."""
        if self.hub.mode == "demo":
            return self.hist.get(sym)
        return history.load_cached(sym)

    def adjust_factor(self, sym: str, kind: str, date: str, p: dict) -> float:
        """Hệ số điều chỉnh theo công thức chuẩn, dùng đóng cửa thô của phiên ngay trước ngày không hưởng quyền."""
        def num(k, lo=None):
            try:
                v = float(str(p.get(k, "")).replace(",", "."))
            except ValueError:
                raise ValueError(f"Thiếu hoặc sai giá trị '{k}'")
            if lo is not None and v <= lo:
                raise ValueError(f"'{k}' phải lớn hơn {lo}")
            return v
        if kind == "stock":
            return 1.0 / (1.0 + num("pct", 0) / 100.0)
        if kind == "split":
            return 1.0 / num("ratio", 0)
        raw = self.raw_hist(sym)
        if raw is None or raw.empty:
            raise ValueError("Chưa có lịch sử giá để tính")
        prev = raw[raw["date"] < pd.Timestamp(date)]
        if prev.empty:
            raise ValueError("Ngày này nằm trước dữ liệu hiện có")
        f = 1.0 if (self.hist_info.get(sym) or {}).get("source") == "demo" else self._disp_factor(sym, raw)
        P = float(prev["close"].iloc[-1]) * f                  # đơn vị hiển thị (nghìn đồng)
        if kind == "cash":
            ex = P - num("vnd", 0) / 1000.0
        elif kind == "rights":
            q = num("q", 0)
            ex = (P + q * num("price", 0) / 1000.0) / (1.0 + q)
        else:
            raise ValueError("Loại sự kiện không tính tự động được")
        if ex <= 0:
            raise ValueError("Cổ tức lớn hơn giá, kiểm tra lại số nhập")
        return ex / P

    # ----------------------------------------------- đề xuất điều chỉnh từ tin tức
    @staticmethod
    def _prop_params(p: dict) -> dict:
        q = p["params"]
        return {"cash": {"vnd": q.get("vnd")}, "stock": {"pct": q.get("pct")}, "split": {"ratio": q.get("ratio")},
                "rights": {"q": q.get("q"), "price": q.get("price")}}.get(p["kind"], {})

    def scan_actions(self, items: list[dict]) -> list[dict]:
        """Đọc tin đã lưu, thêm đề xuất mới cho các mã đang theo dõi. Trả về những đề xuất vừa thêm."""
        if corpact is None:
            return []
        syms = list(self.hub.symbols)
        found = []
        for it in items:
            try:
                found += corpact.parse(it["title"], it.get("summary", ""), it["ts"], syms)
            except Exception as e:  # noqa: BLE001
                log.debug("không đọc được sự kiện từ tin: %s", e)
        for p in found:
            p["link"] = next((i["link"] for i in items if i["title"][:200] == p["title"]), "")
        return adjust.merge_proposals(found)

    def evaluate_actions(self) -> list[dict]:
        """Đối chiếu đề xuất với giá thật: chỉ tự áp (cổ phiếu thưởng/chia tách) khi lịch sử THÔ có đúng cú nhảy tương ứng."""
        changed = []
        today = history.datetime.now(history.VN_TZ).date().isoformat()
        for p in adjust.proposals():
            if p["status"] in ("dismissed", "applied", "auto", "already") or p["sym"] not in self.hub.symbols:
                continue
            sym, kind, ex = p["sym"], p["kind"], p["date"]
            before = (p["status"], p.get("note"), p.get("factor"))
            raw = self.raw_hist(sym)
            if ex > today:
                st, note, fac = "upcoming", "Chưa đến ngày giao dịch không hưởng quyền.", None
            elif raw is None or raw.empty:
                st, note, fac = "pending", "Chưa có lịch sử giá để đối chiếu.", None
            else:
                try:
                    fac = self.adjust_factor(sym, kind, ex, self._prop_params(p))
                except ValueError as e:
                    st, note, fac = "pending", f"Chưa tính được hệ số: {e}", None
                else:
                    after = raw[raw["date"] >= pd.Timestamp(ex)].head(1)
                    prevd = raw[raw["date"] < pd.Timestamp(ex)].tail(1)
                    if after.empty or prevd.empty or (after["date"].iloc[0] - pd.Timestamp(ex)).days > 4:
                        st, note = "pending", "Lịch sử giá chưa có phiên hưởng quyền để đối chiếu."
                    else:
                        pc, o, c = float(prevd["close"].iloc[0]), float(after["open"].iloc[0]), float(after["close"].iloc[0])
                        go, gc = o / pc - 1, c / pc - 1
                        near = lambda x: abs(x / fac - 1) < 0.07
                        stock_like = kind in ("stock", "split")
                        if stock_like and (near(o / pc) or near(c / pc)):
                            st, note = ("auto", "Giá thô giảm đúng như hệ số dự kiến nên đã tự áp dụng.") if adjust.auto_enabled() else ("pending", "Giá thô có cú nhảy khớp hệ số; bật tự động hoặc bấm Áp dụng.")
                        elif stock_like and abs(go) < 0.02 and abs(gc) < 0.02:
                            st, note = "already", f"Giá lịch sử không có cú nhảy ở ngày này (mở cửa {go * 100:+.1f}%), nhiều khả năng DNSE đã điều chỉnh sẵn nên không áp để tránh điều chỉnh hai lần."
                        else:
                            ex_pct = (fac - 1) * 100
                            st, note = "pending", f"Giá thô mở cửa {go * 100:+.1f}% / đóng cửa {gc * 100:+.1f}% so với phiên trước, hệ số dự kiến {ex_pct:+.1f}%. Hãy xem kỹ rồi bấm Áp dụng nếu đúng."
            if st == "auto":
                adjust.add_event(sym, ex, fac, {"cash": "cash", "stock": "stock", "split": "split", "rights": "rights"}.get(kind, "other"), "Tự động từ tin: " + p["title"][:60], src="news")
                self.reapply_adjust(sym)
            adjust.set_proposal(p["id"], status=st, note=note, factor=round(fac, 6) if fac else None)
            if (st, note, round(fac, 6) if fac else None) != before:
                changed.append({**p, "status": st, "note": note, "factor": fac})
        return changed

    def reapply_adjust(self, sym: str) -> None:
        """Sau khi đổi sự kiện điều chỉnh: dựng lại chuỗi giá từ giá thô và bỏ mọi kết quả đã tính trên chuỗi cũ."""
        if self.hub.mode == "demo":
            return          # dữ liệu demo là giả lập, không áp sự kiện điều chỉnh
        raw = self.raw_hist(sym)
        if raw is not None and len(raw):
            self.hist[sym] = adjust.apply(raw, adjust.events(sym))
        if sym in self.peer_hist:
            self.peer_hist[sym] = adjust.apply(raw, adjust.events(sym)) if raw is not None else self.peer_hist[sym]
        for d in (self.ml_cache, self._last_scores, self._bt_cache, self._ext_cache, self._own_cache):
            d.pop(sym, None)
        self._wake.set()

    def drop_symbol(self, sym: str) -> None:
        for d in (self.hist, self.hist_info, self.ml_cache, self._last_scores, self._bt_cache, self._ext_cache, self._own_cache):
            d.pop(sym, None)

    # --------------------------------------------------------- lịch sử
    def _client(self):
        from dnse import DNSEClient

        c = self.hub.creds
        return read_only_rest(DNSEClient(api_key=c.key, api_secret=c.secret, base_url=REST_URL, api_version=API_VERSION))

    def _live_price(self, sym: str):
        r = self.hub.rows.get(sym) or {}
        return r.get("price")

    def _behind_mem(self, sym: str, info: dict) -> bool:
        """Chuỗi giá trong bộ nhớ còn thiếu phiên đã đóng cửa gần nhất (vd cache tải từ sáng, nay đã sau 15:05)."""
        df = self.hist.get(sym)
        if df is None or df.empty or info.get("source") == "demo":
            return False
        if info.get("prov"):       # đang dùng nến tạm: hỏi lại DNSE mỗi 15 phút cho tới khi có nến ngày chính thức
            return time.time() - (info.get("ts") or 0) > 900
        return history.behind(df["date"].iloc[-1], info.get("ts") or 0)

    async def load_history(self, sym: str, force: bool = False) -> None:
        if sym in self._loading:
            return
        info = self.hist_info.get(sym)
        now = time.time()
        if not force and info:
            if info["state"] == "ok" and now - info["ts"] < CACHE_TTL and not self._behind_mem(sym, info):
                return
            if info["state"] == "error" and now - info["ts"] < RETRY_AFTER:
                return
        self._loading.add(sym)
        gen = self._gen
        try:
            if self.hub.mode == "demo":
                px = self._live_price(sym) or (getattr(self.hub.feed, "st", {}).get(sym) or {}).get("price")
                if not px:        # demo chưa tạo giá cho mã này: thử lại ở vòng sau thay vì dùng giá bịa
                    return
                df_demo = await asyncio.to_thread(history.demo_history, sym, float(px))
                if gen != self._gen:
                    return
                self.hist[sym] = df_demo
                self.hist_info[sym] = {"state": "ok", "source": "demo", "ts": now,
                                       "msg": "Lịch sử GIẢ LẬP (chế độ demo)"}
                return
            cached = await asyncio.to_thread(history.load_cached, sym)
            fresh_cache = False
            if cached is not None and len(cached):
                age = now - history.cache_path(sym).stat().st_mtime
                fresh_cache = age < CACHE_TTL and not history.behind(cached["date"].iloc[-1], history.cache_path(sym).stat().st_mtime, now)
                if sym not in self.hist:
                    self.hist[sym] = adjust.apply(cached, adjust.events(sym))
                    self.hist_info[sym] = {"state": "ok", "source": "cache",
                                           "ts": now if (fresh_cache or not self.hub.creds.configured) else 0,
                                           "msg": f"Lịch sử từ cache ({len(cached)} phiên)"}
            if fresh_cache and not force and not (info and info.get("prov")):
                return
            if not self.hub.creds.configured:
                if sym not in self.hist:
                    self.hist_info[sym] = {"state": "error", "source": None, "ts": now,
                                           "msg": "Chưa có API key nên không tải được lịch sử."}
                return
            self.hist_info.setdefault(sym, {"state": "loading", "source": None, "ts": now, "msg": "Đang tải lịch sử…"})
            try:
                client = self._client()
                df = await asyncio.to_thread(history.fetch_daily, client, sym, HIST_YEARS)
                if gen != self._gen or self.hub.mode != "live":
                    return                 # đã đổi nguồn dữ liệu trong lúc tải
                await asyncio.to_thread(history.save_cache, sym, df)
                history.prune_holidays(df)       # ngày bị ghi nhầm là nghỉ nhưng DNSE có nến: tự gỡ
                prov = None
                exp = history.expected_session()
                if pd.Timestamp(df["date"].iloc[-1]).date() < exp:      # DNSE chưa có nến ngày của phiên đã đóng: dựng nến tạm từ nến 5 phút
                    try:
                        b = await asyncio.to_thread(history.fetch_session_bar, client, sym, exp)
                    except Exception as e:  # noqa: BLE001
                        log.warning("Dựng nến tạm %s lỗi: %s", sym, e)
                        b = None
                    if b:
                        df = pd.concat([df, pd.DataFrame([{k: b[k] for k in history.COLS}])], ignore_index=True)
                        prov = exp.isoformat()
                if gen != self._gen or self.hub.mode != "live":
                    return
                self.hist[sym] = adjust.apply(df, adjust.events(sym))
                self.hist_info[sym] = {"state": "ok", "source": "rest", "ts": time.time(), "prov": prov,
                                       "msg": f"Lịch sử từ DNSE ({len(df)} phiên)" + (f"; phiên {prov[8:10]}/{prov[5:7]} là nến TẠM dựng từ nến 5 phút (DNSE chưa có nến ngày)" if prov else "")}
                self.ml_cache.pop(sym, None) if self.ml_cache.get(sym, {}).get("bars") != len(df) else None
            except Exception as e:  # noqa: BLE001  (không để lộ key; chỉ ghi thông điệp lỗi)
                log.warning("Tải lịch sử %s lỗi: %s", sym, e)
                if sym in self.hist:  # vẫn dùng cache cũ
                    self.hist_info[sym] = {"state": "ok", "source": "cache", "ts": time.time() - CACHE_TTL + RETRY_AFTER,
                                           "msg": f"Dùng cache cũ ({len(self.hist[sym])} phiên); tải mới lỗi: {e}"}
                else:
                    self.hist_info[sym] = {"state": "error", "source": None, "ts": time.time(),
                                           "msg": f"Không tải được lịch sử: {e}"}
        finally:
            self._loading.discard(sym)

    # ------------------------------------------------- mã cùng ngành (so sánh ngành)
    PEER_LIMIT = 8
    PEER_YEARS = 3.0

    def _pending_peers(self) -> list[str]:
        out: list[str] = []
        now = time.time()
        for s in list(self.hub.symbols):
            for p in symbols.peers(s, self.PEER_LIMIT):
                if p in self.hub.symbols or p in self.peer_stats or p in out:
                    continue
                if now - self._peer_fail.get(p, 0) < RETRY_AFTER:
                    continue
                out.append(p)
        return out

    async def load_peer(self, p: str) -> bool:
        """Nạp lịch sử một mã cùng ngành. Trả về True nếu có gọi mạng (để run() nghỉ nhẹ giữa các mã)."""
        gen = self._gen
        net = False
        try:
            if self.hub.mode == "demo":
                px = 20.0 + (zlib.crc32(p.encode()) % 800) / 10.0
                df = await asyncio.to_thread(history.demo_history, p, px)
            else:
                df = await asyncio.to_thread(history.load_cached, p)
                fresh = df is not None and len(df) and (time.time() - history.cache_path(p).stat().st_mtime) < CACHE_TTL
                if not fresh:
                    if not self.hub.creds.configured:
                        if df is None or not len(df):
                            self._peer_fail[p] = time.time()
                            return False
                    else:
                        net = True
                        try:
                            df = await asyncio.to_thread(history.fetch_daily, self._client(), p, self.PEER_YEARS)
                            await asyncio.to_thread(history.save_cache, p, df)
                        except Exception as e:  # noqa: BLE001
                            log.warning("Tải lịch sử mã cùng ngành %s lỗi: %s", p, e)
                            if "429" in str(e):
                                self._peer_pause = time.time() + 60
                            if df is None or not len(df):
                                self._peer_fail[p] = time.time()
                                return net
            if gen != self._gen:
                return net
            df = adjust.apply(df, adjust.events(p)) if self.hub.mode != "demo" else df
            idx = self._idx_scaled()
            st = await asyncio.to_thread(sector.metrics, df, idx)
            if gen != self._gen:
                return net
            if st:
                self.peer_hist[p] = df
                self.peer_stats[p] = st
            else:
                self._peer_fail[p] = time.time()
        except Exception:  # noqa: BLE001
            log.exception("Nạp mã cùng ngành %s lỗi", p)
            self._peer_fail[p] = time.time()
        return net

    def sector_view(self, sym: str, idx_df) -> tuple[dict, float | None]:
        df = self._scaled(sym)
        sec = symbols.sector_of(sym)
        key = (len(df) if df is not None else 0, str(df["date"].iloc[-1]) if df is not None and len(df) else "", len(self.peer_stats))
        c = self._own_cache.get(sym)
        if c and c[0] == key:
            own = c[1]
        else:
            own = sector.metrics(df, idx_df) if df is not None else None
            self._own_cache[sym] = (key, own)
        peers = {p: self.peer_stats[p] for p in symbols.peers(sym, self.PEER_LIMIT) if p in self.peer_stats}
        cmp_ = sector.compare(own, peers, sec)
        cmp_["symbolInfo"] = symbols.info(sym)
        cmp_["pending"] = len([p for p in symbols.peers(sym, self.PEER_LIMIT) if p not in self.peer_stats and p not in self.hub.symbols])
        return cmp_, cmp_.get("sectorRet60")

    def compare_view(self, sym: str) -> dict:
        """Chuỗi giá đóng cửa ngày của mã, các mã cùng ngành và VN-Index để vẽ biểu đồ so sánh (UI tự quy về 100)."""
        def pack(df):
            if df is None or len(df) < 30:
                return None
            d = df.tail(520)
            return [[t.strftime("%Y-%m-%d"), round(float(c), 4)] for t, c in zip(d["date"], d["close"]) if c == c and c > 0]
        series: dict = {}
        names: dict = {}
        own = pack(self.hist.get(sym))
        if own:
            series[sym] = own
        plist = symbols.peers(sym, self.PEER_LIMIT)
        for p in plist:
            df = self.hist.get(p) if p in self.hub.symbols else None
            if df is None:
                df = self.peer_hist.get(p)
            pk = pack(df)
            if pk:
                series[p] = pk
        for k in series:
            inf = symbols.info(k)
            names[k] = inf["name"] if inf else k
        idx = pack(self.idx_hist)
        if idx:
            series[market.INDEX_NAME] = idx
            names[market.INDEX_NAME] = market.INDEX_NAME
        return {"type": "compare", "symbol": sym, "sector": symbols.sector_of(sym), "series": series, "names": names,
                "index": market.INDEX_NAME if idx else None,
                "pending": len([p for p in plist if p not in series])}

    # ------------------------------------------------------- tin tức
    def _hist_any(self, sym: str):
        df = self.hist.get(sym)
        return df if df is not None else self.peer_hist.get(sym)

    def news_stats(self, store) -> list[dict]:
        """Phản ứng vượt trội 1 phiên theo nhãn cảm xúc, tính từ các tin đã lưu của mọi mã đã có lịch sử giá."""
        now = time.time()
        c = getattr(self, "_news_stat_cache", None)
        if c and now - c[0] < 300 and c[1] == len(store.items):
            return c[2]
        rows = []
        for it in store.items.values():
            for s in it["syms"][:2]:
                r = newsmod.reaction(self._hist_any(s), self.idx_hist, it["ts"])
                if r and r.get("d1x") is not None:
                    rows.append((it["label"], r))
        out = newsmod.stats_by_label(rows)
        self._news_stat_cache = (now, len(store.items), out)
        return out

    def news_view(self, store, sym: str | None) -> dict:
        sec = symbols.sector_of(sym) if sym else None
        items = []
        if sym:
            for it in store.recent(40, sym=sym):
                items.append(newsmod.compact(it) | {"reaction": newsmod.reaction(self._hist_any(sym), self.idx_hist, it["ts"])})
        else:
            for it in store.recent(50):
                s0 = it["syms"][0] if it["syms"] else None
                items.append(newsmod.compact(it) | {"reaction": newsmod.reaction(self._hist_any(s0), self.idx_hist, it["ts"]) if s0 else None})
        def lite(lst):
            out = []
            for it in lst:
                c = newsmod.compact(it)
                for m in c["macro"]:
                    m["hit"] = bool(sec and sec in m["sectors"])
                out.append(c)
            return out
        return {"type": "newsview", "symbol": sym or "", "sector": sec, "items": items,
                "sectorItems": lite(store.recent(8, sector=sec)) if sec else [], "marketItems": lite(store.recent(10, market=True)),
                "stats": self.news_stats(store), "feeds": list(store.status.values()), "total": len(store.items),
                "now": time.time()}

    def index_candles(self) -> list[dict]:
        """Nến ngày của chỉ số (lịch sử + phiên hiện tại nếu có giá trực tiếp), đơn vị điểm chỉ số."""
        df = self._idx_live()
        if df is None or df.empty:
            return []
        d = df.tail(1300)
        ts = d["date"].dt.tz_localize("Asia/Ho_Chi_Minh")
        return [{"time": int(t.timestamp()), "open": float(o), "high": float(h), "low": float(l), "close": float(c), "volume": float(v)}
                for t, o, h, l, c, v in zip(ts, d["open"], d["high"], d["low"], d["close"], d["volume"])]

    # ----------------------------------------------------- chỉ số thị trường
    def _live_index(self) -> dict | None:
        r = self.hub.indexes.get(market.INDEX_NAME)
        if not r or r.get("value") in (None, 0):
            return None
        return {"price": float(r["value"]), "high": r.get("high"), "low": r.get("low"), "vol": None}

    async def load_index(self, force: bool = False) -> None:
        if self._idx_loading:
            return
        now = time.time()
        info = self.idx_info
        idx_behind = self.idx_hist is not None and info.get("source") != "demo" and not self.idx_hist.empty and history.behind(self.idx_hist["date"].iloc[-1], info.get("ts") or 0, now)
        if not force and self.idx_hist is not None and info["state"] == "ok" and now - info["ts"] < CACHE_TTL and not idx_behind:
            return
        if not force and info["state"] == "error" and now - info["ts"] < RETRY_AFTER:
            return
        self._idx_loading = True
        gen = self._gen
        name = market.INDEX_NAME
        try:
            if self.hub.mode == "demo":
                live = self._live_index() or {}
                px = live.get("price") or (getattr(self.hub.feed, "st", {}).get(name) or {}).get("price")
                if not px:
                    return
                df = await asyncio.to_thread(history.demo_history, name, float(px))
                if gen == self._gen:
                    self.idx_hist = df
                    self.idx_info = {"state": "ok", "source": "demo", "ts": now, "msg": f"Lịch sử {name} GIẢ LẬP (chế độ demo)"}
                return
            cached = await asyncio.to_thread(history.load_cached, market.CACHE_KEY)
            fresh = False
            if cached is not None and len(cached) >= 60:
                _mt = history.cache_path(market.CACHE_KEY).stat().st_mtime
                fresh = now - _mt < CACHE_TTL and not history.behind(cached["date"].iloc[-1], _mt, now)
                if self.idx_hist is None:
                    self.idx_hist = cached
                    self.idx_info = {"state": "ok", "source": "cache", "ts": now if fresh else 0,
                                     "msg": f"Lịch sử {name} từ cache ({len(cached)} phiên)"}
            if fresh and not force:
                return
            try:
                client = self._client() if self.hub.creds.configured else None
                df, src = await asyncio.to_thread(market.fetch_index, client, HIST_YEARS)
                if gen != self._gen or self.hub.mode != "live":
                    return
                await asyncio.to_thread(history.save_cache, market.CACHE_KEY, df)
                self.idx_hist = df
                self._idx_live_cache = None
                self.idx_info = {"state": "ok", "source": src, "ts": time.time(), "msg": f"Lịch sử {name} từ {src} ({len(df)} phiên)"}
            except Exception as e:  # noqa: BLE001
                log.warning("Tải lịch sử %s lỗi: %s", name, e)
                if self.idx_hist is not None:
                    self.idx_info = {"state": "ok", "source": "cache", "ts": time.time() - CACHE_TTL + RETRY_AFTER,
                                     "msg": f"Dùng cache cũ của {name}; tải mới lỗi: {e}"}
                else:
                    self.idx_info = {"state": "error", "source": None, "ts": time.time(), "msg": f"Không tải được lịch sử {name}: {e}"}
        finally:
            self._idx_loading = False

    def _idx_scaled(self):
        df = self.idx_hist
        if df is None or df.empty:
            return None
        live = self._live_index()
        if live:
            df, _ = analytics.reconcile_scale(df, live["price"])
        return df

    def _idx_live(self):
        """Lịch sử chỉ số + nến phiên hiện tại từ giá chỉ số realtime (có cache để chấm nhiều mã không tính lại)."""
        df = self._idx_scaled()
        if df is None:
            return None
        live = self._live_index()
        key = (len(df), str(df["date"].iloc[-1]), round(float(df["close"].iloc[-1]), 3), None if not live else round(live["price"], 2))
        if self._idx_live_cache and self._idx_live_cache[0] == key:
            return self._idx_live_cache[1]
        out, _ = analytics._with_live_bar(df, live)
        self._idx_live_cache = (key, out)
        return out

    # --------------------------------------------------------- chấm điểm
    def _live(self, sym: str) -> dict | None:
        r = self.hub.rows.get(sym)
        return r if r and r.get("price") is not None else None

    def _scaled(self, sym: str):
        """Lịch sử đã đưa về cùng đơn vị với giá trên bảng (giá thô = giá hiển thị x price_div)."""
        df = self.hist.get(sym)
        if df is None or df.empty:
            return None
        live = self._live(sym)
        if live:
            df, _ = analytics.reconcile_scale(df, float(live["price"]))
        else:
            f = self._disp_factor(sym, df) * self.price_div
            if f != 1.0:
                df = df.copy()
                for col in ("open", "high", "low", "close"):
                    df[col] = df[col] * f
        return df

    def backtest(self, sym: str) -> dict | None:
        df = self._scaled(sym)
        if df is None:
            return None
        key = (len(df), str(df["date"].iloc[-1]), round(float(df["close"].iloc[-1]), 4))
        ix = self._idx_scaled()
        key = key + (None if ix is None else (len(ix), str(ix["date"].iloc[-1])),)
        c = self._bt_cache.get(sym)
        if c and c[0] == key:
            return c[1]
        res = strategy.backtest(df, idx=ix)
        self._bt_cache[sym] = (key, res)
        return res

    def score_flow(self, sym: str, n: int = 90) -> dict:
        """Điểm kỹ thuật và 4 thành phần (xu hướng, động lượng, dòng tiền, vị trí giá) của n phiên gần nhất; phiên cuối gồm giá trực tiếp."""
        df = self._scaled(sym)
        if df is None or len(df) < 60:
            return {"ok": False, "message": "Cần ít nhất 60 phiên lịch sử để vẽ dòng điểm."}
        df, _ = analytics._with_live_bar(df, self._live(sym))
        key = (len(df), str(df["date"].iloc[-1]), round(float(df["close"].iloc[-1]), 4), n)
        hit = self._sf_cache.get(sym)
        if hit and hit[0] == key:
            return hit[1]
        score, comps = strategy.tech_components(df.reset_index(drop=True))
        k = min(n, len(df))
        r1 = lambda a: [None if x != x else round(float(x), 1) for x in list(a)[-k:]]  # noqa: E731
        out = {"ok": True, "dates": [pd.Timestamp(d).strftime("%Y-%m-%d") for d in df["date"].iloc[-k:]], "score": r1(score.to_numpy(float)),
               "trend": r1(comps["trend"]), "momentum": r1(comps["momentum"]), "flow": r1(comps["flow"]), "position": r1(comps["position"]),
               "live": bool(self._live(sym))}
        self._sf_cache[sym] = (key, out)
        return out

    def plan(self, sym: str, bt: dict | None) -> dict | None:
        df = self._scaled(sym)
        if df is None:
            return None
        df, _ = analytics._with_live_bar(df, self._live(sym))
        return strategy.make_plan(df, bt)

    def analyze(self, sym: str, full: bool = False) -> dict:
        idx_df = self._idx_live()
        mfn = (lambda d: market.context(d, idx_df)) if idx_df is not None else None
        rule = analytics.score_symbol(self.hist.get(sym), self._live(sym), mfn)
        mlr = self.ml_cache.get(sym)
        fin = ml.blend(rule["score"], mlr)
        label = analytics.label(fin["score"]) if fin["score"] is not None else None
        info = dict(self.hist_info.get(sym, {"state": "loading", "msg": "Đang chờ tải lịch sử…"}))
        hd = self.hist.get(sym)
        if hd is not None and len(hd) and info.get("source") != "demo":      # nến mới nhất cũ hơn phiên đã đóng gần nhất: báo để người dùng biết và tải lại
            last, exp = pd.Timestamp(hd["date"].iloc[-1]).date(), history.expected_session()
            if last < exp:
                info["lag"] = {"last": last.isoformat(), "exp": exp.isoformat()}
        extra = {}
        if full:
            bt = self.backtest(sym)
            pl = self.plan(sym, bt)
            ctx = rule.get("marketCtx")
            if pl and pl.get("ok") and pl.get("active") and ctx and (ctx.get("regime") or {}).get("level") == "down":
                pl["marketWarn"] = f"{market.INDEX_NAME} đang yếu (dưới các đường trung bình): tín hiệu mua mới thường kém tin cậy hơn, cân nhắc giảm khối lượng hoặc chờ thị trường cải thiện."
            pats = self.patterns(sym)
            extra = {"bt": bt, "plan": pl, "patterns": pats, **self.deep(sym, rule, fin, label, pl, bt, mlr, pats, idx_df)}
        return {**extra, "market": {"info": self.idx_info, "ctx": rule.get("marketCtx"), "name": market.INDEX_NAME},
                "type": "analysis", "symbol": sym, "mode": self.hub.mode, "rule": rule, "ml": mlr,
                "mlBusy": sym in self.ml_busy, "mlProg": self.ml_prog.get(sym), "final": {**fin, "label": label}, "history": info,
                "params": {"horizon": ml.HORIZON, "blendWeight": ml.BLEND_WEIGHT, "pMax": ml.P_MAX,
                          "aucMin": ml.AUC_MIN, "minBars": ml.MIN_BARS}}

    def deep(self, sym, rule, fin, label, pl, bt, mlr, pats, idx_df) -> dict:
        """Hội đồng mô hình, rủi ro, so sánh ngành, kịch bản vào lệnh và khuyến nghị tổng hợp."""
        out: dict = {}
        df = self._scaled(sym)
        if df is None or df.empty:
            return out
        ix = self._idx_scaled()
        try:
            sec, sret = self.sector_view(sym, ix)
            out["sector"] = sec
            out["council"] = models.council(df, ix, sret, mlr)
            out["risk"] = risk.profile(df, ix)
            dfp, _ = analytics._with_live_bar(df, self._live(sym))
            key = (len(dfp), str(dfp["date"].iloc[-1]), round(float(dfp["close"].iloc[-1]), 2))
            c = self._ext_cache.get(sym)
            if c and c[0] == key:
                out["trade"] = c[1]
            else:
                out["trade"] = trade.analyze(dfp, pl, pats)
                self._ext_cache[sym] = (key, out["trade"])
            ctx = rule.get("marketCtx") or {}
            regime = (ctx.get("regime") or {}).get("level")
            out["reco"] = recommend.build({**fin, "label": label}, pl, out["council"], sec, out["risk"], bt, mlr, regime, pats)
        except Exception as e:  # noqa: BLE001
            log.exception("Phân tích chuyên sâu %s lỗi", sym)
            out["deepError"] = str(e)
        return out

    def patterns(self, sym: str) -> dict:
        df = self.hist.get(sym)
        if df is None or df.empty:
            return {"ok": False, "message": "Chưa có lịch sử để vẽ mô hình giá."}
        f = self._disp_factor(sym, df)
        d = df.copy()
        for c in ("open", "high", "low", "close"):
            d[c] = d[c] * f
        try:
            return patterns.analyze(d)
        except Exception as e:  # noqa: BLE001
            log.warning("Mô hình giá %s lỗi: %s", sym, e)
            return {"ok": False, "message": f"Không tính được mô hình giá: {e}"}

    @staticmethod
    def _disp_factor(sym: str, df: pd.DataFrame) -> float:
        """Hệ số đưa giá lịch sử về đơn vị nghìn đồng như bảng giá (VND đầy đủ -> chia 1000)."""
        if history.market_type(sym) == "DERIVATIVE" or df.empty:
            return 1.0
        return 0.001 if float(df["close"].iloc[-1]) >= 1000 else 1.0

    def last_close(self, sym: str) -> dict | None:
        """Giá đóng cửa phiên gần nhất từ lịch sử, dùng khi chưa có giá trực tiếp (thị trường đóng cửa)."""
        df = self.hist.get(sym)
        return None if df is None or df.empty else self._lc(sym, df)

    def band_for(self, sym: str) -> tuple[str, str]:
        """Sàn (biên độ) của mã và nguồn xác định: người dùng đặt > sàn báo trong dữ liệu trực tiếp > suy từ lịch sử."""
        b = adjust.band_setting(sym)
        if b:
            return b, "bạn đặt"
        m = BAND_BY_MARKET.get(str((self.hub.rows.get(sym) or {}).get("market") or "").upper())
        if m:
            return m, "dữ liệu sàn"
        df = self.hist.get(sym)
        if df is not None and len(df) > 30:
            cl = df["close"].tail(500)
            mx = float((cl / cl.shift(1) - 1).abs().max())
            return ("UPCOM" if mx > 0.108 else "HNX" if mx > 0.078 else "HOSE"), "ước từ lịch sử"
        return "HOSE", "mặc định"

    def _lc(self, sym: str, df: pd.DataFrame) -> dict:
        f = self._disp_factor(sym, df)
        px = float(df["close"].iloc[-1]) * f
        prev = float(df["close"].iloc[-2]) * f if len(df) > 1 else None
        out = {"px": px, "prev": prev, "date": df["date"].iloc[-1].strftime("%d/%m"),
               "o": float(df["open"].iloc[-1]) * f, "h": float(df["high"].iloc[-1]) * f,
               "l": float(df["low"].iloc[-1]) * f, "v": float(df["volume"].iloc[-1])}
        if prev:   # TC/trần/sàn của chính phiên này: tham chiếu = đóng cửa phiên liền trước
            band, src = self.band_for(sym)
            out["ref"] = round(prev, 2)
            out["ceil"], out["floor"] = price_limits(prev, band)
            out["band"], out["bandSrc"] = band, src
        return out

    def session_limits(self, sym: str):
        """TC/trần/sàn của phiên hiện tại (hoặc phiên sắp tới) tính từ lịch sử, dùng khi sàn chưa gửi dữ liệu."""
        df = self.hist.get(sym)
        if df is None or len(df) < 2 or (self.hist_info.get(sym) or {}).get("source") == "demo":
            return None
        f = self._disp_factor(sym, df)
        today = history.datetime.now(history.VN_TZ).date()
        if df["date"].iloc[-1].date() >= today:        # nến hôm nay đã có: tham chiếu là phiên trước đó
            ref, basis = float(df["close"].iloc[-2]) * f, df["date"].iloc[-2]
        else:
            ref, basis = float(df["close"].iloc[-1]) * f, df["date"].iloc[-1]
        band, src = self.band_for(sym)
        ceil, floor = price_limits(ref, band)
        return {"ref": round(ref, 2), "ceil": ceil, "floor": floor, "basis": basis.strftime("%d/%m"), "band": band, "bandSrc": src}

    def daily_candles(self, sym: str, price_div: float) -> list[dict]:
        """Nến ngày từ lịch sử REST, theo định dạng nến của UI (giá thô = giá hiển thị * price_div)."""
        df = self.hist.get(sym)
        if df is None or df.empty:
            return []
        demo = (self.hist_info.get(sym) or {}).get("source") == "demo"   # lịch sử demo đã ở đơn vị giá thô của bảng giá
        f = 1.0 if demo else self._disp_factor(sym, df) * price_div
        d = df.tail(1300)
        ts = d["date"].dt.tz_localize("Asia/Ho_Chi_Minh")
        out = []
        for t, o, h, l, c, v in zip(ts, d["open"], d["high"], d["low"], d["close"], d["volume"]):
            out.append({"time": int(t.timestamp()), "open": float(o) * f, "high": float(h) * f,
                        "low": float(l) * f, "close": float(c) * f, "volume": float(v)})
        return out

    def compact(self, sym: str) -> dict:
        a = self.analyze(sym)
        out = {"s": a["final"]["score"], "l": a["final"]["label"], "ml": a["final"]["mlUsed"],
               "r": (a["rule"]["risk"] or {}).get("level"), "h": a["history"].get("state")}
        info = self.hist_info.get(sym) or {}
        if self.hist.get(sym) is not None and info.get("source") == "demo":
            out["vz"] = self.value_zone(sym)
        if self.hist.get(sym) is not None and info.get("source") != "demo":
            out["lc"] = self.last_close(sym)
            out["vz"] = self.value_zone(sym)
            lim = self.session_limits(sym)
            if lim and self.hub.limits.get(sym) != lim:
                self.hub.limits[sym] = lim
                self.hub._dirty_rows.add(sym)
        return out

    def _disp_live(self, sym: str, df: pd.DataFrame, live: dict | None) -> pd.DataFrame:
        """Nến ngày theo đơn vị hiển thị, ghép giá trực tiếp thành nến tạm của phiên hiện tại."""
        f = self._disp_factor(sym, df)
        d = df.copy()
        for c in ("open", "high", "low", "close"):
            d[c] = d[c].astype(float) * f
        if live and (self.hist_info.get(sym) or {}).get("source") != "demo":
            pdv = self.price_div or 1.0
            lv = {"price": float(live["price"]) / pdv, "open": (live.get("open") or live["price"]) / pdv,
                  "high": (live.get("high") or live["price"]) / pdv, "low": (live.get("low") or live["price"]) / pdv, "vol": live.get("vol")}
            d, _ = analytics._with_live_bar(d, lv)
        return d

    def zones_get(self, sym: str) -> dict:
        df = self.hist.get(sym)
        z = zones.detail(self._disp_live(sym, df, self._live(sym))) if df is not None and len(df) >= 80 else None
        return {"type": "zones", "symbol": sym, "z": z}

    async def load_vin(self) -> bool:
        """Nạp lịch sử các mã nhóm Vingroup chưa có trong bảng giá (để tính tác động lên VN-Index). True nếu có gọi mạng."""
        if self.hub.mode == "demo" or not self.hub.creds.configured:
            return False
        for s in vingrp.SHARES:
            now = time.time()
            if s in self.hub.symbols or now - self._vin_ts.get(s, 0) < RETRY_AFTER:
                continue
            gen = self._gen
            df = self.vin_hist.get(s)
            if df is None:
                df = await asyncio.to_thread(history.load_cached, s)
            p = history.cache_path(s)
            mt = p.stat().st_mtime if df is not None and p.exists() else 0
            if not mt or now - mt >= CACHE_TTL or history.behind(df["date"].iloc[-1], mt, now) or (s != "VPL" and pd.Timestamp(df["date"].iloc[0]) > pd.Timestamp(vingrp.OLD_BASE)):   # VPL lên sàn 5/2025
                self._vin_ts[s] = now
                try:
                    df = await asyncio.to_thread(history.fetch_daily, self._client(), s, HIST_YEARS)
                    await asyncio.to_thread(history.save_cache, s, df)
                except Exception as e:  # noqa: BLE001
                    log.warning("Tải lịch sử %s (nhóm Vin) lỗi: %s", s, e)
                    if df is None:
                        return True
                if gen == self._gen:
                    self.vin_hist[s] = adjust.apply(df, adjust.events(s))
                return True
            if s not in self.vin_hist:
                self.vin_hist[s] = adjust.apply(df, adjust.events(s))
        return False

    def mvin_get(self) -> dict:
        if self.hub.mode == "demo":
            return {"type": "mvin", "ok": False, "msg": "Chế độ demo dùng giá giả lập nên không tính tác động của nhóm Vin."}
        hist = {s: d for s in vingrp.SHARES if (d := self.hist.get(s) if self.hist.get(s) is not None else self.vin_hist.get(s)) is not None and len(d)}
        ix = self.idx_hist
        key = (self._gen, tuple((s, len(d), str(d["date"].iloc[-1]), float(d["close"].iloc[-1]), float(d["close"].iloc[0])) for s, d in hist.items()),
               None if ix is None or not len(ix) else (len(ix), str(ix["date"].iloc[-1]), float(ix["close"].iloc[-1])))
        if not (self._mvin and self._mvin[0] == key):
            self._mvin = (key, vingrp.view(ix, hist))
        return {"type": "mvin", **self._mvin[1]}

    def value_zone(self, sym: str):
        """Điểm "vùng giá hấp dẫn" (xem valuezone.py), có ghép giá trực tiếp thành nến tạm của phiên hiện tại; lưu tạm 30 giây."""
        df = self.hist.get(sym)
        if df is None or len(df) < 80:
            return None
        live = self._live(sym)
        key = (len(df), float(df["close"].iloc[-1]), float(df["close"].iloc[0]), live.get("price") if live else None, int(time.time() // 30))
        hit = self._vz.get(sym)
        if hit and hit[0] == key:
            return hit[1]
        try:
            d = self._disp_live(sym, df, live)
            v = valuezone.assess(d, 1.0)
            if v and v.get("entry") and (self.hist_info.get(sym) or {}).get("source") != "demo":
                signals.live_record(sym, v, d["date"].iloc[-1].strftime("%Y-%m-%d"))
        except Exception as e:  # noqa: BLE001
            log.debug("vz %s lỗi: %s", sym, e)
            v = None
        self._vz[sym] = (key, v)
        return v

    def bt_symbol(self, sym: str, bars: int = 400):
        """Kiểm chứng bộ lọc điểm vào trên lịch sử của một mã (chạy nặng, gọi trong luồng riêng)."""
        df = self.hist.get(sym)
        if df is None or len(df) < 120:
            return [], {}
        f = self._disp_factor(sym, df)
        d = df.copy()
        for c in ("open", "high", "low", "close"):
            d[c] = d[c].astype(float) * f
        sigs, base = signals.backtest_symbol(d, bars)
        for x in sigs:
            x["sym"] = sym
        return sigs, base

    # ------------------------------------------------------- theo dõi thực tế và hiệu suất
    def fwd_tick(self) -> None:
        """Sau 14:45 ngày giao dịch: ghi lại danh sách tín hiệu của hôm nay (một lần mỗi ngày) để chấm kết quả sau này."""
        if not fwdlog.record_ok() or self.hub.mode != "live":
            return
        day = fwdlog.datetime.now(fwdlog.VN).date().isoformat()
        if day in fwdlog._load():
            return
        vz = {}
        for sym in list(self.hub.symbols):
            if (self.hist_info.get(sym) or {}).get("source") == "demo":
                continue
            vz[sym] = self.value_zone(sym)
        if sum(1 for v in vz.values() if v) >= 3:
            fwdlog.record(day, vz)

    def fwd_get(self) -> dict:
        log = fwdlog._load()
        hist = {s: df for s, df in self.hist.items() if df is not None}
        return {"type": "fwd", **fwdlog.evaluate(log, hist, self.idx_hist), "recent": {d: log[d] for d in sorted(log)[-5:]},
                "minN": fwdlog.MIN_N, "horizons": list(fwdlog.HORIZONS)}

    def perf_get(self, events: list, cap0: float, buy_fee: float, sell_fee: float, tax: float) -> dict:
        ev = []
        for e in (events or [])[:5000]:
            try:
                ev.append({"d": str(e["d"])[:10], "s": str(e["s"]).upper(), "side": "B" if e["side"] == "B" else "S", "q": int(e["q"]), "p": float(e["p"])})
            except Exception:  # noqa: BLE001
                continue
        st = perf.stats(ev, buy_fee, sell_fee, tax)
        closes = {}
        for s in {e["s"] for e in ev}:
            df = self.hist.get(s)
            if df is not None and len(df):
                f = self._disp_factor(s, df)
                closes[s] = pd.Series(df["close"].astype(float).to_numpy() * f, index=pd.to_datetime(df["date"]))
        idx = None
        if self.idx_hist is not None and len(self.idx_hist):
            idx = pd.Series(self.idx_hist["close"].astype(float).to_numpy(), index=pd.to_datetime(self.idx_hist["date"]))
        curve = perf.equity_curve(ev, closes, idx, float(cap0), buy_fee, sell_fee, tax)
        return {"type": "perf", "stats": {k: v for k, v in st.items() if k != "trades"}, "trades": st["trades"][-200:], "curve": curve,
                "missing": sorted({e["s"] for e in ev} - set(closes))}

    def mflow_get(self) -> dict:
        """Dòng tiền toàn thị trường: mọi mã đã có lịch sử trong bộ nhớ (bảng giá + mã cùng ngành)."""
        hist = {s: df for s, df in {**self.peer_hist, **self.hist}.items() if df is not None and len(df)}
        ix = self.idx_hist
        key = (self._gen, tuple(sorted((s, len(d), str(d["date"].iloc[-1]), float(d["close"].iloc[-1])) for s, d in hist.items())),
               None if ix is None or not len(ix) else (len(ix), str(ix["date"].iloc[-1]), float(ix["close"].iloc[-1])), sum(len(v) for v in self.hub.fhist.values()))
        if not (self._mflow and self._mflow[0] == key):
            self._mflow = (key, flowmkt.view(hist, ix, symbols.sector_of, {s: dict(v) for s, v in list(self.hub.fhist.items())}))
        return {"type": "mflow", **self._mflow[1], "mode": self.hub.mode}

    def signals_get(self) -> dict:
        live = signals.live_view(self.hist, self._disp_factor)
        return {"live": live[-300:], "liveSum": signals.summarize(live), "bt": signals.bt_load()}

    def all_scores(self) -> dict:
        return {s: self.compact(s) for s in list(self.hub.symbols)}

    # ------------------------------------------------------------- ML
    async def train(self, sym: str) -> dict:
        if sym in self.ml_busy:
            return self.analyze(sym)
        self.ml_busy.add(sym)
        try:
            async with self._ml_sem:
                await self.load_history(sym)
                df = self.hist.get(sym)
                if df is None or df.empty:
                    self.ml_cache[sym] = {"ok": False, "edge": False, "message": "Chưa có lịch sử để huấn luyện."}
                else:
                    live = self._live(sym)
                    if live:  # đưa về cùng đơn vị với giá realtime trước khi huấn luyện (chỉ ảnh hưởng thang giá)
                        df, _ = analytics.reconcile_scale(df, float(live["price"]))
                    def _prog(stage, done, total, msg, _s=sym):
                        self.ml_prog[_s] = {"stage": stage, "done": done, "total": total, "msg": msg, "t": time.time()}
                    self.ml_prog[sym] = {"stage": "data", "done": 0, "total": 1, "msg": "Bắt đầu", "t": time.time()}
                    self.ml_cache[sym] = await asyncio.to_thread(ml.evaluate, df, ml.HORIZON, True, self._idx_scaled(), _prog)
        except Exception as e:  # noqa: BLE001
            log.exception("ML %s lỗi", sym)
            self.ml_cache[sym] = {"ok": False, "edge": False, "message": f"Lỗi khi huấn luyện: {e}"}
        finally:
            self.ml_busy.discard(sym)
            self.ml_prog.pop(sym, None)
            if sym not in self.hub.symbols:      # mã bị xoá trong lúc huấn luyện: không giữ kết quả mồ côi
                self.ml_cache.pop(sym, None)
        return await asyncio.to_thread(self.analyze, sym, True)

    # ------------------------------------------------------- vòng nền
    def poke(self) -> None:
        self._wake.set()

    async def run(self) -> None:
        """Nạp lịch sử lần lượt từng mã, rồi chấm lại điểm định kỳ và phát những mã có thay đổi."""
        while True:
            try:
                await self.load_index()
                for sym in list(self.hub.symbols):
                    if sym not in self.hub.symbols:
                        continue
                    before = sym in self.hist
                    await self.load_history(sym)
                    if "HTTP 429" in (self.hist_info.get(sym) or {}).get("msg", ""):
                        log.warning("DNSE giới hạn tần suất (HTTP 429): tạm dừng tải lịch sử 60 giây")
                        await asyncio.sleep(60)
                        break
                    if not before and self.hub.mode == "live":
                        await asyncio.sleep(0.4)       # nhẹ tay với REST
                scores = await asyncio.to_thread(self.all_scores)
                try:
                    await asyncio.to_thread(self.fwd_tick)
                except Exception:  # noqa: BLE001
                    log.exception("Ghi tín hiệu theo dõi lỗi")
                changed = {s: v for s, v in scores.items() if self._last_scores.get(s) != v}
                if changed:
                    self._last_scores.update(changed)
                    await self.hub._broadcast({"type": "scores", "scores": changed})
                for _ in vingrp.SHARES:
                    if time.time() < self._peer_pause or not await self.load_vin():
                        break
                    await asyncio.sleep(0.4)
                for p in self._pending_peers()[:3]:
                    if time.time() < self._peer_pause:
                        break
                    if await self.load_peer(p):
                        await asyncio.sleep(0.4)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                log.exception("Vòng phân tích lỗi")
            waiting = (self.hub.mode == "demo" and (self.idx_hist is None or any(sym not in self.hist for sym in self.hub.symbols))) or bool(self._pending_peers() and time.time() >= self._peer_pause)
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=2 if waiting else SCORE_EVERY)
            except asyncio.TimeoutError:
                pass
            self._wake.clear()

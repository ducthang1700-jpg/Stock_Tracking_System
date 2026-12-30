"""DNSE Realtime Board - backend (FastAPI).

Backend giữ API key, nối WebSocket DNSE (qua SDK chính thức dnse-sdk-openapi),
gom dữ liệu rồi phát lại cho trình duyệt qua /ws.

Chỉ dùng dữ liệu thị trường (chỉ đọc). Không có chức năng đặt lệnh.
Key/secret có thể nhập ngay trên web (hộp thoại "Kết nối DNSE"). Secret chỉ đi một chiều
từ trình duyệt -> backend, không bao giờ được gửi ngược về trình duyệt.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import random
import re
import time
from collections import deque
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from backend.paths import ROOT, WEB
from urllib.parse import parse_qs, urlparse

from dotenv import load_dotenv, set_key
from backend import auth
from backend.tracking import signals
from backend import userstore
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse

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
try:
    from backend.feeds import news
except ImportError:   # thiếu file news.py: vẫn chạy, chỉ không có tin tức
    news = None
from backend.feeds import symbols
from backend.analysis import volsig
from backend.feeds import history
from backend.insight import Insight
from backend.readonly import read_only_ws

BASE = ROOT
ENV_FILE = Path(os.getenv("DNSE_ENV_FILE", str(BASE / ".env")))
load_dotenv(ENV_FILE)

# ----------------------------------------------------------------- cấu hình
PUBLIC_DEMO = os.getenv("PUBLIC_DEMO", "0") == "1"   # bản demo đưa lên mạng: chỉ dữ liệu giả lập, khóa nhập key, không ghi dữ liệu người xem
MODE = "demo" if PUBLIC_DEMO else os.getenv("MODE", "live").strip().lower()  # live | demo (chế độ lúc khởi động)
MAX_DEMO_CLIENTS = 40        # bản công khai: số kết nối cùng lúc
MAX_DEMO_MSGS = 60           # bản công khai: số tin nhắn mỗi 10 giây của một kết nối

ENV_URLS = {
    "prod": "wss://ws-openapi.dnse.com.vn",
    "sandbox": "wss://ws-sb-openapi.dnse.com.vn",
}


def _csv(name: str, default: str) -> list[str]:
    return [x.strip() for x in os.getenv(name, default).split(",") if x.strip()]


BOARDS = _csv("DNSE_BOARDS", "G1")
INDEXES = _csv("INDEXES", "VNINDEX,VN30,HNXINDEX,UPCOMINDEX")
DEFAULT_SYMBOLS = [s.upper() for s in _csv("SYMBOLS", "VNM,FPT,HPG,VCB,SSI,MWG")]
RESOLUTIONS = ["1", "5", "15", "1H", "1D"]
PRICE_DIV = float(os.getenv("PRICE_DIV", "1") or 1)
LOG_RAW = os.getenv("LOG_RAW", "0") == "1"
MAX_CANDLES = 500
MAX_SYMBOLS = 50
SYMBOL_RE = re.compile(r"^[A-Z0-9]{2,12}$")
WATCHLIST_FILE = BASE / "watchlist.json"
FHIST_FILE = Path(os.getenv("DNSE_DATA_DIR", str(BASE / "data"))) / "foreign.json"
CONNECT_COOLDOWN = 2.5  # giây giữa hai lần kết nối, tránh dồn dập làm DNSE khoá
def stale_symbols(rows: dict, now: float, min_peers: int = 3) -> list[str]:
    """Mã mà lệnh khớp cuối cùng app nhận được (rx, giờ máy chủ) thuộc ngày trước, trong khi ít nhất `min_peers` mã khác đã khớp hôm nay.
    Chỉ xét sau 10:00 giờ VN ở ngày giao dịch, để mã ít giao dịch chưa bị coi là lỗi. Mã chưa từng có giá thì bỏ qua."""
    vn = datetime.fromtimestamp(now, timezone(timedelta(hours=7)))
    if not in_session(now) or vn.hour * 60 + vn.minute < 10 * 60:
        return []
    today = vn.date()
    def day(rx):
        return datetime.fromtimestamp(rx, timezone(timedelta(hours=7))).date()
    fresh = sum(1 for r in rows.values() if r.get("rx") and day(r["rx"]) == today)
    if fresh < min_peers:
        return []
    return sorted(s for s, r in rows.items() if r.get("price") is not None and r.get("rx") and day(r["rx"]) < today)


def bar_to_row(bar: dict, div: float) -> dict:
    """Số liệu phiên hôm nay (dựng từ nến 5 phút) -> các trường của một dòng giá, cùng đơn vị với lệnh khớp trực tiếp."""
    return {"price": bar["close"] * div, "open": bar["open"] * div, "high": bar["high"] * div, "low": bar["low"] * div, "vol": bar["volume"]}


SILENCE_SECS = float(os.getenv("SILENCE_SECS", "240"))   # trong giờ giao dịch mà quá ngần này giây không nhận gì từ DNSE thì nối lại


def in_session(now: float | None = None) -> bool:
    """Đang trong khung khớp lệnh (giờ VN, ngày thường không phải ngày nghỉ đã biết), trừ 5 phút đầu và cuối cho yên tĩnh."""
    vn = datetime.fromtimestamp(now if now is not None else time.time(), timezone(timedelta(hours=7)))
    if vn.weekday() >= 5 or vn.date().isoformat() in history.holidays():
        return False
    m = vn.hour * 60 + vn.minute
    return 9 * 60 + 5 <= m <= 14 * 60 + 40


def feed_silent(now: float, last_msg: float, since: float, silence: float = SILENCE_SECS) -> bool:
    """Kết nối báo "live" nhưng trong giờ giao dịch không có gói tin nào quá `silence` giây (tính từ lần nhận cuối hoặc lúc nối)."""
    return in_session(now) and now - max(last_msg, since) > silence


CONNECT_TIMEOUT = float(os.getenv("CONNECT_TIMEOUT", "45"))  # quá thời gian này coi là không nối được

# các tiền tố kênh mà SDK lưu để tự đăng ký lại khi nối lại
MAX_CHANNELS = int(os.getenv("DNSE_MAX_CHANNELS", "200"))   # DNSE tài khoản thường: tối đa 200 kênh (mỗi cặp kênh-mã tính một)


def plan_channels(syms: list[str], cap: int | None = None) -> dict:
    """Chia ngân sách kênh theo thứ tự ưu tiên: (1) giá khớp + chào mua/bán + thông tin mã cho từng mã, (2) nến phút/giờ/ngày realtime,
    (3) khối ngoại. Mã nào ở cuối danh sách mà hết ngân sách thì bị bỏ qua phần đó. Chỉ số thị trường và một ít dự phòng được trừ trước."""
    budget = (cap if cap is not None else MAX_CHANNELS) - len(INDEXES) - 6
    per = 3 * len(BOARDS)
    nb = max(0, min(len(syms), budget // per))
    base, left = list(syms[:nb]), budget - nb * per
    no = min(nb, left // len(RESOLUTIONS)); ohlc = base[:no]; left -= no * len(RESOLUTIONS)
    nf = min(nb, left // len(BOARDS)); foreign = base[:nf]; left -= nf * len(BOARDS)
    return {"base": base, "ohlc": ohlc, "foreign": foreign, "over": list(syms[nb:]), "used": budget - left + len(INDEXES), "cap": cap if cap is not None else MAX_CHANNELS}


_SYMBOL_CHANNEL_PREFIXES = ("tick.", "top_price.", "security_definition.", "ohlc.", "foreign.")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("board")


def _ts(v) -> int:
    """Chuẩn hoá mốc thời gian (giây hoặc mili-giây) về giây."""
    v = float(v)
    return int(v / 1000) if v > 1e12 else int(v)


# ------------------------------------------------------------- thông tin key
class Creds:
    """API key/secret + môi trường. Chỉ nằm trong bộ nhớ backend (và .env nếu người dùng chọn lưu)."""

    def __init__(self, key: str = "", secret: str = "", env: str = "prod",
                 ws_url: str | None = None, saved: bool = False, save_pending: bool = False) -> None:
        self.key = key
        self.secret = secret
        self.env = env
        self.ws_url = ws_url or ENV_URLS.get(env, ENV_URLS["prod"])
        self.saved = saved                # key đang nằm trong .env
        self.save_pending = save_pending  # sẽ lưu vào .env sau khi kết nối thành công

    @property
    def configured(self) -> bool:
        return bool(self.key and self.secret)

    def hint(self) -> str:
        if not self.key:
            return ""
        return "••••" + self.key[-4:] if len(self.key) >= 8 else "••••"


def _initial_creds() -> Creds:
    url = os.getenv("DNSE_WS_URL", ENV_URLS["prod"]).strip().rstrip("/")
    env = next((k for k, v in ENV_URLS.items() if v == url), "custom")
    key = os.getenv("DNSE_API_KEY", "").strip()
    secret = os.getenv("DNSE_API_SECRET", "").strip()
    return Creds(key, secret, env, url, saved=bool(key and secret))


INITIAL_CREDS = _initial_creds()
# "Tuỳ chỉnh" chỉ hiện trong giao diện khi .env đặt DNSE_WS_URL khác hai địa chỉ chuẩn
CUSTOM_URL = INITIAL_CREDS.ws_url if INITIAL_CREDS.env == "custom" else None


def persist_creds(c: Creds) -> None:
    """Ghi key vào .env (chỉ gọi sau khi đã kết nối thành công)."""
    ENV_FILE.touch(exist_ok=True)
    p = str(ENV_FILE)
    set_key(p, "DNSE_API_KEY", c.key, quote_mode="always")
    set_key(p, "DNSE_API_SECRET", c.secret, quote_mode="always")
    set_key(p, "DNSE_WS_URL", c.ws_url, quote_mode="always")
    set_key(p, "MODE", "live", quote_mode="never")
    try:
        os.chmod(ENV_FILE, 0o600)  # trên Windows lệnh này không có tác dụng
    except OSError:
        pass


def clear_saved_creds() -> None:
    if ENV_FILE.exists():
        set_key(str(ENV_FILE), "DNSE_API_KEY", "", quote_mode="never")
        set_key(str(ENV_FILE), "DNSE_API_SECRET", "", quote_mode="never")


# --------------------------------------------------------------------- hub
class Hub:
    """Giữ trạng thái mới nhất và phát cho các trình duyệt đang mở."""

    def __init__(self) -> None:
        self.symbols: list[str] = []
        self.rows: dict[str, dict] = {}
        self.indexes: dict[str, dict] = {}
        self.candles: dict[tuple[str, str], list[dict]] = {}
        self.clients: set[WebSocket] = set()
        self.status = {"state": "starting", "msg": ""}
        self.mode = "live"
        self.creds = Creds()
        self._dirty_rows: set[str] = set()
        self._dirty_idx: set[str] = set()
        self._dirty_candles: dict[tuple[str, str], dict] = {}
        self._dirty_tape: list[dict] = []
        self.limits: dict[str, dict] = {}      # TC/trần/sàn tính từ lịch sử, dùng khi sàn chưa gửi
        self.tape: dict[str, deque] = {}
        self.fcodes: dict[str, dict] = {}      # mã -> {mã nhà đầu tư ngoại: tổng mua/bán luỹ kế trong ngày}
        self.fhist: dict[str, dict] = {}       # mã -> {ngày: [KL mua, KL bán, GT mua, GT bán]} tích luỹ từ lúc bạn chạy app
        self._fhist_dirty = False
        self._raw_logged: dict[str, int] = {}
        self.last_msg = 0.0
        self.chan_note = ""
        self._warned_res: set[str] = set()
        self.feed = None  # LiveFeed | DemoFeed

    # ---- lịch sử khối ngoại tự tích luỹ
    _fsave = 0.0

    def load_fhist(self) -> None:
        try:
            self.fhist = json.loads(FHIST_FILE.read_text(encoding="utf-8"))
        except Exception:
            self.fhist = {}

    def _save_fhist(self) -> None:
        self._fsave = time.time()
        self._fhist_dirty = False
        try:
            FHIST_FILE.parent.mkdir(parents=True, exist_ok=True)
            for s in self.fhist.values():   # giữ 120 ngày gần nhất
                for k in sorted(s)[:-120]:
                    s.pop(k, None)
            FHIST_FILE.write_text(json.dumps(self.fhist), encoding="utf-8")
        except Exception as e:  # noqa: BLE001
            log.warning("Không lưu được lịch sử khối ngoại: %s", e)

    # ---- watchlist
    def load_watchlist(self) -> None:
        syms: list[str] = []
        try:
            data = json.loads(WATCHLIST_FILE.read_text(encoding="utf-8"))
            syms = [s for s in data if isinstance(s, str) and SYMBOL_RE.match(s)]
        except Exception:
            pass
        for s in syms or DEFAULT_SYMBOLS:
            if s not in self.symbols and SYMBOL_RE.match(s):
                self.symbols.append(s)
        for s in self.symbols:
            self._row(s)

    def save_watchlist(self) -> None:
        try:
            WATCHLIST_FILE.write_text(json.dumps(self.symbols), encoding="utf-8")
        except Exception as e:  # noqa: BLE001
            log.warning("Không lưu được watchlist: %s", e)

    def _row(self, sym: str) -> dict:
        r = self.rows.get(sym)
        if r is None:
            r = self.rows[sym] = {
                "symbol": sym, "ref": None, "ceil": None, "floor": None,
                "price": None, "qty": None, "vol": None,
                "high": None, "low": None, "open": None,
                "bid": [], "offer": [], "time": None,
                "sector": symbols.sector_of(sym),
            }
        return r

    def reset_data(self) -> None:
        """Xoá dữ liệu giá khi đổi nguồn (tránh trộn dữ liệu demo với dữ liệu thật)."""
        self.indexes.clear()
        self.candles.clear()
        self.rows.clear()
        for s in self.symbols:
            self._row(s)
        self._dirty_rows.clear()
        self._dirty_idx.clear()
        self._dirty_candles.clear()

    def _accept(self, sym: str, board: str | None = None) -> bool:
        if sym not in self.rows:
            return False
        return not (board and BOARDS and board not in BOARDS)

    def _raw(self, kind: str, obj) -> None:
        self.last_msg = time.time()           # mốc nhận dữ liệu gần nhất, dùng cho bộ canh kết nối im lặng
        if LOG_RAW and self._raw_logged.get(kind, 0) < 3:
            self._raw_logged[kind] = self._raw_logged.get(kind, 0) + 1
            log.info("RAW %s: %s", kind, obj)

    # ---- handlers nhận đối tượng của SDK (dnse.websocket.models)
    def on_trade(self, t) -> None:
        self._raw("trade", t)
        if not self._accept(t.symbol, t.boardId):
            return
        r = self.rows[t.symbol]
        prev = r.get("price")
        r["rx"] = time.time()      # giờ máy chủ nhận lệnh khớp (để phát hiện mã không còn nhận giá)
        r.update(price=t.price, qty=t.quantity, vol=t.totalVolumeTraded,
                 high=t.highestPrice, low=t.lowestPrice, open=t.openPrice, time=t.time)
        self._tape_add(r, t.symbol, t.price, t.quantity, t.time, prev)
        self._dirty_rows.add(t.symbol)

    def _tape_add(self, r: dict, sym: str, price, qty, tm, prev) -> None:
        """Sổ khớp lệnh: mỗi lần khớp kèm chiều ước lượng. Chiều suy ra từ giá khớp so với giá chào mua/bán tốt nhất
        (quy tắc "chạm giá chào bán = mua chủ động"); không có chào giá thì dùng quy tắc tick."""
        if price is None or not qty:
            return
        bid = (r.get("bid") or [[None]])[0][0] if r.get("bid") else None
        off = (r.get("offer") or [[None]])[0][0] if r.get("offer") else None
        if off is not None and price >= off:
            side = "B"
        elif bid is not None and price <= bid:
            side = "S"
        elif prev is not None and price != prev:
            side = "B" if price > prev else "S"
        else:
            side = "N"
        if side == "B":
            r["abv"] = (r.get("abv") or 0) + qty
        elif side == "S":
            r["asv"] = (r.get("asv") or 0) + qty
        e = {"symbol": sym, "t": tm, "p": price, "q": qty, "s": side}
        self.tape.setdefault(sym, deque(maxlen=400)).append(e)
        if len(self._dirty_tape) < 300:
            self._dirty_tape.append(e)

    def on_foreign(self, f) -> None:
        self._raw("foreign", f)
        if f.symbol not in self.rows:
            return
        code = str(f.foreignInvestorTypeCode or "")
        num = lambda x: float(x or 0)
        self.fcodes.setdefault(f.symbol, {})[code] = [num(f.totalBuyVolume), num(f.totalSellVolume), num(f.totalBuyTradedAmount), num(f.totalSellTradedAmount)]
        tot = [sum(v[i] for v in self.fcodes[f.symbol].values()) for i in range(4)]
        r = self.rows[f.symbol]
        r.update(fbv=tot[0], fsv=tot[1], fba=tot[2], fsa=tot[3], froom=f.foreignerBuyPossibleQuantity, flimit=f.foreignerOrderLimitQuantity)
        day = datetime.now(timezone(timedelta(hours=7))).strftime("%Y-%m-%d")
        self.fhist.setdefault(f.symbol, {})[day] = tot
        self._fhist_dirty = True
        self._dirty_rows.add(f.symbol)

    def on_quote(self, q) -> None:
        self._raw("quote", q)
        if not self._accept(q.symbol, q.boardId):
            return
        r = self.rows[q.symbol]
        r["bid"] = [[l.price, l.quantity] for l in (q.bid or [])[:3]]
        r["offer"] = [[l.price, l.quantity] for l in (q.offer or [])[:3]]
        self._dirty_rows.add(q.symbol)

    def on_secdef(self, s) -> None:
        self._raw("secdef", s)
        if not self._accept(s.symbol, s.boardId):
            return
        r = self.rows[s.symbol]
        r.update(ref=s.basicPrice, ceil=s.ceilingPrice, floor=s.floorPrice, market=s.marketId)
        self._dirty_rows.add(s.symbol)

    def on_ohlc(self, o) -> None:
        self._raw("ohlc", o)
        sym = o.symbol
        if sym not in self.rows or o.time is None:
            return
        res = str(o.resolution)
        if res not in RESOLUTIONS and res not in self._warned_res:
            self._warned_res.add(res)
            log.warning("Độ phân giải nến lạ từ server: %r (UI chỉ hiện %s)", res, RESOLUTIONS)
        c = {"time": _ts(o.time), "open": o.open, "high": o.high,
             "low": o.low, "close": o.close, "volume": o.volume or 0}
        lst = self.candles.setdefault((sym, res), [])
        if not lst or c["time"] > lst[-1]["time"]:
            lst.append(c)
            del lst[:-MAX_CANDLES]
        else:
            for i in range(len(lst) - 1, -1, -1):
                if lst[i]["time"] == c["time"]:
                    lst[i] = c
                    break
            else:
                return
        self._dirty_candles[(sym, res)] = c

    def on_index(self, m) -> None:
        self._raw("index", m)
        if m.indexName not in INDEXES:
            return
        self.indexes[m.indexName] = {
            "name": m.indexName, "value": m.valueIndexes, "prior": m.priorValueIndexes,
            "change": m.changedValue, "pct": m.changedRatio,
            "high": m.highestValueIndexes, "low": m.lowestValueIndexes,
            "up": m.fluctuationUpIssueCount, "down": m.fluctuationDownIssueCount,
            "flat": m.fluctuationSteadinessIssueCount,
            "vol": m.totalVolumeTraded, "val": m.grossTradeAmount,
        }
        self._dirty_idx.add(m.indexName)

    # ---- phát cho trình duyệt
    def account(self) -> dict:
        """Thông tin key để hiển thị. KHÔNG chứa secret và không chứa key đầy đủ."""
        c = self.creds
        return {"configured": c.configured, "keyHint": c.hint(), "env": c.env, "saved": c.saved,
                "mode": self.mode}

    def view(self, sym: str) -> dict:
        """Dòng giá gửi cho giao diện: ô TC/trần/sàn còn trống thì điền bằng mức tính từ lịch sử và đánh dấu est."""
        r = self.rows[sym]
        lim = self.limits.get(sym)
        if not lim or (r.get("ref") is not None and r.get("ceil") is not None and r.get("floor") is not None):
            return r
        o = dict(r)
        for k in ("ref", "ceil", "floor"):
            if o.get(k) is None:
                o[k] = lim[k] * PRICE_DIV
        o["est"] = {"basis": lim["basis"], "band": lim["band"], "src": lim["bandSrc"]}
        return o

    def snapshot(self) -> dict:
        return {
            "type": "snapshot",
            "config": {"mode": self.mode, "priceDiv": PRICE_DIV, "resolutions": RESOLUTIONS,
                       "customUrl": CUSTOM_URL, "readOnly": True, "marketIndex": market.INDEX_NAME, "publicDemo": PUBLIC_DEMO, "holidays": sorted(history.holidays()), "volsigBt": volsig.bt_load()},
            "status": self.status,
            "account": self.account(),
            "symbols": self.symbols,
            "rows": {k: self.view(k) for k in self.rows},
            "indexes": self.indexes,
            "scores": ins._last_scores,
        }

    async def _broadcast(self, payload: dict) -> None:
        if not self.clients:
            return
        text = json.dumps(payload, separators=(",", ":"), default=str)
        dead = []
        for ws in list(self.clients):
            try:
                await ws.send_text(text)
            except Exception:  # noqa: BLE001
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    def set_status(self, state: str, msg: str = "") -> None:
        self.status = {"state": state, "msg": msg}
        log.info("Trạng thái: %s %s", state, msg)
        try:
            asyncio.get_running_loop().create_task(
                self._broadcast({"type": "status", "status": self.status, "account": self.account()}))
        except RuntimeError:
            pass

    async def flusher(self) -> None:
        """Gom cập nhật và gửi mỗi 250ms để không làm nghẽn trình duyệt."""
        while True:
            await asyncio.sleep(0.25)
            if self._fhist_dirty and time.time() - self._fsave > 60:
                self._save_fhist()
            if not (self._dirty_rows or self._dirty_idx or self._dirty_candles or self._dirty_tape):
                continue
            payload = {
                "type": "tick",
                "rows": [self.view(s) for s in self._dirty_rows if s in self.rows],
                "indexes": [self.indexes[i] for i in self._dirty_idx],
                "candles": [{"symbol": k[0], "res": k[1], "candle": c}
                            for k, c in self._dirty_candles.items()],
                "tape": self._dirty_tape,
            }
            self._dirty_tape = []
            self._dirty_rows.clear()
            self._dirty_idx.clear()
            self._dirty_candles.clear()
            await self._broadcast(payload)

    # ---- thêm / xoá mã
    async def add_symbol(self, sym: str) -> str | None:
        if not SYMBOL_RE.match(sym):
            return "Mã không hợp lệ"
        if sym in self.symbols:
            return None
        if len(self.symbols) >= MAX_SYMBOLS:
            return f"Tối đa {MAX_SYMBOLS} mã"
        self.symbols.append(sym)
        self._row(sym)
        self.save_watchlist()
        ins.poke()
        if self.feed:
            await self.feed.add_symbol(sym, self.symbols)
        await self._broadcast(self.snapshot())
        return None

    async def remove_symbol(self, sym: str) -> None:
        if sym not in self.symbols:
            return
        self.symbols.remove(sym)
        self.rows.pop(sym, None)
        for k in [k for k in self.candles if k[0] == sym]:
            self.candles.pop(k, None)
        ins.drop_symbol(sym)
        self.save_watchlist()
        if self.feed:
            await self.feed.remove_symbol(sym)
        await self._broadcast(self.snapshot())


hub = Hub()
ins = Insight(hub, PRICE_DIV)


# --------------------------------------------------------------- nguồn live
class LiveFeed:
    """Nối WebSocket DNSE bằng SDK chính thức."""

    def __init__(self, hub: Hub, creds: Creds) -> None:
        self.hub = hub
        self.creds = creds
        self.client = None
        self.subbed: dict[str, set[str]] = {}
        self._heal_log: dict[str, tuple[int, float]] = {}
        self._heal_day = ""
        self.plan: dict | None = None

    def _wire(self, c) -> None:
        h = self.hub
        c.on("trade", h.on_trade)
        c.on("quote", h.on_quote)
        c.on("security_definition", h.on_secdef)
        c.on("ohlc", h.on_ohlc)
        c.on("foreign", h.on_foreign)
        c.on("market_index", h.on_index)
        c.on("reconnecting", lambda d: h.set_status(
            "reconnecting", f"Đang nối lại (lần {d.get('attempt')}/{d.get('max_retries')})"))
        c.on("reconnected", lambda d: h.set_status("live", "Đã nối lại DNSE"))
        c.on("max_reconnect_exceeded", lambda n: h.set_status("error", "Nối lại thất bại quá số lần cho phép"))
        c.on("error", lambda e: log.warning("DNSE error: %s", e))

    def _note(self, plan: dict) -> str:
        parts = [f"{plan['used']}/{plan['cap']} kênh"]
        n_all = len(plan["base"]) + len(plan["over"])
        if plan["over"]:
            parts.append(f"{len(plan['over'])} mã CUỐI danh sách KHÔNG nhận được giá do vượt giới hạn DNSE: " + ", ".join(plan["over"][:6]) + ("…" if len(plan["over"]) > 6 else ""))
        no = len(plan["base"]) - len(plan["ohlc"])
        if no > 0:
            parts.append(f"{no} mã không có nến phút/giờ trực tiếp")
        if len(plan["foreign"]) < len(plan["base"]):
            parts.append("khối ngoại chỉ cho một phần mã")
        return "; ".join(parts) if (plan["over"] or no > 0 or len(plan["foreign"]) < len(plan["base"])) else parts[0]

    async def _subscribe(self, all_syms: list[str]) -> None:
        """Đăng ký đúng phần chưa có theo kế hoạch kênh; không bao giờ vượt giới hạn của DNSE."""
        c = self.client
        plan = plan_channels(all_syms)
        self.plan = plan
        want: dict[str, list[str]] = {}
        for b in BOARDS:
            for kind in ("tick", "top_price", "security_definition"):
                want[f"{kind}.{b}.json"] = plan["base"]
        for r in RESOLUTIONS:
            want[f"ohlc.{r}.json"] = plan["ohlc"]
        for b in BOARDS:
            want[f"foreign.{b}.json"] = plan["foreign"]
        room = MAX_CHANNELS - len(INDEXES) - 6 - sum(len(v) for v in self.subbed.values())     # chặn cứng: tổng số kênh đang giữ không vượt ngân sách
        for ch, syms in want.items():
            new = [s for s in syms if s not in self.subbed.setdefault(ch, set())][:max(room, 0)]
            if not new:
                continue
            room -= len(new)
            kind, rest = ch.split(".", 1)
            b = rest.rsplit(".", 1)[0]
            try:
                if kind == "tick":
                    await c.subscribe_trades(new, board_id=b)
                elif kind == "top_price":
                    await c.subscribe_quotes(new, board_id=b)
                elif kind == "security_definition":
                    await c.subscribe_sec_def(new, board_id=b)
                elif kind == "foreign":
                    await c.subscribe_foreign_trading(new, board_id=b)   # kênh khối ngoại với "*" bị DNSE cấm (WILDCARD_NOT_ALLOWED): dùng đúng sàn
                else:
                    await c.subscribe_ohlc(new, resolution=b)
                self.subbed[ch].update(new)
            except Exception as e:  # noqa: BLE001  (lỗi một kênh không được làm hỏng các kênh giá)
                log.warning("Không đăng ký được kênh %s: %s", ch, e)
        # SDK nhớ danh sách mã mỗi kênh để đăng ký lại khi nối lại -> ghi đúng danh sách theo kế hoạch (không phải toàn bộ mã) để không vượt giới hạn
        try:
            for ch, info in c._subscriptions.items():
                if ch in self.subbed:
                    info["symbols"] = sorted(self.subbed[ch])
        except AttributeError:
            log.warning("SDK đổi cấu trúc nội bộ: danh sách mã đăng ký lại khi nối lại có thể không đúng.")
        self.hub.chan_note = self._note(plan)

    async def add_symbol(self, sym: str, all_syms: list[str]) -> None:
        if self.client is not None and self.hub.status["state"] == "live":
            await self._subscribe(all_syms)
            if self.hub.chan_note and "KHÔNG" in self.hub.chan_note:
                self.hub.set_status("live", "Đã nối DNSE · " + self.hub.chan_note)

    async def remove_symbol(self, sym: str) -> None:
        c = self.client
        if c is None or self.hub.status["state"] != "live":
            return
        try:
            for ch in [ch for ch in list(c._subscriptions) if ch.startswith(_SYMBOL_CHANNEL_PREFIXES)]:
                if sym in self.subbed.get(ch, ()):
                    await c.unsubscribe(ch, [sym])
                    self.subbed[ch].discard(sym)
        except Exception as e:  # noqa: BLE001
            log.warning("Huỷ đăng ký %s lỗi: %s", sym, e)

    async def catchup(self) -> None:
        """Vừa mở lại app giữa phiên thì chưa có lệnh khớp nào: lấy giá/KL/cao/thấp của phiên hôm nay từ nến 5 phút (REST, chỉ đọc)
        cho các mã chưa có giá, rồi để lệnh khớp trực tiếp ghi đè khi có."""
        try:
            now = time.time()
            vn = datetime.fromtimestamp(now, timezone(timedelta(hours=7)))
            if vn.weekday() >= 5 or vn.date().isoformat() in history.holidays() or vn.hour * 60 + vn.minute < 9 * 60 + 5:
                return
            client = ins._client()
            for sym in list(self.hub.symbols):
                r = self.hub.rows.get(sym)
                if r is None or r.get("price") is not None:
                    continue
                try:
                    bar = await asyncio.to_thread(history.fetch_session_bar, client, sym, vn.date())
                except Exception as e:  # noqa: BLE001
                    log.warning("Lấy giá phiên hôm nay của %s lỗi: %s", sym, e)
                    bar = None
                r = self.hub.rows.get(sym)
                if bar and r is not None and r.get("price") is None:   # lệnh khớp trực tiếp đến trước thì giữ nguyên
                    r.update(bar_to_row(bar, PRICE_DIV))
                    r["rx"], r["cu"] = time.time(), 1
                    self.hub._dirty_rows.add(sym)
                await asyncio.sleep(0.2)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.warning("Bù giá phiên hôm nay lỗi: %s", e)

    async def heal_stale(self) -> None:
        """Mã nào đứng giá từ phiên trước trong khi các mã khác đã khớp hôm nay: huỷ rồi đăng ký lại kênh khớp lệnh/thông tin mã của riêng mã đó
        (tối đa 3 lần mỗi mã mỗi ngày, cách nhau 5 phút)."""
        c = self.client
        if c is None or self.hub.status["state"] != "live":
            return
        now = time.time()
        today = datetime.fromtimestamp(now, timezone(timedelta(hours=7))).date().isoformat()
        for sym in stale_symbols(self.hub.rows, now):
            n, last = self._heal_log.get(sym, (0, 0.0))
            if self._heal_day != today:
                self._heal_log, self._heal_day, n, last = {}, today, 0, 0.0
            if n >= 3 or now - last < 300:
                continue
            self._heal_log[sym] = (n + 1, now)
            log.warning("%s đứng giá từ phiên trước trong khi thị trường đang khớp: đăng ký lại kênh giá (lần %d)", sym, n + 1)
            try:
                for ch in [ch for ch in list(c._subscriptions) if ch.startswith(("tick.", "security_definition."))]:
                    if sym in self.subbed.get(ch, ()):
                        await c.unsubscribe(ch, [sym])
                        self.subbed[ch].discard(sym)
                await self._subscribe(list(self.hub.symbols))
            except Exception as e:  # noqa: BLE001
                log.warning("Đăng ký lại %s lỗi: %s", sym, e)

    async def run(self) -> None:
        from dnse import AuthenticationError, TradingClient

        cr = self.creds
        if not cr.configured:
            self.hub.set_status("setup", "Chưa có API key. Bấm \"Kết nối DNSE\" để nhập key.")
            return
        backoff = 5
        while True:
            client = read_only_ws(TradingClient(cr.key, cr.secret, base_url=cr.ws_url, encoding="json",
                                                auto_reconnect=True, max_retries=10))
            self.client = client
            self._wire(client)
            try:
                self.hub.set_status("connecting", f"Đang nối DNSE ({cr.env}), key {cr.hint()}")
                await asyncio.wait_for(client.connect(), timeout=CONNECT_TIMEOUT)
                self.subbed = {}          # kết nối mới: chưa đăng ký kênh nào
                await self._subscribe(list(self.hub.symbols))
                self._cu_task = asyncio.create_task(self.catchup())
                for idx in INDEXES:
                    await client.subscribe_market_index(idx)
                msg = "Đã nối DNSE" + (f" ({self.hub.chan_note})" if self.hub.chan_note else "")
                if cr.save_pending:  # chỉ lưu key sau khi đã xác thực thành công
                    try:
                        persist_creds(cr)
                        cr.saved, cr.save_pending = True, False
                        msg = f"Đã nối DNSE. Đã lưu key vào {ENV_FILE.name}"
                    except Exception as e:  # noqa: BLE001
                        cr.save_pending = False
                        log.warning("Không lưu được key: %s", e)
                        msg = f"Đã nối DNSE nhưng không lưu được key vào {ENV_FILE.name}: {e}"
                self.hub.set_status("live", msg)
                backoff = 5
                since = time.time()
                while True:  # chờ tới khi SDK bỏ cuộc nối lại
                    await asyncio.sleep(5)
                    t = getattr(client, "_message_handler_task", None)
                    if t is not None and t.done():
                        break
                    if int(time.time()) % 30 < 5:
                        await self.heal_stale()
                    if feed_silent(time.time(), self.hub.last_msg, since):
                        log.warning("Trong giờ giao dịch nhưng %.0f giây không nhận dữ liệu từ DNSE: nối lại", time.time() - max(self.hub.last_msg, since))
                        self.hub.set_status("error", "Kết nối DNSE im lặng trong giờ giao dịch, đang nối lại")
                        break
                if self.hub.status["state"] != "error":
                    self.hub.set_status("error", "Mất kết nối DNSE, đang thử lại")
            except AuthenticationError as e:
                cr.save_pending = False
                self.hub.set_status(
                    "error", f"Xác thực thất bại: {e}. Kiểm tra key/secret và môi trường (prod/sandbox).")
                return  # không tự thử lại để tránh bị khoá
            except asyncio.CancelledError:
                raise
            except asyncio.TimeoutError:
                self.hub.set_status(
                    "error", f"Không kết nối được tới DNSE sau {CONNECT_TIMEOUT:.0f} giây. "
                             "Kiểm tra mạng và môi trường (prod/sandbox), app sẽ tự thử lại.")
            except Exception as e:  # noqa: BLE001
                self.hub.set_status("error", f"Lỗi kết nối: {e}")
            finally:
                try:
                    await client.disconnect()
                except Exception:  # noqa: BLE001
                    pass
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 120)


# --------------------------------------------------------------- nguồn demo
_STEP = {"1": 60, "5": 300, "15": 900, "1H": 3600, "1D": 86400}


def _tick_size(p: float) -> float:
    return 0.01 if p < 10 else 0.05 if p < 50 else 0.1


def _round_tick(p: float) -> float:
    t = _tick_size(p)
    return round(round(p / t) * t, 2)


DEMO_INDEX = {"VNINDEX": 1400.0, "VN30": 1500.0, "HNXINDEX": 240.0, "UPCOMINDEX": 100.0}   # mốc giả lập


class DemoFeed:
    """Dữ liệu giả lập để thử giao diện khi chưa có key / ngoài giờ giao dịch."""

    def __init__(self, hub: Hub) -> None:
        self.hub = hub
        self.st: dict[str, dict] = {}
        self.idx: dict[str, dict] = {}

    @staticmethod
    def _iso(t: float) -> str:
        return datetime.fromtimestamp(t, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")

    def _seed(self, sym: str) -> None:
        from dnse.websocket.models import Ohlc, SecurityDefinition

        rnd = random.Random(sym)
        ref = _round_tick(rnd.uniform(12, 75))   # giá GIẢ LẬP, cố định theo mã để mỗi lần chạy giống nhau
        s = self.st[sym] = {"ref": ref, "price": ref, "vol": 0, "hi": ref, "lo": ref, "open": ref,
                            "cur": {}}
        ceil, floor = _round_tick(ref * 1.07), _round_tick(ref * 0.93)
        s.update(ceil=ceil, floor=floor)
        self.hub.on_secdef(SecurityDefinition.from_dict({
            "symbol": sym, "boardId": "G1", "basicPrice": ref, "ceilingPrice": ceil, "floorPrice": floor}))
        now = int(time.time())
        for res, step in _STEP.items():
            p = ref
            start = now // step * step - 150 * step
            for i in range(150):
                o = p
                p = min(ceil, max(floor, _round_tick(p * (1 + random.gauss(0, 0.003)))))
                hi = max(o, p) * (1 + abs(random.gauss(0, 0.001)))
                lo = min(o, p) * (1 - abs(random.gauss(0, 0.001)))
                c = {"symbol": sym, "resolution": res, "open": o, "high": hi, "low": lo, "close": p,
                     "volume": random.randint(2000, 90000), "time": start + i * step, "type": "closed"}
                self.hub.on_ohlc(Ohlc.from_dict(c))
                if i == 149:
                    s["cur"][res] = dict(c, time=start + i * step)
            s["price"] = p
        s["open"] = s["hi"] = s["lo"] = s["price"]

    async def add_symbol(self, sym: str, all_syms: list[str]) -> None:
        if sym not in self.st:
            self._seed(sym)

    async def remove_symbol(self, sym: str) -> None:
        self.st.pop(sym, None)

    def _tick(self, sym: str) -> None:
        from dnse.websocket.models import Ohlc, Quote, Trade

        s = self.st[sym]
        p = s["price"]
        np_ = min(s["ceil"], max(s["floor"], _round_tick(p + random.choice([-1, 0, 1]) * _tick_size(p))))
        qty = random.choice([100, 200, 300, 500, 1000, 2000, 5000])
        s["price"], s["vol"] = np_, s["vol"] + qty
        s["hi"], s["lo"] = max(s["hi"], np_), min(s["lo"], np_)
        now = time.time()
        self.hub.on_trade(Trade.from_dict({
            "symbol": sym, "boardId": "G1", "matchPrice": np_, "matchQtty": qty,
            "totalVolumeTraded": s["vol"], "grossTradeAmount": s["vol"] * np_ * 1000,
            "highestPrice": s["hi"], "lowestPrice": s["lo"], "openPrice": s["open"],
            "tradingSessionId": 1, "time": self._iso(now)}))
        tk = _tick_size(np_)
        self.hub.on_quote(Quote.from_dict({
            "symbol": sym, "boardId": "G1", "time": self._iso(now),
            "bid": [{"price": round(np_ - tk * (i + 1), 2), "qtty": random.randint(1, 80) * 100} for i in range(3)],
            "offer": [{"price": round(np_ + tk * (i + 1), 2), "qtty": random.randint(1, 80) * 100} for i in range(3)],
            "totalBidQtty": 0, "totalOfferQtty": 0}))
        if random.random() < 0.35:   # khối ngoại giả lập (luỹ kế trong ngày)
            fa = s.setdefault("f", [0.0, 0.0, 0.0, 0.0])
            q = random.choice([100, 200, 500, 1000]) * random.randint(1, 5)
            if random.random() < 0.5:
                fa[0] += q; fa[2] += q * np_ * 1000
            else:
                fa[1] += q; fa[3] += q * np_ * 1000
            from dnse.websocket.models import ForeignInvestor
            self.hub.on_foreign(ForeignInvestor.from_dict({
                "symbol": sym, "marketId": "STO", "boardId": "G1", "tradingSessionId": "1", "transactTime": self._iso(now),
                "foreignInvestorTypeCode": "F", "totalBuyVolume": fa[0], "totalSellVolume": fa[1],
                "totalBuyTradedAmount": fa[2], "totalSellTradedAmount": fa[3],
                "foreignerOrderLimitQuantity": 10**8, "foreignerBuyPossibleQuantity": 5 * 10**7}))
        for res, step in _STEP.items():
            bucket = int(now) // step * step
            c = s["cur"][res]
            if c["time"] != bucket:
                c = s["cur"][res] = {"symbol": sym, "resolution": res, "open": np_, "high": np_,
                                     "low": np_, "close": np_, "volume": 0, "time": bucket, "type": "live"}
            c["high"], c["low"], c["close"] = max(c["high"], np_), min(c["low"], np_), np_
            c["volume"] += qty
            self.hub.on_ohlc(Ohlc.from_dict(c))

    def _tick_index(self) -> None:
        from dnse.websocket.models import MarketIndex

        for name in INDEXES:
            d = self.idx.setdefault(name, {"prior": DEMO_INDEX.get(name, 1000.0), "v": None})
            d["v"] = (d["v"] or d["prior"]) * (1 + random.gauss(0, 0.0003))
            ch = d["v"] - d["prior"]
            self.hub.on_index(MarketIndex.from_dict({
                "indexName": name, "valueIndexes": round(d["v"], 2), "priorValueIndexes": round(d["prior"], 2),
                "changedValue": round(ch, 2), "changedRatio": round(ch / d["prior"] * 100, 2),
                "highestValueIndexes": round(d["v"] * 1.002, 2), "lowestValueIndexes": round(d["v"] * 0.998, 2),
                "fluctuationUpIssueCount": random.randint(100, 250), "fluctuationDownIssueCount": random.randint(80, 220),
                "fluctuationSteadinessIssueCount": random.randint(20, 60),
                "totalVolumeTraded": random.randint(10**8, 4 * 10**8), "grossTradeAmount": random.randint(10**12, 10**13)}))

    async def run(self) -> None:
        for s in list(self.hub.symbols):
            self._seed(s)
        self.hub.set_status("demo", "Chế độ DEMO: dữ liệu giả lập, không phải giá thật")
        while True:
            for s in random.sample(list(self.st), k=min(len(self.st), 3)) if self.st else []:
                self._tick(s)
            self._tick_index()
            await asyncio.sleep(0.4)


# ------------------------------------------------------- quản lý nguồn dữ liệu
class FeedManager:
    """Đổi nguồn dữ liệu lúc đang chạy: kết nối bằng key mới, ngắt, xoá key, chuyển demo."""

    def __init__(self, hub: Hub) -> None:
        self.hub = hub
        self.task: asyncio.Task | None = None
        self.lock = asyncio.Lock()
        self.last_action = 0.0

    def cooldown_left(self) -> float:
        return max(0.0, CONNECT_COOLDOWN - (time.time() - self.last_action))

    async def _stop_task(self) -> None:
        t, self.task = self.task, None
        if t is not None:
            t.cancel()
            await asyncio.gather(t, return_exceptions=True)
        self.hub.feed = None

    async def _fresh(self) -> None:
        self.hub.reset_data()
        ins.reset()
        await self.hub._broadcast(self.hub.snapshot())

    async def start_live(self, creds: Creds) -> None:
        async with self.lock:
            self.last_action = time.time()
            await self._stop_task()
            self.hub.creds, self.hub.mode = creds, "live"
            # đặt trạng thái mới TRƯỚC khi phát snapshot để trình duyệt không thấy trạng thái cũ (vd "live")
            self.hub.status = {"state": "connecting" if creds.configured else "setup", "msg": ""}
            await self._fresh()
            feed = LiveFeed(self.hub, creds)
            self.hub.feed = feed
            self.task = asyncio.create_task(feed.run())

    async def start_demo(self) -> None:
        async with self.lock:
            self.last_action = time.time()
            await self._stop_task()
            self.hub.mode = "demo"
            self.hub.status = {"state": "connecting", "msg": "Đang khởi tạo dữ liệu demo"}
            await self._fresh()
            feed = DemoFeed(self.hub)
            self.hub.feed = feed
            self.task = asyncio.create_task(feed.run())

    async def stop(self, forget: bool = False) -> None:
        async with self.lock:
            self.last_action = time.time()
            await self._stop_task()
            self.hub.mode = "live"
            c = self.hub.creds
            if forget:
                clear_saved_creds()
                self.hub.creds = Creds(env=c.env, ws_url=c.ws_url)
            if forget:
                self.hub.status = {"state": "setup", "msg": "Đã xoá key. Nhập key mới để kết nối."}
            else:
                self.hub.status = {"state": "idle", "msg": "Đã ngắt kết nối (key vẫn được giữ trong bộ nhớ)."}
            await self._fresh()

    async def shutdown(self) -> None:
        await self._stop_task()


mgr = FeedManager(hub)

NEWS_ON = os.getenv("NEWS", "1") != "0" and news is not None and not PUBLIC_DEMO
news_store = news.NewsStore() if news else None
news_feeds = news.feeds_from_env() if news else []


async def adjust_news_step() -> None:
    """Đọc sự kiện doanh nghiệp từ tin, đối chiếu giá thật, tự áp khi có bằng chứng và báo cho giao diện."""
    try:
        added = await asyncio.to_thread(ins.scan_actions, list(news_store.items.values()))
        changed = await asyncio.to_thread(ins.evaluate_actions)
        if added or changed:
            touched = sorted({p["sym"] for p in added + changed})
            autos = sorted({p["sym"] for p in changed if p["status"] == "auto"})
            await hub._broadcast({"type": "adjust_new", "syms": touched, "auto": autos, "added": len(added),
                                  "items": [{"sym": p["sym"], "kind": p["kind"], "date": p["date"], "status": p["status"]} for p in (added + changed)][:10]})
    except asyncio.CancelledError:
        raise
    except Exception as e:  # noqa: BLE001
        log.warning("đọc sự kiện điều chỉnh từ tin lỗi: %s", e)


async def news_loop() -> None:
    """Đọc tin định kỳ ở nền và đẩy tin mới tới trình duyệt. Lỗi nguồn không làm dừng vòng lặp."""
    await asyncio.sleep(2)
    while True:
        try:
            new = await asyncio.to_thread(news.poll_once, news_store, news_feeds, set(hub.symbols))
            await adjust_news_step()
            if new:
                mine = [n for n in new if set(n["syms"]) & set(hub.symbols)]
                pick = (mine or new)[:12]
                await hub._broadcast({"type": "news_new", "items": [news.compact(n) for n in pick], "total": len(new), "mine": len(mine)})
            await hub._broadcast({"type": "news_status", "feeds": list(news_store.status.values()), "total": len(news_store.items)})
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.warning("vòng đọc tin lỗi: %s", e)
        await asyncio.sleep(news.POLL_SECONDS)


# ------------------------------------------------------------------- app
@asynccontextmanager
async def lifespan(app: FastAPI):
    hub.load_watchlist()
    hub.load_fhist()
    hub.creds = INITIAL_CREDS
    flusher = asyncio.create_task(hub.flusher())
    analysis = asyncio.create_task(ins.run())
    news_task = asyncio.create_task(news_loop()) if NEWS_ON else None
    if MODE == "demo":
        await mgr.start_demo()
    else:
        await mgr.start_live(hub.creds)
    mgr.last_action = 0.0
    try:
        yield
    finally:
        flusher.cancel()
        analysis.cancel()
        if news_task:
            news_task.cancel()
        await asyncio.gather(*[t for t in (flusher, analysis, news_task) if t], return_exceptions=True)
        await mgr.shutdown()


app = FastAPI(title="DNSE Realtime Board", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=WEB / "static"), name="static")


@app.middleware("http")
async def revalidate(request, call_next):
    """Trình duyệt phải hỏi lại máy chủ (ETag) để không dùng CSS/JS cũ sau khi cập nhật app."""
    resp = await call_next(request)
    if request.url.path == "/" or request.url.path.startswith("/static/"):
        resp.headers["Cache-Control"] = "no-cache"
    return resp



def _secure(req) -> bool:
    return req.url.scheme == "https" or req.headers.get("x-forwarded-proto") == "https"


@app.middleware("http")
async def need_login(request, call_next):
    if not auth.enabled() or request.url.path in ("/login", "/logout") or auth.session(request.cookies.get("sid")):
        return await call_next(request)
    if request.url.path == "/":
        return RedirectResponse("/login", status_code=303)
    return JSONResponse({"error": "Cần đăng nhập"}, status_code=401)


@app.get("/login")
async def login_form(request: Request):
    if not auth.enabled() or auth.session(request.cookies.get("sid")):
        return RedirectResponse("/", status_code=303)
    return HTMLResponse(auth.login_page())


@app.post("/login")
async def login_submit(request: Request):
    ip = request.client.host if request.client else "?"
    if auth.locked(ip):
        return HTMLResponse(auth.login_page("Sai quá nhiều lần, thử lại sau 5 phút."), status_code=429)
    body = parse_qs((await request.body())[:2048].decode("utf-8", "replace"))
    user = auth.verify((body.get("u") or [""])[0], (body.get("p") or [""])[0]) if auth.enabled() else None
    if not user:
        auth.fail(ip)
        return HTMLResponse(auth.login_page("Sai tên đăng nhập hoặc mật khẩu."), status_code=401)
    r = RedirectResponse("/", status_code=303)
    r.set_cookie("sid", auth.new_session(user), max_age=auth.SESSION_TTL, httponly=True, samesite="strict", secure=_secure(request))
    return r


@app.post("/logout")
async def logout(request: Request):
    auth.drop(request.cookies.get("sid"))
    r = RedirectResponse("/login", status_code=303)
    r.delete_cookie("sid")
    return r


@app.get("/")
async def index():
    return FileResponse(WEB / "index.html")


@app.get("/api/symbols")
async def api_symbols(q: str = "", limit: int = 8):
    """Gợi ý mã khi gõ (tên/ngành tham khảo từ symbols.csv)."""
    return JSONResponse(symbols.suggest(q[:30], max(1, min(limit, 15))))


@app.get("/api/health")
async def health():
    return JSONResponse({"mode": hub.mode, "status": hub.status, "symbols": hub.symbols,
                         "clients": len(hub.clients), "account": hub.account()})


def _demo_store(act: str, msg: dict) -> dict | None:
    """Bản demo công khai: dữ liệu cá nhân chỉ nằm trong trình duyệt của người xem, máy chủ không lưu gì."""
    if act == "store_get":
        return {"type": "store", "user": "", "data": {}}
    if act == "store_set":
        return {"type": "store_ack", "key": msg.get("key"), "ts": msg.get("ts")}
    return None


def _loopback_or_tls(ws: WebSocket) -> bool:
    """Chỉ cho nhập/xoá key khi truy cập từ chính máy này hoặc qua HTTPS."""
    host = ws.client.host if ws.client else ""
    return ws.url.scheme == "wss" or host in ("127.0.0.1", "::1", "localhost")


def _bad_text(s: str) -> bool:
    return any(ord(ch) < 32 or ord(ch) == 127 for ch in s)


async def _reply(ws: WebSocket, level: str, msg: str) -> None:
    await ws.send_text(json.dumps({"type": "notice", "level": level, "msg": msg}))


async def _handle_connection_action(ws: WebSocket, act: str, msg: dict) -> None:
    if not _loopback_or_tls(ws):
        await _reply(ws, "error", "Chỉ được nhập hoặc đổi key khi truy cập từ localhost hoặc HTTPS.")
        return
    wait = mgr.cooldown_left()
    if wait > 0:
        await _reply(ws, "error", f"Thao tác quá nhanh, thử lại sau {wait:.0f}s.")
        return

    if act == "connect":
        key = str(msg.get("key", "")).strip()
        secret = str(msg.get("secret", "")).strip()
        env = str(msg.get("env", "prod"))
        valid_envs = set(ENV_URLS) | ({"custom"} if CUSTOM_URL else set())
        if env not in valid_envs:
            await _reply(ws, "error", "Môi trường không hợp lệ.")
        elif not key or not secret:
            await _reply(ws, "error", "Cần nhập cả API Key và API Secret.")
        elif len(key) > 256 or len(secret) > 256 or _bad_text(key) or _bad_text(secret):
            await _reply(ws, "error", "API Key/Secret chứa ký tự không hợp lệ.")
        else:
            url = CUSTOM_URL if env == "custom" else ENV_URLS[env]
            creds = Creds(key, secret, env, url, saved=False, save_pending=bool(msg.get("save")))
            await _reply(ws, "info", f"Đang kết nối bằng key {creds.hint()}…")
            await mgr.start_live(creds)
    elif act == "reconnect":
        c = hub.creds
        if not c.configured:
            await _reply(ws, "error", "Chưa có key để kết nối lại.")
        else:
            await _reply(ws, "info", "Đang kết nối lại…")
            await mgr.start_live(Creds(c.key, c.secret, c.env, c.ws_url, saved=c.saved))
    elif act == "demo":
        await _reply(ws, "info", "Chuyển sang dữ liệu demo.")
        await mgr.start_demo()
    elif act == "disconnect":
        await mgr.stop(forget=bool(msg.get("forget")))
        await _reply(ws, "info", "Đã xoá key." if msg.get("forget") else "Đã ngắt kết nối.")


_bg: set = set()


async def _run_ml(sym: str) -> None:
    """Huấn luyện nền rồi phát kết quả cho mọi trình duyệt đang mở."""
    async def _ticker():  # báo tiến độ huấn luyện cho trình duyệt
        while sym in ins.ml_busy:
            p = ins.ml_prog.get(sym)
            if p:
                await hub._broadcast({"type": "mlprogress", "symbol": sym, **{k: v for k, v in p.items() if k != "t"}})
            await asyncio.sleep(0.6)

    tick = asyncio.create_task(_ticker())
    try:
        res = await ins.train(sym)
    finally:
        tick.cancel()
    ins.poke()
    await hub._broadcast(res)


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    # Chặn trang web lạ trên trình duyệt của bạn kết nối vào localhost
    origin, host = ws.headers.get("origin"), ws.headers.get("host")
    if origin and urlparse(origin).netloc != host:
        await ws.close(code=1008)
        return
    me = auth.session(ws.cookies.get("sid")) if auth.enabled() else {"name": "", "role": "viewer" if PUBLIC_DEMO else "admin"}
    if me is None:
        await ws.close(code=4401)
        return
    if PUBLIC_DEMO and len(hub.clients) >= MAX_DEMO_CLIENTS:
        await ws.close(code=1013)
        return
    await ws.accept()
    hub.clients.add(ws)
    recent: deque = deque(maxlen=MAX_DEMO_MSGS)
    try:
        await ws.send_text(json.dumps(hub.snapshot(), separators=(",", ":"), default=str))
        await ws.send_text(json.dumps({"type": "me", "auth": auth.enabled(), "name": me["name"], "role": me["role"]}))
        while True:
            try:
                msg = json.loads(await ws.receive_text())
            except json.JSONDecodeError:
                continue
            if not isinstance(msg, dict):
                continue
            if PUBLIC_DEMO:
                now = time.time()
                if len(recent) == MAX_DEMO_MSGS and now - recent[0] < 10:
                    await ws.close(code=1008)
                    return
                recent.append(now)
            act = msg.get("action")
            sym = str(msg.get("symbol", "")).strip().upper()
            if me["role"] != "admin" and act not in auth.VIEWER_ACTIONS:
                await _reply(ws, "error", "Tài khoản chỉ xem không được thực hiện thao tác này.")
                continue
            if auth.enabled() and not auth.session(ws.cookies.get("sid")):   # phiên hết hạn hoặc tài khoản bị xoá
                await ws.close(code=4401)
                return
            if PUBLIC_DEMO and act in ("store_get", "store_set", "store_export", "store_import"):
                out = _demo_store(act, msg)
                if out:
                    await ws.send_text(json.dumps(out))
                else:
                    await _reply(ws, "error", "Bản demo không xuất hoặc nhập dữ liệu.")
                continue
            if act == "history":
                res = str(msg.get("res", "1"))
                data = hub.candles.get((sym, res), [])
                if res == "1D" and sym in hub.symbols:
                    # nến ngày: lịch sử REST + nến ngày đang chạy (nếu có) để chỉ báo có đủ dữ liệu
                    await ins.load_history(sym)
                    rest = ins.daily_candles(sym, PRICE_DIV)
                    if rest:
                        if data and hub.mode == "demo":
                            data = data[-1:]     # nến ngày của nguồn demo là chuỗi ngẫu nhiên riêng: chỉ lấy phiên đang chạy
                        if data:
                            day = lambda t: int(t + 7 * 3600) // 86400   # ngày theo giờ Việt Nam
                            d0 = day(data[0]["time"])
                            rest = [c for c in rest if day(c["time"]) < d0]
                        data = rest + list(data)
                await ws.send_text(json.dumps(
                    {"type": "candles", "symbol": sym, "res": res,
                     "data": data}, separators=(",", ":")))
            elif act == "adjust_prop":       # áp dụng/bỏ qua/khôi phục một đề xuất lấy từ tin tức, hoặc bật tắt tự động
                err = None
                try:
                    pid, op = str(msg.get("id", "")), str(msg.get("op", ""))
                    if op == "auto":
                        adjust.set_auto(bool(msg.get("on")))
                        await adjust_news_step()
                    else:
                        pr = next((p for p in adjust.proposals() if p["id"] == pid), None)
                        if pr is None:
                            raise ValueError("Không tìm thấy đề xuất")
                        if op == "apply":
                            await ins.load_history(pr["sym"])
                            fac = await asyncio.to_thread(ins.adjust_factor, pr["sym"], pr["kind"], pr["date"], ins._prop_params(pr))
                            adjust.add_event(pr["sym"], pr["date"], fac, pr["kind"], "Từ tin: " + pr["title"][:70], src="news")
                            await asyncio.to_thread(ins.reapply_adjust, pr["sym"])
                            adjust.set_proposal(pid, status="applied", note="Bạn đã áp dụng.", factor=round(fac, 6))
                        elif op == "dismiss":
                            adjust.set_proposal(pid, status="dismissed", note="Bạn đã bỏ qua.")
                        elif op == "restore":
                            adjust.set_proposal(pid, status="new", note="")
                            await asyncio.to_thread(ins.evaluate_actions)
                        else:
                            raise ValueError("Thao tác không hợp lệ")
                    sy = sym or (pr["sym"] if op != "auto" else sym)
                except ValueError as e:
                    err = str(e); sy = sym
                if sy in hub.symbols:
                    raw = await asyncio.to_thread(ins.raw_hist, sy)
                    out = adjust.summary(sy, raw); out["error"] = err; out["changed"] = err is None and msg.get("op") in ("apply",); out["demo"] = hub.mode == "demo"
                    await ws.send_text(json.dumps(out, separators=(",", ":"), default=str))
            elif act in ("adjust_get", "adjust_add", "adjust_del", "adjust_band"):
                if sym in hub.symbols:
                    await ins.load_history(sym)
                    err = None
                    try:
                        if act == "adjust_add":
                            kind = str(msg.get("kind", "other"))
                            if msg.get("factor") in (None, ""):
                                fac = await asyncio.to_thread(ins.adjust_factor, sym, kind, str(msg.get("date", "")), msg.get("params") or {})
                            else:
                                fac = float(msg.get("factor"))
                            adjust.add_event(sym, str(msg.get("date", "")), fac, kind, str(msg.get("note", "")))
                        elif act == "adjust_del":
                            adjust.del_event(sym, str(msg.get("date", "")), msg.get("kind") or None)
                        elif act == "adjust_band":
                            adjust.set_band(sym, str(msg.get("band", "")))
                        if act in ("adjust_add", "adjust_del"):
                            await asyncio.to_thread(ins.reapply_adjust, sym)
                    except (ValueError, TypeError) as e:
                        err = str(e)
                    raw = await asyncio.to_thread(ins.raw_hist, sym)
                    out = adjust.summary(sym, raw)
                    out["error"] = err
                    out["changed"] = act in ("adjust_add", "adjust_del") and not err
                    out["demo"] = hub.mode == "demo"
                    await ws.send_text(json.dumps(out, separators=(",", ":"), default=str))
            elif act in ("store_get", "store_set", "store_export", "store_import"):
                who = me["name"] or "_local"
                try:
                    if act == "store_set":
                        rec = userstore.set_key(who, str(msg.get("key", "")), json.loads(msg.get("value") or "null"), msg.get("ts"))
                        await ws.send_text(json.dumps({"type": "store_ack", "key": msg.get("key"), "ts": rec["ts"]}))
                    elif act == "store_import":
                        done = userstore.import_all(who, msg.get("data"))
                        await ws.send_text(json.dumps({"type": "store", "user": who, "data": userstore.load(who), "imported": done}, separators=(",", ":")))
                    elif act == "store_export":
                        await ws.send_text(json.dumps({"type": "store_export", "blob": userstore.export_all(who)}, separators=(",", ":")))
                    else:
                        await ws.send_text(json.dumps({"type": "store", "user": who, "data": userstore.load(who)}, separators=(",", ":")))
                except (ValueError, TypeError) as e:
                    await _reply(ws, "error", f"Không lưu được dữ liệu cá nhân: {e}")
            elif act == "holiday_add":      # chỉ quản trị: ghi một ngày nghỉ để app thôi báo thiếu nến ngày đó
                day = str(msg.get("date", ""))[:10]
                if history.add_holiday(day):
                    ins.poke()
                    await ws.send_text(json.dumps({"type": "notice", "level": "info", "msg": f"Đã ghi {day} là ngày nghỉ."}))
                full = await asyncio.to_thread(ins.analyze, sym, True) if sym in hub.symbols else None
                if full:
                    await ws.send_text(json.dumps(full, separators=(",", ":"), default=str))
            elif act == "fwd_get":
                await ws.send_text(json.dumps(await asyncio.to_thread(ins.fwd_get), separators=(",", ":"), default=str))
            elif act == "mvin_get":
                try:
                    out = await asyncio.to_thread(ins.mvin_get)
                except Exception as e:  # noqa: BLE001
                    log.exception("Tính tác động nhóm Vin lỗi")
                    out = {"type": "mvin", "ok": False, "msg": f"Tính tác động nhóm Vin lỗi: {e}"}
                await ws.send_text(json.dumps(out, separators=(",", ":"), default=str))
            elif act == "zones_get":
                if sym in hub.symbols:
                    await ins.load_history(sym)
                    await ws.send_text(json.dumps(await asyncio.to_thread(ins.zones_get, sym), separators=(",", ":"), default=str))
            elif act == "mflow_get":
                try:
                    out = await asyncio.to_thread(ins.mflow_get)
                except Exception as e:  # noqa: BLE001
                    log.exception("Tính dòng tiền thị trường lỗi")
                    out = {"type": "mflow", "ok": False, "msg": f"Tính dòng tiền lỗi: {e}"}
                await ws.send_text(json.dumps(out, separators=(",", ":"), default=str))
            elif act == "perf_get":
                try:
                    out = await asyncio.to_thread(ins.perf_get, msg.get("events") or [], float(msg.get("cap") or 0), float(msg.get("buy") or 0), float(msg.get("sell") or 0), float(msg.get("tax") or 0))
                    await ws.send_text(json.dumps({**out, "mode": str(msg.get("mode") or "real")}, separators=(",", ":"), default=str))
                except Exception as e:  # noqa: BLE001
                    log.warning("perf_get lỗi: %s", e)
                    await _reply(ws, "error", f"Không tính được hiệu suất: {e}")
            elif act == "sig_get":
                await ws.send_text(json.dumps({"type": "sig", **ins.signals_get(), "running": bool(getattr(app.state, "sig_busy", False))}, separators=(",", ":"), default=str))
            elif act == "sig_run":
                if getattr(app.state, "sig_busy", False):
                    await _reply(ws, "notice", "Đang chạy kiểm chứng, vui lòng chờ.")
                else:
                    app.state.sig_busy = True
                    try:
                        syms, allsig, bases = list(hub.symbols), [], {}
                        for i, s0 in enumerate(syms):
                            await ins.load_history(s0)
                            sg, base = await asyncio.to_thread(ins.bt_symbol, s0)
                            allsig += sg
                            if base:
                                bases[s0] = base
                            await ws.send_text(json.dumps({"type": "sigprog", "i": i + 1, "n": len(syms), "sym": s0}))
                        allsig.sort(key=lambda x: x["date"])
                        signals.bt_save({"ts": int(time.time()), "bars": 400, "symbols": len(syms), "signals": allsig[-600:], "summary": signals.summarize(allsig, bases)})
                    finally:
                        app.state.sig_busy = False
                    await ws.send_text(json.dumps({"type": "sig", **ins.signals_get(), "running": False}, separators=(",", ":"), default=str))
            elif act == "score_flow":
                if sym in hub.symbols:
                    await ins.load_history(sym)
                    await ws.send_text(json.dumps({"type": "sflow", "symbol": sym, **ins.score_flow(sym)}, separators=(",", ":"), default=str))
            elif act == "tape":
                rows = list(hub.tape.get(sym, []))[-200:]
                await ws.send_text(json.dumps({"type": "tapehist", "symbol": sym, "rows": rows}, separators=(",", ":"), default=str))
            elif act == "foreign_hist":
                await ws.send_text(json.dumps({"type": "fhist", "symbol": sym, "days": hub.fhist.get(sym, {}), "mode": hub.mode}, separators=(",", ":")))
            elif act == "compare":
                if sym in hub.symbols:
                    await ins.load_history(sym)
                    cv = await asyncio.to_thread(ins.compare_view, sym)
                    await ws.send_text(json.dumps(cv, separators=(",", ":"), default=str))
            elif act == "index_history":
                name = str(msg.get("name", "")).strip().upper()
                await ins.load_index()
                out = {"type": "indexhist", "name": name, "data": [], "info": ins.idx_info}
                if name != market.INDEX_NAME.upper():
                    out["msg"] = f"Chưa có lịch sử cho {name}; hiện chỉ tải lịch sử {market.INDEX_NAME}."
                else:
                    out["data"] = await asyncio.to_thread(ins.index_candles)
                    if not out["data"]:
                        out["msg"] = (ins.idx_info or {}).get("msg") or f"Chưa có lịch sử {name}."
                await ws.send_text(json.dumps(out, separators=(",", ":"), default=str))
            elif act == "news":
                nv = str(msg.get("symbol", "")).strip().upper()
                view = await asyncio.to_thread(ins.news_view, news_store, nv or None) if news_store else {"type": "newsview", "symbol": nv, "items": [], "stats": None, "msg": "Thiếu file news.py trong thư mục dnse-board nên chưa có tin tức."}
                view["enabled"] = NEWS_ON
                await ws.send_text(json.dumps(view, separators=(",", ":"), default=str))
            elif act == "analyze":
                if sym in hub.symbols:
                    await ins.load_history(sym, force=bool(msg.get("refresh")) and me["role"] == "admin")
                    full = await asyncio.to_thread(ins.analyze, sym, True)
                    await ws.send_text(json.dumps(full, separators=(",", ":"), default=str))
            elif act == "ml_train":
                if sym not in hub.symbols:
                    await ws.send_text(json.dumps({"type": "error", "msg": "Mã không có trong danh mục"}))
                else:
                    if sym not in ins.ml_busy:
                        t = asyncio.create_task(_run_ml(sym))
                        _bg.add(t)
                        t.add_done_callback(_bg.discard)
                    await ws.send_text(json.dumps({**ins.analyze(sym), "mlBusy": True}, separators=(",", ":"), default=str))
            elif act == "add":
                err = await hub.add_symbol(sym)
                if err:
                    await ws.send_text(json.dumps({"type": "error", "msg": err}))
            elif act == "add_group":   # thêm cả nhóm (VN30) vào danh mục theo dõi
                grp = str(msg.get("group", "")).lower()
                if grp == "more":   # thêm tối đa 40 mã nữa trong danh sách mã (ưu tiên mã chưa theo dõi), để quét dòng tiền rộng hơn
                    want = [it["symbol"] for it in symbols._ITEMS if it["symbol"] not in hub.symbols][:40]
                else:
                    want = [it["symbol"] for it in symbols._ITEMS if grp == "vn30" and it["vn30"]][:40]
                added = 0
                for w in want:
                    if w not in hub.symbols and await hub.add_symbol(w) is None:
                        added += 1
                await _reply(ws, "ok", f"Đã thêm {added} mã {grp.upper()} vào danh mục." if added else "Danh mục đã có đủ nhóm này.")
            elif act == "remove":
                await hub.remove_symbol(sym)
            elif act in ("connect", "reconnect", "demo", "disconnect"):
                await _handle_connection_action(ws, act, msg)
    except WebSocketDisconnect:
        pass
    except Exception as e:  # noqa: BLE001
        log.warning("WS client lỗi: %s", e)
    finally:
        hub.clients.discard(ws)

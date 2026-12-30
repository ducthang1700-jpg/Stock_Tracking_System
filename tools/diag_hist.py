"""Chẩn đoán: DNSE trả về nến ngày đến ngày nào? Chạy: python -m tools.diag_hist SSI   (chỉ đọc dữ liệu thị trường, không in key)."""
import sys
import time
from datetime import datetime, timezone, timedelta

from backend import app
from backend.feeds import history
from backend.insight import REST_URL, API_VERSION
from backend.readonly import read_only_rest

sym = (sys.argv[1] if len(sys.argv) > 1 else "SSI").upper()
c = app.INITIAL_CREDS
if not c.configured:
    sys.exit("Chưa có key trong .env. Hãy nối DNSE trong giao diện web một lần để lưu key.")
from dnse import DNSEClient
cl = read_only_rest(DNSEClient(api_key=c.key, api_secret=c.secret, base_url=REST_URL, api_version=API_VERSION))
vn = timezone(timedelta(hours=7))
print("Bây giờ (giờ VN):", datetime.now(vn).strftime("%Y-%m-%d %H:%M:%S"), "| phiên đóng gần nhất theo app:", history.expected_session())
now = int(time.time())
status, body = cl.get_ohlc(history.market_type(sym), {"symbol": sym, "resolution": "1D", "from": now - 10 * 86400, "to": now})
print("HTTP", status)
try:
    df = history.parse_ohlc(body)
    print(df.tail(6).to_string(index=False))
    print("Nến cuối cùng DNSE trả về:", df["date"].iloc[-1].date())
except Exception as e:
    print("Không đọc được phản hồi:", e, "|", (body or "")[:300])
d0 = datetime.now(vn).replace(hour=0, minute=0, second=0, microsecond=0)
t0, t1 = int(d0.timestamp()), int(time.time())
for res in ("1", "5", "15", "1H", "1D"):
    status, body = cl.get_ohlc(history.market_type(sym), {"symbol": sym, "resolution": res, "from": t0, "to": t1})
    try:
        d = history.parse_ohlc(body, intraday=True) if res != "1D" else history.parse_ohlc(body)
        print(f"Nến {res}: HTTP {status}, {len(d)} nến từ 00:00 hôm nay")
        if len(d):
            print(d.to_string(index=False) if len(d) <= 4 else d.head(2).to_string(index=False) + "\n  ...\n" + d.tail(2).to_string(index=False))
    except Exception as e:
        print(f"Nến {res}: HTTP {status}, không đọc được: {e} | {(body or '')[:150]}")
if len(sys.argv) > 2:
    print("--- phản hồi thô nến 1 phút (300 ký tự đầu)")
    print((cl.get_ohlc(history.market_type(sym), {"symbol": sym, "resolution": "1", "from": t0, "to": t1})[1] or "")[:300])
try:
    b = history.fetch_session_bar(cl, sym, datetime.now(vn).date())
    print("Nến ngày TẠM dựng từ nến 5 phút hôm nay:", b)
except Exception as e:
    print("Không dựng được nến tạm:", e)

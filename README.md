# Thắng's Platform

Real-time Vietnamese stock dashboard: live prices over WebSocket, portfolio tracking, and trading signals that are **backtested and labelled honestly, including when they do not work**.

*[Tiếng Việt bên dưới](#tiếng-việt) · [Hướng dẫn sử dụng đầy đủ](docs/HUONG_DAN.md)*

![Today's actions](docs/img/act.png)

| Symbol analysis | Portfolio (light theme) |
|---|---|
| ![Symbol analysis](docs/img/work.png) | ![Portfolio](docs/img/pf.png) |

All screenshots use the built-in demo mode: prices are simulated.

## What it does

- **Live board**: prices, order book, foreign flow and indices streamed from the DNSE market-data API and pushed to the browser.
- **Portfolio**: average cost, partial sells, realised and unrealised P&L after fees and tax, cash balance, position and sector limits.
- **Analysis**: about a dozen technical indicators computed in the browser, support and resistance zones, money flow, relative strength against sector peers and VN-Index.
- **Order rules**: Vietnamese exchange tick sizes, daily price bands, lot sizes and T+2 settlement.
- **Machine learning**: three models with purged walk-forward validation and a permutation test. The model only affects the score if it passes the test.

## Engineering notes

- **Read-only by construction.** Every SDK object goes through [`backend/readonly.py`](backend/readonly.py), an allow-list that raises `PermissionError` for anything other than market data. [A test](tests/test_readonly.py) also scans the source for trading identifiers.
- **Signals are checked before they are trusted.** For example, "high volume on a mild fall" (2,272 cases, 76 symbols, Dec 2021 to Dec 2026) beat the same-day market by only 0.05% over 10 sessions, and "washout" by 0.06%. The app shows those numbers next to the signal and leaves both out of the score. See [`volsig.py`](backend/analysis/volsig.py) and [`flowmkt.py`](backend/analysis/flowmkt.py).
- **Locked public demo.** `PUBLIC_DEMO=1` forces simulated data, rejects API keys and admin actions, limits connections and message rate, and stores nothing on the server.
- **No build step.** The front end is plain JavaScript and CSS with design tokens, a dark and a light theme, and a phone layout.

```
browser (web/static/js)  <── WebSocket /ws ──>  app.py (FastAPI)
                                              ├─ LiveFeed ─ readonly.py ─ DNSE API
                                              ├─ DemoFeed (simulated prices)
                                              └─ insight.py ─ analytics, strategy, ml, volsig, flowmkt, vingrp
```

```
backend/   server: app, insight, read-only guard, login
  feeds/      market data, news, symbols      analysis/  indicators, zones, flow, risk
  learning/   ML models and validation        tracking/  signal log, performance
web/       index.html, login.html, static assets
tools/     command-line back-tests and user management (python -m tools.<name>)
tests/     Python and front-end tests         docs/      user guide (Vietnamese)
```

## Run it

Python 3.10 or newer.

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# demo, no account needed (Windows cmd: set PUBLIC_DEMO=1 first)
PUBLIC_DEMO=1 python -m uvicorn backend.app:app --port 8080
```

Open <http://127.0.0.1:8080>. For real data, start without `PUBLIC_DEMO` and enter a DNSE API key in the connection dialog.

## Tests

```bash
pip install pytest httpx
python tests/run_all.py          # Python and front-end tests (front end needs Node.js)
```

## Limits

- Not investment advice. In its own backtest the rule-based buy list did not beat random entries.
- The front-end files share one global scope and load in a fixed order. ES modules are the next refactor.
- Built with AI assistance (Claude Code).

Third-party: [Lightweight Charts](https://github.com/tradingview/lightweight-charts) by TradingView (Apache-2.0), [Inter](https://rsms.me/inter/) (OFL-1.1). Licences are in `web/static/vendor` and `web/static/fonts`.

---

## Tiếng Việt

Bảng theo dõi chứng khoán Việt Nam theo thời gian thực: giá trực tiếp qua WebSocket, quản lý danh mục, và các tín hiệu đã được **kiểm chứng trên lịch sử, ghi rõ cả khi không hiệu quả**.

- **Chỉ đọc dữ liệu**: lớp chặn trong `backend/readonly.py` chỉ cho gọi các hàm lấy giá, có kiểm thử đi kèm.
- **Danh mục**: giá vốn bình quân, bán từng phần, lãi lỗ sau phí và thuế, tiền mặt, cảnh báo dồn vốn vào một mã hoặc một ngành.
- **Quy tắc sàn Việt Nam**: bước giá, biên độ trần sàn, lô chẵn lẻ, T+2.
- **Chạy thử không cần tài khoản**: đặt `PUBLIC_DEMO=1` rồi chạy như phần *Run it*; toàn bộ giá là giả lập.

Không phải lời khuyên đầu tư. Cách dùng chi tiết: [docs/HUONG_DAN.md](docs/HUONG_DAN.md).

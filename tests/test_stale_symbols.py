import sys, time, types
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from backend import app


def vn(y, m, d, h, mi):
    return datetime(y, m, d, h, mi, tzinfo=timezone(timedelta(hours=7))).timestamp()


def test_stale_symbol_detected_after_10():
    now = vn(2026, 12, 14, 11, 40)     # thứ Hai
    fri = vn(2026, 12, 11, 14, 0)
    rows = {"SZC": {"price": 18.8, "rx": fri}, "SSI": {"price": 1, "rx": now - 5}, "VIB": {"price": 1, "rx": now - 9}, "TNG": {"price": 1, "rx": now - 20}}
    assert app.stale_symbols(rows, now) == ["SZC"]


def test_not_before_10_or_without_peers_or_no_price():
    fri = vn(2026, 12, 11, 14, 0)
    now = vn(2026, 12, 14, 9, 40)
    rows = {"SZC": {"price": 1, "rx": fri}, "A": {"price": 1, "rx": now}, "B": {"price": 1, "rx": now}, "C": {"price": 1, "rx": now}}
    assert app.stale_symbols(rows, now) == []
    now = vn(2026, 12, 14, 11, 40)
    rows = {"SZC": {"price": 1, "rx": fri}, "A": {"price": 1, "rx": now}}
    assert app.stale_symbols(rows, now) == []
    rows = {"SZC": {"price": None, "rx": fri}, "A": {"price": 1, "rx": now}, "B": {"price": 1, "rx": now}, "C": {"price": 1, "rx": now}}
    assert app.stale_symbols(rows, now) == []


def test_weekend_empty():
    now = vn(2026, 12, 13, 11, 40)
    rows = {"S": {"price": 1, "rx": vn(2026, 12, 11, 14, 0)}}
    assert app.stale_symbols(rows, now) == []


def test_bar_to_row_units():
    bar = {"open": 19.0, "high": 19.7, "low": 18.8, "close": 18.95, "volume": 399400.0}
    r = app.bar_to_row(bar, 1.0)
    assert r["price"] == 18.95 and r["vol"] == 399400.0 and r["high"] == 19.7
    assert app.bar_to_row(bar, 1000.0)["price"] == 18950.0

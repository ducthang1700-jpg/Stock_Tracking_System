import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from backend.tracking import fwdlog
from backend.tracking import perf


def test_stats_average_cost_and_fees():
    ev = [{"d": "2026-12-01", "s": "A", "side": "B", "q": 1000, "p": 20.0}, {"d": "2026-12-02", "s": "A", "side": "B", "q": 1000, "p": 22.0},
          {"d": "2026-12-10", "s": "A", "side": "S", "q": 500, "p": 25.0}, {"d": "2026-12-11", "s": "A", "side": "S", "q": 1500, "p": 19.0}]
    st = perf.stats(ev, 0.0015, 0.0015, 0.001)
    cost = 21.0 * 1.0015
    assert abs(st["trades"][0]["pnl"] - round(500 * (25 * 0.9975 - cost) * 1000)) <= 1
    assert st["n"] == 2 and st["win"] == 0.5 and st["open"] == {}
    assert st["trades"][1]["pnl"] < 0


def test_stats_ignores_oversell():
    st = perf.stats([{"d": "2026-12-01", "s": "A", "side": "S", "q": 100, "p": 20}], 0, 0, 0)
    assert st["n"] == 0


def test_equity_curve_vs_index():
    d = pd.bdate_range("2026-12-01", periods=5)
    closes = {"A": pd.Series([20, 21, 22, 21, 23.0], index=d)}
    idx = pd.Series([1000, 1010, 1020, 1000, 1030.0], index=d)
    ev = [{"d": "2026-12-01", "s": "A", "side": "B", "q": 1000, "p": 20.0}]
    c = perf.equity_curve(ev, closes, idx, 100_000_000, 0, 0, 0)
    assert len(c) == 5 and abs(c[0]["nav"]) < 1e-9
    assert abs(c[-1]["nav"] - 0.003 * 1000 / 1000 * 1 - 0.0) < 1 and abs(c[-1]["nav"] - (3 * 1000 * 1000 / 100_000_000)) < 1e-9
    assert abs(c[-1]["idx"] - 0.03) < 1e-9


def test_categorize():
    v = {"trend": "tăng", "entry": False, "tag": "Hấp dẫn", "dSup": 2.0, "acc": {"gom": True, "cmf": 0.2}}
    assert fwdlog.categorize(v) == ["mua", "gom", "dongtien"]
    assert fwdlog.categorize({"trend": "giảm", "entry": True, "acc": {"gom": False, "cmf": -0.2}}) == []
    assert fwdlog.categorize(None) == []


def test_record_once_per_day(tmp_path, monkeypatch):
    monkeypatch.setattr(fwdlog, "LOG", tmp_path / "f.json")
    monkeypatch.setattr(fwdlog, "DIR", tmp_path)
    t = datetime(2026, 12, 14, 15, 0, tzinfo=timezone(timedelta(hours=7)))
    vz = {"A": {"trend": "tăng", "entry": True, "tag": "Hấp dẫn", "dSup": 1, "acc": {"gom": False, "cmf": 0}}, "B": {"trend": "tăng", "tag": "Chưa", "dSup": 9, "acc": {}}}
    assert fwdlog.record("2026-12-14", vz, t) is True
    assert fwdlog.record("2026-12-14", vz, t) is False
    assert fwdlog.record("2026-12-15", vz, datetime(2026, 12, 15, 10, 0, tzinfo=timezone(timedelta(hours=7)))) is False
    d = fwdlog._load()
    assert d["2026-12-14"]["mua"] == ["A"] and d["2026-12-14"]["all"] == ["A", "B"]


def test_evaluate_excess_and_n_flag():
    d = pd.bdate_range("2026-12-01", periods=30)
    a = pd.DataFrame({"date": d, "open": np.linspace(20, 30, 30), "close": np.linspace(20, 30, 30)})
    b = pd.DataFrame({"date": d, "open": np.full(30, 20.0), "close": np.full(30, 20.0)})
    log = {"2026-12-01": {"all": ["A", "B"], "mua": ["A"], "gom": [], "dongtien": []}}
    r = fwdlog.evaluate(log, {"A": a, "B": b}, None)
    m = r["cats"]["mua"]["h"]["5"]
    assert m["n"] == 1 and m["ok"] is False and m["mean"] > 0
    assert m["excess"] is not None and m["excess"] > 0
    assert r["cats"]["all"]["h"]["5"]["n"] == 2

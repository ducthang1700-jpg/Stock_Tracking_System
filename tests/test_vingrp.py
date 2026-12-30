import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.analysis import vingrp  # noqa: E402
from backend.analysis import zones  # noqa: E402


def frame(c, d):
    return pd.DataFrame({"date": d.strftime("%Y-%m-%d"), "open": c, "high": np.asarray(c) * 1.005, "low": np.asarray(c) * 0.995, "close": c, "volume": 1e6})


@pytest.fixture
def world(monkeypatch):
    """Thị trường giả gồm nhóm Vin (2 mã) + phần còn lại; chỉ số = tổng vốn hóa nên biết trước đáp án."""
    d = pd.bdate_range("2024-06-03", "2026-12-24")
    r = np.random.default_rng(1)
    n = len(d)
    vic, vhm = 40 * np.cumprod(1 + r.normal(0.002, 0.02, n)), 60 * np.cumprod(1 + r.normal(0, 0.02, n))
    rest = 5e6 * np.cumprod(1 + r.normal(-0.0003, 0.01, n))
    sh = {"VIC": 7762.0, "VHM": 8215.0}
    cap = vic * sh["VIC"] + vhm * sh["VHM"] + rest
    monkeypatch.setattr(vingrp, "SHARES", sh)
    s = pd.Series(cap, index=d)
    monkeypatch.setattr(vingrp, "ANCHORS", [("2024-12-31", float(s["2024-12-31"])), ("2025-12-31", float(s["2025-12-31"]))])
    return d, frame(cap / cap[0] * 1200, d), {"VIC": frame(vic, d), "VHM": frame(vhm, d)}, pd.Series(rest, index=d)


def test_ex_index_equals_rest_of_market(world):
    d, idx, hist, rest = world
    t, *_ = vingrp.compute(idx, hist)
    got = (1 + t["ex"].fillna(0)).cumprod()
    np.testing.assert_allclose(got, rest / rest.iloc[0], rtol=1e-6)


def test_view_bases_and_sub_method(world):
    _, idx, hist, rest = world
    v = vingrp.view(idx, hist)
    assert set(v["bases"]) == {"old", "ytd"} and v["bases"]["ytd"]["d"] == "2025-12-31"
    b = v["bases"]["ytd"]
    assert b["exRet"] == pytest.approx(rest.iloc[-1] / rest["2025-12-31"] - 1, abs=1e-3)
    assert b["sub"] == pytest.approx(v["idx"] - sum(r["c_ytd"] for r in v["rows"]), abs=0.05)


def test_lagging_symbol_cuts_date_and_new_listing(world, monkeypatch):
    d, idx, hist, _ = world
    monkeypatch.setattr(vingrp, "SHARES", {**vingrp.SHARES, "VPL": 1793.0})
    hist = {**hist, "VPL": frame(np.full(300, 90.0), d[-301:-1])}      # lên sàn giữa chừng, thiếu phiên cuối
    v = vingrp.view(idx, hist)
    assert v["ok"] and v["date"] == d[-2].strftime("%Y-%m-%d") and not v["miss"]
    assert abs(next(r for r in v["rows"] if r["s"] == "VPL")["c_ytd"]) < 1e-9


def test_missing_vic():
    assert vingrp.view(None, {})["ok"] is False


def test_zones_sorted_around_price():
    x = np.arange(400)
    c = 50 + 5 * np.sin(x / 9)
    z = zones.detail(frame(c, pd.bdate_range("2025-01-01", periods=400)))
    assert z["sup"][0]["hi"] < z["px"] < z["res"][0]["lo"]
    assert z["sup"][0]["lo"] <= 45.1 and z["res"][0]["hi"] >= 54.9 and z["sup"][0]["n"] >= 5
    assert zones.detail(frame(c[:50], pd.bdate_range("2025-01-01", periods=50))) is None

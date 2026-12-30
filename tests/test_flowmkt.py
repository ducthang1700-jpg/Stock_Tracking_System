import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.analysis import flowmkt  # noqa: E402


def mk(n=120, up=True, last=None, seed=0):
    r = np.random.default_rng(seed)
    step = 0.004 if up else -0.004
    c = 20 * np.cumprod(1 + step + r.normal(0, 0.001, n))
    h, l = (c * 1.001, c * 0.98) if up else (c * 1.02, c * 0.999)
    d = pd.bdate_range(end=last or "2026-12-24", periods=n)
    return pd.DataFrame({"date": d.strftime("%Y-%m-%d"), "open": c, "high": h, "low": l, "close": c, "volume": np.full(n, 1e6)})


def uni(up, k=10):
    return {f"S{i}": mk(up=up, seed=i) for i in range(k)}


def test_direction():
    a, b = flowmkt.view(uni(True), mk(up=True), lambda s: "N"), flowmkt.view(uni(False), mk(up=False), lambda s: "N")
    assert a["verdict"] == "in" and a["now"]["score"] > 80 and not a["bot"]
    assert b["verdict"] == "out" and b["now"]["score"] < -80 and not b["top"]


def test_too_few_symbols():
    assert flowmkt.view(uni(True, 5), mk(), lambda s: None)["ok"] is False


def test_partial_last_day_is_ignored():
    h = uni(True)
    for i in range(6):
        h[f"S{i}"] = mk(last="2026-12-23", seed=i)      # chỉ 4/10 mã có nến ngày 24
    assert flowmkt.view(h, mk(), lambda s: "N")["date"] == "2026-12-23"


def test_no_lookahead():
    h, ix = uni(True), mk()
    full = flowmkt.series(h, ix)[0]["score"]
    cut = flowmkt.series({k: v.iloc[:-15] for k, v in h.items()}, ix.iloc[:-15])[0]["score"]
    pd.testing.assert_series_equal(full.loc[cut.index], cut, check_freq=False)


def test_missing_index_ok():
    v = flowmkt.view(uni(True), None, lambda s: "N")
    assert v["ok"] and v["now"]["vr"] is None

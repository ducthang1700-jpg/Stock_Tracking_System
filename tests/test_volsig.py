import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.analysis import valuezone  # noqa: E402
from backend.analysis import volsig  # noqa: E402


def mk(moves, n=100):
    """moves: [(% thay đổi, tỷ lệ khối lượng)] cho các phiên cuối."""
    r = np.r_[np.tile([0.002, -0.002], (n - len(moves)) // 2), [m for m, _ in moves]]
    v = np.r_[np.full(len(r) - len(moves), 1e6), [x * 1e6 for _, x in moves]]
    c = 20 * np.cumprod(1 + r)
    return pd.DataFrame({"date": pd.bdate_range("2026-01-01", periods=len(r)), "open": c, "high": c * 1.005, "low": c * 0.995, "close": c, "volume": v})


def test_kinds():
    assert volsig.read(mk([(-0.015, 1.8)]))["k"] == "gom"
    assert volsig.read(mk([(-0.06, 2.5)]))["k"] == "wash"
    assert volsig.read(mk([(-0.035, 1.7)]))["k"] == "drop"      # giảm mạnh nhưng chưa đủ ngưỡng wash out
    assert volsig.read(mk([(-0.015, 1.1)]))["k"] is None        # khối lượng thường
    assert volsig.read(mk([(-0.06, 1.0)]))["k"] is None
    assert volsig.read(mk([(0.03, 3.0)]))["k"] is None          # giá tăng


def test_latest_and_floor():
    x = volsig.read(mk([(-0.06, 3.0), (0.02, 1.0), (0.01, 1.0)]))
    assert x["k"] == "wash" and x["ago"] == 2 and x["held"] is True and x["since"] > 2.9
    assert volsig.read(mk([(-0.06, 3.0), (-0.02, 1.0)]))["held"] is False
    assert volsig.read(mk([(-0.06, 3.0)] + [(0.0, 1.0)] * 10))["k"] is None      # quá 10 phiên


def test_in_assess_with_scale():
    v = valuezone.assess(mk([(-0.015, 1.8)]), 2.0)
    assert v["vs"]["k"] == "gom" and abs(v["vs"]["low"] - round(mk([(-0.015, 1.8)])["low"].iloc[-1] * 2, 2)) < 0.011

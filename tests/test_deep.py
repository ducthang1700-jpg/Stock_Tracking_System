"""Kiểm thử hội đồng mô hình, rủi ro, so sánh ngành, kịch bản vào lệnh, khuyến nghị, gợi ý mã. Chạy: python tests/test_deep.py"""
import json, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from backend.feeds import history
from backend.learning import models
from backend.analysis import recommend
from backend.analysis import risk
from backend.analysis import sector
from backend.analysis import strategy
from backend.feeds import symbols
from backend.analysis import trade
from backend.analysis import patterns

res = []
def check(n, c, e=""):
    res.append(bool(c)); print(("PASS " if c else "FAIL ") + n + (f" [{e}]" if e else ""))

def mk(c, vol=None, noise=0.004):
    c = np.asarray(c, float)
    return pd.DataFrame({"date": pd.bdate_range(end="2026-11-06", periods=len(c)), "open": c, "high": c * (1 + noise), "low": c * (1 - noise),
                         "close": c, "volume": vol if vol is not None else np.full(len(c), 1e6)})

rng = np.random.default_rng(3)
up = mk(50 * np.exp(np.cumsum(np.full(500, 0.003) + rng.normal(0, .004, 500))))
dn = mk(50 * np.exp(np.cumsum(np.full(500, -0.003) + rng.normal(0, .004, 500))))
cu, cd = models.council(up), models.council(dn)
check("xu hướng tăng: đa số mô hình nghiêng mua", cu["votes"]["up"] >= 5 and cu["mean"] > 30, str(cu["votes"]))
check("xu hướng giảm: đa số mô hình nghiêng bán", cd["votes"]["down"] >= 5 and cd["mean"] < -30, str(cd["votes"]))
check("điểm nằm trong -100..100", all(-100 <= m["score"] <= 100 for m in cu["models"] + cd["models"] if m["score"] is not None))
check("không nhìn trước: cắt bớt dữ liệu cuối không đổi điểm quá khứ",
      abs(models.series(up)["trend"].iloc[-30] - models.series(up.iloc[:-29].reset_index(drop=True))["trend"].iloc[-1]) < 1e-9)
check("ít dữ liệu báo rõ", models.council(up.head(50))["ok"] is False)
walk = mk(50 * np.exp(np.cumsum(np.random.default_rng(9).normal(0, .015, 900))))
cw = models.council(walk)
check("bước ngẫu nhiên: không mô hình nào bị gắn 'có bằng chứng' hàng loạt", len(cw["evidenced"]) <= 2, str(cw["evidenced"]))
check("council JSON hoá được", bool(json.dumps(cu)))

rp = risk.profile(up)
check("rủi ro: các số hợp lý", rp["ok"] and 0 <= rp["score"] <= 100 and rp["cvar95"] >= rp["var95"] > 0 and rp["maxDD1y"] >= 0, f"{rp['score']:.0f}")
vol_hi = mk(50 * np.exp(np.cumsum(np.random.default_rng(4).normal(0, .04, 500))))
vol_lo = mk(50 * np.exp(np.cumsum(np.random.default_rng(4).normal(0, .008, 500))))
check("biến động cao => điểm rủi ro cao hơn", risk.profile(vol_hi)["score"] > risk.profile(vol_lo)["score"])

mu = sector.metrics(up)
peers = {"A": sector.metrics(dn), "B": sector.metrics(walk), "C": sector.metrics(vol_lo)}
cmp_ = sector.compare(mu, peers, "Thép và vật liệu")
tech = next(r for r in cmp_["rows"] if r["key"] == "tech")
check("so sánh ngành: mã xu hướng tăng vượt đa số mã cùng ngành", cmp_["ok"] and tech["pctBetter"] >= 0.66, str(tech["pctBetter"]))
check("thiếu mã cùng ngành thì nói rõ", sector.compare(mu, {"A": peers["A"]}, "X")["ok"] is False)
check("mã chưa có ngành thì nói rõ", sector.compare(mu, peers, None)["ok"] is False)

pl = strategy.make_plan(up); pt = patterns.analyze(up)
tr = trade.analyze(up, pl, pt)
check("kịch bản vào lệnh: 3 kiểu, giá hợp lý", tr["ok"] and len(tr["scenarios"]) == 3 and all(s["stop"] < s["avgEntry"] for s in tr["scenarios"]))
check("mục tiêu tăng dần và trên giá vào", all(t1["price"] <= t2["price"] and t1["price"] > s["avgEntry"] for s in tr["scenarios"] for t1, t2 in zip(s["targets"], s["targets"][1:])))
check("giá hòa vốn > giá vào", all(s["breakEven"] > s["avgEntry"] for s in tr["scenarios"]))
sim = tr["scenarios"][0]["targets"][0]["sim"]
check("mô phỏng: tỷ lệ chạm mục tiêu + cắt lỗ + hết hạn = 100%", sim["n"] >= 10 and abs(sim["win"] + sim["stop"] + sim["timeout"] - 1) < 0.01, str(sim))
ex = tr["excursion"]["10"]
check("MFE >= 0 >= MAE và tăng theo phân vị", ex["mfe"][50] <= ex["mfe"][90] <= ex["mfe"][95] and ex["mae"][50] <= ex["mae"][90])
check("trade JSON hoá được", bool(json.dumps(tr)))
check("không kế hoạch thì không kịch bản", trade.analyze(up, {"ok": False}, None)["ok"] is False)

fin = {"score": 55, "label": "Tích cực"}
r = recommend.build(fin, pl, cu, cmp_, rp, None, None, "up", pt)
check("khuyến nghị: có xếp hạng, lý do, khối lượng", r["ok"] and r["rating"] and "pros" in r and 0.25 <= r["sizing"]["factor"] <= 1)
check("bằng chứng thấp thì không xếp mức cao nhất", r["level"] <= 3 and r["evidence"]["level"] == "Thấp", r["rating"])
rb = recommend.build({"score": -60, "label": "Tiêu cực"}, pl, cd, cmp_, rp, None, None, "down", pt)
check("điểm xấu => tránh/thận trọng", rb["level"] <= 1, rb["rating"])
check("thiếu điểm => báo chưa đủ dữ liệu", recommend.build({"score": None}, None, None, None, None, None, None, None, None)["ok"] is False)

sg = [x["symbol"] for x in symbols.suggest("S")]
check("gõ S gợi ý SSI và SZC", "SSI" in sg and "SZC" in sg, str(sg))
check("tìm theo tên không dấu", any(x["symbol"] == "FPT" for x in symbols.suggest("fpt")) and symbols.suggest("ngan hang"))
check("mã cùng ngành không gồm chính nó", "SSI" not in symbols.peers("SSI") and len(symbols.peers("SSI")) > 3)
print(f"{sum(res)}/{len(res)} PASS"); sys.exit(0 if all(res) else 1)

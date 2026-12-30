"""Kiểm chứng quy tắc vào lệnh trên lịch sử thật (data/hist/*_1D.csv).

Mục đích: trả lời trung thực "các quy tắc MUA trong app có từng có lợi thế hay không", thay vì tin vào ngưỡng tự chọn.

Cách làm (chỉ dùng thông tin có ở thời điểm quyết định, không nhìn trước):
  - Với mỗi mã, cứ vài phiên một lần, chạy valuezone.assess trên dữ liệu đến hết phiên t để lấy tín hiệu.
  - Vào lệnh ở GIÁ MỞ CỬA phiên t+1 (cộng phí mua và trượt giá). Bỏ qua nếu giá mở cửa đã thủng mức cắt lỗ.
  - T+2: cổ phiếu mua ở phiên t+1 chỉ được bán từ phiên t+3. Trong 2 phiên đầu không thoát được dù giá chạm cắt lỗ.
  - Thoát: chạm cắt lỗ (gap xuống thì lấy giá mở cửa), chạm mục tiêu, hoặc hết HOLD phiên thì bán ở giá đóng cửa.
    Nếu một phiên chạm cả hai thì tính cắt lỗ trước (thận trọng).
  - Trừ phí mua/bán, thuế bán 0,1% và trượt giá mỗi chiều.
  - Chia thời gian: 70% đầu là "trong mẫu", 30% cuối là "ngoài mẫu". Chỉ tin phần ngoài mẫu.
  - So sánh với mức nền: mua ở mọi phiên được chấm rồi giữ HOLD phiên, cùng chi phí.

Hạn chế (đọc kỹ): mẫu là các mã trong thư mục data/hist (không phải toàn thị trường, có thiên lệch sống sót);
các lần vào lệnh của cùng một mã cách nhau ít phiên nên không độc lập; giá lịch sử có thể chưa điều chỉnh hết sự kiện
cổ phiếu; không mô phỏng giá trần/sàn khớp lệnh hay thanh khoản.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from backend.analysis import analytics
from backend.analysis import valuezone
from backend.paths import ROOT

BUY_FEE, SELL_FEE, SELL_TAX, SLIP = 0.0015, 0.0015, 0.001, 0.001
HOLD = 20
WARM = 130          # số phiên tối thiểu trước khi chấm
WINDOW = 420        # chỉ đưa vào assess phần lịch sử gần nhất để chạy nhanh (assess chỉ dùng ≤ 260 phiên)
OOS_FRAC = 0.30
MIN_N = 30          # dưới số lệnh này không kết luận


def load_hist(path: Path) -> pd.DataFrame | None:
    try:
        df = pd.read_csv(path, parse_dates=["date"])
    except Exception:
        return None
    need = {"date", "open", "high", "low", "close", "volume"}
    if not need.issubset(df.columns) or len(df) < WARM + HOLD + 30:
        return None
    df = df.sort_values("date").drop_duplicates("date").reset_index(drop=True)
    return df


def signals_for(sym: str, df: pd.DataFrame, step: int, idx: pd.DataFrame | None) -> list[dict]:
    """Chấm tín hiệu ở các phiên t (cách nhau `step`), kèm bối cảnh thị trường và thanh khoản tại t."""
    out = []
    c = df["close"].astype(float)
    atr = analytics.atr(df["high"].astype(float), df["low"].astype(float), c).to_numpy()
    sma50 = c.rolling(50).mean().to_numpy()
    val = (df["volume"].astype(float) * c * 1000 / 1e9).rolling(20).median().to_numpy()   # giá trị giao dịch trung vị 20 phiên, tỷ đồng
    mk_ok = None
    if idx is not None:
        ic = idx.set_index("date")["close"].astype(float)
        i50 = ic.rolling(50).mean()
        mk = (ic > i50).reindex(df["date"]).ffill()
        mk_ok = mk.to_numpy()
    for t in range(WARM, len(df) - 1, step):
        lo = max(0, t + 1 - WINDOW)
        v = valuezone.assess(df.iloc[lo:t + 1].reset_index(drop=True))
        if not v:
            continue
        v.update({"sym": sym, "t": t, "date": df["date"].iloc[t], "atr": float(atr[t]) if np.isfinite(atr[t]) else None,
                  "val20": float(val[t]) if np.isfinite(val[t]) else None,
                  "mkt_up": bool(mk_ok[t]) if mk_ok is not None and mk_ok[t] == mk_ok[t] else None,
                  "above50": bool(c.iloc[t] > sma50[t]) if np.isfinite(sma50[t]) else None})
        out.append(v)
    return out


def simulate(df: pd.DataFrame, t: int, stop: float | None, target: float | None, hold: int = HOLD) -> dict | None:
    """Vào ở mở cửa t+1, thoát theo luật. Trả về lợi suất ròng và thông tin lệnh."""
    o, h, l, c = (df[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close"))
    e_i = t + 1
    if e_i >= len(df) - 1:
        return None
    entry = o[e_i] * (1 + SLIP)
    if stop is not None and entry <= stop:
        return None
    first_sell = e_i + 2                       # T+2
    last = min(e_i + hold, len(df) - 1)
    exit_px, why, exit_i = c[last], "time", last
    for d in range(first_sell, last + 1):
        if stop is not None and l[d] <= stop:
            exit_px, why, exit_i = min(o[d], stop), "stop", d
            break
        if target is not None and h[d] >= target:
            exit_px, why, exit_i = max(o[d], target), "target", d
            break
    exit_px *= (1 - SLIP)
    ret = exit_px * (1 - SELL_FEE - SELL_TAX) / (entry * (1 + BUY_FEE)) - 1
    risk = (entry - stop) / entry if stop is not None else None
    return {"ret": float(ret), "why": why, "hold": exit_i - e_i, "risk": risk}


def summarize(trades: list[dict], split_date: pd.Timestamp | None = None) -> dict:
    def stats(tr: list[dict]) -> dict:
        if not tr:
            return {"n": 0}
        r = np.array([x["ret"] for x in tr])
        win, loss = r[r > 0].sum(), -r[r <= 0].sum()
        rr = [x["ret"] / x["risk"] for x in tr if x.get("risk")]
        return {"n": int(len(r)), "win": float((r > 0).mean()), "mean": float(r.mean()), "median": float(np.median(r)),
                "pf": float(win / loss) if loss > 0 else None, "p10": float(np.percentile(r, 10)), "p90": float(np.percentile(r, 90)),
                "expR": float(np.mean(rr)) if rr else None,
                "stop": float(np.mean([x["why"] == "stop" for x in tr])), "target": float(np.mean([x["why"] == "target" for x in tr])),
                "hold": float(np.mean([x["hold"] for x in tr])),
                "syms": len({x["sym"] for x in tr})}
    res = {"all": stats(trades)}
    if split_date is not None:
        res["is"] = stats([x for x in trades if x["date"] < split_date])
        res["oos"] = stats([x for x in trades if x["date"] >= split_date])
    return res


def dedupe(sigs: list[dict], gap: int) -> list[dict]:
    """Mỗi mã chỉ lấy một tín hiệu trong `gap` phiên để các lệnh bớt chồng lấn."""
    last: dict[str, int] = {}
    keep = []
    for s in sorted(sigs, key=lambda x: (x["sym"], x["t"])):
        if s["t"] - last.get(s["sym"], -999) >= gap:
            keep.append(s)
            last[s["sym"]] = s["t"]
    return keep


RULES = {
    "A. Điểm vào hợp lý (★)": lambda v: v["entry"],
    "B. Hấp dẫn + sát hỗ trợ (≤3%) [lệnh MUA hiện tại]": lambda v: v["tag"] == "Hấp dẫn" and v["dSup"] is not None and v["dSup"] <= 3 and v["trend"] != "giảm",
    "C. Hấp dẫn (điểm ≥ 65)": lambda v: v["tag"] == "Hấp dẫn" and v["trend"] != "giảm",
    "D. Theo dõi trở lên (điểm ≥ 50)": lambda v: v["sc"] >= 50 and v["trend"] != "giảm",
    "E. B + VN-Index trên SMA50": lambda v: RULES_B(v) and v.get("mkt_up") is True,
    "F. B + thanh khoản ≥ 5 tỷ/phiên": lambda v: RULES_B(v) and (v.get("val20") or 0) >= 5,
    "G. B + VN-Index tốt + thanh khoản": lambda v: RULES_B(v) and v.get("mkt_up") is True and (v.get("val20") or 0) >= 5,
}


def RULES_B(v):  # noqa: N802
    return v["tag"] == "Hấp dẫn" and v["dSup"] is not None and v["dSup"] <= 3 and v["trend"] != "giảm"


def exits(v: dict, kind: str) -> tuple[float | None, float | None]:
    px, atr = v["px"], v.get("atr") or v["px"] * 0.02
    if kind == "rule":
        return v["stop"], v["res"]
    if kind == "atr":
        return px - 2.5 * atr, px + 4 * atr
    if kind == "time":
        return None, None
    raise ValueError(kind)


def run(hist_dir: Path, step: int = 2, gap: int = 5, max_syms: int | None = None, progress=None) -> dict:
    files = sorted(p for p in hist_dir.glob("*_1D.csv") if not p.name.startswith("IDX_"))
    idx_path = next(iter(hist_dir.glob("IDX_VNINDEX_1D.csv")), None)
    idx = load_hist(idx_path) if idx_path else None
    if max_syms:
        files = files[:max_syms]
    data: dict[str, pd.DataFrame] = {}
    sigs: list[dict] = []
    for k, p in enumerate(files):
        df = load_hist(p)
        if df is None:
            continue
        sym = p.name.split("_")[0]
        data[sym] = df
        sigs += signals_for(sym, df, step, idx)
        if progress:
            progress(k + 1, len(files), sym)
    if not sigs:
        return {"ok": False, "message": "Không có đủ lịch sử để kiểm chứng."}
    dates = sorted({s["date"] for s in sigs})
    split = dates[int(len(dates) * (1 - OOS_FRAC))]
    out: dict = {"ok": True, "symbols": len(data), "signals": len(sigs), "from": str(dates[0].date()), "to": str(dates[-1].date()),
                 "split": str(split.date()), "hold": HOLD, "step": step, "costs": {"buy": BUY_FEE, "sell": SELL_FEE, "tax": SELL_TAX, "slip": SLIP},
                 "rules": {}, "baseline": {}}
    # mức nền: mọi phiên được chấm, mua mở cửa t+1, giữ HOLD phiên
    base = []
    for s in dedupe(sigs, gap):
        r = simulate(data[s["sym"]], s["t"], None, None)
        if r:
            base.append({**r, "sym": s["sym"], "date": s["date"]})
    out["baseline"] = summarize(base, split)
    for name, f in RULES.items():
        out["rules"][name] = {}
        sel = dedupe([s for s in sigs if f(s)], gap)
        for kind in ("rule", "atr", "time"):
            tr = []
            for s in sel:
                stop, tgt = exits(s, kind)
                r = simulate(data[s["sym"]], s["t"], stop, tgt)
                if r:
                    tr.append({**r, "sym": s["sym"], "date": s["date"]})
            out["rules"][name][kind] = summarize(tr, split)
    return out


def fmt(x, pct=True):
    return "–" if x is None else (f"{x * 100:+.2f}%" if pct else f"{x:.2f}")


def report(res: dict) -> str:
    if not res.get("ok"):
        return res.get("message", "")
    L = [f"Kiểm chứng {res['symbols']} mã, {res['from']} → {res['to']}; ngoài mẫu từ {res['split']}; giữ tối đa {res['hold']} phiên; phí/thuế/trượt giá đã trừ."]
    b = res["baseline"]
    L.append(f"MỨC NỀN (mua mọi phiên, giữ {res['hold']} phiên): trong mẫu n={b['is'].get('n')} TB {fmt(b['is'].get('mean'))} | ngoài mẫu n={b['oos'].get('n')} TB {fmt(b['oos'].get('mean'))}, thắng {fmt(b['oos'].get('win'))}")
    names = {"rule": "thoát theo cắt lỗ/kháng cự của app", "atr": "thoát cắt lỗ 2,5 ATR / chốt 4 ATR", "time": "chỉ giữ 20 phiên"}
    for n, d in res["rules"].items():
        L.append(n)
        for k, lab in names.items():
            s = d[k]
            i, o = s.get("is", {}), s.get("oos", {})
            L.append(f"   {lab:42s} | trong mẫu n={i.get('n', 0):4d} TB {fmt(i.get('mean')):>8} | ngoài mẫu n={o.get('n', 0):4d} TB {fmt(o.get('mean')):>8} thắng {fmt(o.get('win')):>8} PF {fmt(o.get('pf'), False):>5} dừng lỗ {fmt(o.get('stop')):>8}")
    return "\n".join(L)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Kiểm chứng quy tắc vào lệnh trên lịch sử thật")
    ap.add_argument("--hist", default=str(ROOT / "data" / "hist"))
    ap.add_argument("--step", type=int, default=2)
    ap.add_argument("--max-syms", type=int, default=None)
    ap.add_argument("--out", default=str(ROOT / "data" / "rulebt.json"))
    a = ap.parse_args(argv)
    res = run(Path(a.hist), step=a.step, max_syms=a.max_syms, progress=lambda k, n, s: print(f"\r{k}/{n} {s}   ", end="", file=sys.stderr))
    print(file=sys.stderr)
    print(report(res))
    if res.get("ok"):
        Path(a.out).write_text(json.dumps(res, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
        print("Đã lưu", a.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

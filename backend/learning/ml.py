"""Lớp học máy: dự báo xác suất giá TĂNG sau H phiên, kèm kiểm định ngoài mẫu và "cổng lợi thế".

Nguyên tắc: mô hình chỉ được phép ảnh hưởng tới điểm tổng hợp khi nó CHỨNG MINH được lợi thế thống kê trên dữ liệu
nó chưa từng thấy. Nếu không, kết quả vẫn hiện để tham khảo nhưng bị gắn nhãn "chưa có lợi thế" và không được tính vào điểm.

Quy trình kiểm định (walk-forward, mở rộng cửa sổ huấn luyện):
  - Mỗi lượt: huấn luyện trên quá khứ, dự đoán một khối phiên kế tiếp chưa từng thấy.
  - "Purge": bỏ các mẫu huấn luyện có nhãn chồng lấn sang giai đoạn kiểm tra (nhãn nhìn trước H phiên) + thêm khoảng đệm.
  - Gộp dự đoán ngoài mẫu của mọi lượt → tính AUC, độ chính xác so với tỷ lệ nền, IC (tương quan hạng với lợi suất thực),
    và kiểm định hoán vị theo khối (dịch vòng) để ra p-value có tính tới tự tương quan.
  - Cổng lợi thế: đủ số mẫu ngoài mẫu, AUC > ngưỡng, đa số lượt có AUC > 0.5, và p-value hoán vị < ngưỡng chặt.

Ngưỡng chặt (p < 0.01) vì khi quét nhiều mã, ~1% mã sẽ "đạt" chỉ do may rủi: kết quả KHÔNG phải lời hứa về độ chính xác.
"""
from __future__ import annotations

import warnings
from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from backend.analysis import analytics as A
from backend.feeds import market as M

HORIZON = 5                # dự báo xu hướng sau 5 phiên
EMBARGO = 2                # khoảng đệm thêm sau purge
MIN_BARS = 400             # tối thiểu số phiên để chạy
MIN_TRAIN = 250
FOLD = 40                  # số phiên mỗi lượt kiểm tra
MIN_OOS = 250
AUC_MIN = 0.52
FOLD_FRAC_MIN = 0.55
P_MAX = 0.01
BLEND_WEIGHT = 0.30        # trọng số của ML trong điểm tổng hợp khi ĐÃ qua cổng
N_PERM = 2000
N_BOOT = 1000

FEATURE_COLS = ["ret1", "ret5", "ret10", "ret20", "dist20", "dist50", "dist200", "sma_cross", "sma50_slope",
                "rsi14", "macd_hist_n", "atr_pct", "vol_ratio", "range_pos60", "bb_pctb", "obv_slope", "real_vol20"]


def _models():
    return {
        "logit": make_pipeline(StandardScaler(), LogisticRegression(C=0.1, max_iter=500)),
        "rf": RandomForestClassifier(n_estimators=150, max_depth=4, min_samples_leaf=25, max_features="sqrt",
                                     random_state=7, n_jobs=1),
        "gbm": HistGradientBoostingClassifier(max_depth=3, max_iter=80, learning_rate=0.05, min_samples_leaf=30,
                                              l2_regularization=1.0, random_state=7, early_stopping=False),
    }


MODEL_LABELS = {"logit": "Hồi quy logistic (tuyến tính)", "rf": "Rừng ngẫu nhiên (RandomForest)",
                "gbm": "Tăng cường gradient (HistGradientBoosting)"}
FEATURE_LABELS = {
    "ret1": "Lợi suất 1 phiên", "ret5": "Lợi suất 5 phiên", "ret10": "Lợi suất 10 phiên", "ret20": "Lợi suất 20 phiên",
    "dist20": "Khoảng cách tới SMA20", "dist50": "Khoảng cách tới SMA50", "dist200": "Khoảng cách tới SMA200",
    "sma_cross": "SMA20 so với SMA50", "sma50_slope": "Độ dốc SMA50", "rsi14": "RSI14",
    "macd_hist_n": "MACD histogram (chuẩn hoá)", "atr_pct": "Biên độ ATR / giá", "vol_ratio": "Khối lượng so với TB 20 phiên",
    "range_pos60": "Vị trí trong biên độ 60 phiên", "bb_pctb": "Bollinger %B", "obv_slope": "Độ dốc OBV",
    "real_vol20": "Biến động thực 20 phiên", "rs20": "Sức mạnh tương đối 20 phiên so với VN-Index",
    "rs60": "Sức mạnh tương đối 60 phiên so với VN-Index", "rs_ratio": "Tỷ số giá mã / VN-Index",
    "mkt_dist50": "VN-Index so với SMA50", "mkt_dist200": "VN-Index so với SMA200", "mkt_ret20": "VN-Index 20 phiên",
}


def build_dataset(df: pd.DataFrame, horizon: int = HORIZON, idx: pd.DataFrame | None = None):
    f = A.features(df)
    X = f[FEATURE_COLS].copy()
    if idx is not None and len(idx) >= 260:
        ext = M.align_features(df, idx)
        if ext["mkt_dist50"].notna().mean() >= 0.5:      # chỉ dùng khi lịch sử chỉ số phủ đủ phần lớn lịch sử của mã
            X = pd.concat([X, ext[M.EXT_COLS]], axis=1)
    # đặc trưng đơn vị giá/độ biến động được chuẩn hoá theo biến động gần đây để ổn định giữa các giai đoạn
    fwd = df["close"].shift(-horizon) / df["close"] - 1.0
    return X, fwd


def _ens_predict(models, X) -> np.ndarray:
    return np.mean([m.predict_proba(X)[:, 1] for m in models.values()], axis=0)


def _each_predict(models, X) -> dict:
    return {k: m.predict_proba(X)[:, 1] for k, m in models.items()}


def _fit(X, y):
    ms = _models()
    for m in ms.values():
        m.fit(X, y)
    return ms


def _rank(a: np.ndarray) -> np.ndarray:
    return pd.Series(a).rank().to_numpy()


def _corr(a: np.ndarray, b: np.ndarray) -> float:
    a, b = a - a.mean(), b - b.mean()
    d = np.sqrt((a * a).sum() * (b * b).sum())
    return float((a * b).sum() / d) if d > 0 else 0.0


def perm_pvalue(p: np.ndarray, r: np.ndarray, n: int = N_PERM, min_shift: int = 20, seed: int = 11):
    """Kiểm định hoán vị bằng dịch vòng chuỗi dự đoán so với chuỗi lợi suất (giữ nguyên cấu trúc tự tương quan)."""
    rp, rr = _rank(p), _rank(r)
    obs = _corr(rp, rr)
    m = len(p)
    if m < 3 * min_shift:
        return obs, 1.0
    rng = np.random.default_rng(seed)
    shifts = rng.integers(min_shift, m - min_shift, size=n)
    null = np.array([_corr(np.roll(rp, s), rr) for s in shifts])
    return obs, float((1 + (null >= obs).sum()) / (n + 1))


def block_bootstrap_ic(p: np.ndarray, r: np.ndarray, block: int = 10, n: int = N_BOOT, seed: int = 5):
    rp, rr = _rank(p), _rank(r)
    m = len(p)
    rng = np.random.default_rng(seed)
    nb = int(np.ceil(m / block))
    out = np.empty(n)
    for i in range(n):
        starts = rng.integers(0, m - block + 1, size=nb)
        idx = (starts[:, None] + np.arange(block)[None, :]).ravel()[:m]
        out[i] = _corr(rp[idx], rr[idx])
    return float(np.percentile(out, 2.5)), float(np.percentile(out, 97.5))


def walk_forward_ex(X: pd.DataFrame, y: pd.Series, horizon: int = HORIZON, min_train: int = MIN_TRAIN,
                    fold: int = FOLD, embargo: int = EMBARGO, progress=None) -> dict:
    """Walk-forward có purge. Trả về dict: idx (chỉ số ngoài mẫu), p (xác suất tổng hợp), per (xác suất từng mô hình),
    foldAuc, spans (khoảng chỉ số của từng lượt)."""
    valid = (X.notna().all(axis=1) & y.notna()).to_numpy()
    n = len(X)
    idx_oos, p_oos, fold_auc, spans = [], [], [], []
    per: dict[str, list] = {}
    start = min_train
    Xv, yv = X.to_numpy(float), y.to_numpy(float)
    total = max(1, int(np.ceil((n - min_train) / fold)))
    done = 0
    while start < n:
        end = min(start + fold, n)
        test = np.arange(start, end)
        test = test[valid[test]]
        # purge: mẫu huấn luyện i dùng nhãn tới i+horizon, phải kết thúc trước phiên kiểm tra đầu tiên
        tr = np.arange(0, max(0, start - horizon - embargo))
        tr = tr[valid[tr]]
        if len(test) >= 10 and len(tr) >= min_train // 2 and len(np.unique(yv[tr] > 0)) == 2:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                ms = _fit(Xv[tr], (yv[tr] > 0).astype(int))
                each = _each_predict(ms, Xv[test])
                p = np.mean(list(each.values()), axis=0)
            idx_oos.extend(test.tolist())
            p_oos.extend(p.tolist())
            for k, v in each.items():
                per.setdefault(k, []).extend(v.tolist())
            yt = (yv[test] > 0).astype(int)
            fold_auc.append(float(roc_auc_score(yt, p)) if len(np.unique(yt)) == 2 else float("nan"))
            spans.append((int(test[0]), int(test[-1])))
        start = end
        done += 1
        if progress:
            progress("wf", done, total, f"Kiểm tra ngoài mẫu: lượt {done}/{total}")
    return {"idx": np.array(idx_oos, int), "p": np.array(p_oos, float), "per": {k: np.array(v, float) for k, v in per.items()},
            "foldAuc": fold_auc, "spans": spans}


def walk_forward(X: pd.DataFrame, y: pd.Series, horizon: int = HORIZON, min_train: int = MIN_TRAIN,
                 fold: int = FOLD, embargo: int = EMBARGO):
    """Trả về (chỉ số ngoài mẫu, xác suất dự đoán ngoài mẫu, AUC từng lượt)."""
    d = walk_forward_ex(X, y, horizon, min_train, fold, embargo)
    return d["idx"], d["p"], d["foldAuc"]


@dataclass
class Gate:
    passed: bool
    reasons: list


def edge_gate(n_oos: int, auc: float, fold_auc: list, pval: float) -> Gate:
    reasons = []
    ok = True
    if n_oos < MIN_OOS:
        ok = False
        reasons.append(f"Chỉ có {n_oos} dự đoán ngoài mẫu (cần ≥ {MIN_OOS})")
    if not auc > AUC_MIN:
        ok = False
        reasons.append(f"AUC ngoài mẫu {auc:.3f} chưa vượt {AUC_MIN}")
    fa = [a for a in fold_auc if a == a]
    frac = float(np.mean([a > 0.5 for a in fa])) if fa else 0.0
    if frac < FOLD_FRAC_MIN:
        ok = False
        reasons.append(f"Chỉ {frac * 100:.0f}% số lượt kiểm tra có AUC > 0.5 (cần ≥ {FOLD_FRAC_MIN * 100:.0f}%)")
    if not pval < P_MAX:
        ok = False
        reasons.append(f"p-value hoán vị {pval:.3f} chưa nhỏ hơn {P_MAX}")
    if ok:
        reasons.append("Đạt mọi ngưỡng ngoài mẫu")
    return Gate(ok, reasons)


def ml_score_from_prob(p: float) -> float:
    return float(np.clip((p - 0.5) / 0.15, -1.0, 1.0) * 100.0)


def _calibration(p: np.ndarray, r: np.ndarray) -> list:
    """Xác suất mô hình nói vs. thực tế: nhóm theo mức xác suất, ngoài mẫu."""
    bins = [(0.0, 0.45, "< 45%"), (0.45, 0.50, "45–50%"), (0.50, 0.55, "50–55%"), (0.55, 0.60, "55–60%"), (0.60, 1.01, "≥ 60%")]
    out = []
    for lo, hi, name in bins:
        m = (p >= lo) & (p < hi)
        k = int(m.sum())
        out.append({"bin": name, "n": k, "upRate": None if k == 0 else round(float((r[m] > 0).mean()), 4),
                    "meanRet": None if k == 0 else round(float(r[m].mean()), 5)})
    return out


def _importance(Xtr: np.ndarray, ytr: np.ndarray, cols: list) -> list:
    """Mức ảnh hưởng của từng đặc trưng (RandomForest) và chiều ảnh hưởng (dấu hệ số logistic chuẩn hoá)."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        ms = _models()
        rf, lg = ms["rf"], ms["logit"]
        rf.fit(Xtr, ytr)
        lg.fit(Xtr, ytr)
    imp = rf.feature_importances_
    coef = lg[-1].coef_[0]
    tot = float(imp.sum()) or 1.0
    top = np.argsort(-imp)[:8]
    return [{"name": FEATURE_LABELS.get(cols[i], cols[i]), "key": cols[i], "importance": round(float(imp[i] / tot), 4),
             "direction": "up" if coef[i] > 0 else "down", "coef": round(float(coef[i]), 3)} for i in top]


def evaluate(hist: pd.DataFrame, horizon: int = HORIZON, full: bool = True, idx: pd.DataFrame | None = None,
             progress=None) -> dict:
    """Huấn luyện + kiểm định ngoài mẫu + dự đoán phiên cuối. `full=False` bỏ qua hoán vị/bootstrap (chỉ để thử nhanh).
    `progress(stage, done, total, msg)` (tuỳ chọn) được gọi để báo tiến độ."""
    pr = progress or (lambda *a: None)
    out: dict = {"ok": False, "horizon": horizon, "bars": int(len(hist)), "edge": False}
    if hist is None or len(hist) < MIN_BARS:
        out["message"] = f"Cần ít nhất {MIN_BARS} phiên lịch sử để huấn luyện và kiểm định (hiện có {0 if hist is None else len(hist)})."
        return out
    hist = hist.reset_index(drop=True)
    pr("data", 0, 1, "Chuẩn bị dữ liệu và đặc trưng")
    X, fwd = build_dataset(hist, horizon, idx)
    uses_market = "mkt_dist50" in X.columns
    wf = walk_forward_ex(X, fwd, horizon, progress=pr)
    oos_idx, p, fold_auc = wf["idx"], wf["p"], wf["foldAuc"]
    if len(oos_idx) < 50:
        out["message"] = "Không đủ dữ liệu hợp lệ để kiểm định ngoài mẫu."
        return out
    r = fwd.to_numpy(float)[oos_idx]
    up = (r > 0).astype(int)
    auc = float(roc_auc_score(up, p)) if len(np.unique(up)) == 2 else 0.5
    base = float(max(up.mean(), 1 - up.mean()))
    acc = float(((p > 0.5).astype(int) == up).mean())
    pr("perm", 0, 1, "Kiểm định hoán vị (p-value)")
    ic, pval = perm_pvalue(p, r) if full else (_corr(_rank(p), _rank(r)), 1.0)
    pr("boot", 0, 1, "Khoảng tin cậy của IC (bootstrap theo khối)")
    lo, hi = block_bootstrap_ic(p, r) if full else (float("nan"), float("nan"))
    # chiến lược minh hoạ: giữ mua khi p > 0.55 (không trừ phí/thuế → chỉ để so sánh, không phải kỳ vọng thực tế)
    sel = p > 0.55
    sel_ret = r[sel]
    gate = edge_gate(len(oos_idx), auc, fold_auc, pval)
    fa = [a for a in fold_auc if a == a]
    frac = float(np.mean([a > 0.5 for a in fa])) if fa else 0.0
    per_models = []
    for k, pk in wf["per"].items():
        ak = float(roc_auc_score(up, pk)) if len(np.unique(up)) == 2 else 0.5
        per_models.append({"key": k, "name": MODEL_LABELS.get(k, k), "auc": round(ak, 4),
                           "ic": round(_corr(_rank(pk), _rank(r)), 4), "acc": round(float(((pk > 0.5).astype(int) == up).mean()), 4)})
    fold_dates = [[hist["date"].iloc[a_].strftime("%Y-%m-%d"), hist["date"].iloc[b_].strftime("%Y-%m-%d")] for a_, b_ in wf["spans"]]
    out.update({
        "ok": True,
        "usesMarket": uses_market,
        "oosCount": int(len(oos_idx)),
        "folds": len(fold_auc),
        "oosFrom": hist["date"].iloc[int(oos_idx[0])].strftime("%Y-%m-%d"),
        "oosTo": hist["date"].iloc[int(oos_idx[-1])].strftime("%Y-%m-%d"),
        "auc": round(auc, 4),
        "accuracy": round(acc, 4),
        "baseRate": round(base, 4),
        "ic": round(ic, 4),
        "icCI": [None if lo != lo else round(lo, 4), None if hi != hi else round(hi, 4)],
        "pValue": round(pval, 4),
        "foldAuc": [None if a != a else round(a, 3) for a in fold_auc],
        "foldDates": fold_dates,
        "foldFrac": round(frac, 3),
        "signals": int(sel.sum()),
        "signalMeanRet": None if sel.sum() == 0 else round(float(sel_ret.mean()), 5),
        "allMeanRet": round(float(r.mean()), 5),
        "signalHit": None if sel.sum() == 0 else round(float((sel_ret > 0).mean()), 4),
        "edge": gate.passed,
        "gateReasons": gate.reasons,
        "gateChecks": [
            {"name": "Số dự đoán ngoài mẫu", "value": f"{len(oos_idx)}", "need": f"≥ {MIN_OOS}", "pass": bool(len(oos_idx) >= MIN_OOS)},
            {"name": "AUC ngoài mẫu", "value": f"{auc:.3f}", "need": f"> {AUC_MIN}", "pass": bool(auc > AUC_MIN)},
            {"name": "Tỷ lệ lượt kiểm tra có AUC > 0.5", "value": f"{frac * 100:.0f}%", "need": f"≥ {FOLD_FRAC_MIN * 100:.0f}%", "pass": bool(frac >= FOLD_FRAC_MIN)},
            {"name": "p-value hoán vị", "value": f"{pval:.3f}", "need": f"< {P_MAX}", "pass": bool(pval < P_MAX)},
        ],
        "models": per_models,
        "calibration": _calibration(p, r),
        "dataset": {"features": [FEATURE_LABELS.get(c, c) for c in X.columns], "nFeatures": int(X.shape[1]),
                    "label": f"Giá đóng cửa sau {horizon} phiên cao hơn hôm nay (1) hay không (0)",
                    "upShare": round(float((fwd.dropna() > 0).mean()), 4), "samples": int(fwd.notna().sum()),
                    "trainFrom": hist["date"].iloc[0].strftime("%Y-%m-%d"), "minTrain": MIN_TRAIN, "foldSize": FOLD,
                    "embargo": EMBARGO + horizon},
        "asOf": hist["date"].iloc[-1].strftime("%Y-%m-%d"),
    })
    # mô hình cuối: huấn luyện trên mọi mẫu có nhãn (purge nhãn chưa đủ H phiên), dự đoán phiên mới nhất
    pr("final", 0, 1, "Huấn luyện mô hình cuối và dự đoán phiên mới nhất")
    valid = (X.notna().all(axis=1) & fwd.notna()).to_numpy()
    tr = np.where(valid)[0]
    xl = X.iloc[[-1]]
    if len(tr) >= MIN_TRAIN and xl.notna().all(axis=1).iloc[0]:
        Xtr, ytr = X.to_numpy(float)[tr], (fwd.to_numpy(float)[tr] > 0).astype(int)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            ms = _fit(Xtr, ytr)
            each = _each_predict(ms, xl.to_numpy(float))
            pl = float(np.mean([v[0] for v in each.values()]))
        out["probUp"] = round(pl, 4)
        out["modelProbs"] = {k: round(float(v[0]), 4) for k, v in each.items()}
        out["mlScore"] = round(ml_score_from_prob(pl), 1)
        try:
            out["importance"] = _importance(Xtr, ytr, list(X.columns))
        except Exception:  # noqa: BLE001
            out["importance"] = []
    else:
        out["message"] = "Phiên mới nhất thiếu đặc trưng nên không đưa ra dự đoán."
    pr("done", 1, 1, "Hoàn tất")
    return out


def blend(rule_score: float | None, ml: dict | None) -> dict:
    """Ghép điểm quy tắc với ML. ML chỉ góp điểm khi đã qua cổng lợi thế; ngược lại điểm tổng hợp = điểm quy tắc."""
    if rule_score is None:
        return {"score": None, "mlUsed": False}
    if ml and ml.get("ok") and ml.get("edge") and ml.get("mlScore") is not None:
        s = (1 - BLEND_WEIGHT) * rule_score + BLEND_WEIGHT * ml["mlScore"]
        return {"score": round(float(s), 1), "mlUsed": True}
    return {"score": round(float(rule_score), 1), "mlUsed": False}

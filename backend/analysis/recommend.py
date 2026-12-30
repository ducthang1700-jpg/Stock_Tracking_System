"""Khung khuyến nghị tổng hợp: xếp hạng ưu tiên theo quy tắc, kèm lý do ủng hộ/thận trọng và mức bằng chứng thống kê.

Đây KHÔNG phải lời khuyên đầu tư cá nhân: chưa tính khẩu vị rủi ro, danh mục, thuế/phí riêng, tin tức hay cơ bản doanh nghiệp.
"""
from __future__ import annotations

RATINGS = ["Tránh / yếu", "Thận trọng", "Trung lập / chờ", "Khá tích cực", "Ưu tiên theo dõi mua"]


def _lvl(score: float) -> int:
    return 4 if score >= 40 else 3 if score >= 15 else 2 if score > -15 else 1 if score > -40 else 0


def _row(sec: dict | None, key: str):
    if not sec or not sec.get("ok"):
        return None
    return next((r for r in sec["rows"] if r["key"] == key), None)


def build(final: dict, plan: dict | None, council: dict | None, sec: dict | None, rk: dict | None,
          bt: dict | None, ml: dict | None, mkt_regime: str | None, pats: dict | None) -> dict:
    s = (final or {}).get("score")
    if s is None:
        return {"ok": False, "message": "Chưa đủ dữ liệu để đưa ra xếp hạng (cần lịch sử nến ngày)."}
    pros, cons = [], []
    L = _lvl(s)
    base = L
    pros_or = pros if s >= 15 else cons
    (pros if s >= 15 else cons if s <= -15 else []).append(f"Điểm tổng hợp {s:+.0f} ({final.get('label')})")

    # hội đồng mô hình
    cm = None
    if council and council.get("ok") and council.get("mean") is not None:
        cm = council["mean"]
        v = council["votes"]
        txt = f"{v['up']}/{v['total']} mô hình nghiêng mua, {v['down']} nghiêng bán (điểm trung bình {cm:+.0f})"
        if cm >= 25 and v["up"] >= 0.6 * v["total"]:
            pros.append("Đa số mô hình đồng thuận: " + txt)
        elif cm <= -15 or v["down"] > v["up"]:
            cons.append("Các mô hình không ủng hộ: " + txt)
            if L >= 3:
                L -= 1
        else:
            cons.append("Mô hình phân tán: " + txt)

    # so sánh ngành
    sector_rel = None
    t_row = _row(sec, "tech")
    if t_row:
        sector_rel = (t_row["pctBetter"] - 0.5) * 200.0
        pct = t_row["pctBetter"] * 100
        if t_row["pctBetter"] >= 0.7:
            pros.append(f"Điểm kỹ thuật cao hơn {pct:.0f}% mã cùng ngành {sec['sector']}")
        elif t_row["pctBetter"] <= 0.3:
            cons.append(f"Điểm kỹ thuật chỉ hơn {pct:.0f}% mã cùng ngành {sec['sector']}")
            if L >= 3:
                L -= 1
    r60 = _row(sec, "ret60")
    if r60:
        d = r60["own"] - r60["median"]
        (pros if d > 0.03 else cons if d < -0.03 else []).append(
            f"Lợi suất 60 phiên {r60['own'] * 100:+.1f}% so với trung vị ngành {r60['median'] * 100:+.1f}%")

    # rủi ro
    if rk and rk.get("ok"):
        rr = _row(sec, "riskScore")
        extra = ""
        if rr:
            extra = (f"; thấp hơn {rr['pctBetter'] * 100:.0f}% mã cùng ngành" if rr["pctBetter"] >= 0.5
                     else f"; cao hơn {(1 - rr['pctBetter']) * 100:.0f}% mã cùng ngành")
        if rk["level"] == "Cao":
            cons.append(f"Rủi ro biến động cao (điểm {rk['score']:.0f}/100){extra}")
            L = min(L, 3)
        elif rk["level"] == "Thấp":
            pros.append(f"Rủi ro biến động thấp (điểm {rk['score']:.0f}/100){extra}")
        else:
            (cons if rr and rr["pctBetter"] < 0.3 else []).append(f"Rủi ro trung bình (điểm {rk['score']:.0f}/100){extra}")

    # thị trường chung
    if mkt_regime == "down":
        cons.append("VN-Index đang yếu (dưới các đường trung bình): tín hiệu mua mới kém tin cậy hơn")
        L = min(L, 3)
    elif mkt_regime == "up":
        pros.append("VN-Index đang ở xu hướng tăng")

    # mô hình giá
    wy = (pats or {}).get("wyckoff") or {}
    if wy.get("ok"):
        if wy.get("phase") in ("distribution", "markdown"):
            cons.append(f"Wyckoff: {wy['name'].lower()}")
        elif wy.get("phase") in ("accumulation", "markup"):
            pros.append(f"Wyckoff: {wy['name'].lower()}")

    # bằng chứng thống kê
    ev, items = 0, []
    if bt and bt.get("ok"):
        lv = bt.get("verdictLevel")
        if lv == "good":
            ev += 2; items.append("Backtest tín hiệu: có dấu hiệu lợi thế so với vào lệnh ngẫu nhiên")
        elif lv == "weak":
            ev += 1; items.append("Backtest tín hiệu: dấu hiệu lợi thế yếu")
        else:
            items.append("Backtest tín hiệu: chưa thấy lợi thế so với vào lệnh ngẫu nhiên")
    if ml and ml.get("ok"):
        if ml.get("edge"):
            ev += 1; items.append("Học máy: vượt kiểm định ngoài mẫu")
        else:
            items.append("Học máy: chưa vượt kiểm định ngoài mẫu")
    elif not ml:
        items.append("Học máy: chưa chạy (bấm 'Chạy phân tích ML')")
    if council and council.get("ok"):
        k = len(council.get("evidenced") or [])
        if k >= 2:
            ev += 1; items.append(f"{k} mô hình có bằng chứng thống kê trên lịch sử của mã")
        else:
            items.append(f"Chỉ {k} mô hình có bằng chứng thống kê trên lịch sử của mã")
    ev_level = "Thấp" if ev <= 1 else "Trung bình" if ev == 2 else "Khá"
    if L == 4 and ev_level == "Thấp":
        L = 3
        cons.append("Bằng chứng thống kê thấp nên không xếp ở mức ưu tiên cao nhất")

    # hành động gợi ý
    st = (plan or {}).get("state")
    if plan and plan.get("ok"):
        if L >= 3 and plan.get("active"):
            action = (f"Có thể cân nhắc mua thăm dò quanh {plan['entry']:.2f} (vùng {plan['zone'][0]:.2f}–{plan['zone'][1]:.2f}); "
                      f"cắt lỗ dưới {plan['stop']:.2f}, mục tiêu đầu {plan['target1']:.2f}. Xem chi tiết 3 kịch bản vào lệnh bên dưới.")
        elif L >= 3:
            action = (f"Điểm tốt nhưng chưa phải lúc mua đuổi: chờ nhịp lùi về vùng {plan['zone'][0]:.2f}–{plan['zone'][1]:.2f} "
                      f"hoặc chờ đột phá có khối lượng; cắt lỗ dưới {plan['stop']:.2f}.")
        elif L == 2:
            action = (f"Chưa có tín hiệu rõ: theo dõi, chờ điểm ≥ +25 hoặc giá về vùng hỗ trợ {plan['support']['price']:.2f} rồi giữ được.")
        else:
            action = (f"Chưa nên mua mới. Nếu đang nắm giữ: theo dõi hỗ trợ {plan['support']['price']:.2f}; thủng hỗ trợ kèm khối lượng lớn thì cân nhắc giảm tỷ trọng.")
    else:
        action = "Chưa đủ dữ liệu để gợi ý điểm vào."

    # khối lượng
    f, reasons = 1.0, []
    if rk and rk.get("ok") and rk["level"] == "Cao":
        f *= 0.5; reasons.append("rủi ro biến động cao")
    if ev_level == "Thấp":
        f *= 0.5; reasons.append("bằng chứng thống kê thấp")
    if mkt_regime == "down":
        f *= 0.5; reasons.append("thị trường chung yếu")
    f = max(f, 0.25)

    prio = 0.55 * s + 0.25 * (cm if cm is not None else s) + 0.20 * (sector_rel if sector_rel is not None else s)
    return {"ok": True, "rating": RATINGS[L], "level": L, "baseLevel": base, "action": action,
            "pros": pros, "cons": cons, "evidence": {"level": ev_level, "items": items},
            "sizing": {"factor": f, "reasons": reasons},
            "priority": {"score": round(prio, 1), "parts": {"final": round(s, 1), "council": None if cm is None else round(cm, 1),
                                                           "sector": None if sector_rel is None else round(sector_rel, 1)},
                         "formula": "0,55 x điểm tổng hợp + 0,25 x điểm hội đồng mô hình + 0,20 x vị trí trong ngành (thiếu thành phần nào thì dùng điểm tổng hợp thay thế)"},
            "disclaimer": "Xếp hạng ưu tiên theo quy tắc, không phải lời khuyên đầu tư cá nhân và không đảm bảo lợi nhuận. "
                          "Chưa tính tin tức, báo cáo tài chính, khẩu vị rủi ro và danh mục của bạn."}

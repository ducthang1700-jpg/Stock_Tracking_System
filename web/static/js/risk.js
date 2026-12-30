"use strict";
/* Trang Quản trị danh mục. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ================= Quản trị danh mục: cơ cấu, rủi ro, xây dựng danh mục, kịch bản giá ================= */
const PM_MAXW = 0.25, PM_SECW = 0.40, PM_MAXINV = 0.9;
/* Xây dựng danh mục theo NGÂN SÁCH RỦI RO (không dự báo lợi nhuận): mỗi mã nhận trọng số tỷ lệ nghịch với khoảng cách tới cắt lỗ (rủi ro mỗi đồng vốn ngang nhau),
   nghiêng nhẹ theo xác suất học máy đã kiểm định; chặn mỗi mã ≤ 25%, mỗi ngành ≤ 40%; tổng vốn đầu tư sao cho tổng lỗ nếu chạm hết cắt lỗ ≤ ngưỡng. */
function pmBuild(c, cap, totRisk) {
  const n = c.length; if (!n || !(cap > 0)) return {rows: [], f: 0, riskFrac: 0, breach: false};
  let w = c.map(x => (1 / Math.max(x.dn, 1.5)) * (x.tilt || 1)); const W0 = w.reduce((a, b) => a + b, 0); w = w.map(x => x / W0);
  const maxw = Math.max(PM_MAXW, 1 / n), nSec = new Set(c.map(x => x.sector)).size, secw = nSec > 1 ? Math.max(PM_SECW, 1 / nSec) : 1;
  const secSum = () => { const m = {}; c.forEach((x, i) => m[x.sector] = (m[x.sector] || 0) + w[i]); return m; };
  for (let it = 0; it < 40; it++) {
    w = w.map(x => Math.min(x, maxw));
    const sec = secSum(); for (const [k, v] of Object.entries(sec)) if (v > secw + 1e-12) c.forEach((x, i) => { if (x.sector === k) w[i] *= secw / v; });
    const deficit = 1 - w.reduce((a, b) => a + b, 0); if (deficit < 1e-9) break;
    const sec2 = secSum(), ok = w.map((x, i) => x < maxw - 1e-9 && sec2[c[i].sector] < secw - 1e-9), free = w.reduce((a, x, i) => a + (ok[i] ? x : 0), 0);
    if (!(free > 0)) break;
    w = w.map((x, i) => ok[i] ? x + deficit * x / free : x);
  }
  const S0 = w.reduce((a, b) => a + b, 0), breach = S0 < 1 - 1e-6;   // không thể giữ ngưỡng (quá ít mã/ngành): chuẩn hóa lại và báo
  if (breach) w = w.map(x => x / S0);
  const riskFrac = w.reduce((a, x, i) => a + x * c[i].dn / 100, 0), f = riskFrac > 0 ? Math.min(PM_MAXINV, (totRisk / 100) / riskFrac) : PM_MAXINV;
  return {rows: c.map((x, i) => Object.assign({}, x, {w: w[i] * f, wRaw: w[i]})), f, riskFrac, breach};
}
function pmBias(v) {
  const a = v.acc || {}; let k = (v.trend === "tăng" ? 1 : v.trend === "giảm" ? -1 : 0) + (a.cmf > 0.1 ? 1 : a.cmf < -0.1 ? -1 : 0) + (v.rsi >= 70 ? -0.5 : v.rsi <= 30 ? 0.5 : 0);
  return k >= 1.5 ? ["Nghiêng tăng", "up"] : k <= -1.5 ? ["Nghiêng giảm", "down"] : ["Trung lập", "ref"];
}
function pmScen(v) {
  const px = v.px, sup = v.sup, res = v.res, up = res != null ? res : null, mm = res != null && sup != null && res > sup ? res + (res - sup) : (res != null ? res * 1.05 : null);
  return {upTrig: up, upTgt: mm, dnTrig: sup, dnTgt: v.stop, upPct: mm != null ? mm / px - 1 : null, dnPct: v.stop != null ? v.stop / px - 1 : null};
}
function renderPm() {
  const el = $("pmBody"); if (!el || PAGE !== "pm") return;
  const ae = document.activeElement; if (ae && ae.tagName === "INPUT" && ae.closest && ae.closest("#pmBody")) return;
  const c = capLoad(), pm = posLoad(), rows = pfRows(), H = holdCalc(pm, rows, S.scores, 1000, POS_BUY, POS_SELL), m2 = x => x == null ? "–" : x.toFixed(2);
  const K = cashNow(H), cash = K.cash, over = cash < 0, TA = Math.max(K.total, 1);
  const hhi = H.rows.reduce((a, o) => a + o.w * o.w, 0), effN = hhi > 0 ? 1 / hhi : 0, top = H.rows[0];
  const dn = H.rows.filter(o => { const v = S.scores[o.sym] && S.scores[o.sym].vz; return v && v.trend === "giảm"; }), il = H.rows.filter(o => { const l = liqOf(o.sym); return l != null && l < LIQ_MIN; });
  const tile = (k, n, lab) => `<div class="tile ${k}"><b>${n}</b><span>${lab}</span></div>`;
  let h = `<div class="tiles">${tile("", vndFull(K.total), "Tổng tài sản")}${tile("", vndFull(H.tot), "Đang đầu tư (" + (c.cap > 0 ? (H.tot / TA * 100).toFixed(0) : 0) + "%)")}${tile(over ? "sell" : "", (over ? "−" : "") + vndFull(Math.abs(cash)), "Tiền mặt (" + (c.cap > 0 ? (cash / TA * 100).toFixed(0) : 0) + "%)")}${tile(H.riskT / TA * 100 > c.tot ? "sell" : "hold", vndFull(H.riskT), "Lỗ nếu chạm hết cắt lỗ (" + (c.cap > 0 ? (H.riskT / TA * 100).toFixed(1) : 0) + "% tài sản, trần " + c.tot + "%)")}${tile(effN && effN < 3 ? "wait" : "", effN ? effN.toFixed(1) : "–", "Số mã hiệu dụng (càng cao càng phân tán)")}</div>`;
  if (!H.rows.length) h += `<div class="warn">Chưa có mã nào trong danh mục (hoặc chưa có giá). Nhập giá vốn và số cổ ở tab "Giá vốn" của từng mã hoặc ở trang Danh mục của tôi. Phần xây dựng danh mục bên dưới vẫn dùng được.</div>`;
  else {
    const w = [];
    if (over) w.push(`Tiền mặt đang âm vì giá vốn đang giữ lớn hơn vốn đã đặt (${vndFull(c.cap)}): bấm "Sửa vốn" ở trang Danh mục của tôi`);
    if (top && H.rows.length > 1 && top.w > 0.30) w.push(`${top.sym} chiếm ${(top.w * 100).toFixed(0)}% danh mục, vượt ngưỡng 30%`);
    for (const k of H.secs) if (H.secs.length > 1 && k.w > PM_SECW) w.push(`Ngành ${k.sector} chiếm ${(k.w * 100).toFixed(0)}%, vượt ngưỡng 40%`);
    if (H.rows.length === 1) w.push("Chỉ có một mã: toàn bộ rủi ro tập trung vào một doanh nghiệp");
    if (dn.length) w.push(`${dn.map(o => o.sym).join(", ")} đang trong xu hướng giảm`);
    if (il.length) w.push(`${il.map(o => o.sym).join(", ")} có thanh khoản thấp (dưới ${LIQ_MIN} tỷ/phiên): khó thoát nhanh`);
    if (c.cap > 0 && cash / TA < 0.1) w.push("Tiền mặt dưới 10%: ít dư địa mua thêm hoặc chịu biến động");
    if (H.riskT / TA * 100 > c.tot) w.push(`Tổng lỗ nếu chạm cắt lỗ vượt trần ${c.tot}% vốn`);
    h += `<div class="sub">Cơ cấu danh mục</div><div class="tw"><table class="mt dtbl"><thead><tr><th>Mã</th><th>Ngành</th><th>Tỷ trọng</th><th>Giá trị</th><th>Lãi/lỗ</th><th>Điểm</th><th>Xu hướng</th><th>Thanh khoản</th><th>Cắt lỗ</th><th>Lỗ nếu chạm cắt lỗ</th></tr></thead><tbody>`
      + H.rows.map(o => { const v = S.scores[o.sym] && S.scores[o.sym].vz; return `<tr data-go="${esc(o.sym)}" style="cursor:pointer"><td><b>${esc(o.sym)}</b></td><td>${esc(o.sector)}</td><td><div style="height:6px;background:var(--line);border-radius:3px;min-width:70px"><div style="height:6px;border-radius:3px;background:var(--accent);width:${Math.min(100, o.w * 100).toFixed(0)}%"></div></div>${(o.w * 100).toFixed(0)}%</td><td>${vndFull(o.val)}</td><td class="${zc(o.pnlPct)}">${sp(o.pnlPct, 2)}</td><td>${v ? scBar(v) : "–"}</td><td>${v ? esc(v.trend) : "–"}</td><td>${liqCell(o.sym)}</td><td>${m2(o.stop)}<br><span style="font-size:12px;color:var(--mute)">${esc(o.src)}</span></td><td class="down">${vndFull(Math.round(o.risk))}</td></tr>`; }).join("")
      + `</tbody></table></div>`;
    h += `<div class="sub" style="margin-top:10px">Theo ngành</div><div style="display:flex;gap:8px;flex-wrap:wrap">${H.secs.map(k => `<span class="chip2" style="padding:4px 10px">${esc(k.sector)} <b>${(k.w * 100).toFixed(0)}%</b></span>`).join("")}</div>`;
    h += w.length ? `<div class="warn" style="margin-top:8px"><b>Cần chú ý:</b><ul style="margin:4px 0 0 18px;padding:0">${w.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : `<div class="vzNote" style="margin-top:8px">Không có cảnh báo cơ cấu nào theo các ngưỡng đang dùng (một mã ≤ 30%, một ngành ≤ 40%, tiền mặt ≥ 10%, tổng lỗ ≤ ${c.tot}% vốn).</div>`;
  }
  // ---- xây dựng danh mục
  const heldSyms = H.rows.map(o => o.sym), cand = [];
  const mk = (sym, held) => { const v = S.scores[sym] && S.scores[sym].vz; if (!v || !(v.px > 0) || !(v.stop > 0) || v.stop >= v.px) return null; const pr = mlProbOf(sym), o = H.rows.find(x => x.sym === sym);
    let tilt = pr != null ? 1 + (pr - 0.5) * 2 : 1; if (v.trend === "giảm") tilt *= 0.5;
    return {sym, sector: (rows[sym] && rows[sym].sector) || "Khác", px: o ? o.px : v.px, dn: (v.px - v.stop) / v.px * 100, tilt, sc: v.sc, prob: pr, trend: v.trend, held, cur: o ? o.qty : 0, liq: liqOf(sym), v}; };
  for (const sym of heldSyms) { const x = mk(sym, true); if (x) cand.push(x); }
  const pool = S.symbols.filter(sy => !heldSyms.includes(sy)).map(sy => mk(sy, false)).filter(x => x && x.trend !== "giảm" && x.sc >= 50 && (x.liq == null || x.liq >= LIQ_MIN)).sort((a, b) => b.sc - a.sc).slice(0, Math.max(0, 10 - cand.length));
  cand.push(...pool);
  const B = pmBuild(cand, c.cap, c.tot);
  h += `<div class="sub" style="margin-top:16px">Xây dựng danh mục thông minh (cân bằng rủi ro)</div>`;
  if (!B.rows.length) h += `<div class="vzNote">Chưa có mã nào đủ điều kiện: cần mã có điểm ≥ 50, không trong xu hướng giảm, thanh khoản ≥ ${LIQ_MIN} tỷ/phiên, và có mức cắt lỗ. Thêm mã ở Bảng giá theo dõi (nút "Thêm 40 mã").</div>`;
  else {
    const totTgt = B.rows.reduce((a, x) => a + x.w, 0);
    h += `<div class="vzNote" style="margin:2px 0 8px">Mục tiêu: đầu tư <b>${(B.f * 100).toFixed(0)}%</b> vốn (còn lại tiền mặt) sao cho tổng lỗ nếu chạm hết cắt lỗ khoảng <b>${(B.f * B.riskFrac * 100).toFixed(1)}%</b> vốn (trần ${c.tot}%). Mỗi mã nhận tỷ trọng tỷ lệ nghịch với khoảng cách tới cắt lỗ, nên rủi ro mỗi mã gần bằng nhau; tối đa 25% một mã, 40% một ngành.</div>
      <div class="tw"><table class="mt dtbl"><thead><tr><th>Mã</th><th>Ngành</th><th>Điểm</th><th>Hiện tại</th><th>Mục tiêu</th><th>Hành động</th><th>Giá tham khảo</th><th>Số cổ</th><th>Ghi chú</th></tr></thead><tbody>`
      + B.rows.map(x => { BAND_CTX = bandOf(x.sym); const price = roundTick(x.px, "down"), tgtV = x.w * c.cap, curV = x.cur * x.px * 1000, curW = c.cap > 0 ? curV / c.cap : 0;
        let q = Math.round((tgtV - curV) / (x.px * 1000) / 100) * 100, act = "giữ", cls = "hold", note = [];
        if (Math.abs(q * x.px * 1000) < 0.01 * c.cap) q = 0;
        if (q > 0) { act = x.held ? "mua thêm" : "mua mới"; cls = "buy"; const lq = x.liq != null ? Math.floor(x.liq * 1e9 * LIQ_PCT / (x.px * 1000) / 100) * 100 : null; if (lq != null && q > lq) { q = lq; note.push("giảm theo thanh khoản"); } }
        else if (q < 0) { act = "bán bớt"; cls = "take"; if (x.held) { const pos = lotsFix(pm[x.sym]); const t = pos ? t2Info(pos) : null; if (t && -q > t.ok) { q = -Math.floor(t.ok / 100) * 100; note.push("T+2: chỉ bán được phần đã về"); } } }
        if (x.trend === "giảm") note.push("xu hướng giảm: trọng số giảm một nửa");
        if (x.prob != null) note.push("xác suất tăng " + (x.prob * 100).toFixed(0) + "%");
        return `<tr data-go="${esc(x.sym)}" style="cursor:pointer"><td><b>${esc(x.sym)}</b>${x.held ? ' <span class="bdg hold">đang giữ</span>' : ""}</td><td>${esc(x.sector)}</td><td>${scBar(x.v)}</td><td>${(curW * 100).toFixed(1)}%</td><td><b>${(x.w * 100).toFixed(1)}%</b></td><td><span class="bdg ${cls}">${act}</span></td><td>${q ? price.toFixed(2) : "–"}</td><td>${q ? Math.abs(q).toLocaleString("vi-VN") + `<br><span style="font-size:12px;color:var(--mute)">${vndFull(Math.round(Math.abs(q) * price * 1000))}</span>` : "–"}</td><td class="vzW">${esc(note.join("; "))}</td></tr>`; }).join("")
      + `</tbody></table></div>`;
    const held0 = H.rows.filter(o => !B.rows.some(x => x.sym === o.sym));
    if (held0.length) h += `<div class="vzNote" style="margin-top:6px">Mã đang giữ nhưng không đủ dữ liệu để đưa vào mô hình (thiếu điểm hoặc mức cắt lỗ): ${held0.map(o => esc(o.sym)).join(", ")}. Giữ nguyên.</div>`;
    h += `<div class="warn" style="margin-top:8px"><b>Hiểu đúng:</b> đây là cách <b>dàn rủi ro</b> cho đều và tránh dồn vào một mã hay một ngành, không phải dự báo mã nào sẽ tăng. Kiểm tra lịch sử (rulebt, accum_bt) chưa chứng minh được điểm hay dòng tiền có lợi thế; việc chia vốn này không làm tăng xác suất thắng. Giá tham khảo là giá hiện tại làm tròn bước giá, bạn tự đặt lệnh trên DNSE.</div>`;
  }
  // ---- kịch bản giá
  const sc = [...new Set(heldSyms.concat(S.symbols))].map(sy => { const v = S.scores[sy] && S.scores[sy].vz; return v ? {sy, v, held: heldSyms.includes(sy)} : null; }).filter(Boolean).sort((a, b) => (b.held - a.held) || b.v.sc - a.v.sc).slice(0, 25);
  h += `<div class="sub" style="margin-top:16px">Hướng đi của giá: các kịch bản (không phải dự báo)</div>`;
  if (!sc.length) h += `<div class="vzNote">Chưa có dữ liệu giá ngày để lập kịch bản.</div>`;
  else h += `<div class="tw"><table class="mt dtbl"><thead><tr><th>Mã</th><th>Giá</th><th>Nghiêng</th><th>Xu hướng / RSI</th><th>Kịch bản tăng</th><th>Kịch bản giảm</th><th>Lời / lỗ</th></tr></thead><tbody>`
    + sc.map(({sy, v, held}) => { const b = pmBias(v), s2 = pmScen(v), a = v.acc || {}, rr = s2.upPct != null && s2.dnPct != null && s2.dnPct < 0 ? s2.upPct / -s2.dnPct : null;
      return `<tr data-go="${esc(sy)}" style="cursor:pointer"><td><b>${esc(sy)}</b>${held ? ' <span class="bdg hold">đang giữ</span>' : ""}</td><td>${m2(v.px)}</td><td class="${b[1]}"><b>${b[0]}</b></td><td>${esc(v.trend)} · RSI ${v.rsi}${a.cmf != null ? "<br><span style=\"font-size:12px;color:var(--mute)\">dòng tiền " + (a.cmf > 0 ? "+" : "") + a.cmf.toFixed(2) + "</span>" : ""}</td>
        <td>${s2.upTrig != null ? `Vượt kháng cự <b>${m2(s2.upTrig)}</b> kèm khối lượng lớn → mục tiêu <b>${m2(s2.upTgt)}</b> <span class="up">(${sp(s2.upPct, 1)})</span>` : "Chưa có kháng cự rõ"}</td>
        <td>${s2.dnTrig != null ? `Thủng hỗ trợ <b>${m2(s2.dnTrig)}</b> → có thể về <b>${m2(s2.dnTgt)}</b> <span class="down">(${sp(s2.dnPct, 1)})</span>` : "Chưa có hỗ trợ rõ"}</td><td>${rr != null ? "1 : " + rr.toFixed(1) : "–"}</td></tr>`; }).join("")
    + `</tbody></table></div><div class="warn" style="margin-top:8px"><b>Chưa kiểm chứng:</b> "Nghiêng" chỉ tổng hợp xu hướng, dòng tiền CMF20 và RSI hiện tại. Mục tiêu tăng là đo theo biên độ vùng giá hỗ trợ đến kháng cự (cộng thêm một lần biên độ), không phải xác suất. Giá có thể thủng hoặc vượt các mức này bất cứ lúc nào. Muốn xem chi tiết và đường dự báo, bấm vào mã rồi mở trang Phân tích từng mã (nút "Dự báo" trên biểu đồ).</div>`;
  el.innerHTML = h;
}
setInterval(() => { if (!document.hidden && PAGE === "pm") renderPm(); }, 5000);

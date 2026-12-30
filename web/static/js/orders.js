"use strict";
/* Trang Lệnh hôm nay: quy tắc sàn, giá và khối lượng đặt lệnh, bộ lọc. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- "Lệnh hôm nay": nên MUA / BÁN / GIỮ kèm giá đặt lệnh cụ thể ---------------- */
/* ---- Quy tắc sàn: bước giá, biên độ trần/sàn, T+2 ---- */
let BAND_CTX = "HOSE";
function bandOf(sym) {   // sàn của mã: lấy từ dữ liệu server; nếu chỉ có trần/tham chiếu thì suy từ biên độ
  const c = S.scores[sym], r = S.rows[sym];
  if (c && c.lc && c.lc.band) return c.lc.band;
  if (r && r.est && r.est.band) return r.est.band;
  if (r && r.ref > 0 && r.ceil > 0) { const b = r.ceil / r.ref - 1; return b > 0.12 ? "UPCOM" : b > 0.085 ? "HNX" : "HOSE"; }
  return "HOSE";
}
function limOf(sym) {   // [sàn, trần] theo nghìn đồng, hoặc null nếu chưa có tham chiếu
  const d = S.cfg.priceDiv || 1, r = S.rows[sym], c = S.scores[sym], lc = c && c.lc;
  if (r && r.ceil > 0 && r.floor > 0) return [r.floor / d, r.ceil / d];
  if (lc && lc.ceil > 0 && lc.floor > 0) return [lc.floor, lc.ceil];
  return null;
}
function tickOf(px, band) { band = band || BAND_CTX; return band !== "HOSE" ? 0.1 : px < 10 ? 0.01 : px < 50 ? 0.05 : 0.1; }   // HOSE 10/50/100 đ; HNX, UPCoM 100 đ (đơn vị nghìn đồng)
function roundTick(px, mode) { const t = tickOf(px), k = px / t, n = mode === "down" ? Math.floor(k + 1e-9) : mode === "up" ? Math.ceil(k - 1e-9) : Math.round(k); return Math.round(n * t * 100) / 100; }
const FIXED_HOL = ["01-01", "04-30", "05-01", "09-02"];   // ngày nghỉ cố định hằng năm; Tết Âm lịch, Giỗ Tổ và ngày nghỉ bù lấy từ danh sách ngày nghỉ của app (S.cfg.holidays)
function isHol(iso) { return FIXED_HOL.includes(iso.slice(5)) || ((S.cfg && S.cfg.holidays) || []).includes(iso); }
function addBD(d, n) { const x = new Date(d + "T00:00:00"); let k = 0; while (k < n) { x.setDate(x.getDate() + 1); const iso = x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); if (x.getDay() !== 0 && x.getDay() !== 6 && !isHol(iso)) k++; } return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); }
function todayStr() { const x = new Date(); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); }
/* Cổ phiếu mua ngày T chỉ bán được từ chiều T+2 (không tính thứ Bảy, Chủ nhật; chưa trừ ngày lễ). Lần mua không ghi ngày coi là đã bán được. */
function t2Info(pos, today) {
  today = today || todayStr();
  const lots = pos.lots && pos.lots.length ? pos.lots : [{d: pos.d || "", q: pos.qty}];
  let ok = 0, lock = 0, nextD = null;
  for (const l of lots) { const q = +l.q || 0, free = l.d ? addBD(l.d, 2) : ""; if (!l.d || free <= today) ok += q; else { lock += q; if (!nextD || free < nextD) nextD = free; } }
  if (pos.lots && pos.lots.length === 0) ok = pos.qty;
  return {ok: Math.min(ok, pos.qty), lock: Math.min(lock, pos.qty), next: nextD, today: today};
}
function clampLim(sym, price) { const l = limOf(sym); if (!l || price == null) return {price, hit: null}; if (price > l[1]) return {price: l[1], hit: "ceil"}; if (price < l[0]) return {price: l[0], hit: "floor"}; return {price, hit: null}; }
const ACT = {sell: ["BÁN cắt lỗ", "down", 0], reduce: ["XEM XÉT GIẢM", "wait", 0.5], take: ["CHỐT LỜI", "up", 1], buy: ["MUA", "up", 2], wait: ["CHỜ MUA", "", 3], hold: ["GIỮ", "", 4], avoid: ["TRÁNH", "down", 5]};
function orderPlan0(v, pos, livePx, cap, riskPct) {
  const px = livePx > 0 ? livePx : v.px, held = pos && pos.cost > 0 && pos.qty > 0, out = {px, held};
  const stopHeld = held ? (pos.stop > 0 ? pos.stop : v.stop) : null;
  if (held) {
    const pnlPct = px / pos.cost - 1, rsiHot = v.rsi >= 70, nearRes = v.res != null && px >= v.res * 0.98;
    out.pnlPct = pnlPct; out.stop = stopHeld;
    if (px <= stopHeld) { out.act = "sell"; out.why = `Giá ${px.toFixed(2)} đã chạm/thủng mức cắt lỗ ${stopHeld.toFixed(2)}. Xem tab Giá vốn để biết lịch sử hồi phục trước khi bán`; out.price = roundTick(px, "down"); out.qty = pos.qty; }
    else if (v.trend === "giảm" && pnlPct < 0) { out.act = "reduce"; out.why = "Xu hướng giảm (dưới SMA50 và SMA200) và đang lỗ, nhưng chưa chạm cắt lỗ. Bấm vào mã, tab Giá vốn để xem lịch sử hồi phục trước khi quyết định bán"; out.price = roundTick(px, "down"); out.qty = Math.max(100, Math.floor(pos.qty / 2 / 100) * 100); }
    else if (pnlPct > 0 && (nearRes || rsiHot)) { out.act = "take"; out.why = nearRes ? `Giá sát kháng cự ${v.res.toFixed(2)}: chốt một phần, dời cắt lỗ lên giá vốn` : `RSI ${v.rsi} quá mua và đang lãi: chốt một phần`; out.price = roundTick(v.res != null && v.res > px ? v.res : px, "down"); out.qty = Math.max(100, Math.floor(pos.qty / 2 / 100) * 100); out.trail = Math.max(pos.cost, stopHeld); }
    else { out.act = "hold"; out.why = `Chưa có tín hiệu bán. Cắt lỗ ${stopHeld.toFixed(2)}${v.res != null ? ", chốt lời lần 1 quanh " + roundTick(v.res, "down").toFixed(2) : ""}`; out.trail = pnlPct > 0.05 ? Math.max(pos.cost, stopHeld) : null; }
    if (out.qty > pos.qty) out.qty = pos.qty;
    out.take = v.res;
    return out;
  }
  out.stop = v.stop; out.take = v.res;
  if (v.trend === "giảm" || v.tag === "Chưa") { out.act = "avoid"; out.why = v.trend === "giảm" ? "Xu hướng giảm: không bắt đáy" : "Điểm thấp, chưa có lợi thế"; return out; }
  const limit = v.dSup != null && v.dSup <= 3 ? roundTick(Math.min(px, v.sup * 1.01 > px ? px : v.sup * 1.01), "down") : v.sup != null ? roundTick(v.sup * 1.01, "up") : null;
  if (v.entry || (v.tag === "Hấp dẫn" && v.dSup != null && v.dSup <= 3)) { out.act = "buy"; out.price = roundTick(px, "down"); out.why = "Điểm vào hợp lý: sát hỗ trợ, lời/lỗ " + (v.rr != null ? "1:" + v.rr.toFixed(1) : "chưa rõ") + ", RSI " + v.rsi; }
  else { out.act = "wait"; out.price = limit; out.why = limit ? `Chưa tới vùng mua: đặt chờ quanh ${limit.toFixed(2)} (gần hỗ trợ ${v.sup.toFixed(2)})` : "Chưa có hỗ trợ rõ: chờ thêm"; }
  if (out.price && out.price > out.stop) { const bp = buyPlan(Object.assign({}, v, {px: out.price}), cap, riskPct, 1000); if (bp) { out.qty = bp.qty; out.cost = bp.cost; out.maxLoss = bp.maxLoss; out.gain = bp.gain; } }
  return out;
}
function orderPlan(v, pos, livePx, cap, riskPct, sym) {
  BAND_CTX = sym ? bandOf(sym) : "HOSE";
  const o = orderPlan0(v, pos, livePx, cap, riskPct), notes = [];
  o.band = BAND_CTX;
  if (sym && o.price) { const c = clampLim(sym, o.price); if (c.hit) { notes.push(c.hit === "ceil" ? "giá đã đưa về giá trần" : "giá đã đưa về giá sàn"); o.price = c.price; } }
  if (sym && o.held && pos && (o.act === "sell" || o.act === "reduce" || o.act === "take")) {
    const t = t2Info(pos);
    if (t.lock > 0) {
      if (t.ok <= 0) { o.locked = t.next; notes.push(`TOÀN BỘ cổ phiếu chưa về (T+2): bán được từ chiều ${t.next}. Hiện chưa đặt lệnh bán được`); }
      else if (o.qty > t.ok) { notes.push(`chỉ ${t.ok.toLocaleString("vi-VN")} cổ đã về tài khoản, ${t.lock.toLocaleString("vi-VN")} cổ bán được từ chiều ${t.next} (T+2)`); o.qty = Math.floor(t.ok / 100) * 100 || t.ok; }
    }
  }
  if (o.held && pos && pos.qty % 100 !== 0 && (o.act === "sell" || o.act === "reduce" || o.act === "take")) notes.push(`${pos.qty % 100} cổ lẻ (dưới 100) không đặt chung lô chẵn: đặt riêng ở sổ lô lẻ, giá lô lẻ có thể khác giá hiển thị`);
  if (notes.length) o.why += ". Lưu ý: " + notes.join("; ");
  return o;
}
const scBar = v => `<span class="sc ${v.sc >= 65 ? "" : v.sc >= 50 ? "w" : "n"}"><i style="width:${Math.round(v.sc * 0.5)}px"></i><b>${v.sc}</b></span>`;
/* Chia vốn chung cho các lệnh MUA / CHỜ MUA. Trọng số theo xác suất tăng của học máy CHỈ khi mô hình đã vượt kiểm định; mã chưa có xác suất đã kiểm chứng
   chỉ nhận trọng số nền nhỏ. Mỗi mã bị chặn bởi: tối đa 40% vốn mua, mức lỗ tối đa mỗi mã, và tổng lỗ tối đa của cả danh mục. */
/* Thanh khoản = giá trị khớp trung vị 20 phiên gần nhất (tỷ đồng/phiên), do server tính từ nến ngày (valuezone.assess: val20). */
const LIQ_OK = 20, LIQ_MIN = 5, LIQ_PCT = 0.05;   // tốt ≥ 20 tỷ, thấp < 5 tỷ; một lệnh không quá 5% giá trị khớp trung vị 1 phiên
function liqOf(sym) { const v = S.scores[sym] && S.scores[sym].vz; return v && v.val20 != null ? v.val20 : null; }
function liqTag(x) { return x == null ? ["chưa rõ", ""] : x >= LIQ_OK ? ["tốt", "up"] : x >= LIQ_MIN ? ["vừa", "ref"] : ["thấp", "down"]; }
function liqFmt(x) { return x == null ? "–" : (x >= 100 ? x.toFixed(0) : x.toFixed(1)) + " tỷ"; }
function liqCell(sym) { const x = liqOf(sym), t = liqTag(x); return x == null ? '<span style="color:var(--mute)" title="Chưa có dữ liệu thanh khoản: khởi động lại app để server tính">–</span>' : `<b>${liqFmt(x)}</b><br><span class="${t[1]}" style="font-size:12px">${t[0]}</span>`; }
function mlProbOf(sym) { const m = S.scores[sym] && S.scores[sym].ml; return m && m.edge && m.probUp != null ? m.probUp : null; }
/* Quét dòng tiền / gom hàng theo khối lượng. Dữ liệu từ valuezone (acc): CMF20, khối lượng ngày tăng / ngày giảm 10 phiên, khối lượng hôm nay so TB 20 phiên. */
/* ================= Lọc theo điểm và theo dấu hiệu khối lượng (dùng chung cho Lệnh hôm nay, Mã nên mua, Dòng tiền) ================= */
const VS = {gom: ["GOM HÀNG", "take", "Giá giảm nhẹ dưới 3% nhưng khối lượng từ 1,5 lần trung bình: có người đỡ giá"], wash: ["WASH OUT", "sell", "Giá giảm từ 4% kèm khối lượng từ 2 lần trung bình: bán tháo mạnh"], drop: ["BỊ BÁN MẠNH", "wait", "Giá giảm từ 3% với khối lượng lớn nhưng chưa đủ ngưỡng wash out"]};
const fOk = v => v.sc >= (MK.scMin || 0) && v.sc <= (MK.scMax == null ? 100 : MK.scMax) && (!MK.vsig || !!(v.vs && (MK.vsig === "any" ? v.vs.k : v.vs.k === MK.vsig)));
const fOn = () => !!(MK.scMin || (MK.scMax != null && MK.scMax < 100) || MK.vsig);
function fBar(n, tot, note) {
  const o = (L, c) => L.map(([v, t]) => `<option value="${v}" ${String(c) === String(v) ? "selected" : ""}>${t}</option>`).join("");
  return `<div class="vzBar fBar"><b>Lọc điểm:</b><label>từ <select id="scMin">${o([0, 30, 40, 50, 60, 65, 70, 80, 90].map(x => [x, x]), MK.scMin || 0)}</select></label><label>đến <select id="scMax">${o([100, 90, 80, 70, 65, 60, 50, 40, 30].map(x => [x, x]), MK.scMax == null ? 100 : MK.scMax)}</select></label>
    <label>Khối lượng khi giá giảm <select id="vsig">${o([["", "Bất kỳ"], ["gom", "Gom hàng"], ["wash", "Wash out"], ["drop", "Bị bán mạnh"], ["any", "Có một trong ba"]], MK.vsig || "")}</select></label>
    ${fOn() ? '<button type="button" id="fClr" style="font-size:12px">Bỏ lọc</button>' : ""}<span style="color:var(--mute);font-size:12px">Hiện ${n}/${tot} mã${note ? ". " + note : ""}</span></div>`;
}
function vsCell(v) {
  const x = v && v.vs; if (!x || !x.k) return '<span style="color:var(--mute)">–</span>';
  const t = VS[x.k], when = x.ago === 0 ? "phiên gần nhất" : x.ago + " phiên trước";
  return `<span class="bdg ${x.k === "gom" && x.held === false ? "hold" : t[1]}" title="${t[2]}">${t[0]}</span><br><span style="font-size:12px;color:var(--mute)">${when} · giá ${sp(x.r / 100, 1)}, KL ${x.vr.toFixed(1)}x${x.held === false ? ' · <span class="down">đã thủng đáy</span>' : x.held ? ' · <span class="up">giữ được đáy</span>' : ""}</span>`;
}
function vsBt() {
  const b = S.cfg.volsigBt, r = b && b.r, g = r && r.gom_10_all, w = r && r.wash_10_all, a = r && r.any_10_all, p = x => (x * 100).toFixed(0) + "%"; if (!g || !g.n || !w || !w.n) return "";
  return `<div class="warn" style="margin:8px 0"><b>Kiểm tra lịch sử</b> (${b.syms} mã, ${esc(b.from.slice(0, 4))}–${esc(b.to.slice(0, 4))}, mua phiên sau, giữ 10 phiên, chưa trừ phí): <b>gom hàng</b> trung bình ${sp(g.avg, 2)}, thắng ${p(g.win)} (${g.n.toLocaleString("vi-VN")} lần); <b>wash out</b> ${sp(w.avg, 2)}, thắng ${p(w.win)} (${w.n.toLocaleString("vi-VN")} lần); mua bất kỳ ngày nào ${sp(a.avg, 2)}, thắng ${p(a.win)}. So với các mã khác cùng ngày thì gom hàng chỉ hơn ${sp(g.ex, 2)} và wash out ${sp(w.ex, 2)}, nên cả hai <b>chưa có lợi thế chọn mã</b>. Sau wash out, ${p(w.dd5)} số lần giá còn rơi thêm từ 5% trong 10 phiên (bình thường ${p(a.dd5)}): đừng vội bắt đáy.</div>`;
}
function vsBox() {
  const v = S.scores[S.sel] && S.scores[S.sel].vz, x = v && v.vs; if (!x) return '<div class="mlbox"><div class="vzNote">Chưa có dữ liệu. Nếu vừa cập nhật app, hãy tắt và mở lại.</div></div>';
  return `<div class="mlbox">${x.k ? `${vsCell(v)}<div style="font-size:12px;margin-top:6px">${VS[x.k][2]}. Ngày ${dmy(x.d)}, đáy phiên đó ${x.low.toFixed(2)}, từ đó đến nay giá ${sp(x.since / 100, 2)}. ${x.held === false ? "Giá đã thủng đáy phiên này nên dấu hiệu không còn giá trị." : `Nếu giá thủng ${x.low.toFixed(2)} thì dấu hiệu mất giá trị.`}</div>` : '<div style="font-size:12px">10 phiên gần nhất không có phiên giảm giá nào kèm khối lượng lớn.</div>'}<div style="font-size:12px;margin-top:4px">Trong 10 phiên: <b>${x.gom}</b> phiên gom hàng, <b>${x.wash}</b> phiên wash out.</div>${vsBt()}</div>`;
}
document.addEventListener("change", e => { const i = e.target.id; if (!["scMin", "scMax", "vsig"].includes(i)) return; MK[i] = i === "vsig" ? e.target.value : +e.target.value;
  if (i !== "vsig" && (MK.scMin || 0) > (MK.scMax == null ? 100 : MK.scMax)) { if (i === "scMin") MK.scMax = 100; else MK.scMin = 0; } mkSave(); renderMarket(); });
document.addEventListener("click", e => { if (e.target.id === "fClr") { MK.scMin = 0; MK.scMax = 100; MK.vsig = ""; mkSave(); renderMarket(); } });
function flowHtml() {
  const rows = S.symbols.map(sym => { const v = S.scores[sym] && S.scores[sym].vz; return v && v.acc ? {sym, v, a: v.acc} : null; }).filter(Boolean);
  if (!rows.length) return '<div style="color:var(--mute);font-size:12px;padding:10px">Chưa có dữ liệu khối lượng. Nếu vừa cập nhật app, hãy tắt và mở lại để máy chủ tính dòng tiền.</div>';
  const lab = a => a.gom ? ["GOM THEO ĐÀ TĂNG", "buy"] : a.cmf != null && a.cmf > 0.1 ? ["Dòng tiền vào", "take"] : a.cmf != null && a.cmf < -0.1 ? ["Dòng tiền ra", "sell"] : ["Trung tính", "hold"];
  const rk = r => (r.a.gom ? 1000 : 0) + (r.a.cmf || 0) * 100 + (r.v.val20 != null && r.v.val20 < LIQ_MIN ? -500 : 0);
  rows.sort((x, y) => rk(y) - rk(x));
  const n = rows.filter(r => r.a.gom).length, shown = rows.filter(r => fOk(r.v)), nk = k => rows.filter(r => r.v.vs && r.v.vs.k === k).length;
  let h = fBar(shown.length, rows.length) + `<div class="sub">Giá giảm kèm khối lượng lớn (10 phiên gần nhất)</div><div class="vzNote" style="margin:2px 0 6px"><b>${nk("gom")}</b> mã gom hàng, <b>${nk("wash")}</b> mã wash out, <b>${nk("drop")}</b> mã bị bán mạnh. <b>Gom hàng</b>: giá giảm dưới 3%, khối lượng từ 1,5 lần trung bình 20 phiên. <b>Wash out</b>: giá giảm từ 4%, khối lượng từ 2 lần. Mỗi mã lấy dấu hiệu mới nhất. "Đã thủng đáy" nghĩa là giá đã xuống dưới mức thấp nhất của phiên đó. Trong giờ giao dịch khối lượng chưa đủ phiên nên dấu hiệu hôm nay có thể hiện muộn.</div>${vsBt()}`;
  h += `<div class="vzNote" style="margin:4px 0 8px"><b>${n}</b> / ${rows.length} mã có dấu hiệu gom theo đà tăng. <b>Gom theo đà tăng</b> = trong 10 phiên khối lượng các ngày tăng ≥ 1,5 lần các ngày giảm, CMF20 &gt; 0,05 và giá trong 5% của đỉnh 20 phiên. <b>Dòng tiền vào / ra</b> = CMF20 (dòng tiền Chaikin, từ −1 đến +1) trên +0,10 hoặc dưới −0,10.</div>
    <div class="warn" style="margin-bottom:8px"><b>Chưa chứng minh có lợi thế:</b> kiểm tra lịch sử 50 mã cho thấy mua khi "gom theo đà tăng" cho kết quả ngoài mẫu tốt hơn mua ngẫu nhiên (trung bình +0,2% đến +0,9% mỗi lệnh so với −0,4% đến −0,6%), nhưng <b>trong mẫu thì không</b> (xấp xỉ hoặc kém mức nền). Hai giai đoạn không nhất quán nên chưa đủ để tin; lệnh xấu nhất vẫn lỗ khoảng 11%. Dùng để chọn mã cần xem kỹ, không phải tín hiệu mua. Chạy lại bằng <code>python -m tools.accum_bt</code>.</div>
    <div class="tw"><table class="mt dtbl"><thead><tr><th>Mã</th><th>Điểm</th><th>Khi giá giảm</th><th>Trạng thái chung</th><th>CMF20</th><th>KL ngày tăng / giảm (10 phiên)</th><th>KL hôm nay / TB20</th><th>Thanh khoản</th><th>Xu hướng</th></tr></thead><tbody>`
    + shown.map(r => { const l = lab(r.a); return `<tr data-go="${esc(r.sym)}" style="cursor:pointer"><td><b>${esc(r.sym)}</b></td><td>${scBar(r.v)}</td><td>${vsCell(r.v)}</td><td><span class="bdg ${l[1]}">${l[0]}</span></td><td class="${r.a.cmf == null ? "" : zc(r.a.cmf)}">${r.a.cmf == null ? "–" : (r.a.cmf > 0 ? "+" : "") + r.a.cmf.toFixed(2)}</td><td>${r.a.udv == null ? "–" : r.a.udv.toFixed(2) + "x"}</td><td>${r.a.vr == null ? "–" : r.a.vr.toFixed(2) + "x"}</td><td>${liqCell(r.sym)}</td><td>${esc(r.v.trend || "–")}</td></tr>`; }).join("") + "</tbody></table></div>" + (shown.length ? "" : '<div style="color:var(--mute);font-size:12px;padding:10px">Không có mã nào thỏa bộ lọc. Thử nới điểm hoặc bấm "Bỏ lọc".</div>');
  return h;
}

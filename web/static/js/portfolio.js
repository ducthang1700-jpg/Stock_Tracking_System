"use strict";
/* Danh mục, tiền mặt, bán cổ phiếu. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ================= Tiền mặt = vốn đầu tư − giá vốn các mã đang giữ + lãi/lỗ ròng đã chốt + phần chỉnh theo số dư thật ================= */
function cashInit(pm, jr, sf, tax) {   // các lần bán ghi trước khi có mục tiền mặt: lấy lại từ vị thế (rz) và nhật ký
  let rz = 0; const sells = [], avg = {};
  for (const k of Object.keys(pm)) rz += +pm[k].rz || 0;
  for (const x of jr.slice().sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : (a.side === "B" ? 0 : 1) - (b.side === "B" ? 0 : 1))) {
    const a = avg[x.s] || (avg[x.s] = {q: 0, c: 0});
    if (x.side === "B") { a.c = (a.c * a.q + x.p * x.q) / (a.q + x.q); a.q += x.q; continue; }
    if (x.note === "bán từ Danh mục") { const amt = Math.round(x.q * x.p * 1000 * (1 - sf - tax)); const e = {d: x.d, s: x.s, q: x.q, p: x.p, amt}, has = pm[x.s] && pm[x.s].rz != null;
      if (!has) { if (a.q >= x.q) rz += amt - Math.round(x.q * a.c * 1000); else e.nc = true; }   // sổ không có lần mua: chưa biết giá vốn, không được coi cả tiền bán là lãi
      sells.push(e); }
    a.q = Math.max(0, a.q - x.q);
  }
  return {rz, sells};
}
function cashOf(cap, adj, rz, sells, held, mkt, today) {
  const cash = Math.round(cap - held + rz + adj), total = cash + mkt;
  const wait = sells.filter(x => x.d && addBD(x.d, 2) > today), pend = wait.reduce((a, x) => a + (+x.amt || 0), 0);
  return {cash, total, mkt, held, rz, pend: Math.max(0, Math.min(pend, cash)), next: wait.map(x => addBD(x.d, 2)).sort()[0] || null, pct: total > 0 ? cash / total * 100 : null, inv: total > 0 ? mkt / total * 100 : null};
}
function cashNow(H) {
  const c = capLoad(), pm = posLoad(), pr = prefLoad();
  H = H || holdCalc(pm, pfRows(), S.scores, 1000, POS_BUY, POS_SELL);
  const ini = c.rz == null || !c.sells ? cashInit(pm, jrLoad("real"), pr.sellFee / 100, pr.tax / 100) : null, rz = c.rz == null ? ini.rz : c.rz, sells = c.sells || ini.sells;
  const got = new Set(H.rows.map(o => o.sym)); let held = 0, mkt = H.tot, paid = H.costT;
  for (const k of Object.keys(pm)) { const q = lotsFix(pm[k]); if (!q || !(q.cost > 0) || !(q.qty > 0)) continue; const v = q.cost * q.qty * 1000; held += v; if (!got.has(k)) { mkt += v; paid += v; } }   // mã chưa có giá: tạm tính theo giá vốn
  return Object.assign(cashOf(c.cap, c.adj, rz, sells, held, mkt, vnToday()), {cap: c.cap, set: c.set, adj: c.adj, sells, paid});   // paid: vốn bỏ ra, làm tròn giống bảng
}
const pc1 = x => x == null ? "–" : x.toFixed(1) + "%";
function assetNow(k) {   // tổng tài sản: ban đầu = tiền mặt + vốn bỏ ra; bây giờ = tiền mặt + giá trị cổ phiếu
  const t0 = Math.round(k.cash + k.paid); return {t0, t1: k.total, d: k.total - t0, pct: t0 > 0 ? k.total / t0 - 1 : null};
}
function cashHtml(H) {
  const k = cashNow(H), w = Math.max(0, Math.min(100, k.pct || 0)), last = k.sells[k.sells.length - 1], A = assetNow(k), has = H.rows.length > 0, sg = x => (x >= 0 ? "+" : "−") + vndFull(Math.abs(x)), neg = x => (x < 0 ? "−" : "") + vndFull(Math.abs(x));
  const col = (lab, v, sub, cl) => `<div class="pfT"><span>${lab}</span><b class="${cl || ""}">${v}</b><small>${sub || ""}</small></div>`;
  let h = `<div id="cashBox" style="margin-bottom:6px"><div class="pfTop">
    ${col("Tổng tài sản: ban đầu / bây giờ", `${neg(A.t0)} / <span class="${zc(A.d)}">${neg(A.t1)}</span>`, `<span class="${zc(A.d)}">${sg(A.d)}${A.pct == null ? "" : " (" + sp(A.pct, 2) + ")"}</span><br>tiền mặt + vốn bỏ ra / tiền mặt + cổ phiếu`)}
    ${col("Giá trị cổ phiếu", vndFull(k.mkt), "vốn bỏ ra " + vndFull(Math.round(k.paid)))}
    ${col("Hôm nay", has ? sg(H.dayT) : "–", has ? sp(H.dayPct, 2) : "", has ? zc(H.dayT) : "")}
    ${col("Lãi/lỗ đang giữ", has ? sg(H.pnlT) : "–", has ? sp(H.pnlPct, 2) + ", như app DNSE" : "", has ? zc(H.pnlT) : "")}
    ${col("Lãi/lỗ đã chốt", sg(k.rz), k.sells.some(x => x.nc) ? "chưa gồm mã thiếu giá vốn" : "sau phí và thuế", zc(k.rz))}
    ${col("Tiền mặt", neg(k.cash), `${pc1(k.pct)} tài sản${k.pend > 0 ? `<br>gồm ${vndFull(k.pend)} chờ về ${dmy(k.next)}` : ""}<br><button type="button" id="cashEdit2">Sửa tiền mặt</button>`)}
    ${col("Vốn đầu tư (đã nạp)", k.set ? vndFull(k.cap) : "chưa nhập", `<button type="button" id="cashEdit">Sửa vốn</button>`)}</div>
    <div title="Tiền mặt ${pc1(k.pct)}, cổ phiếu ${pc1(k.inv)}" style="height:8px;border-radius:4px;background:var(--accent);margin-top:8px;overflow:hidden"><div style="height:8px;width:${w.toFixed(1)}%;background:var(--ref-fill)"></div></div>
    <div style="color:var(--mute);font-size:12px;margin-top:3px">Vàng: tiền mặt. Xanh: cổ phiếu.${last ? ` Lần bán gần nhất: ${(+last.q).toLocaleString("vi-VN")} ${esc(last.s)} ngày ${esc(String(last.d).split("-").reverse().join("/"))}, thu ròng ${vndFull(last.amt)}.` : ""}</div>`;
  const nc = k.sells.filter(x => x.nc);
  if (nc.length) h += `<div class="warn" style="margin-top:6px">Chưa biết giá vốn của ${nc.map(x => `${(+x.q).toLocaleString("vi-VN")} ${esc(x.s)}`).join(", ")} đã bán, nên lãi/lỗ đã chốt chưa gồm phần này và tiền mặt có thể lệch. Bấm "Sửa vốn" để nhập.</div>`;
  if (k.cash < 0) h += `<div class="warn" style="margin-top:6px">Tiền mặt đang âm: giá vốn các mã đang giữ (${vndFull(Math.round(k.held))}) lớn hơn vốn đã khai báo (${vndFull(k.cap)}). Bấm "Sửa vốn" để nhập đúng, hoặc bạn đang dùng vay ký quỹ.</div>`;
  else if (!k.set) h += `<div class="warn" style="margin-top:6px">Bạn chưa nhập vốn, app đang tạm dùng ${vndFull(k.cap)} nên tiền mặt và tỉ lệ chưa đúng. Bấm "Sửa vốn" để nhập.</div>`;
  return h + "</div>";
}
function cashOpen(foc) {
  const k = cashNow(), c = capLoad();
  $("csCap").value = c.set ? c.cap.toLocaleString("vi-VN") : ""; $("csCash").value = $("csMove").value = ""; $("csCash").placeholder = "đang tính: " + Math.round(k.cash).toLocaleString("vi-VN"); $("csMsg").textContent = ""; $("csNc").innerHTML = k.sells.map((x, i) => x.nc ? `<label style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--mute);margin-bottom:8px">Giá vốn của ${(+x.q).toLocaleString("vi-VN")} ${esc(x.s)} đã bán ngày ${esc(String(x.d).split("-").reverse().join("/"))} (nghìn đồng, vd 19.69)<input class="csNcI" data-i="${i}" type="text" inputmode="decimal"></label>` : "").join("");
  $("cashDlg").showModal(); $(foc || "csCap").focus();
}
/* lưu giá vốn còn thiếu của các lần đã bán; trả về null nếu ô nhập sai */
function cashNc(k, vals) {
  let rz = k.rz; const sells = k.sells.map(x => Object.assign({}, x));
  for (const [i, v] of vals) { const x = sells[i]; if (!x || !x.nc) continue; if (!(v > 0)) return null; rz += x.amt - Math.round(x.q * v * 1000); delete x.nc; }
  return {rz, sells, adj: k.adj ? k.adj - (rz - k.rz) : 0};   // đã khớp số dư thật thì giữ nguyên tiền mặt
}
const cashNum = id => { const v = String($(id).value || "").replace(/[.\s,đ]/g, ""); return v === "" ? null : /^\d+$/.test(v) ? +v : NaN; };
function cashMove(sign) {   // nạp (+1) / rút (−1): vốn đổi thì tiền mặt đổi theo cùng số tiền
  const x = cashNum("csMove"), msg = $("csMsg"), k = cashNow();
  if (!(x > 0)) { msg.textContent = "Nhập số tiền nạp hoặc rút."; return; }
  if (!k.set) { msg.textContent = "Hãy nhập vốn đầu tư và bấm Lưu trước."; return; }
  if (sign < 0 && x > k.cash - k.pend) { msg.textContent = `Chỉ rút được tối đa ${vndFull(Math.max(0, k.cash - k.pend))} (không gồm tiền bán chờ về).`; return; }
  if (!(k.cap + sign * x > 0)) { msg.textContent = "Số rút lớn hơn vốn đã khai báo. Hãy sửa vốn và tiền mặt trực tiếp."; return; }
  capSave({cap: k.cap + sign * x}); cashDone(`Đã ghi ${sign > 0 ? "nạp" : "rút"} ${vndFull(x)}. Vốn hiện là ${vndFull(k.cap + sign * x)}.`);
}
function cashDone(t) { $("cashDlg").close(); renderPf(); if (PAGE === "pm") renderPm(); toast(t); }
function cashSave() {
  const n = cashNum, cap = n("csCap"), cash = n("csCash"), msg = $("csMsg");
  if (cap !== null && !(cap > 0) || cash !== null && !(cash >= 0)) { msg.textContent = "Nhập số tiền bằng đồng, chỉ gồm chữ số."; return; }
  const vals = [...document.querySelectorAll(".csNcI")].filter(x => x.value.trim() !== "").map(x => [+x.dataset.i, parseNum(x.value)]), N = cashNc(cashNow(), vals);
  if (!N) { msg.textContent = "Giá vốn không hợp lệ (tính theo nghìn đồng, vd 19.69)."; return; }
  if (cap === null && cash === null && !vals.length) { msg.textContent = "Nhập ít nhất một ô."; return; }
  capSave(N);
  if (cap !== null) capSave({cap});
  if (cash !== null) { const k = cashNow(); capSave({cap: k.cap, adj: k.adj + cash - k.cash}); }
  cashDone("Đã cập nhật vốn và tiền mặt.");
}
document.addEventListener("input", e => { if (["csCap", "csCash", "csMove"].includes(e.target.id)) { const v = e.target.value.replace(/\D/g, "").slice(0, 15); e.target.value = v ? (+v).toLocaleString("vi-VN") : ""; } });
document.addEventListener("click", e => { const id = e.target && e.target.id; if (id === "cashEdit") cashOpen("csCap"); else if (id === "cashEdit2") cashOpen("csCash"); else if (id === "csX") $("cashDlg").close(); else if (id === "csOk") cashSave(); else if (id === "csIn") cashMove(1); else if (id === "csOut") cashMove(-1); });
/* ================= Bán một phần / toàn bộ từ Danh mục: trừ số cổ, giữ giá vốn bình quân, ghi lãi/lỗ đã chốt và nhật ký ================= */
function pfRz(o) {
  const p = posLoad()[o.sym]; if (!p || !p.rz) return "";
  const adj = o.cost - p.rz / (o.qty * 1000);
  return `<br><span style="font-size:12px;color:var(--mute)" title="Giá vốn sau khi trừ lãi/lỗ ròng đã chốt trước đó (${(p.rz >= 0 ? "+" : "−") + vndFull(Math.abs(p.rz))}) chia cho số cổ còn lại. Chỉ để tham khảo, lãi/lỗ trong bảng vẫn tính theo giá vốn bình quân.">giá vốn sau chốt ${adj.toFixed(2)}</span>`;
}
/* Tính kết quả một lệnh bán từ vị thế: giá vốn bình quân giữ nguyên cho phần còn lại; lô bán theo thứ tự mua cũ trước. */
function sellCalc(p, qty, price, sf, tax) {
  const L = lotsFix(p), avg = r2(L.cost), have = L.qty;
  if (!(qty > 0) || qty > have || !(price > 0)) return null;
  const gross = Math.round(qty * (price - avg) * 1000), fee = Math.round(qty * price * 1000 * (sf + tax)), net = gross - fee;
  let lots = (p.lots && p.lots.length ? p.lots : [{d: p.d || "", q: p.qty, p: p.cost}]).map(l => ({d: l.d || "", q: +l.q, p: +l.p}));
  lots.sort((a, b) => (a.d || "").localeCompare(b.d || ""));
  let left = qty; const rest = [];
  for (const l of lots) { if (left <= 0) { rest.push({d: l.d, q: l.q, p: avg}); continue; } const t = Math.min(l.q, left); left -= t; if (l.q - t > 0) rest.push({d: l.d, q: l.q - t, p: avg}); }   // phần còn lại ghi theo giá vốn bình quân để giá vốn không đổi
  const remain = have - qty, rz = (p.rz || 0) + net;
  return {avg, have, remain, gross, fee, net, rest, rz, adjCost: remain > 0 ? avg - rz / (remain * 1000) : null};
}
function sellOpen(sym) {
  const p = posLoad()[sym]; if (!p) return;
  const L = lotsFix(p), live = pfRows()[sym], px = live && live.price != null ? live.price : null, t = t2Info(L);
  const pr = prefLoad();
  $("sellTitle").textContent = "Bán " + sym;
  $("sellBody").innerHTML = `<div class="g" style="grid-template-columns:1fr 1fr;gap:8px"><label style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--mute)">Số cổ bán (đang có ${L.qty.toLocaleString("vi-VN")}, bán được ${t.ok.toLocaleString("vi-VN")})<input id="sellQ" type="text" inputmode="numeric" value="${t.ok}"></label>
    <label style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--mute)">Giá bán (nghìn đồng)<input id="sellP" type="text" inputmode="decimal" value="${px != null ? px.toFixed(2) : ""}"></label>
    <label style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--mute)">Ngày bán<input id="sellD" type="date" value="${vnToday()}"></label>
    <label style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--mute)">Ghi vào nhật ký giao dịch thật<select id="sellJ"><option value="1">Có</option><option value="0">Không</option></select></label></div>
    <div style="margin:6px 0"><button type="button" class="sellAll" style="font-size:12px">Bán hết (${t.ok.toLocaleString("vi-VN")})</button> <button type="button" class="sellHalf" style="font-size:12px">Bán một nửa</button></div>
    <div id="sellPrev" style="font-size:12px;line-height:1.7"></div>
    <div class="vzNote" style="margin:6px 0">App không đặt lệnh: hãy đặt lệnh bán trên công ty chứng khoán trước, rồi ghi lại ở đây khi lệnh đã khớp. Cổ mua chưa đủ T+2 không bán được. Giá vốn bình quân của phần còn lại giữ nguyên; lãi/lỗ ròng đã chốt (sau phí bán ${pr.sellFee}% và thuế ${pr.tax}%) được cộng dồn để hiện "giá vốn sau chốt".</div>
    <div style="display:flex;gap:8px"><button type="button" id="sellOk" style="font-weight:600" data-s="${esc(sym)}">Xác nhận đã bán</button><span id="sellMsg" style="font-size:12px;color:var(--mute)"></span></div>`;
  sellPrev(sym); $("sellDlg").showModal();
}
function sellInputs(sym) { const p = posLoad()[sym]; return {p, q: Math.round(parseNum(String($("sellQ").value).replace(/\./g, ""))), px: parseNum($("sellP").value), d: $("sellD").value}; }
function sellPrev(sym) {
  const {p, q, px, d} = sellInputs(sym), pr = prefLoad(), el = $("sellPrev"); if (!p || !el) return;
  const t = t2Info(lotsFix(p), d || undefined), c = sellCalc(p, q, px, pr.sellFee / 100, pr.tax / 100);
  if (!c) { el.innerHTML = '<span style="color:var(--mute)">Nhập số cổ (không quá số đang có) và giá bán.</span>'; return; }
  const m = x => (x >= 0 ? "+" : "−") + vndFull(Math.abs(x));
  el.innerHTML = `Tiền thu về (trước phí): <b>${vndFull(Math.round(q * px * 1000))}</b><br>Lãi/lỗ gộp so với giá vốn ${c.avg.toFixed(2)}: <b class="${zc(c.gross)}">${m(c.gross)}</b><br>Phí bán và thuế: <b>${vndFull(c.fee)}</b><br>Lãi/lỗ ròng đã chốt: <b class="${zc(c.net)}">${m(c.net)}</b><br>Còn lại: <b>${c.remain.toLocaleString("vi-VN")}</b> cổ${c.remain > 0 ? `, giá vốn bình quân giữ <b>${c.avg.toFixed(2)}</b>, giá vốn sau chốt <b>${c.adjCost.toFixed(2)}</b>` : " (bán hết, vị thế sẽ được xóa khỏi danh mục)"}${q > t.ok ? `<br><b class="down">Chỉ ${t.ok.toLocaleString("vi-VN")} cổ đã bán được (T+2)${t.next ? ", phần còn lại từ chiều " + t.next : ""}.</b>` : ""}${sellAfter(sym, q, px, c)}`;
}
function sellAfter(sym, q, px, c) {   // tiền mặt và tỉ lệ trước → sau lệnh bán
  const k = cashNow(), r = pfRows()[sym], live = r && r.price != null ? r.price : px, amt = Math.round(q * px * 1000) - c.fee, cash = k.cash + amt, tot = cash + Math.max(0, k.mkt - q * live * 1000), f = x => (x < 0 ? "−" : "") + vndFull(Math.abs(Math.round(x)));
  return `<div style="border-top:1px solid var(--line);margin-top:6px;padding-top:6px"><b>Sau khi bán</b><br>Tiền thu ròng: <b>${f(amt)}</b><br>Tiền mặt: ${f(k.cash)} → <b>${f(cash)}</b><br>Tỉ lệ tiền mặt: ${pc1(k.pct)} → <b>${pc1(tot > 0 ? cash / tot * 100 : null)}</b><br>Tổng tài sản: <b>${f(tot)}</b>${k.set ? "" : '<br><span class="ref">Bạn chưa nhập vốn nên số tiền mặt chưa đúng.</span>'}</div>`;
}
function sellDo(sym) {
  const {p, q, px, d} = sellInputs(sym), pr = prefLoad(), msg = $("sellMsg");
  if (!p) return;
  const t = t2Info(lotsFix(p), d || undefined), c = sellCalc(p, q, px, pr.sellFee / 100, pr.tax / 100);
  if (!c) { msg.textContent = "Kiểm tra số cổ và giá bán."; return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > vnToday()) { msg.textContent = "Ngày bán không hợp lệ."; return; }
  if (q > t.ok) { msg.textContent = `Chỉ ${t.ok.toLocaleString("vi-VN")} cổ đã bán được (T+2).`; return; }
  const k0 = cashNow(), amt = Math.round(q * px * 1000) - c.fee;   // chụp trước khi ghi nhật ký và trừ vị thế
  if ($("sellJ").value === "1") {   // ghi nhật ký; nếu sổ chưa có đủ lần mua của mã này thì bổ sung từ giá vốn để số liệu hiệu suất khớp
    const jr = jrLoad("real"), have = jr.reduce((a, x) => a + (x.s === sym && x.d <= d ? (x.side === "B" ? x.q : -x.q) : 0), 0);
    if (have < q) { const first = (lotsFix(p).lots || []).map(l => l.d).filter(Boolean).sort()[0] || p.d || d; jr.push({id: Date.now() + "b", d: first <= d ? first : d, s: sym, side: "B", q: q - Math.max(have, 0), p: c.avg, note: "bổ sung từ giá vốn"}); }
    jr.push({id: Date.now() + "s", d, s: sym, side: "S", q, p: px, note: "bán từ Danh mục"}); jrSave("real", jr);
  }
  const m = posLoad();
  if (c.remain > 0) m[sym] = Object.assign({}, p, {lots: c.rest, rz: c.rz, cost: c.avg, qty: c.remain}); else delete m[sym];
  capSave({rz: k0.rz + c.net, sells: k0.sells.concat({d, s: sym, q, p: px, amt}).slice(-50)});
  posSave(m); $("sellDlg").close(); renderPf(); if (S.sel === sym) { renderAna(true); applyOverlay(); } if (PAGE === "pm") renderPm(); if (PAGE === "perf") { renderPerf(); perfAsk(); }
  toast(`Đã ghi bán ${q.toLocaleString("vi-VN")} ${sym}: ${c.net >= 0 ? "lãi" : "lỗ"} ròng ${vndFull(Math.abs(c.net))}. Tiền mặt còn ${vndFull(cashNow().cash)} (${pc1(cashNow().pct)}).`);
}
document.addEventListener("click", e => {
  const t = e.target; if (!t || !t.classList) return;
  if (t.classList.contains("pfSell")) { e.stopPropagation(); sellOpen(t.dataset.s); return; }
  if (t.id === "sellX") { $("sellDlg").close(); return; }
  if (t.id === "sellOk") { sellDo(t.dataset.s); return; }
  if (t.classList.contains("sellAll") || t.classList.contains("sellHalf")) { const sym = $("sellOk").dataset.s, L = lotsFix(posLoad()[sym]), ok = t2Info(L).ok; $("sellQ").value = t.classList.contains("sellAll") ? ok : Math.max(100, Math.floor(ok / 2 / 100) * 100); sellPrev(sym); }
}, true);
document.addEventListener("input", e => { if (["sellQ", "sellP", "sellD"].includes(e.target.id)) sellPrev($("sellOk").dataset.s); });
function allocPlan(cands, cap, tot, held, unit, probOf, cashIn) {
  unit = unit || 1000;
  const cash = Math.max(0, cashIn != null ? cashIn : cap - held), res = {cash, held, rows: [], spend: 0, loss: 0, lossCap: Math.round(cap * tot / 100), anyProb: false};
  const list = cands.filter(c => c.price > 0 && c.stop > 0 && c.price > c.stop && c.maxQty > 0);
  if (!list.length || cash <= 0) return res;
  for (const c of list) { c.p = probOf(c.sym); c.w = (c.p != null ? Math.max(c.p - 0.5, 0) : 0) + 0.05; if (c.p != null) res.anyProb = true; }
  const W = list.reduce((a, c) => a + c.w, 0); let wts = list.map(c => c.w / W);
  const MAXW = Math.max(0.4, 1 / list.length);   // một mã không quá 40% vốn mua (nếu chỉ có 1-2 mã thì chia đều)
  for (let k = 0; k < 6; k++) { let ex = 0, free = 0; wts = wts.map(w => { if (w > MAXW) { ex += w - MAXW; return MAXW; } if (w < MAXW) free += w; return w; }); if (ex < 1e-9 || free <= 0) break; wts = wts.map(w => w < MAXW ? w + ex * w / free : w); }
  const unitCost = c => c.price * unit * (1 + BUY_FEE), loss1 = c => (c.price - c.stop) * unit + c.price * unit * BUY_FEE + c.stop * unit * (SELL_FEE + SELL_TAX);
  list.forEach((c, i) => { c.wt = wts[i]; c.qty = Math.min(c.maxQty, Math.floor(cash * c.wt / unitCost(c) / 100) * 100); });
  const tl = () => list.reduce((a, c) => a + c.qty * loss1(c), 0);
  let guard = 0; while (tl() > res.lossCap && guard++ < 5000) { const big = list.filter(c => c.qty >= 100).sort((a, b) => b.qty * loss1(b) - a.qty * loss1(a))[0]; if (!big) break; big.qty -= 100; }
  for (const c of list) { c.cost = Math.round(c.qty * unitCost(c)); c.maxLoss = Math.round(c.qty * loss1(c)); res.spend += c.cost; res.loss += c.maxLoss; }
  res.rows = list; return res;
}
function allocBox(AL, n, c) {
  if (!n) return `<div class="vzNote" style="margin:6px 0">Chưa có lệnh MUA hoặc CHỜ MUA nào để chia vốn. Đang giữ ${vndFull(AL.held)} trên tổng vốn ${vndFull(c.cap)}.</div>`;
  const pctOf = x => c.cap > 0 ? (x / c.cap * 100).toFixed(1) + "%" : "–";
  return `<div class="tw"><table class="mt dtbl"><tbody><tr><td>Vốn</td><td><b>${vndFull(c.cap)}</b></td><td>Đang giữ (theo giá vốn)</td><td><b>${vndFull(AL.held)}</b></td><td>Tiền mặt khả dụng</td><td><b>${vndFull(AL.cash)}</b></td></tr>
    <tr><td>Dự kiến mua tổng</td><td><b>${vndFull(AL.spend)}</b> (${pctOf(AL.spend)} vốn)</td><td>Tổng lỗ nếu chạm hết cắt lỗ</td><td class="down"><b>${vndFull(AL.loss)}</b> (${pctOf(AL.loss)} vốn)</td><td>Trần tổng lỗ</td><td>${vndFull(AL.lossCap)} (${c.tot}%)</td></tr></tbody></table></div>
    <details class="more"><summary>Cách chia vốn cho các lệnh</summary><div class="vzNote">Cách chia: vốn khả dụng chia chung cho mọi lệnh MUA và CHỜ MUA, không để mỗi mã tự dùng hết vốn. Mã có xác suất tăng của học máy <b>đã vượt kiểm định</b> nhận trọng số theo mức xác suất vượt 50%; mã chưa có xác suất đã kiểm chứng chỉ nhận trọng số nền nhỏ. ${AL.anyProb ? "" : "<b>Hiện chưa mã nào có xác suất đã kiểm chứng, nên vốn chia gần như đều.</b> "}Mỗi mã tối đa 40% vốn mua, mỗi lệnh không quá 5% giá trị khớp trung vị một phiên của mã đó (thanh khoản), không vượt mức lỗ tối đa mỗi mã, và cả danh mục không vượt trần tổng lỗ. Kiểm tra lịch sử (rulebt) cho thấy điểm quy tắc không dự báo được lợi nhuận, và xác suất của học máy cũng không đảm bảo đúng ở tương lai; hãy coi trọng số như cách dàn mỏng rủi ro, không phải lời hứa lãi.</div></details>`;
}
function ordCell(o, side, sym) {   // giá đặt lệnh MUA hoặc BÁN, kèm % chênh so với giá hiện tại
  const isSell = o.act === "sell" || o.act === "take" || o.act === "reduce";
  if (!o.price || (side === "sell") !== isSell) return '<span style="color:var(--mute)">–</span>';
  const d = o.px > 0 ? o.price / o.px - 1 : null, same = d != null && Math.abs(d) < 5e-5;
  const btn = sym && o.qty > 0 ? `<br><button type="button" class="jrPaper" data-s="${esc(sym)}" data-side="${isSell ? "S" : "B"}" data-q="${o.qty}" data-p="${o.price}" style="font-size:11px;padding:1px 6px;margin-top:3px" title="Ghi lệnh này vào sổ giao dịch GIẢ LẬP (không đặt lệnh thật)">Ghi giả lập</button>` : "";
  return `<b>${o.price.toFixed(2)}</b><br><span style="font-size:12px;color:var(--mute)">${d == null ? "" : same ? "bằng giá hiện tại" : (d > 0 ? "+" : "−") + (Math.abs(d) * 100).toFixed(2) + "% so với hiện tại"}</span>${btn}`;
}
function actHtml() {
  const pm = posLoad(), rows = pfRows(), c = capLoad(), items = [];
  for (const sym of S.symbols.concat(Object.keys(pm).filter(k => !S.symbols.includes(k)))) {
    const v = S.scores[sym] && S.scores[sym].vz; if (!v) continue;
    const p = lotsFix(pm[sym]), pos = p && p.cost > 0 ? p : null, live = rows[sym] && rows[sym].price != null ? rows[sym].price : null;
    items.push([sym, orderPlan(v, pos, live, c.cap, c.risk, sym), v]);
  }
  const heldVal = Object.keys(pm).reduce((a, k) => { const q = lotsFix(pm[k]); return a + (q && q.cost > 0 && q.qty > 0 ? q.cost * q.qty * 1000 : 0); }, 0);
  const cands = items.filter(([, o]) => (o.act === "buy" || o.act === "wait") && o.qty > 0 && o.price && o.stop).map(([sym, o]) => { const lq = liqOf(sym), capQ = lq != null ? Math.floor(lq * 1e9 * LIQ_PCT / (o.price * 1000) / 100) * 100 : null; return {sym, o, price: o.price, stop: o.stop, maxQty: capQ != null ? Math.min(o.qty, capQ) : o.qty, liqCapped: capQ != null && capQ < o.qty}; });
  const AL = allocPlan(cands, c.cap, c.tot, heldVal, 1000, mlProbOf, cashNow().cash), alBy = Object.fromEntries(AL.rows.map(x => [x.sym, x]));
  for (const [sym, o] of items) { const a = alBy[sym]; if (a) { o.fullQty = o.qty; o.qty = a.qty; o.cost = a.cost; o.maxLoss = a.maxLoss; o.wt = a.wt; o.prob = a.p; o.liqCapped = a.liqCapped; } else if (cands.some(x => x.sym === sym)) { o.fullQty = o.qty; o.qty = 0; o.cost = 0; } }
  const showAll = !!MK.actAll;
  const vis = items.filter(([, o, v]) => o.held || ((showAll || o.act === "buy" || o.act === "wait") && fOk(v))).sort((a, b) => ACT[a[1].act][2] - ACT[b[1].act][2] || b[2].sc - a[2].sc);
  const cnt = k => items.filter(([, o]) => o.act === k).length, m = x => x == null ? "–" : x.toFixed(2);
  const tile = (k, n, lab) => `<div class="tile ${k}"><b>${n}</b><span>${lab}</span></div>`;
  let h = `<div class="tiles">${tile("sell", cnt("sell"), "BÁN cắt lỗ")}${tile("wait", cnt("reduce"), "XEM XÉT GIẢM")}${tile("take", cnt("take"), "CHỐT LỜI")}${tile("buy", cnt("buy"), "MUA")}${tile("wait", cnt("wait"), "CHỜ MUA")}${tile("hold", items.filter(([, o]) => o.act === "hold").length, "GIỮ")}</div>
    ${fBar(vis.length, items.length, fOn() ? "Mã đang giữ luôn hiện dù không khớp bộ lọc" : "")}
    <div class="vzBar"><label class="vzChk"><input type="checkbox" id="actAll" ${showAll ? "checked" : ""}> Hiện cả mã TRÁNH</label>
    <span class="vzSet">Vốn <b>${vndFull(c.cap)}</b> · lỗ tối đa mỗi mã <b>${c.risk}%</b> · tổng lỗ tối đa <b>${c.tot}%</b> · phí mua ${(BUY_FEE * 100).toFixed(2)}%, bán ${(SELL_FEE * 100).toFixed(2)}%, thuế ${(SELL_TAX * 100).toFixed(2)}%</span><button type="button" id="prefBtn2" style="font-size:12px">Đổi ở Cá nhân hóa</button></div>
    ${allocBox(AL, cands.length, c)}`;
  if (!items.length) return h + '<div style="color:var(--mute);font-size:12px;padding:10px">Chưa có mã nào đủ nến ngày để chấm điểm.</div>';
  h += vis.length ? `<div class="tw"><table class="mt dtbl"><thead><tr><th>Mã</th><th>Việc cần làm và lý do</th><th>Giá hiện tại</th><th>Giá đặt MUA</th><th>Giá đặt BÁN</th><th>Số cổ</th><th>Cắt lỗ</th><th>Chốt lời / kháng cự</th><th>Lãi/lỗ đang giữ</th></tr></thead><tbody>`
    + vis.map(([s, o, v]) => { const a = ACT[o.act]; return `<tr data-go="${s}" style="cursor:pointer"><td><span class="sym">${s}</span><span class="sub2">điểm ${scBar(v)}</span><span class="sub2">thanh khoản ${liqFmt(v.val20)}${v.val20 != null && v.val20 < LIQ_MIN ? ' <b class="down">thấp</b>' : ""}</span></td>
      <td class="why"><span class="bdg ${o.act}">${a[0]}</span><span class="sub2">${esc(o.why)}</span></td>
      <td><b>${m(o.px)}</b></td>
      <td>${ordCell(o, "buy", s)}</td><td>${ordCell(o, "sell", s)}</td>
      <td>${o.qty != null ? `<b>${o.qty.toLocaleString("vi-VN")}</b>` + (o.cost ? `<br><span style="font-size:12px;color:var(--mute)">${vndFull(o.cost)}</span>` : "") + (o.liqCapped ? '<br><span class="down" style="font-size:12px">giảm vì thanh khoản thấp</span>' : "") + (o.wt != null ? `<br><span style="font-size:12px;color:var(--mute)">tỷ trọng ${(o.wt * 100).toFixed(0)}%${o.prob != null ? " · xác suất tăng " + (o.prob * 100).toFixed(0) + "%" : " "}</span>` : o.fullQty != null ? '<br><span style="font-size:12px;color:var(--mute)">hết vốn hoặc vượt trần rủi ro</span>' : "") : "–"}</td>
      <td class="down">${m(o.trail || o.stop)}${o.trail ? '<br><span style="font-size:12px">dời lên</span>' : ""}</td><td>${m(o.take)}</td>
      <td class="${o.pnlPct == null ? "" : zc(o.pnlPct)}">${o.pnlPct == null ? "–" : sp(o.pnlPct, 2)}</td></tr>`; }).join("") + "</tbody></table></div>"
    : '<div style="color:var(--mute);font-size:12px;padding:10px">Hôm nay chưa có lệnh nào cần làm.</div>';
  return h + `<div class="warn" style="margin-top:8px"><b>Chưa kiểm chứng có lợi thế:</b> kiểm tra lịch sử 139 mã (07/2022 đến 12/2026, đã trừ phí, thuế, trượt giá, giữ tối đa 20 phiên) cho thấy lệnh MUA theo quy tắc này ngoài mẫu trung bình −1,09% mỗi lệnh (mua ngẫu nhiên mọi phiên −1,86%), thắng 28,7% (ngẫu nhiên 34,3%), Profit Factor 0,51, và 69,4% lệnh chạm cắt lỗ của app. <b>Lọc thêm theo giá thị trường chung</b> (chỉ mua khi VN-Index trên đường trung bình 50 phiên) <b>không giúp ích</b>: cùng cách thoát, ngoài mẫu còn kém hơn −1,23% mỗi lệnh, thắng 27,4%, PF 0,48, 71,2% lệnh chạm cắt lỗ, trên mẫu nhỏ hơn (1.278 so với 2.029 lệnh) — nên app không thêm điều kiện này vào quy tắc mua. Hãy dùng các quy tắc trên như bộ lọc để xem xét, giảm quy mô lệnh, cắt lỗ theo cấu trúc giá, không phải tín hiệu chắc thắng. Chạy lại bằng <code>python -m tools.rulebt</code>.</div><details class="more"><summary>Cách tính giá đặt lệnh, cắt lỗ và chốt lời</summary><div class="vzNote">Gợi ý theo quy tắc từ giá ngày (cắt lỗ dưới hỗ trợ, chốt lời gần kháng cự, RSI), không phải lời khuyên đầu tư. Mã bạn đang giữ lấy giá vốn và số lượng ở tab "Giá vốn"; cắt lỗ của bạn (nếu có) được ưu tiên. Giá đặt lệnh làm tròn theo bước giá của sàn từng mã (HOSE 0,01 / 0,05 / 0,1 nghìn đồng; HNX và UPCoM 0,1), nằm trong khoảng sàn đến trần khi đã có giá tham chiếu; cổ mới mua chỉ bán được từ chiều T+2. Mua: tối đa lỗ ${c.risk}% vốn nếu chạm cắt lỗ. Chưa tính tin tức hay cơ bản doanh nghiệp.</div></details>`;
}
function vzHtml() {
  const all = S.symbols.map(s => [s, S.scores[s] && S.scores[s].vz]).filter(x => x[1]), none = S.symbols.length - all.length;
  const ok = all.filter(([, v]) => (MK.vzTag === "entry" ? v.entry : MK.vzTag === "all" ? v.tag !== "Chưa" : MK.vzTag === "top" ? v.tag === "Hấp dẫn" : true)
    && (!MK.vzNoDown || v.trend !== "giảm") && (!MK.vzRr || (v.rr != null && v.rr >= MK.vzRr)) && (!MK.vzRsi || v.rsi < MK.vzRsi) && (!MK.vzUp || (v.up != null && v.up >= MK.vzUp)) && fOk(v))
    .sort((a, b) => MK.vzSort === "up" ? (b[1].up || -1) - (a[1].up || -1) : MK.vzSort === "rr" ? (b[1].rr || -1) - (a[1].rr || -1) : b[1].sc - a[1].sc);
  const nEntry = all.filter(([, v]) => v.entry).length;
  const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, n]) => `<option value="${v}" ${String(cur) === String(v) ? "selected" : ""}>${n}</option>`).join("")}</select>`;
  let h = `<div class="vzPre"><button type="button" class="vzP ${MK.vzTag === "entry" ? "on" : ""}" data-vz="entry" title="Hấp dẫn + sát hỗ trợ + lời/lỗ ≥ 1:2 + lợi nhuận tới kháng cự ≥ 5% + RSI < 65, không xu hướng giảm">★ Điểm vào hợp lý, lợi nhuận cao (${nEntry})</button>
    <button type="button" class="vzP ${MK.vzTag === "top" ? "on" : ""}" data-vz="top">Hấp dẫn</button><button type="button" class="vzP ${MK.vzTag === "all" ? "on" : ""}" data-vz="all">Hấp dẫn + Theo dõi</button><button type="button" class="vzP ${MK.vzTag === "any" ? "on" : ""}" data-vz="any">Tất cả mã</button>
    <button type="button" class="vzP" id="vzAlert" title="Báo khi có mã mới đạt điểm vào hợp lý, lợi nhuận cao">🔔 Cảnh báo điểm vào</button></div>
    ${fBar(ok.length, all.length, "Điểm từ 65 là Hấp dẫn, 50 đến 64 là Theo dõi" + (MK.vzTag !== "any" ? '; muốn xem mã dưới 50 điểm hãy chọn "Tất cả mã"' : ""))}
    <div class="vzBar"><label>Lời/lỗ tối thiểu ${sel("vzRr", [[0, "Bất kỳ"], [1.5, "≥ 1 : 1,5"], [2, "≥ 1 : 2"], [3, "≥ 1 : 3"]], MK.vzRr)}</label>
    <label>Lợi nhuận tới kháng cự ${sel("vzUp", [[0, "Bất kỳ"], [5, "≥ 5%"], [8, "≥ 8%"], [10, "≥ 10%"]], MK.vzUp)}</label>
    <label>RSI ${sel("vzRsi", [[0, "Bất kỳ"], [50, "dưới 50"], [60, "dưới 60"], [70, "dưới 70"]], MK.vzRsi)}</label>
    <label>Xếp theo ${sel("vzSort", [["sc", "Điểm"], ["up", "Lợi nhuận tiềm năng"], ["rr", "Lời/lỗ"]], MK.vzSort)}</label>
    <label class="vzChk"><input type="checkbox" id="vzNoDown" ${MK.vzNoDown ? "checked" : ""}> Loại mã đang xu hướng giảm</label></div>
    <div class="vzBar vzCap"><b>Kế hoạch mua của bạn:</b><span>Vốn <b>${vndFull(capLoad().cap)}</b> · chấp nhận lỗ tối đa mỗi mã <b>${capLoad().risk}%</b> vốn</span><button type="button" id="prefBtn2" style="font-size:12px">Đổi ở Cá nhân hóa</button>
    <span style="color:var(--mute);font-size:12px">Số cổ = mức lỗ cho phép ÷ lỗ mỗi cổ nếu chạm cắt lỗ, làm tròn lô 100, không quá vốn.</span></div>`;
  if (!all.length) return h + '<div style="color:var(--mute);font-size:12px;padding:10px">Chưa có nến ngày của mã nào để chấm điểm. App cần tải lịch sử (khoảng 80 phiên trở lên) trước.</div>';
  h += ok.length ? `<div class="tw"><table class="mt dtbl vzT"><thead><tr><th>Mã</th><th>Điểm</th><th>Khi giá giảm</th><th>Giá</th><th>Hỗ trợ</th><th>Kháng cự</th><th title="Lợi nhuận tới kháng cự gần / rủi ro tới mức cắt lỗ gợi ý">Lợi nhuận / rủi ro</th><th>Lời/lỗ</th><th>RSI</th><th>Xu hướng</th><th>Vùng mua</th><th>Cắt lỗ</th><th title="Theo vốn và % rủi ro ở trên">Nên mua (cp)</th><th>Tiền cần</th><th>Lỗ tối đa</th><th>Lãi ròng tới kháng cự</th><th>Lý do</th></tr></thead><tbody>`
    + ok.map(([s, v]) => { const bp = buyPlan(v, capLoad().cap, capLoad().risk, 1000); return `<tr data-go="${s}" style="cursor:pointer"><td><span class="sym">${s}</span>${v.entry ? ' <span class="vzStar" title="Điểm vào hợp lý, lợi nhuận cao">★</span>' : ""}</td><td>${scBar(v)}<span class="sub2">${v.tag}</span></td><td>${vsCell(v)}</td><td>${v.px.toFixed(2)}</td>
      <td>${v.sup != null ? v.sup.toFixed(2) + ` <span class="vzS">${v.dSup >= 0 ? "-" + v.dSup : "+" + Math.abs(v.dSup)}%</span>` : "–"}</td><td>${v.res != null ? v.res.toFixed(2) : "–"}</td>
      <td>${v.up != null ? `<span class="up">+${v.up}%</span>` : "–"} / <span class="down">-${v.dn}%</span></td>
      <td>${v.rr != null ? "1 : " + v.rr.toFixed(1) : "–"}</td><td>${v.rsi}</td><td class="${v.trend === "tăng" ? "up" : v.trend === "giảm" ? "down" : ""}">${v.trend}</td><td style="font-size:12px">${bp ? esc(bp.zone) : "–"}</td><td class="down">${v.stop.toFixed(2)}<br><span style="font-size:12px">-${v.dn.toFixed(2)}%</span></td>
      <td>${bp ? `<b>${bp.qty.toLocaleString("vi-VN")}</b>` + (bp.qty === 0 ? '<br><span style="font-size:12px;color:var(--mute)">vốn/rủi ro quá nhỏ</span>' : bp.cappedByCap ? '<br><span style="font-size:12px;color:var(--mute)">giới hạn bởi vốn</span>' : "") : "–"}</td>
      <td>${bp && bp.qty ? vndFull(bp.cost) : "–"}</td><td class="down">${bp && bp.qty ? "−" + vndFull(bp.maxLoss) : "–"}</td><td class="up">${bp && bp.qty && bp.gain != null ? "+" + vndFull(bp.gain) : "–"}</td>
      <td class="vzW">${esc(v.why.slice(0, 3).join("; "))}</td></tr>`; }).join("") + "</tbody></table></div>"
    : `<div style="color:var(--mute);font-size:12px;padding:10px">${MK.vzTag === "entry" ? "Hiện chưa có mã nào đạt đủ điều kiện điểm vào hợp lý, lợi nhuận cao. Điều kiện này khá chặt nên thường chỉ vài mã, hoặc không có mã nào. Bấm 🔔 để được báo khi có." : "Không có mã nào thỏa bộ lọc hiện tại. Thử nới lỏng điều kiện hoặc chọn \"Tất cả mã\"."}</div>`;
  return h + `<div class="vzNote">Chấm ${all.length}/${S.symbols.length} mã${none ? ` (${none} mã chưa có đủ nến ngày)` : ""} theo quy tắc: gần hỗ trợ, xu hướng không gãy, RSI chưa quá mua, tỷ lệ lời/lỗ tới kháng cự gần. "Lợi nhuận" là khoảng cách tới kháng cự gần nhất, không phải lợi nhuận được đảm bảo; "rủi ro" là khoảng cách tới mức cắt lỗ gợi ý (dưới hỗ trợ). Chỉ dựa trên giá và chỉ báo, không xét tin tức hay cơ bản doanh nghiệp; không phải lời khuyên đầu tư. Bấm một dòng để mở mã đó.</div>`;
}
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest(".vzP"); if (!b) return;
  if (b.id === "vzAlert") { openAlerts(null); $("alKind").value = "entry"; $("alSym").value = "*"; alFormSync(); return; }
  MK.vzTag = b.dataset.vz; mkSave(); renderMarket();
});
document.addEventListener("change", e => {
  if (e.target.id === "actAll") { MK.actAll = e.target.checked; mkSave(); renderMarket(); return; }
  if (e.target.id === "vzTot") {
    const c = capLoad(), t = r2(parseNum(e.target.value));
    if (t > 0 && t <= 100) capSave({cap: c.cap, risk: c.risk, tot: t}); else toast("Nhập tổng rủi ro lớn hơn 0 và không quá 100%.");
    renderMarket(); return;
  }
  if (e.target.id === "vzCap" || e.target.id === "vzRisk") {
    const c = capLoad(), cap = e.target.id === "vzCap" ? Math.round(parseNum(String(e.target.value).replace(/\./g, ""))) : c.cap, rk = e.target.id === "vzRisk" ? r2(parseNum(e.target.value)) : c.risk;
    if (cap > 0 && rk > 0 && rk <= 100) capSave({cap, risk: rk, tot: c.tot}); else toast("Nhập vốn và % rủi ro lớn hơn 0.");
    renderMarket(); return;
  }
  const id = e.target.id; if (!["vzTag", "vzRr", "vzRsi", "vzNoDown", "vzUp", "vzSort"].includes(id)) return;
  if (id === "vzNoDown") MK.vzNoDown = e.target.checked; else MK[id] = ["vzTag", "vzSort"].includes(id) ? e.target.value : parseFloat(e.target.value);
  mkSave(); renderMarket();
});
function sigSumHtml(t, sm, note) {
  if (!sm || !sm.n) return `<div class="sigCard"><b>${t}</b><div style="color:var(--mute);font-size:12px;margin-top:4px">${note}</div></div>`;
  const pc = x => x == null ? "–" : sp(x, 1), c = x => x == null ? "" : zc(x);
  return `<div class="sigCard"><b>${t}</b>${sm.lowN ? ` <span class="tag mid" title="Dưới 30 tín hiệu: chưa đủ để kết luận">ít số liệu (n=${sm.n})</span>` : ` <span style="color:var(--mute);font-size:12px">n=${sm.n}</span>`}
    <div class="sigGrid"><div><span>Chạm mục tiêu trước cắt lỗ</span><b>${sm.hit == null ? "–" : (sm.hit * 100).toFixed(0) + "%"}</b><small>${sm.win} thắng · ${sm.loss} thua · ${sm.expired} hết hạn · ${sm.open} đang mở</small></div>
    <div><span>R trung bình</span><b class="${c(sm.avgR)}">${sm.avgR == null ? "–" : sm.avgR.toFixed(2)}</b><small>lời/lỗ theo mức cắt lỗ ban đầu</small></div>
    <div><span>Sau 10 phiên</span><b class="${c(sm.ret10)}">${pc(sm.ret10)}</b><small>${sm.base10 != null ? "nền " + pc(sm.base10) + " · hơn nền " + pc(sm.edge10) : "chưa có mức nền"}</small></div>
    <div><span>Sau 20 phiên</span><b class="${c(sm.ret20)}">${pc(sm.ret20)}</b><small>${sm.base20 != null ? "nền " + pc(sm.base20) + " · hơn nền " + pc(sm.edge20) : "chưa có mức nền"}</small></div>
    <div><span>Lúc tốt nhất / xấu nhất</span><b>${pc(sm.mfe)} / ${pc(sm.mae)}</b><small>trung bình trong 20 phiên</small></div></div></div>`;
}
function sigHtml() {
  const G = S.sig, bt = G && G.bt && G.bt.signals ? G.bt : null, live = G ? G.live || [] : [];
  const f = MK.sigF || "all", bar = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><span id="sigFilter" class="seg">${[["all", "Tất cả"], ["live", "Tín hiệu thật"], ["bt", "Kiểm chứng lịch sử"]].map(([k, n]) => `<button type="button" data-f="${k}" class="${f === k ? "on" : ""}">${n}</button>`).join("")}</span>
    <button type="button" id="sigRun" ${S.sigRun ? "disabled" : ""} style="font-size:12px">${S.sigRun ? "Đang chạy…" : "Chạy kiểm chứng trên lịch sử"}</button>${S.sigRun && S.sigProg ? `<span style="font-size:12px;color:var(--mute)">${S.sigProg.i}/${S.sigProg.n} (${esc(S.sigProg.sym)})</span>` : ""}</div>`;
  if (!G) return bar + '<div style="color:var(--mute);font-size:12px;padding:10px">Đang tải nhật ký…</div>';
  let h = bar + `<div class="sigCards">` + sigSumHtml("Tín hiệu thật (ghi từ lúc bạn chạy app)", G.liveSum, "Chưa có tín hiệu nào. App ghi một dòng khi mã đạt ★ Điểm vào hợp lý lúc từ 14:30 ngày giao dịch, và tự theo dõi kết quả các phiên sau.")
    + sigSumHtml("Kiểm chứng trên lịch sử" + (bt ? ` (${new Date(G.bt.ts * 1000).toLocaleDateString("vi-VN")}, ${G.bt.symbols} mã, ~${G.bt.bars} phiên)` : ""), bt && bt.summary, 'Bấm "Chạy kiểm chứng trên lịch sử" (khoảng vài chục giây): chạy lại đúng bộ lọc trên các nến đã qua, chỉ dùng dữ liệu tới từng ngày.') + `</div>`;
  let rows = [];
  if (f !== "bt") rows = rows.concat(live.map(x => Object.assign({src: "thật"}, x)));
  if (f !== "live" && bt) rows = rows.concat(bt.signals.map(x => Object.assign({src: "lịch sử"}, x)));
  rows.sort((a, b) => b.date.localeCompare(a.date)); rows = rows.slice(0, 60);
  const bd = {win: ["Chạm mục tiêu", "up"], loss: ["Chạm cắt lỗ", "down"], expired: ["Hết hạn 20 phiên", ""], open: ["Đang theo dõi", ""]};
  if (rows.length) h += `<div style="overflow:auto;max-height:340px"><table class="mt fx s4"><thead><tr><th>Ngày</th><th>Mã</th><th>Giá vào</th><th>Mục tiêu</th><th>Cắt lỗ</th><th>Kết quả</th><th>Lợi suất</th><th>Phiên</th><th>Nguồn</th></tr></thead><tbody>`
    + rows.map(x => { const b = bd[x.status] || ["–", ""]; return `<tr data-go="${esc(x.sym)}" style="cursor:pointer"><td>${esc(x.date.slice(8, 10) + "/" + x.date.slice(5, 7) + "/" + x.date.slice(2, 4))}</td><td><b>${esc(x.sym)}</b></td><td>${x.px}</td><td>${x.res}</td><td>${x.stop}</td><td class="${b[1]}">${b[0]}</td><td class="${x.ret == null ? "" : zc(x.ret)}">${x.ret != null ? sp(x.ret, 1) : (x.ret5 != null ? "5p " + sp(x.ret5, 1) : "–")}</td><td>${x.bars || 0}</td><td style="color:var(--mute)">${x.src}</td></tr>`; }).join("") + `</tbody></table></div>`;
  return h + `<div class="warn" style="margin-top:8px;font-size:12px"><b>Đọc kết quả thế nào:</b> lợi suất là gộp, chưa trừ phí, thuế, trượt giá. Ngưỡng bộ lọc do người viết chọn tay nhìn trên chính dữ liệu này nên kiểm chứng lịch sử có thiên lệch lạc quan; chỉ tín hiệu thật ghi từ nay về sau mới là thử nghiệm ngoài mẫu. Dưới 30 tín hiệu thì chưa kết luận được gì. "Nền" là lợi suất trung bình mọi ngày của cùng các mã trong cùng giai đoạn. Chạm cả mục tiêu và cắt lỗ trong một nến thì tính là thua. Không phải lời khuyên đầu tư.</div>`;
}
function pfRows() { const m = {}; for (const r of mkRows()) m[r.s] = {price: r.price, ref: r.ref, sector: r.sector, off: r.off, offDate: r.offDate}; return m; }
const PF = {open: true, prev: {}};
let pfT = null;
let pfDown = false;   // đang nhấn chuột trong bảng: hoãn vẽ lại, nếu không nút bị thay giữa lúc bấm và mất cú bấm
document.addEventListener("pointerdown", e => { pfDown = !!(e.target.closest && e.target.closest("#pfPanel")); }, true);
for (const ev of ["pointerup", "pointercancel"]) document.addEventListener(ev, () => { pfDown = false; }, true);
function pfSoon() { if (pfT) return; pfT = setTimeout(() => { pfT = null; if (pfDown) pfSoon(); else renderPf(); }, 1000); }
function pfFormHtml() {
  return `<div id="pfForm" class="capin" style="margin-top:8px;align-items:flex-end"><label>Mã <input id="pfSym" type="text" maxlength="12" placeholder="vd TPB" style="width:80px;text-transform:uppercase"></label>
    <label>Giá vốn (= Giá hòa vốn trong app) <input id="pfCost" type="text" inputmode="decimal" placeholder="vd 12.7" style="width:100px"></label>
    <label>Số cổ phiếu (không bắt buộc) <input id="pfQty" type="text" inputmode="numeric" placeholder="vd 250" style="width:110px"></label>
    <label>Cắt lỗ (không bắt buộc) <input id="pfStop" type="text" inputmode="decimal" placeholder="vd 11.5" style="width:90px"></label>
    <button type="button" id="pfSave" style="font-size:12px">Lưu / cập nhật mã</button><span id="pfMsg" style="font-size:12px;color:var(--mute)"></span></div>`;
}
function pfSaveForm() {
  const sym = ($("pfSym").value || "").trim().toUpperCase(), cost = r2(parseNum($("pfCost").value)), qty = parseInt(($("pfQty").value || "").replace(/[^0-9]/g, ""), 10) || 0, stop = r2(parseNum($("pfStop").value)) || 0, msg = $("pfMsg");
  if (!/^[A-Z0-9]{2,12}$/.test(sym)) { msg.textContent = "Nhập mã cổ phiếu."; return; }
  if (!(cost > 0)) { msg.textContent = "Nhập giá vốn lớn hơn 0."; return; }
  const m = posLoad(), old = m[sym] || {}; m[sym] = {cost, qty, stop: stop > 0 ? stop : undefined, d: old.d, rz: old.rz}; posSave(m);
  if (!S.symbols.includes(sym) && !document.body.classList.contains("viewer")) send({action: "add", symbol: sym});
  renderPf(); applyOverlay(); if (S.sel === sym) renderAna(true);
}
document.addEventListener("click", e => {
  const t = e.target;
  if (t.id === "pfSave") { pfSaveForm(); return; }
  if (t.classList && t.classList.contains("pfEdit")) { const p = lotsFix(posLoad()[t.dataset.s]) || {}; $("pfSym").value = t.dataset.s; $("pfCost").value = p.cost ? p.cost.toFixed(2) : ""; $("pfQty").value = p.qty || ""; $("pfStop").value = p.stop || ""; $("pfCost").focus(); e.stopPropagation(); return; }
  if (t.classList && t.classList.contains("pfDel")) { const m = posLoad(); delete m[t.dataset.s]; posSave(m); renderPf(); applyOverlay(); if (S.sel === t.dataset.s) renderAna(true); e.stopPropagation(); return; }
}, true);
function pfScore(sym) { const v = S.scores[sym] && S.scores[sym].vz; return v ? `${scBar(v)}<br><span style="font-size:12px;color:var(--mute)">${esc(v.tag)}</span>` : '<span style="color:var(--mute)">–</span>'; }
function renderPf() {
  const el = $("pfBody"); if (!el) return;
  const unit = 1000, H = holdCalc(posLoad(), pfRows(), S.scores, unit, POS_BUY, POS_SELL), cls = x => x == null ? "" : zc(x);
  const live = H.rows.length && H.rows.some(o => !o.off);
  $("pfLive").innerHTML = H.rows.length ? (live ? `<span class="up">● giá trực tiếp</span> · cập nhật ${new Date().toLocaleTimeString("vi-VN")}` : "giá đóng cửa gần nhất (chưa có giá trực tiếp)") : "";
  const ae = document.activeElement; if (ae && ae.tagName === "INPUT" && ae.closest && ae.closest("#pfForm")) return;   // đang gõ: không vẽ lại
  if (!H.rows.length) { el.innerHTML = `<div style="color:var(--mute);font-size:12px;padding:10px">${H.miss.length ? "Chưa tính được: " + H.miss.map(([s, w]) => `<b>${esc(s)}</b> (${w}) <button type="button" class="pfEdit" data-s="${esc(s)}" style="font-size:12px">Sửa</button> <button type="button" class="pfDel" data-s="${esc(s)}" style="font-size:12px">Xóa</button>`).join(" · ") + "." : 'Chưa có mã nào. Nhập mã, giá vốn và số cổ phiếu ở khung bên dưới; mã sẽ hiện ở đây và cập nhật theo giá thị trường.'}</div>` + cashHtml(H) + pfFormHtml(); return; }
  const money = x => (x >= 0 ? "+" : "−") + vndFull(Math.abs(x));
  let h = cashHtml(H);
  h += `<div style="overflow:auto"><table class="mt" id="pfTable"><thead><tr><th>Mã</th><th>Điểm</th><th>Thanh khoản</th><th>SL</th><th>Giá vốn</th><th>Giá</th><th>Hôm nay</th><th>Giá trị</th><th>Lãi/lỗ hôm nay</th><th>Lãi/lỗ tổng</th><th>Tỷ trọng</th><th></th></tr></thead><tbody>`
    + H.rows.map(o => { const up = PF.prev[o.sym] != null && o.px !== PF.prev[o.sym] ? (o.px > PF.prev[o.sym] ? " flashUp" : " flashDn") : "";
      return `<tr data-go="${esc(o.sym)}" style="cursor:pointer"><td><b>${esc(o.sym)}</b>${o.off ? ` <span style="color:var(--mute);font-size:11px" title="Chưa nhận được giá trực tiếp của mã này (có thể chưa có lệnh khớp phiên hôm nay), nên dùng giá đóng cửa phiên ${esc(o.offDate || "gần nhất")}. Mục Hôm nay để trống.">đóng cửa ${esc(o.offDate || "")}</span>` : ""}</td><td>${pfScore(o.sym)}</td><td>${liqCell(o.sym)}</td><td>${o.qty.toLocaleString("vi-VN")}</td><td>${o.cost.toFixed(2)}${pfRz(o)}</td><td class="${cls(o.dayPct)}${up}">${o.px.toFixed(2)}</td><td class="${cls(o.dayPct)}">${o.dayPct == null ? "–" : sp(o.dayPct, 2)}</td><td>${vndFull(o.val)}</td><td class="${cls(o.dayPnl)}">${o.dayPnl == null ? "–" : money(o.dayPnl)}</td><td class="${cls(o.pnl)}">${sp(o.pnlPct, 2)}<br><span style="font-size:12px">${money(o.pnl)}</span></td><td>${(o.w * 100).toFixed(0)}%</td><td style="white-space:nowrap"><button type="button" class="pfSell" data-s="${esc(o.sym)}" style="font-size:12px;font-weight:600">Bán</button> <button type="button" class="pfEdit" data-s="${esc(o.sym)}" style="font-size:12px">Sửa</button> <button type="button" class="pfDel" data-s="${esc(o.sym)}" style="font-size:12px">Xóa</button></td></tr>`; }).join("")
    + `</tbody></table></div>`;
  if (H.warns.length) h += `<div class="warn" style="margin-top:8px"><b>Cần chú ý:</b> ${H.warns.map(esc).join("; ")}.</div>`;
  if (H.miss.length) h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">Chưa tính vào tổng: ${H.miss.map(([s, w]) => `<b>${esc(s)}</b> (${w}) <button type="button" class="pfEdit" data-s="${esc(s)}" style="font-size:12px">Sửa</button> <button type="button" class="pfDel" data-s="${esc(s)}" style="font-size:12px">Xóa</button>`).join(" · ")}.</div>`;
  el.innerHTML = h + pfFormHtml() + `<div style="color:var(--mute);font-size:12px;margin-top:6px">"Hôm nay" so với giá tham chiếu. Lãi/lỗ tính như app DNSE: (giá − giá hòa vốn) × số lượng, nên ô giá vốn hãy nhập đúng "Giá hòa vốn" trong app (đã gồm phí mua); chưa trừ phí và thuế bán. Giá trị là ước tính theo giá khớp gần nhất, không phải số dư tài khoản.</div>`;
  PF.prev = Object.fromEntries(H.rows.map(o => [o.sym, o.px]));
}
document.addEventListener("click", e => {
  if (e.target.id === "holAdd") { e.target.disabled = true; send({action: "holiday_add", symbol: S.sel, date: e.target.dataset.d}); return; }
  if (e.target.id === "histRefresh") { e.target.disabled = true; e.target.textContent = "Đang tải…"; send({action: "analyze", symbol: S.sel, refresh: true}); return; }
  const g = e.target.closest("#pfBody [data-go]"); if (g && !e.target.closest("button")) select(g.dataset.go);
});
setInterval(() => { if (!document.hidden) renderPf(); }, 5000);
function renderMarket() {
  const el = $("mkBody"); if (!el) return;
  const grp = MK_GROUP[PAGE] || MK_GROUP.act; if (!grp.includes(MK.tab)) MK.tab = grp[0];
  $("mkTabs").innerHTML = MK_ALL_TABS.filter(([k]) => grp.includes(k)).map(([k, n]) => `<button type="button" data-k="${k}" class="${MK.tab === k ? "on" : ""}">${n}</button>`).join("");
  if (!MK.open) return;
  const R = mkRows(), top = (f, n = 10) => R.filter(x => f(x) != null).sort((a, b) => f(b) - f(a)).slice(0, n);
  const vn = x => x == null ? "–" : x >= 1000 ? (x / 1000).toFixed(1) + " nghìn tỷ" : x.toFixed(1) + " tỷ";
  let h = "";
  if (MK.tab === "act") h = actHtml();
  else if (MK.tab === "mflow") h = mfHtml();
  else if (MK.tab === "vin") h = mvHtml();
  else if (MK.tab === "flow") h = flowHtml();
  else if (MK.tab === "vz") h = vzHtml();
  else if (MK.tab === "sig") h = sigHtml();
  else if (R.length < 3) h = '<div style="color:var(--mute);font-size:12px;padding:10px">Danh mục còn quá ít mã để xếp hạng. Bấm "Thêm VN30" để có bảng xếp hạng đầy đủ hơn.</div>';
  else if (MK.tab === "up") h = mkList(top(x => x.pct), "pct", r => r.vol != null ? fv(r.vol) + " cp" : "–");
  else if (MK.tab === "down") h = mkList(top(x => -x.pct), "pct", r => r.vol != null ? fv(r.vol) + " cp" : "–");
  else if (MK.tab === "vol") h = mkList(top(x => x.vol), "vol", r => fv(r.vol) + " cp");
  else if (MK.tab === "val") h = mkList(top(x => x.val), "val", r => vn(r.val));
  else if (MK.tab === "fnet") {
    const has = R.some(x => x.fnet != null);
    h = !has ? '<div style="color:var(--mute);font-size:12px;padding:10px">Chưa nhận được dữ liệu khối ngoại. Kênh này chỉ có khi đang nối DNSE thật trong giờ giao dịch (chế độ demo có số liệu giả lập).</div>'
      : `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><div><div class="up" style="font-size:12px;font-weight:700;margin:2px 0">Mua ròng nhiều nhất</div>${mkList(top(x => x.fnet, 6).filter(x => x.fnet > 0), "fnet", r => vn(r.fnet), () => "up")}</div><div><div class="down" style="font-size:12px;font-weight:700;margin:2px 0">Bán ròng nhiều nhất</div>${mkList(top(x => -x.fnet, 6).filter(x => x.fnet < 0), "fnet", r => vn(r.fnet), () => "down")}</div></div>`;
  } else {
    const by = {}; for (const r of R) (by[r.sector] = by[r.sector] || []).push(r);
    const tiles = Object.entries(by).map(([sec, rs]) => { const w = rs.reduce((a, r) => a + (r.val || 1), 0), pct = rs.reduce((a, r) => a + r.pct * (r.val || 1), 0) / w; return {sec, rs: rs.sort((a, b) => b.pct - a.pct), pct}; }).sort((a, b) => b.pct - a.pct);
    const bg = p => { const k = Math.min(Math.abs(p) / 0.035, 1) * 70 + 8; return `color-mix(in srgb, var(${p >= 0 ? "--up" : "--down"}) ${k.toFixed(0)}%, var(--panel))`; };
    h = `<div class="heat">${tiles.map(t => `<div class="ht" style="background:${bg(t.pct)}"><div class="hn"><b>${esc(t.sec)}</b><span>${sp(t.pct, 2)}</span></div><div class="hc">${t.rs.map(r => `<span class="chip2" data-go="${r.s}" style="background:${bg(r.pct)}" title="${r.s} ${sp(r.pct, 2)}">${r.s}<i>${sp(r.pct, 1)}</i></span>`).join("")}</div></div>`).join("")}</div><div style="color:var(--mute);font-size:12px;margin-top:4px">Màu theo % thay đổi, trung bình ngành có trọng số theo giá trị giao dịch. Chỉ gồm các mã trong danh mục của bạn.</div>`;
  }
  el.innerHTML = h;
}
let mkT = null;
function mkSoon() { if (mkT) return; mkT = setTimeout(() => { mkT = null; if (MK.open) renderMarket(); }, 1500); }
function mkSave() { try { localStorage.setItem("dnseMk", JSON.stringify({tab: MK.tab, open: MK.open, vzTag: MK.vzTag, vzNoDown: MK.vzNoDown, vzRr: MK.vzRr, vzRsi: MK.vzRsi, vzUp: MK.vzUp, vzSort: MK.vzSort, actAll: MK.actAll, scMin: MK.scMin, scMax: MK.scMax, vsig: MK.vsig})); } catch (e) { /* bỏ qua */ } }
document.addEventListener("click", e => {
  const b = e.target.closest("#mkTabs button"); if (b) { MK.tab = b.dataset.k; mkSave(); if (MK.tab === "sig") send({action: "sig_get"}); renderMarket(); return; }
  if (e.target.id === "sigRun") { S.sigRun = true; S.sigProg = null; send({action: "sig_run"}); renderMarket(); return; }
  const sf = e.target.closest("#sigFilter button"); if (sf) { MK.sigF = sf.dataset.f; renderMarket(); return; }
  if (e.target.id === "mkMore") { e.target.disabled = true; send({action: "add_group", group: "more"}); toast("Đang thêm tối đa 40 mã, vui lòng chờ…"); setTimeout(() => { e.target.disabled = false; }, 20000); return; }
  if (e.target.id === "mkVn30") { send({action: "add_group", group: "vn30"}); return; }
  const g = e.target.closest("#mkBody [data-go], #holdBox [data-go]"); if (g) select(g.dataset.go);
});

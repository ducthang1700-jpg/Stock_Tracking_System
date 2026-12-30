"use strict";
/* Nhật ký giao dịch, giao dịch giả lập, hiệu suất. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ================= Nhật ký giao dịch, giao dịch giả lập, hiệu suất và theo dõi tín hiệu thực tế ================= */
const PERF = {mode: "real", data: {real: null, paper: null}, fwd: null, sort: 0};
const jrKey = m => m === "paper" ? "dnsePaper" : "dnseJournal";
function jrLoad(m) { try { const a = JSON.parse(localStorage.getItem(jrKey(m)) || "[]"); return Array.isArray(a) ? a.filter(e => e && e.s && e.d && e.q > 0 && e.p > 0 && (e.side === "B" || e.side === "S")) : []; } catch (e) { return []; } }
function jrSave(m, a) { pstore(jrKey(m), JSON.stringify(a)); }
function jrAdd(m, e) { const a = jrLoad(m); a.push(Object.assign({id: Date.now() + "" + Math.floor(Math.random() * 1000)}, e)); jrSave(m, a); perfAsk(); }
function perfAsk() {
  const m = PERF.mode, p = prefLoad(), c = capLoad();
  send({action: "perf_get", mode: m, events: jrLoad(m).map(e => ({d: e.d, s: e.s, side: e.side, q: e.q, p: e.p})), cap: c.cap, buy: p.buyFee / 100, sell: p.sellFee / 100, tax: p.tax / 100});
}
function perfOpen() { renderPerf(); perfAsk(); send({action: "fwd_get"}); }
function perfChart(curve) {
  if (!curve || curve.length < 2) return '<div class="vzNote">Cần ít nhất hai ngày giao dịch sau lệnh đầu tiên để vẽ đường giá trị tài sản.</div>';
  const W = 900, H = 220, pad = 36, vals = curve.flatMap(x => [x.nav, x.idx]).filter(v => v != null), lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = hi - lo || 0.01;
  const X = i => pad + i * (W - pad - 8) / (curve.length - 1), Y = v => 10 + (H - 24) * (1 - (v - lo) / span);
  const line = (k, col) => { const pts = curve.map((x, i) => x[k] != null ? X(i).toFixed(1) + "," + Y(x[k]).toFixed(1) : null).filter(Boolean); return pts.length > 1 ? `<polyline fill="none" stroke="${col}" stroke-width="2" points="${pts.join(" ")}"/>` : ""; };
  const last = curve[curve.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:260px;background:var(--panel2);border:1px solid var(--line);border-radius:8px"><line x1="${pad}" x2="${W - 8}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="var(--mute)" stroke-dasharray="4 4"/>
    <text x="4" y="${Y(hi).toFixed(1)}" fill="var(--mute)" font-size="11" dy="8">${(hi * 100).toFixed(1)}%</text><text x="4" y="${Y(lo).toFixed(1)}" fill="var(--mute)" font-size="11">${(lo * 100).toFixed(1)}%</text>
    ${line("idx", "#94a3b8")}${line("nav", "#3b82f6")}<text x="${pad + 4}" y="${H - 4}" fill="var(--mute)" font-size="11">${esc(curve[0].d)}</text><text x="${W - 8}" y="${H - 4}" text-anchor="end" fill="var(--mute)" font-size="11">${esc(last.d)}</text></svg>
    <div style="font-size:12px;margin-top:4px"><span style="color:var(--accent)">━</span> Danh mục ${sp(last.nav, 2)} &nbsp; <span style="color:var(--mute)">━</span> VN-Index ${last.idx != null ? sp(last.idx, 2) : "–"}</div>`;
}
function renderPerf() {
  const el = $("perfBody"); if (!el || PAGE !== "perf") return;
  const ae = document.activeElement; if (ae && ae.closest && ae.closest("#jrForm") && ae.tagName === "INPUT") return;
  const m = PERF.mode, ev = jrLoad(m), D = PERF.data[m], c = capLoad(), money = x => (x >= 0 ? "+" : "−") + vndFull(Math.abs(x));
  let h = `<div class="seg" style="margin-bottom:8px"><button type="button" class="jrMode ${m === "real" ? "on" : ""}" data-m="real">Giao dịch thật</button><button type="button" class="jrMode ${m === "paper" ? "on" : ""}" data-m="paper">Giả lập (không dùng tiền)</button></div>`;
  h += m === "paper" ? `<div class="vzNote">Sổ giả lập dùng để thử gợi ý của app mà không mất tiền: ở "Lệnh hôm nay" bấm "Ghi giả lập" cạnh một lệnh, hoặc tự nhập bên dưới. Vốn ban đầu = vốn đã đặt trong Cá nhân hóa (${vndFull(c.cap)}).</div>` : `<div class="vzNote">Ghi lại các lệnh bạn ĐÃ làm trên công ty chứng khoán. App không đặt lệnh. Giá vốn bình quân, lãi/lỗ chốt và giá trị tài sản tính từ sổ này; vốn ban đầu = vốn đã đặt trong Cá nhân hóa (${vndFull(c.cap)}).</div>`;
  h += `<form id="jrForm" style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin:8px 0"><label>Ngày<input id="jrD" type="date" value="${vnToday()}"></label><label>Mã<input id="jrS" list="jrSyms" style="width:80px" placeholder="VD: SSI" maxlength="12"><datalist id="jrSyms">${S.symbols.map(x => `<option value="${esc(x)}">`).join("")}</datalist></label>
    <label>Mua / bán<select id="jrSide"><option value="B">Mua</option><option value="S">Bán</option></select></label><label>Số cổ<input id="jrQ" type="text" inputmode="numeric" style="width:90px" placeholder="1000"></label><label>Giá (nghìn đồng)<input id="jrP" type="text" inputmode="decimal" style="width:90px" placeholder="18,95"></label>
    <button type="button" id="jrAddBtn" style="font-weight:600">Ghi lệnh</button><span id="jrMsg" style="font-size:12px;color:var(--mute)"></span></form>`;
  if (!ev.length) h += `<div class="warn">Chưa có lệnh nào trong sổ ${m === "paper" ? "giả lập" : "thật"}.</div>`;
  else {
    const st = D && D.stats, cv = D && D.curve, last = cv && cv.length ? cv[cv.length - 1] : null;
    h += `<div class="tiles">${D ? `<div class="tile"><b class="${zc(st.realized)}">${money(st.realized)}</b><span>Lãi/lỗ đã chốt (${st.n} lần bán)</span></div>
      <div class="tile"><b>${st.win == null ? "–" : (st.win * 100).toFixed(0) + "%"}</b><span>Tỷ lệ chốt có lãi${st.n < 20 ? " (mẫu quá nhỏ)" : ""}</span></div>
      <div class="tile"><b>${st.pf == null ? "–" : st.pf.toFixed(2)}</b><span>Lãi gộp / lỗ gộp</span></div>
      <div class="tile"><b class="${last ? zc(last.nav) : ""}">${last ? sp(last.nav, 2) : "–"}</b><span>Giá trị tài sản so với vốn</span></div>
      <div class="tile"><b class="${last && last.idx != null ? zc(last.idx) : ""}">${last && last.idx != null ? sp(last.idx, 2) : "–"}</b><span>VN-Index cùng kỳ</span></div>
      <div class="tile"><b class="${last && last.idx != null ? zc(last.nav - last.idx) : ""}">${last && last.idx != null ? sp(last.nav - last.idx, 2) : "–"}</b><span>Hơn / kém VN-Index</span></div>` : `<div class="tile"><b>…</b><span>Đang tính</span></div>`}</div>`;
    if (D) {
      h += perfChart(cv);
      if (D.missing && D.missing.length) h += `<div class="warn" style="margin-top:6px">Chưa có lịch sử giá của ${D.missing.map(esc).join(", ")}, nên giá trị tài sản chưa gồm các mã này theo giá đóng cửa (tạm tính theo giá bạn ghi).</div>`;
    }
    h += `<div class="sub" style="margin-top:12px">Sổ lệnh</div><div class="tw"><table class="mt dtbl"><thead><tr><th>Ngày</th><th>Mã</th><th></th><th>Số cổ</th><th>Giá</th><th>Giá trị</th><th></th></tr></thead><tbody>`
      + ev.slice().sort((a, b) => (b.d || "").localeCompare(a.d || "")).map(e => `<tr><td>${esc(e.d)}</td><td><b>${esc(e.s)}</b></td><td><span class="bdg ${e.side === "B" ? "buy" : "sell"}">${e.side === "B" ? "MUA" : "BÁN"}</span></td><td>${(+e.q).toLocaleString("vi-VN")}</td><td>${(+e.p).toFixed(2)}</td><td>${vndFull(Math.round(e.q * e.p * 1000))}</td><td><button type="button" class="jrDel" data-id="${esc(e.id || "")}" style="font-size:12px">Xóa</button></td></tr>`).join("") + `</tbody></table></div>`;
    if (D && D.trades && D.trades.length) h += `<div class="sub" style="margin-top:10px">Các lần chốt gần đây</div><div class="tw"><table class="mt dtbl"><thead><tr><th>Ngày bán</th><th>Mã</th><th>Số cổ</th><th>Lãi/lỗ ròng</th><th>%</th></tr></thead><tbody>${D.trades.slice(-15).reverse().map(t => `<tr><td>${esc(t.d)}</td><td><b>${esc(t.s)}</b></td><td>${t.q.toLocaleString("vi-VN")}</td><td class="${zc(t.pnl)}">${money(t.pnl)}</td><td class="${zc(t.pct)}">${sp(t.pct, 2)}</td></tr>`).join("")}</tbody></table></div>`;
  }
  // ---- theo dõi tín hiệu thực tế
  const F = PERF.fwd;
  h += `<div class="sub" style="margin-top:18px">Theo dõi tín hiệu thực tế (forward test)</div>`;
  if (!F || !F.days) h += `<div class="vzNote">App ghi lại danh sách MUA, "đang gom" và dòng tiền vào mỗi ngày giao dịch sau 14:45 (khi app đang chạy và nối DNSE), rồi chấm kết quả sau 5, 10, 20 phiên bằng giá thật. <b>Chưa có ngày nào được ghi.</b> Hãy để app chạy qua phiên chiều.</div>`;
  else {
    h += `<div class="vzNote">Đã ghi <b>${F.days}</b> ngày (từ ${esc(F.first)} đến ${esc(F.last)}). Vào ở giá mở cửa phiên kế tiếp, thoát ở giá đóng cửa sau 5/10/20 phiên, đã trừ phí, thuế, trượt giá. "So với nền" là chênh với mua mọi mã theo dõi cùng ngày. Chỉ kết luận khi đủ ${F.minN} lệnh.</div>
      <div class="tw"><table class="mt dtbl"><thead><tr><th>Nhóm tín hiệu</th><th>Sau</th><th>Số lệnh</th><th>TB mỗi lệnh</th><th>Thắng</th><th>So với nền</th><th>VN-Index cùng kỳ</th><th>Kết luận</th></tr></thead><tbody>`
      + ["mua", "gom", "dongtien", "all"].flatMap(k => { const cc = F.cats[k]; return cc ? F.horizons.map((hh, i) => { const x = cc.h[String(hh)]; return `<tr><td>${i === 0 ? "<b>" + esc(cc.name) + "</b>" : ""}</td><td>${hh} phiên</td><td>${x.n}</td><td class="${x.mean == null ? "" : zc(x.mean)}">${x.mean == null ? "–" : sp(x.mean, 2)}</td><td>${x.win == null ? "–" : (x.win * 100).toFixed(0) + "%"}</td><td class="${x.excess == null ? "" : zc(x.excess)}">${k === "all" || x.excess == null ? "–" : sp(x.excess, 2)}</td><td>${x.idx == null ? "–" : sp(x.idx, 2)}</td><td style="font-size:12px">${!x.n ? "chưa có" : !x.ok ? "chưa đủ mẫu" : k === "all" ? "nền" : x.excess > 0.005 ? "hơn nền" : x.excess < -0.005 ? "kém nền" : "ngang nền"}</td></tr>`; }) : []; }).join("") + `</tbody></table></div>`;
  }
  el.innerHTML = h;
}
document.addEventListener("click", e => {
  const t = e.target; if (!t || !t.classList) return;
  if (t.classList.contains("jrMode")) { PERF.mode = t.dataset.m; renderPerf(); perfAsk(); return; }
  if (t.classList.contains("jrDel")) { const a = jrLoad(PERF.mode).filter(x => String(x.id || "") !== t.dataset.id); jrSave(PERF.mode, a); renderPerf(); perfAsk(); return; }
  if (t.id === "jrAddBtn") {
    const d = $("jrD").value, sy = String($("jrS").value || "").trim().toUpperCase(), side = $("jrSide").value, q = Math.round(parseNum(String($("jrQ").value).replace(/\./g, ""))), px = parseNum($("jrP").value), msg = $("jrMsg");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^[A-Z0-9]{2,12}$/.test(sy) || !(q > 0) || !(px > 0)) { msg.textContent = "Kiểm tra ngày, mã, số cổ và giá (giá tính theo nghìn đồng, ví dụ 18,95)."; return; }
    if (d > vnToday()) { msg.textContent = "Ngày không được ở tương lai."; return; }
    if (side === "S") { const have = jrLoad(PERF.mode).reduce((a, x) => a + (x.s === sy && x.d <= d ? (x.side === "B" ? x.q : -x.q) : 0), 0); if (q > have) { msg.textContent = `Chỉ có ${Math.max(have, 0).toLocaleString("vi-VN")} cổ ${sy} trong sổ tại ngày này, không bán được ${q.toLocaleString("vi-VN")}.`; return; } }
    jrAdd(PERF.mode, {d, s: sy, side, q, p: px}); renderPerf(); return;
  }
  if (t.classList.contains("jrPaper")) { const sy = t.dataset.s, side = t.dataset.side, q = +t.dataset.q, px = +t.dataset.p;
    if (side === "S") { const have = jrLoad("paper").reduce((a, x) => a + (x.s === sy ? (x.side === "B" ? x.q : -x.q) : 0), 0); if (have <= 0) { toast("Sổ giả lập chưa có " + sy + " để bán. Hãy ghi lệnh mua giả lập trước."); return; } jrAdd("paper", {d: vnToday(), s: sy, side, q: Math.min(q, have), p: px}); }
    else jrAdd("paper", {d: vnToday(), s: sy, side, q, p: px});
    toast("Đã ghi vào sổ giả lập: " + (side === "B" ? "mua " : "bán ") + sy); return; }
});

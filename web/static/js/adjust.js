"use strict";
/* Điều chỉnh giá theo cổ tức, thưởng, chia tách. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- điều chỉnh giá (cổ tức, thưởng, chia tách, phát hành thêm) ---------------- */
S.adj = {};
function askAdj(sym) { const k = sym || S.sel, t = Date.now(); S.adjAsk = S.adjAsk || {}; if (t - (S.adjAsk[k] || 0) < 3000) return; S.adjAsk[k] = t; send({action: "adjust_get", symbol: k}); }
const PROP_ST = {
  pending: ["Cần bạn xem", "#f59e0b"], upcoming: ["Sắp tới", "#3b82f6"], auto: ["Đã tự áp dụng", "#22c55e"], applied: ["Bạn đã áp dụng", "#22c55e"],
  already: ["Có thể đã điều chỉnh sẵn", "#8b96a5"], dismissed: ["Đã bỏ qua", "#8b96a5"], new: ["Đang đối chiếu", "#8b96a5"],
};
const PROP_KIND = {cash: "Cổ tức tiền", stock: "Cổ phiếu thưởng", rights: "Quyền mua", split: "Chia/gộp cổ phiếu"};
const dmy = iso => iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4);
function propDesc(p) {
  const q = p.params || {};
  if (p.kind === "cash") return `${Math.round(q.vnd).toLocaleString("vi-VN")} đồng/cổ phiếu`;
  if (p.kind === "stock") return `${(+q.pct).toFixed(q.pct % 1 ? 1 : 0)}% cổ phiếu (100 cp nhận ${(+q.pct).toFixed(q.pct % 1 ? 1 : 0)} cp)`;
  if (p.kind === "split") return `1 cp thành ${(+q.ratio).toFixed(2).replace(/\.?0+$/, "")} cp`;
  return `${(+q.q).toFixed(2)} cp mới/cp cũ${q.price ? ", giá " + Math.round(q.price).toLocaleString("vi-VN") + "đ" : ", chưa rõ giá phát hành"}`;
}
function propCard(p) {
  const [lab, col] = PROP_ST[p.status] || PROP_ST.new, act = p.status === "pending" || p.status === "upcoming" || p.status === "already" || p.status === "new";
  return `<div class="adjCard" style="border-left-color:${col}"><div class="adjHead"><b>${dmy(p.date)}</b><span class="adjKind">${PROP_KIND[p.kind] || p.kind}</span><span class="adjSt" style="color:${col};border-color:${col}">${lab}</span><span class="adjConf" title="Mức tin cậy khi đọc tin">tin cậy ${p.confidence}</span></div>
    <div class="adjBody">${esc(propDesc(p))}${p.factor ? ` · hệ số <b>${(+p.factor).toFixed(4)}</b>` : ""} <span style="color:var(--mute)">· ngày hưởng quyền theo ${esc(p.basis)}</span></div>
    ${p.note ? `<div class="adjNote">${esc(p.note)}</div>` : ""}${(p.missing || []).length ? `<div class="adjNote">Lưu ý: ${esc(p.missing.join("; "))}.</div>` : ""}
    <div class="adjTitle">${p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a>` : esc(p.title)}</div>
    <div class="adjAct">${act ? `<button type="button" class="adjProp pri" data-op="apply" data-id="${p.id}">Áp dụng</button><button type="button" class="adjProp" data-op="dismiss" data-id="${p.id}">Bỏ qua</button>` : ""}${p.status === "dismissed" ? `<button type="button" class="adjProp" data-op="restore" data-id="${p.id}">Khôi phục</button>` : ""}</div></div>`;
}
function adjBox() {
  const a = S.adj[S.sel];
  if (!a) { askAdj(); return '<div class="mlbox"><div class="warn">Đang kiểm tra lịch sử giá…</div></div>'; }
  const sus = a.suspects || [], open = sus.filter(s => !s.handled), props = a.props || [];
  const need = props.filter(p => p.status === "pending").length, soon = props.filter(p => p.status === "upcoming").length;
  const ok = a.rawBars && !open.length, tone = !a.rawBars ? "#8b96a5" : open.length || need ? "#f59e0b" : "#22c55e";
  let h = `<div class="mlbox">`;
  h += `<div class="adjStatus" style="border-color:${tone}"><div class="adjBig" style="color:${tone}">${!a.rawBars ? "Chưa có lịch sử giá" : open.length ? `⚠ ${open.length} cú nhảy giá chưa được điều chỉnh` : need ? `● ${need} sự kiện từ tin cần bạn xem` : "✓ Chuỗi giá liền mạch"}</div>
    <div class="adjSub">${a.rawBars ? `${a.rawBars} phiên · ${a.events.length} sự kiện đang áp dụng${soon ? ` · ${soon} sự kiện sắp tới` : ""}` : "Cần có lịch sử giá để dò sự kiện."}${a.demo ? " · <b>chế độ demo không áp điều chỉnh</b>" : ""}</div></div>`;
  if (a.error) h += `<div class="warn" style="margin-top:8px">⚠ ${esc(a.error)}</div>`;
  h += `<div class="adjRow"><span>Sàn niêm yết</span><div class="seg">${["HOSE", "HNX", "UPCOM"].map(b => `<button type="button" class="adjBandB ${a.band === b ? "on" : ""}" data-b="${b}">${b}</button>`).join("")}</div><span class="adjHint">biên độ ±${a.bandPct}% · dùng để dò cú nhảy giá và tính Trần/Sàn</span></div>`;
  h += `<label class="adjRow adjAuto"><input type="checkbox" id="adjAuto" ${a.auto ? "checked" : ""}><span><b>Tự động áp dụng từ tin tức</b><span class="adjHint"> chỉ với cổ phiếu thưởng và chia tách, và chỉ khi giá gốc trong lịch sử thật sự có cú nhảy khớp hệ số. Cổ tức tiền và quyền mua luôn cần bạn bấm Áp dụng.</span></span></label>`;
  h += `<h4>Sự kiện từ tin tức</h4>`;
  const shown = props.filter(p => p.status !== "dismissed"), hidden = props.filter(p => p.status === "dismissed");
  h += shown.length ? shown.map(propCard).join("") : '<div class="adjEmpty">Chưa thấy tin về cổ tức, thưởng cổ phiếu, quyền mua hay chia tách của mã này. App đọc tin mỗi vài phút (cần bật tab Tin tức); tin phải nêu ngày giao dịch không hưởng quyền hoặc ngày đăng ký cuối cùng và có mã trong tiêu đề.</div>';
  if (hidden.length) h += `<details style="margin-top:6px"><summary style="cursor:pointer;color:var(--mute);font-size:12px">${hidden.length} đề xuất đã bỏ qua</summary>${hidden.map(propCard).join("")}</details>`;
  h += `<h4>Cú nhảy giá nghi vấn trong lịch sử</h4>`;
  h += !a.rawBars ? "" : !sus.length ? `<div class="adjEmpty">Không thấy cú nhảy vượt biên độ trong ${a.rawBars} phiên: DNSE có thể đã điều chỉnh sẵn, hoặc mã chưa có sự kiện lớn. <b>Cổ tức tiền nhỏ hơn biên độ (3–5%) không dò tự động được</b> vì lẫn với biến động thật; nếu mã có chia cổ tức, hãy nhập tay.</div>`
    : sus.map(s => { const big = Math.abs(s.gapOpen) >= Math.abs(s.gapClose), to = big ? s.open : s.close, g = big ? s.gapOpen : s.gapClose;
      return `<div class="adjCard" style="border-left-color:${s.handled ? "#22c55e" : "#f59e0b"}"><div class="adjHead"><b>${dmy(s.date)}</b><span class="adjKind">${s.prevClose.toFixed(2)} → ${to.toFixed(2)}</span><span class="${g < 0 ? "down" : "up"}" style="font-weight:700">${(g * 100).toFixed(1)}%</span><span class="adjConf">hệ số thô ${s.impliedFactor}</span>${s.handled ? '<span class="adjSt" style="color:var(--up);border-color:var(--up)">đã điều chỉnh</span>' : ""}</div>${s.handled ? "" : `<div class="adjAct"><button type="button" class="adjUse" data-d="${s.date}" data-f="${s.impliedFactor}">Nhập sự kiện</button></div>`}</div>`; }).join("")
      + `<div class="adjHint" style="margin-top:4px">Hệ số thô lấy từ giá nên lệch vài % so với hệ số thật; hãy dùng công thức chính xác ở phần "Thêm thủ công". Cú nhảy lớn cũng có thể do chọn sai sàn hoặc tin cực mạnh.</div>`;
  h += `<h4>Sự kiện đang áp dụng</h4>`;
  h += a.events.length ? `<div class="adjLine">${a.events.slice().reverse().map(e => `<div class="adjDot"><div class="adjHead"><b>${dmy(e.date)}</b><span class="adjKind">${esc(a.kinds[e.kind] || e.kind)}</span><span>hệ số <b>${e.factor}</b></span>${e.src === "news" ? '<span class="adjConf">từ tin tức</span>' : ""}<button type="button" class="adjDel" data-d="${e.date}" data-k="${e.kind}" style="margin-left:auto">Gỡ</button></div>${e.note ? `<div class="adjNote">${esc(e.note)}</div>` : ""}</div>`).join("")}</div>` : '<div class="adjEmpty">Chưa áp dụng sự kiện nào. Giá trong mọi phân tích là giá gốc của DNSE.</div>';
  h += `<details class="adjManual" ${S.adjOpen ? "open" : ""}><summary>Thêm thủ công</summary><div class="capin" style="flex-wrap:wrap;margin-top:8px"><label>Ngày giao dịch không hưởng quyền <input id="adjDate" type="date"></label>
    <label>Loại <select id="adjKind"><option value="cash">Cổ tức tiền</option><option value="stock">Cổ tức/thưởng cổ phiếu</option><option value="rights">Phát hành thêm (quyền mua)</option><option value="split">Chia/gộp cổ phiếu</option><option value="raw">Nhập hệ số trực tiếp</option></select></label>
    <label id="adjP1"><span id="adjL1">Tiền mặt mỗi cổ phiếu (đồng)</span> <input id="adjV1" type="text" inputmode="decimal" placeholder="vd 1000"></label>
    <label id="adjP2" hidden><span id="adjL2">Giá phát hành (đồng)</span> <input id="adjV2" type="text" inputmode="decimal"></label>
    <button type="button" id="adjAdd" class="pri">Áp dụng</button></div><div id="adjHelp" class="adjHint" style="margin-top:4px">Hệ số = (đóng cửa hôm trước − tiền mặt) ÷ đóng cửa hôm trước.</div></details>`;
  h += `<div class="disc">Điều chỉnh nhân giá các phiên trước ngày không hưởng quyền với hệ số; giá gốc trong cache giữ nguyên nên gỡ sự kiện là về nguyên trạng. Khối lượng không điều chỉnh. Tin tức có thể sai hoặc thiếu: đối chiếu với thông báo của công ty trước khi áp dụng sự kiện cần xác nhận.</div></div>`;
  return h;
}
const ADJ_FORM = {
  cash: ["Tiền mặt mỗi cổ phiếu (đồng)", "vd 1000 (tức 10%)", null, null, "Hệ số = (đóng cửa hôm trước − tiền mặt) ÷ đóng cửa hôm trước."],
  stock: ["Tỉ lệ cổ phiếu nhận thêm (%)", "vd 20 (20 cp mới cho 100 cp)", null, null, "Hệ số = 1 ÷ (1 + tỉ lệ)."],
  rights: ["Số cp mới cho 1 cp cũ", "vd 0,2", "Giá phát hành (đồng)", "vd 10000", "Giá lý thuyết sau quyền = (giá + tỉ lệ × giá phát hành) ÷ (1 + tỉ lệ)."],
  split: ["Mỗi 1 cp cũ thành bao nhiêu cp", "vd 2 (chia 2); 0,5 nếu gộp 2 thành 1", null, null, "Hệ số = 1 ÷ số cp mới."],
  raw: ["Hệ số (giá trước ngày đó nhân với)", "vd 0,833", null, null, "Dùng khi đã biết chính xác hệ số của sàn/công ty chứng khoán."],
};
function adjForm() {
  const k = $("adjKind").value, f = ADJ_FORM[k];
  $("adjL1").textContent = f[0]; $("adjV1").placeholder = f[1]; $("adjP2").hidden = !f[2]; if (f[2]) { $("adjL2").textContent = f[2]; $("adjV2").placeholder = f[3]; }
  $("adjHelp").textContent = f[4];
}
document.addEventListener("change", e => {
  if (e.target.id === "adjKind") adjForm();
  if (e.target.id === "adjAuto") send({action: "adjust_prop", symbol: S.sel, op: "auto", on: e.target.checked});
});
document.addEventListener("click", e => {
  const t = e.target;
  const bb = t.closest && t.closest(".adjBandB"); if (bb) { send({action: "adjust_band", symbol: S.sel, band: bb.dataset.b}); return; }
  if (t.classList && t.classList.contains("adjProp")) { send({action: "adjust_prop", symbol: S.sel, op: t.dataset.op, id: t.dataset.id}); return; }
  if (t.classList && t.classList.contains("adjUse")) { S.adjOpen = true; renderAna(true); $("adjDate").value = t.dataset.d; $("adjKind").value = "raw"; adjForm(); $("adjV1").value = t.dataset.f; $("adjDate").scrollIntoView({block: "center"}); return; }
  if (t.classList && t.classList.contains("adjDel")) { if (confirm("Gỡ sự kiện điều chỉnh ngày " + t.dataset.d + "?")) send({action: "adjust_del", symbol: S.sel, date: t.dataset.d, kind: t.dataset.k}); return; }
  if (t.id === "adjAdd") {
    const k = $("adjKind").value, date = $("adjDate").value, v1 = $("adjV1").value.trim(), v2 = $("adjV2").value.trim();
    if (!date || !v1) { toast("Cần nhập ngày và giá trị", "warn"); return; }
    const m = {action: "adjust_add", symbol: S.sel, date, kind: k === "raw" ? "other" : k, note: $("adjKind").selectedOptions[0].textContent + " " + v1};
    if (k === "raw") m.factor = parseFloat(v1.replace(",", ".")); else m.params = {vnd: v1, pct: v1, ratio: v1, q: v1, price: v2};
    send(m);
  }
});

"use strict";
/* Bảng giá theo dõi. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- bảng giá ---------------- */
function renderTable() {
  $("tbody").innerHTML = S.symbols.map(s => `<tr id="r-${esc(s)}" data-s="${esc(s)}">
    <td class="sym">${esc(s)}</td>
    ${["ref","ceil","floor","bid","offer","price","chg","pct","vol","high","low","score"].map(k => `<td data-k="${k}">–</td>`).join("")}
    <td class="rm"><button class="x" title="Xoá khỏi danh mục">×</button></td>
  </tr>`).join("");
  for (const s of S.symbols) { paintRow(s, null); paintScore(s); }
  markSel();
}

function setCell(tr, k, txt, cl) {
  const td = tr.querySelector(`[data-k="${k}"]`); if (!td) return null;
  if (td.textContent !== txt) td.textContent = txt;
  if (cl !== undefined) td.className = cl;
  return td;
}

/* Khi chưa có giá trực tiếp (ngoài giờ giao dịch) dùng giá đóng cửa phiên gần nhất từ lịch sử */
function lcOf(sym) { const r = S.rows[sym], c = S.scores[sym]; return r && r.price == null && c && c.lc ? c.lc : null; }
const lcCls = (lc) => lc.prev == null ? "" : lc.px > lc.prev ? "up" : lc.px < lc.prev ? "down" : "ref";
function paintRowOffline(sym, tr, lc) {
  const cl = lcCls(lc), chg = lc.prev == null ? null : lc.px - lc.prev;
  setCell(tr, "price", lc.px.toFixed(2), cl + " b");
  tr.querySelector('[data-k="price"]').title = "Giá đóng cửa phiên " + lc.date + " (chưa có giá trực tiếp)";
  setCell(tr, "chg", chg == null ? "–" : sgn(chg) + chg.toFixed(2), cl);
  setCell(tr, "pct", chg == null ? "–" : sgn(chg) + (chg / lc.prev * 100).toFixed(2) + "%", cl);
  setCell(tr, "vol", fv(lc.v)); setCell(tr, "high", lc.h.toFixed(2), ""); setCell(tr, "low", lc.l.toFixed(2), "");
  if (lc.ref != null) {   // TC/trần/sàn của chính phiên đang hiển thị (đóng cửa phiên liền trước làm tham chiếu)
    const t = `Tính từ giá đóng cửa phiên trước, biên độ ±${{HOSE: 7, HNX: 10, UPCOM: 15}[lc.band]}% (${lc.band}, ${lc.bandSrc}). Sai sàn thì đổi ở tab Điều chỉnh giá.`;
    for (const [k, v] of [["ref", lc.ref], ["ceil", lc.ceil], ["floor", lc.floor]]) { const td = setCell(tr, k, v.toFixed(2), k + " est"); if (td) td.title = t; }
  }
}
function paintRow(sym, prevPrice) {
  const r = S.rows[sym], tr = $("r-" + sym); if (!r || !tr) return;
  const d = S.cfg.priceDiv, pc = pcls(r, r.price);
  const chg = (r.price != null && r.ref != null) ? r.price - r.ref : null;
  const est = r.est ? " est" : "", et = r.est ? `Chưa nhận được dữ liệu sàn: tính từ giá đóng cửa ${r.est.basis}, biên độ ±${{HOSE: 7, HNX: 10, UPCOM: 15}[r.est.band]}% (${r.est.band}, ${r.est.src}). Sai sàn thì đổi ở tab Điều chỉnh giá.` : "";
  for (const [k, v] of [["ref", r.ref], ["ceil", r.ceil], ["floor", r.floor]]) { const td = setCell(tr, k, fp(v), k + est); if (td) td.title = et; }
  const b = r.bid[0], o = r.offer[0];
  setCell(tr, "bid", b ? fp(b[0]) : "–", b ? pcls(r, b[0]) : "");
  setCell(tr, "offer", o ? fp(o[0]) : "–", o ? pcls(r, o[0]) : "");
  const lc = lcOf(sym);
  if (lc) { paintRowOffline(sym, tr, lc); S.prev[sym] = null; return; }
  const sdy = staleDay(r), pt = setCell(tr, "price", fp(r.price) + (sdy ? " ⚠" : ""), pc + " b");
  pt.title = r.price != null ? "Khớp lần cuối: " + (r.time || "chưa rõ giờ") + (r.qty != null ? " · khối lượng " + Number(r.qty).toLocaleString("vi-VN") + " cp" : "") + ". Giá lấy từ lệnh khớp cuối cùng app nhận được ở bảng " + "chính (lô chẵn)." + (sdy ? " CẢNH BÁO: lệnh khớp này là của phiên " + sdy + ", app chưa nhận được giá hôm nay của mã này; hãy đối chiếu DNSE." : "") : "";
  setCell(tr, "chg", chg == null ? "–" : sgn(chg) + (chg / d).toFixed(2), pc);
  setCell(tr, "pct", chg == null || !r.ref ? "–" : sgn(chg) + (chg / r.ref * 100).toFixed(2) + "%", pc);
  setCell(tr, "vol", fv(r.vol));
  setCell(tr, "high", fp(r.high), pcls(r, r.high)); setCell(tr, "low", fp(r.low), pcls(r, r.low));
  if (pt && prevPrice != null && r.price != null && r.price !== prevPrice) {
    pt.classList.remove("fu", "fd"); void pt.offsetWidth; pt.classList.add(r.price > prevPrice ? "fu" : "fd");
  }
  S.prev[sym] = r.price;
}

function markSel() { document.querySelectorAll("#tbody tr").forEach(tr => tr.classList.toggle("sel", tr.dataset.s === S.sel)); }

$("tbody").addEventListener("click", e => {
  const tr = e.target.closest("tr"); if (!tr) return;
  if (e.target.classList.contains("x")) { send({action: "remove", symbol: tr.dataset.s}); return; }
  select(tr.dataset.s);
});
/* gợi ý mã khi gõ */
const SUG = {items: [], i: -1, t: null, seq: 0, q: ""};
function sugClose() { $("sug").hidden = true; $("addSym").setAttribute("aria-expanded", "false"); SUG.items = []; SUG.i = -1; }
function sugPaint() {
  const ul = $("sug"), q = $("addSym").value.trim();
  if (!q) { sugClose(); return; }
  let h = SUG.items.map((it, k) => {
    const have = S.symbols.includes(it.symbol);
    return `<li role="option" data-s="${esc(it.symbol)}" class="${k === SUG.i ? "on" : ""}${have ? " have" : ""}"><b>${esc(it.symbol)}</b><span class="nm">${esc(it.name)}</span><span class="sc2">${esc(it.sector)}${it.vn30 ? " · VN30" : ""}${have ? " · đã có" : ""}</span></li>`;
  }).join("");
  if (!SUG.items.length) h = `<div class="more">Không có gợi ý trong danh sách tham khảo.</div>`;
  if (/^[A-Za-z0-9]{2,12}$/.test(q) && !SUG.items.some(it => it.symbol === q.toUpperCase()))
    h += `<div class="more">Nhấn Enter để thêm mã <b>${esc(q.toUpperCase())}</b> (ngoài danh sách gợi ý)</div>`;
  ul.innerHTML = h; ul.hidden = false; $("addSym").setAttribute("aria-expanded", "true");
}
function sugAdd(sym) { send({action: "add", symbol: sym}); $("addSym").value = ""; sugClose(); }
$("addSym").addEventListener("input", () => {
  clearTimeout(SUG.t);
  const q = $("addSym").value.trim(); if (!q) { sugClose(); return; }
  SUG.t = setTimeout(async () => {
    const my = ++SUG.seq;
    try {
      const r = await fetch("/api/symbols?limit=8&q=" + encodeURIComponent(q)); const d = await r.json();
      if (my !== SUG.seq) return;
      SUG.q = q.toUpperCase(); SUG.items = Array.isArray(d) ? d : []; SUG.i = SUG.items.findIndex(it => !S.symbols.includes(it.symbol)); sugPaint();
    } catch (e) { SUG.items = []; sugPaint(); }
  }, 90);
});
$("addSym").addEventListener("keydown", e => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!SUG.items.length) return; e.preventDefault();
    SUG.i = (SUG.i + (e.key === "ArrowDown" ? 1 : -1) + SUG.items.length) % SUG.items.length; sugPaint();
  } else if (e.key === "Escape") sugClose();
});
$("sug").addEventListener("mousedown", e => { const li = e.target.closest("li"); if (li) { e.preventDefault(); sugAdd(li.dataset.s); } });
document.addEventListener("click", e => { if (!e.target.closest("#addForm")) sugClose(); });
$("addForm").addEventListener("submit", e => {
  e.preventDefault();
  const typed = $("addSym").value.trim().toUpperCase();
  const pick = !$("sug").hidden && SUG.q === typed && SUG.i >= 0 && SUG.items[SUG.i] ? SUG.items[SUG.i].symbol : null;
  const v = pick || typed; if (!v) return;
  sugAdd(v);
});

/* ---------------- chi tiết + sổ lệnh ---------------- */
function select(sym) {
  S.sel = sym; S.ana = null; S.cmp = null; clearTimeout(cmpTimer); markSel(); renderDetail(); loadHistory(); renderAna(); askAnalyze(); if (typeof renderSymBar === "function" && PAGE === "work") renderSymBar();
}

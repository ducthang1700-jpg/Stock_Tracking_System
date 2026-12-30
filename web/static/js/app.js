"use strict";
/* Khởi động, chuyển trang, cá nhân hóa, tìm mã. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- khởi động ---------------- */
setInterval(() => { $("clock").textContent = new Date().toLocaleTimeString("vi-VN"); }, 1000);
alBadge(); uiLoad(); applySize();
initChart();
connect();


/* ---------------- học máy tự chạy khi mở phân tích ---------------- */
S.mlAuto = {};
function mlAutoCheck() {
  const a = S.ana, sym = S.sel;
  if (!a || !sym || a.symbol !== sym || a.ml || a.mlBusy || S.mlAuto[sym]) return;
  if (!+prefLoad().mlAuto || document.body.classList.contains("viewer") || !S.symbols.includes(sym)) return;
  if (!["ov", "entry", "ml"].includes(S.tab)) return;
  if (Object.values(S.mlAuto).some(t => t && Date.now() - t < 240000)) return;   // mỗi lần chỉ một mã đang huấn luyện
  S.mlAuto[sym] = Date.now(); send({action: "ml_train", symbol: sym});
}
{ const _ra = renderAna; renderAna = function (k) { _ra(k); try { mlAutoCheck(); } catch (e) { /* bỏ qua */ } }; }

/* ---------------- tab trang + cá nhân hóa ---------------- */
const PAGE_KEY = "dnsePage", PREF_KEY = "dnsePrefs", PAGES = ["act", "mkt", "board", "pf", "pm", "perf", "work"];
const PAGE_NAME = {act: "Lệnh hôm nay", mkt: "Thị trường", board: "Bảng giá theo dõi", pf: "Danh mục của tôi", pm: "Quản trị danh mục", perf: "Nhật ký và hiệu suất", work: "Phân tích từng mã"};
const PREF_DEF = {start: "last", font: 0, buyFee: 0.15, sellFee: 0.15, tax: 0.1, mlAuto: 1};
function prefLoad() { try { return Object.assign({}, PREF_DEF, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return Object.assign({}, PREF_DEF); } }
function prefApply() {
  const p = prefLoad(); BUY_FEE = p.buyFee / 100; SELL_FEE = p.sellFee / 100; SELL_TAX = p.tax / 100;
  document.body.classList.toggle("bigfont", +p.font === 1);
}
function setPage(p, keep) {
  if (!PAGES.includes(p)) p = "act";
  PAGE = p; document.body.dataset.page = p;
  document.querySelectorAll("#pageNav [data-page]").forEach(b => b.classList.toggle("on", b.dataset.page === p));
  try { localStorage.setItem(PAGE_KEY, p); } catch (e) { /* bỏ qua */ }
  $("pageTitle").textContent = PAGE_NAME[p]; document.title = PAGE_NAME[p] + " · Thắng's Platform";
  if (p === "act" || p === "mkt") { const g = MK_GROUP[p]; if (!g.includes(MK.tab)) MK.tab = g[0]; MK.open = true; if (MK.tab === "sig") send({action: "sig_get"}); renderMarket(); }
  else if (p === "pf") renderPf();
  else if (p === "pm") renderPm();
  else if (p === "perf") perfOpen();
  else if (p === "work") { renderSymBar(); setTimeout(() => window.dispatchEvent(new Event("resize")), 30); }
  if (!keep) window.scrollTo(0, 0);
}
function pgSymSync() { const el = $("pgSym"); if (el) el.textContent = S.sel || ""; }
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("#pageNav [data-page]"); if (b) { setPage(b.dataset.page); return; }
  const g = e.target.closest && e.target.closest("[data-go]");
  if (g && !e.target.closest("button,input,select,a") && PAGE !== "work") setTimeout(() => { setPage("work"); pgSymSync(); }, 0);
  else if (g) setTimeout(pgSymSync, 0);
  if (e.target.id === "prefBtn" || e.target.id === "prefBtn2") {
    const p = prefLoad(), c = capLoad();
    $("pfStart").value = p.start; $("pfFont").value = String(p.font); $("pfMlAuto").value = String(p.mlAuto); $("pfCap").value = c.cap.toLocaleString("vi-VN"); $("pfRisk").value = c.risk; $("pfTot").value = c.tot;
    $("pfBuyFee").value = p.buyFee; $("pfSellFee").value = p.sellFee; $("pfTax").value = p.tax; $("prefDlg").showModal();
  } else if (e.target.id === "prefX") $("prefDlg").close();
  else if (e.target.id === "prefReset") { try { localStorage.removeItem(PREF_KEY); } catch (x) { /* bỏ qua */ } prefApply(); $("prefDlg").close(); renderMarket(); toast("Đã về cài đặt mặc định."); }
  else if (e.target.id === "prefSave") {
    const cap = Math.round(parseNum(String(($("pfCap").value || "")).replace(/\./g, ""))), rk = r2(parseNum($("pfRisk").value)), tt = r2(parseNum($("pfTot").value)), bf = parseNum($("pfBuyFee").value), sf = parseNum($("pfSellFee").value), tx = parseNum($("pfTax").value);
    if (!(cap > 0) || !(rk > 0 && rk <= 100) || !(tt > 0 && tt <= 100) || ![bf, sf, tx].every(x => x >= 0 && x < 5)) { toast("Kiểm tra lại vốn, % rủi ro, tổng rủi ro, phí và thuế."); return; }
    capSave({cap, risk: rk, tot: tt});
    try { localStorage.setItem(PREF_KEY, JSON.stringify({start: $("pfStart").value, font: +$("pfFont").value, mlAuto: +$("pfMlAuto").value, buyFee: bf, sellFee: sf, tax: tx})); } catch (x) { /* bỏ qua */ }
    prefApply(); $("prefDlg").close(); renderMarket(); toast("Đã lưu cài đặt cá nhân.");
  }
});
setTheme(document.documentElement.dataset.theme || "dark");
$("themeBtn").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"));
prefApply();
{ const p = prefLoad(); let st = p.start; if (st === "last") { try { st = localStorage.getItem(PAGE_KEY) || "act"; } catch (e) { st = "act"; } } setPage(st, true); }

/* ---------------- chọn mã ngay trong trang Phân tích ---------------- */
function renderSymBar() {
    const mine = Object.keys(posLoad()).filter(k => { const q = lotsFix(posLoad()[k]); return q && q.qty > 0; }), pr = pfRows();
  $("symMine").innerHTML = mine.length ? '<span class="lab">Mã của tôi</span>' + mine.map(k => { const v = S.scores[k] && S.scores[k].vz, p = pr[k], q = lotsFix(posLoad()[k]), pc = p && p.price != null && q && q.cost > 0 ? p.price / 1000 / q.cost - 1 : null;
    return `<button type="button" class="mineB ${k === S.sel ? "on" : ""}" data-s="${esc(k)}">${esc(k)}${v ? `<i>${v.sc}</i>` : ""}</button>`; }).join("") : "";
  pgSymSync();
}
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest(".mineB"); if (b) { select(b.dataset.s); renderSymBar(); } });
const SYMQ = {t: 0, seq: 0, items: [], i: -1};
function symResClose() { $("symRes").hidden = true; SYMQ.items = []; SYMQ.i = -1; }
function symGo(sym) {
  sym = String(sym || "").trim().toUpperCase(); if (!/^[A-Z0-9]{2,12}$/.test(sym)) return;
  $("symQ").value = ""; symResClose();
  if (S.symbols.includes(sym)) { select(sym); renderSymBar(); return; }
  if (document.body.classList.contains("viewer")) { toast("Tài khoản chỉ xem không thêm được mã mới."); return; }
  send({action: "add", symbol: sym}); toast("Đang thêm " + sym + "…");
  let n = 0; const t = setInterval(() => { if (S.symbols.includes(sym)) { clearInterval(t); select(sym); renderSymBar(); } else if (++n > 20) clearInterval(t); }, 300);
}
function symResPaint(q) {
  const box = $("symRes"), it = SYMQ.items;
  let h = it.map((x, k) => `<div data-s="${esc(x.symbol)}" class="${k === SYMQ.i ? "act" : ""}"><b>${esc(x.symbol)}</b><span>${esc(x.name || "")}</span><i>${S.symbols.includes(x.symbol) ? "đang theo dõi" : esc(x.sector || "")}</i></div>`).join("");
  if (/^[A-Za-z0-9]{2,12}$/.test(q) && !it.some(x => x.symbol === q.toUpperCase())) h += `<div data-s="${esc(q.toUpperCase())}"><b>${esc(q.toUpperCase())}</b><span>Mở / thêm mã này</span></div>`;
  box.innerHTML = h || '<div style="cursor:default;color:var(--mute)">Không có gợi ý.</div>'; box.hidden = false;
}
document.addEventListener("input", e => {
  if (e.target.id !== "symQ") return;
  clearTimeout(SYMQ.t); const q = e.target.value.trim(); if (!q) { symResClose(); return; }
  SYMQ.t = setTimeout(async () => {
    const my = ++SYMQ.seq;
    try { const r = await fetch("/api/symbols?limit=8&q=" + encodeURIComponent(q)), d = await r.json(); if (my !== SYMQ.seq) return; SYMQ.items = Array.isArray(d) ? d : []; }
    catch (x) { SYMQ.items = []; }
    SYMQ.i = SYMQ.items.length ? 0 : -1; symResPaint(q);
  }, 120);
});
document.addEventListener("keydown", e => {
  if (e.target.id !== "symQ") return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (!SYMQ.items.length) return; e.preventDefault(); SYMQ.i = (SYMQ.i + (e.key === "ArrowDown" ? 1 : -1) + SYMQ.items.length) % SYMQ.items.length; symResPaint(e.target.value.trim()); }
  else if (e.key === "Enter") { e.preventDefault(); const x = SYMQ.items[SYMQ.i]; symGo(x ? x.symbol : e.target.value); }
  else if (e.key === "Escape") symResClose();
});
document.addEventListener("click", e => {
  const r = e.target.closest && e.target.closest("#symRes div[data-s]"); if (r) { symGo(r.dataset.s); return; }
  if (!e.target.closest("#symFind")) symResClose();
});

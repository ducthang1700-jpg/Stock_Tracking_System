"use strict";
/* Đồng bộ dữ liệu cá nhân với máy chủ. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- dữ liệu cá nhân lưu trên máy chủ ---------------- */
const PSTORE = {dnsePos: "pos", dnseFund: "fund", dnseAlerts: "alerts", dnseAlertLog: "alertLog", dnseCap: "cap", dnseStrat: "strat", dnseJournal: "journal", dnsePaper: "paper"};
const PSTORE_NAME = {pos: "Giá vốn và các lô mua", fund: "Chỉ số cơ bản", alerts: "Cảnh báo", alertLog: "Lịch sử cảnh báo", cap: "Vốn và mức rủi ro mỗi lần", strat: "Cài đặt chiến lược", journal: "Nhật ký giao dịch", paper: "Giao dịch giả lập"};
S.sync = {ready: false, state: "off", at: 0, user: "", pend: {}, tid: null, data: {}, confirm: null};
function dirtyGet() { try { return JSON.parse(localStorage.getItem("dnseDirty") || "{}") || {}; } catch (e) { return {}; } }
function dirtySet(key, on) { const d = dirtyGet(); if (on) d[key] = Date.now(); else delete d[key]; try { localStorage.setItem("dnseDirty", JSON.stringify(d)); } catch (e) { /* bỏ qua */ } }
function pstore(k, v) {
  try { localStorage.setItem(k, v); } catch (e) { /* trình duyệt chặn lưu cục bộ: vẫn gửi lên máy chủ */ }
  const key = PSTORE[k]; if (!key) return;
  dirtySet(key, true);   // đánh dấu "chưa gửi lên máy chủ" trong trình duyệt: nếu tải lại trang trước khi gửi xong thì bản trong trình duyệt vẫn thắng
  if (!S.sync.ready) return;
  S.sync.pend[key] = v; S.sync.state = "saving"; updSync(); clearTimeout(S.sync.tid); S.sync.tid = setTimeout(syncFlush, 1000);
}
function syncFlush() { const p = S.sync.pend; S.sync.pend = {}; for (const [key, value] of Object.entries(p)) send({action: "store_set", key, value, ts: Date.now()}); }
function updSync() {
  const b = $("dataBtn"); if (!b) return; const st = S.sync.state;
  b.dataset.st = st; b.title = st === "ok" ? "Dữ liệu cá nhân đã lưu trên máy chủ" : st === "saving" ? "Đang lưu lên máy chủ…" : st === "err" ? "Chưa lưu được lên máy chủ" : "Chưa kết nối máy chủ";
  if ($("dataDlg").open) renderDataDlg();
}
function storeLoaded(m) {
  const inv = Object.fromEntries(Object.entries(PSTORE).map(([a, b]) => [b, a])), changed = [], up = [];
  S.sync.user = m.user;
  for (const key of Object.keys(inv)) {
    if (S.sync.pend[key]) continue;   // đang có thay đổi chưa gửi: không ghi đè bằng bản cũ của máy chủ
    const lk = inv[key], srv = m.data[key]; let loc = null; try { loc = localStorage.getItem(lk); } catch (e) { /* bỏ qua */ }
    if (loc && dirtyGet()[key]) { up.push([key, loc]); continue; }   // lần sửa trước chưa kịp gửi (đóng/tải lại trang): bản trong trình duyệt là bản mới nhất
    if (srv) { const sv = JSON.stringify(srv.v); if (loc !== sv) { try { if (loc && !m.imported) localStorage.setItem("dnseLocalBak_" + lk, loc); localStorage.setItem(lk, sv); } catch (e) { /* bỏ qua */ } changed.push(key); } }
    else if (loc && loc !== "[]" && loc !== "{}" && loc !== "null") up.push([key, loc]);
  }
  S.sync.ready = true; S.sync.data = m.data;
  for (const [key, value] of up) send({action: "store_set", key, value, ts: Date.now()});   // lần đầu: chuyển dữ liệu đang có trong trình duyệt lên máy chủ
  if (changed.length) {
    S.al = alLoad(); S.alLog = (() => { try { return JSON.parse(localStorage.getItem("dnseAlertLog") || "[]"); } catch (e) { return []; } })(); stratLoad();
    alBadge(); if ($("alDlg").open) alRender(); renderAna(true); applyOverlay(); renderPf();
    toast(m.imported ? "Đã nhập dữ liệu: " + m.imported.map(k => PSTORE_NAME[k]).join(", ") : "Đã tải dữ liệu cá nhân từ máy chủ: " + changed.map(k => PSTORE_NAME[k]).join(", "), "info");
  }
  S.sync.state = "ok"; S.sync.at = Date.now(); updSync();
}
function renderDataDlg() {
  const st = S.sync, d = st.data || {}, cnt = (k) => { const v = d[k] && d[k].v; return !v ? "–" : Array.isArray(v) ? v.length + " mục" : Object.keys(v).length + " mục"; };
  const when = st.at ? new Date(st.at).toLocaleTimeString("vi-VN") : "–";
  $("dataBody").innerHTML = `<p style="margin:0 0 8px;font-size:13px;line-height:1.5">Dữ liệu cá nhân được lưu trên máy chủ chạy app, riêng cho <b>${st.user && st.user !== "_local" ? esc(st.user) : "máy này (chưa bật đăng nhập)"}</b>, nên đổi máy hoặc xóa dữ liệu trình duyệt không làm mất. Máy chủ giữ thêm 7 bản sao lưu theo ngày trong <code>data/user/_bak</code>.</p>
    <div class="dtState ${st.state}">${st.state === "ok" ? "✓ Đã đồng bộ lúc " + when : st.state === "saving" ? "Đang lưu…" : st.state === "err" ? "⚠ Chưa lưu được lên máy chủ" : "Chưa kết nối máy chủ"}</div>
    <table class="mt fx s4" style="margin:8px 0"><tbody>${Object.entries(PSTORE_NAME).map(([k, n]) => `<tr><td>${n}</td><td>${cnt(k)}</td></tr>`).join("")}</tbody></table>
    <div class="dtAct"><button type="button" id="dtExp">Xuất tệp JSON</button><label class="dtFile">Nhập từ tệp JSON<input type="file" id="dtImp" accept="application/json,.json" hidden></label></div>
    ${st.confirm ? `<div class="warn" style="margin-top:8px">Nhập sẽ ghi đè các mục có trong tệp <b>${esc(st.confirm.name)}</b> (${st.confirm.keys.map(k => PSTORE_NAME[k]).join(", ")}). Các mục khác giữ nguyên.<div class="dtAct" style="margin-top:6px"><button type="button" class="pri" id="dtOk">Xác nhận nhập</button><button type="button" id="dtNo">Hủy</button></div></div>` : ""}
    <p style="margin:10px 0 0;font-size:12px;color:var(--mute);line-height:1.5">Hai máy cùng sửa một lúc thì bản lưu sau cùng thắng. Khi tải dữ liệu từ máy chủ về trình duyệt, bản cũ trong trình duyệt được giữ tạm dưới tên <code>dnseLocalBak_*</code>. Tệp xuất ra chứa giá vốn và cảnh báo của bạn, hãy cất cẩn thận. Không chứa API key.</p>`;
}
document.addEventListener("click", e => {
  const t = e.target;
  if (t.id === "dataBtn") { renderDataDlg(); $("dataDlg").showModal(); send({action: "store_get"}); return; }
  if (t.id === "dataClose") { $("dataDlg").close(); return; }
  if (t.id === "dtExp") { send({action: "store_export"}); return; }
  if (t.id === "dtNo") { S.sync.confirm = null; renderDataDlg(); return; }
  if (t.id === "dtOk" && S.sync.confirm) { send({action: "store_import", data: S.sync.confirm.blob}); S.sync.confirm = null; renderDataDlg(); }
});
document.addEventListener("change", e => {
  if (e.target.id !== "dtImp" || !e.target.files[0]) return;
  const f = e.target.files[0], rd = new FileReader();
  rd.onload = () => { try { const blob = JSON.parse(rd.result); const keys = Object.keys(blob.data || {}).filter(k => PSTORE_NAME[k]); if (blob.app !== "dnse-board" || !keys.length) throw new Error("x"); S.sync.confirm = {name: f.name, blob, keys}; } catch (err) { toast("Tệp không đúng định dạng của Thắng's Platform.", "error"); } renderDataDlg(); };
  rd.readAsText(f); e.target.value = "";
});
function downloadBlob(blob, name) { const a = document.createElement("a"), u = URL.createObjectURL(new Blob([JSON.stringify(blob, null, 1)], {type: "application/json"})); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }

function alLoad() { try { const a = JSON.parse(localStorage.getItem("dnseAlerts") || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function alSave() { pstore("dnseAlerts", JSON.stringify(S.al)); pstore("dnseAlertLog", JSON.stringify(S.alLog.slice(0, 60))); }
S.al = alLoad(); S.alLog = (() => { try { return JSON.parse(localStorage.getItem("dnseAlertLog") || "[]"); } catch (e) { return []; } })();
const vnToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);   // ngày theo giờ Việt Nam
function alState(a) {
  const t = vnToday();
  if (a.fired && !a.repeat) return "Đã kích hoạt";
  if (a.end && t > a.end) return "Hết hạn";
  if (a.start && t < a.start) return "Chờ đến " + a.start;
  return "Đang theo dõi";
}
function alValue(a) {   // giá trị hiện tại dùng để so
  const r = S.rows[a.sym], d = S.cfg.priceDiv || 1; if (!r) return null;
  if (a.kind.startsWith("price")) return r.price != null ? r.price / d : null;
  if (a.kind.startsWith("pct")) return r.price != null && r.ref ? (r.price / r.ref - 1) * 100 : null;
  const c = S.scores[a.sym]; return c && c.s != null ? c.s : null;
}
const entryNow = sy => { const v = S.scores[sy] && S.scores[sy].vz; return !!(v && v.entry); };
function alCheck(sym) {
  const now = Date.now(); let changed = false;
  for (const a of S.al) {
    if (sym && a.sym !== sym && a.sym !== "*") continue;
    if (alState(a) !== "Đang theo dõi") continue;
    if (a.kind === "entry") {   // báo khi mã MỚI đạt điểm vào đẹp; mỗi mã nghỉ 4 giờ giữa hai lần báo
      a.seen = a.seen || {}; a.lastBy = a.lastBy || {};
      for (const sy of (a.sym === "*" ? (sym ? [sym] : S.symbols) : [a.sym])) {
        if (!S.scores[sy] || !S.scores[sy].vz) continue;
        if (!entryNow(sy)) { if (a.seen[sy]) { a.seen[sy] = false; changed = true; } continue; }
        if (a.seen[sy]) continue;
        a.seen[sy] = true; changed = true;
        if (a.lastBy[sy] && now - a.lastBy[sy] < 4 * 3600e3) continue;
        a.lastBy[sy] = now; a.fired = true; const v = S.scores[sy].vz;
        alFire({sym: sy}, `điểm vào hợp lý, lợi nhuận cao: +${v.up}% tới kháng cự ${v.res.toFixed(2)}, rủi ro -${v.dn}% (cắt lỗ ${v.stop.toFixed(2)}), lời/lỗ 1:${v.rr.toFixed(1)}, điểm ${v.sc}`);
      }
      continue;
    }
    const v = alValue(a); if (v == null) continue;
    let hit = false, msg = "";
    if (a.kind === "zone") {
      const z = zoneOf(v); if (a.zone == null) { a.zone = z; changed = true; continue; }
      if (z !== a.zone) { hit = true; msg = `điểm ${v > 0 ? "+" : ""}${Math.round(v)}: từ "${a.zone}" sang "${z}"`; a.zone = z; }
    } else {
      const th = a.val;
      hit = {price_ge: v >= th, price_le: v <= th, pct_ge: v >= th, pct_le: v <= -th, score_ge: v >= th, score_le: v <= th}[a.kind];
      if (hit) msg = AL_KINDS[a.kind][2](th) + ` (hiện ${a.kind.startsWith("pct") ? v.toFixed(2) + "%" : v.toFixed(a.kind.startsWith("price") ? 2 : 0)})`;
    }
    if (!hit) continue;
    if (a.repeat && a.last && now - a.last < 30 * 60e3) continue;   // lặp lại: nghỉ 30 phút giữa hai lần
    a.last = now; a.fired = true; changed = true; alFire(a, msg);
  }
  if (changed) { alSave(); if ($("alDlg").open) alRender(); alBadge(); }
}
function alFire(a, msg) {
  const text = `${a.sym}: ${msg}`; S.alLog.unshift({t: Date.now(), sym: a.sym, text});
  const box = $("alertStack"), d = document.createElement("div"); d.className = "alItem";
  d.innerHTML = `<b>🔔 ${esc(a.sym)}</b> ${esc(msg)}<button type="button" class="alX" title="Đóng">✕</button>`;
  d.querySelector(".alX").onclick = () => d.remove(); d.onclick = e => { if (e.target.className !== "alX") select(a.sym); };
  box.prepend(d); setTimeout(() => d.remove(), 120000);
  try { if ("Notification" in window && Notification.permission === "granted") new Notification("Thắng's Platform · " + a.sym, {body: msg}); } catch (e) { /* bỏ qua */ }
  try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.value = 0.08; o.start(); o.stop(c.currentTime + 0.25); } catch (e) { /* bỏ qua */ }
}
function alBadge() { const n = S.al.filter(a => alState(a) === "Đang theo dõi").length; $("alBtn").textContent = "Cảnh báo" + (n ? ` (${n})` : ""); }
function alRender() {
  const syms = S.symbols, sel = (S.symbols.includes($("alSym").value) ? $("alSym").value : S.sel);   // giữ mã đang chọn trong form
  $("alSym").innerHTML = `<option value="*" ${$("alSym").value === "*" ? "selected" : ""}>Tất cả mã theo dõi (chỉ cho cảnh báo điểm vào)</option>` + syms.map(s => `<option ${s === sel && $("alSym").value !== "*" ? "selected" : ""}>${s}</option>`).join("");
  alFormSync();
  $("alList").innerHTML = S.al.length ? `<table class="mt fx s4"><thead><tr><th>Mã</th><th>Điều kiện</th><th>Hiệu lực</th><th>Trạng thái</th><th></th></tr></thead><tbody>${S.al.map(a => `<tr><td><b>${a.sym === "*" ? "Tất cả" : esc(a.sym)}</b></td><td>${esc(AL_KINDS[a.kind][0])} ${a.kind === "zone" || a.kind === "entry" ? "" : a.val + (AL_KINDS[a.kind][1] || "")}${a.repeat ? " · lặp" : ""}</td><td>${a.start || "ngay"} → ${a.end || "không hết hạn"}</td><td class="${alState(a) === "Đang theo dõi" ? "up" : "ref"}">${alState(a)}</td><td style="white-space:nowrap"><button type="button" class="alDel" data-id="${a.id}" style="font-size:12px">Xóa</button></td></tr>`).join("")}</tbody></table>` : '<div style="color:var(--mute);font-size:12px">Chưa có cảnh báo nào.</div>';
  $("alLog").innerHTML = S.alLog.length ? S.alLog.slice(0, 15).map(l => `<div style="font-size:12px;margin:2px 0"><span style="color:var(--mute)">${new Date(l.t).toLocaleString("vi-VN")}</span> ${esc(l.text)}</div>`).join("") : '<div style="color:var(--mute);font-size:12px">Chưa có cảnh báo nào được kích hoạt.</div>';
}
function alFormSync() { const k = $("alKind").value; $("alValWrap").hidden = k === "zone" || k === "entry"; $("alUnit").textContent = AL_KINDS[k][1] || ""; }
function openAlerts(sym) { if (sym && S.symbols.includes(sym)) $("alSym").value = sym; alRender(); $("alDlg").showModal(); try { if ("Notification" in window && Notification.permission === "default") Notification.requestPermission(); } catch (e) { /* bỏ qua */ } }
document.addEventListener("change", e => { if (e.target.id === "alKind") alFormSync(); });
document.addEventListener("click", e => {
  const t = e.target;
  if (t.id === "alBtn") { openAlerts(S.sel); return; }
  if (t.id === "alClose") { $("alDlg").close(); return; }
  if (t.id === "alAdd") {
    const kind = $("alKind").value, val = parseFloat(String($("alVal").value).replace(",", ".")), sym = $("alSym").value, start = $("alStart").value, end = $("alEnd").value;
    if (sym === "*" && kind !== "entry") { $("alErr").textContent = "Chọn một mã cụ thể (\"Tất cả mã\" chỉ dùng cho cảnh báo điểm vào)."; return; }
    if (kind !== "zone" && kind !== "entry" && !(val >= 0)) { $("alErr").textContent = "Cần nhập giá trị hợp lệ."; return; }
    if (kind.startsWith("pct") && val <= 0) { $("alErr").textContent = "Nhập phần trăm dương (vd 5)."; return; }
    if (start && end && end < start) { $("alErr").textContent = "Ngày hết hạn phải sau ngày bắt đầu."; return; }
    if (end && end < vnToday()) { $("alErr").textContent = "Ngày hết hạn đã qua."; return; }
    $("alErr").textContent = "";
    S.al.push({id: Date.now() + "" + Math.floor(Math.random() * 1000), sym, kind, val: kind === "zone" || kind === "entry" ? null : val, start: start || "", end: end || "", repeat: kind === "entry" ? true : $("alRepeat").checked, seen: kind === "entry" ? Object.fromEntries((sym === "*" ? S.symbols : [sym]).map(x => [x, entryNow(x)])) : undefined, zone: kind === "zone" ? zoneOf(S.scores[sym] && S.scores[sym].s) : null});
    alSave(); alRender(); alBadge(); alCheck(sym); return;
  }
  if (t.classList && t.classList.contains("alDel")) { S.al = S.al.filter(a => a.id !== t.dataset.id); alSave(); alRender(); alBadge(); }
});
setInterval(() => { alBadge(); if ($("alDlg").open) alRender(); }, 30000);

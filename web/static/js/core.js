"use strict";
/* Trạng thái chung, tiện ích định dạng, WebSocket, thanh trạng thái và chỉ số. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

const $ = id => document.getElementById(id);
const S = {rows:{}, symbols:[], indexes:{}, cfg:{priceDiv:1, resolutions:["1","5","15","1H","1D"], mode:"live"},
           sel:null, res:"1", prev:{}, account:{}, status:{state:"starting", msg:""}, scores:{}, ana:null, anaAt:0, mlProg:{}, ov:{fib:true, wy:true, plan:true, fc:true}, userRes:false, mode:"candle", rg:125, cmp:null, cmpHide:{}, tab:"ov", size:"m"};
const D = {initiated:false, autoShown:false, envInit:false};   // trạng thái hộp thoại kết nối
const RES_LABEL = {"1":"1 phút","5":"5 phút","15":"15 phút","1H":"1 giờ","1D":"Ngày"};
const TZ_OFF = -new Date().getTimezoneOffset() * 60;   // hiển thị theo giờ máy bạn
let ws, retry = 0, chart, cSeries, vSeries, cmpTimer = null, cmpLines = [];
const UIK = "dnseUI";
function uiLoad() { try { const u = JSON.parse(localStorage.getItem(UIK) || "{}"); if (u.tab) S.tab = u.tab; if (u.size) S.size = u.size; if (u.rg) S.rg = u.rg; if (u.ind) Object.assign(S.ind, u.ind); } catch (e) { /* bỏ qua */ } }
function uiSave() { try { localStorage.setItem(UIK, JSON.stringify({tab: S.tab, size: S.size, rg: S.rg, ind: S.ind})); } catch (e) { /* bỏ qua */ } }
const SIZES = {s: 420, m: 560, l: 760};

/* ---------------- nền sáng / tối ---------------- */
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "#888888";
const chartTheme = () => ({layout: {background: {color: "transparent"}, textColor: cssVar("--mute"), fontFamily: "Inter, system-ui, sans-serif"}, grid: {vertLines: {color: cssVar("--rule")}, horzLines: {color: cssVar("--rule")}},
  timeScale: {borderColor: cssVar("--line")}, rightPriceScale: {borderColor: cssVar("--line")}});
/* Bản demo công khai: đặt sẵn một danh mục mẫu trong trình duyệt của người xem (không gửi lên máy chủ). */
function demoSeed() {
  if (!S.cfg.publicDemo) return;
  try {
    if (localStorage.getItem("dnseDemoSeed")) return; localStorage.setItem("dnseDemoSeed", "1");
    const p = {}; for (const [k, q, x] of [["SSI", 1000, 0.94], ["HPG", 1500, 1.03], ["FPT", 300, 0.9]]) { const r = S.rows[k]; const px = r && (r.price ?? r.ref); if (px != null) p[k] = {cost: +(px / S.cfg.priceDiv * x).toFixed(2), qty: q}; }
    if (!localStorage.getItem("dnsePos")) localStorage.setItem("dnsePos", JSON.stringify(p));
    if (!localStorage.getItem("dnseCap")) localStorage.setItem("dnseCap", JSON.stringify({cap: 200000000, risk: 1, tot: 5}));
  } catch (e) { /* bỏ qua */ }
}
function setTheme(t) {
  document.documentElement.dataset.theme = t; $("themeLb").textContent = t === "light" ? "Nền tối" : "Nền sáng";
  try { localStorage.setItem("dnseTheme", t); } catch (e) { /* bỏ qua */ }
  if (typeof chart !== "undefined" && chart) chart.applyOptions(chartTheme());
  if (typeof IX !== "undefined" && IX.chart) IX.chart.applyOptions(chartTheme());
  if (S.mode === "cmp" && S.cmp) drawCompare();
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fp = v => v == null ? "–" : (v / S.cfg.priceDiv).toFixed(2);
const fv = v => v == null ? "–" : Math.round(v).toLocaleString("vi-VN");
const sgn = n => n > 0 ? "+" : "";

function pcls(r, p) {
  if (p == null || r.ref == null) return "";
  if (r.ceil != null && p >= r.ceil) return "ceil";
  if (r.floor != null && p <= r.floor) return "floor";
  if (p > r.ref) return "up";
  if (p < r.ref) return "down";
  return "ref";
}

/* ---------------- kết nối ---------------- */
function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
  ws.onopen = () => { retry = 0; for (const t of sendQ.splice(0)) ws.send(t); };
  ws.onclose = ev => {
    if (ev && ev.code === 4401) { location.href = "/login"; return; }   // chưa đăng nhập hoặc phiên hết hạn
    setStatus({state: "off", msg: "Mất kết nối tới máy chủ cục bộ, đang thử lại…"});
    setTimeout(connect, Math.min(1000 * 2 ** retry++, 10000));
  };
  ws.onmessage = e => handle(JSON.parse(e.data));
}

function handle(m) {
  if (m.type === "perf") { PERF.data[m.mode === "paper" ? "paper" : "real"] = m; if (PAGE === "perf") renderPerf(); return; }
  if (m.type === "mvin") { MV.d = m; if (MK.tab === "vin" && MK.open) renderMarket(); return; }
  if (m.type === "zones") { S.zones[m.symbol] = m.z; if (m.symbol === S.sel && S.tab === "zone") renderAna(true); return; }
  if (m.type === "mflow") { MF.d = m; if (MK.tab === "mflow" && MK.open) renderMarket(); return; }
  if (m.type === "fwd") { PERF.fwd = m; if (PAGE === "perf") renderPerf(); return; }
  if (m.type === "sig") { S.sig = m; S.sigRun = !!m.running; if (MK.tab === "sig") renderMarket(); return; }
  if (m.type === "sigprog") { S.sigProg = m; if (MK.tab === "sig") renderMarket(); return; }
  if (m.type === "sflow") { S.sf[m.symbol] = m; if (m.symbol === S.sel && S.tab === "sf") renderAna(true); return; }
  if (m.type === "store") { storeLoaded(m); return; }
  if (m.type === "store_ack") { if (m.key && !S.sync.pend[m.key]) dirtySet(m.key, false);  S.sync.state = Object.keys(S.sync.pend).length ? "saving" : "ok"; S.sync.at = Date.now(); updSync(); return; }
  if (m.type === "store_export") { downloadBlob(m.blob, `dnse-board-${(S.sync.user || "local").replace(/^_/, "")}-${vnToday().replace(/-/g, "")}.json`); return; }
  if (m.type === "me") {
    document.body.classList.toggle("viewer", m.role !== "admin"); if (MK.tab === "sig") send({action: "sig_get"});
    const w = $("who"); w.hidden = !m.auth;
    if (m.auth) w.innerHTML = `<span title="${m.role === "admin" ? "Toàn quyền" : "Chỉ xem: không đổi key, danh mục, điều chỉnh giá"}">${esc(m.name)} · ${m.role === "admin" ? "admin" : "chỉ xem"}</span><form method="post" action="/logout" style="display:inline"><button type="submit">Đăng xuất</button></form>`;
    send({action: "store_get"});
    return;
  }
  if (m.type === "snapshot") {
    S.cfg = m.config; document.body.classList.toggle("demo", !!S.cfg.publicDemo); S.account = m.account || {}; S.symbols = m.symbols; S.rows = m.rows; S.indexes = m.indexes; S.scores = m.scores || {}; demoSeed();
    S.prev = {}; for (const s of S.symbols) S.prev[s] = (S.rows[s] || {}).price;
    setStatus(m.status); buildResBar(); renderIndexes(); renderTable(); renderMarket(); renderPf(); if (PAGE === "pm") renderPm();
    if (!S.sel || !S.symbols.includes(S.sel)) select(S.symbols[0] || null); else { renderDetail(); loadHistory(); renderAna(); askAnalyze(); }
  } else if (m.type === "status") {
    S.account = m.account || S.account; setStatus(m.status);
  } else if (m.type === "tick") {
    for (const r of m.rows) {
      const old = (S.rows[r.symbol] || {}).price;
      S.rows[r.symbol] = r;
      paintRow(r.symbol, old);
      if (r.symbol === S.sel) renderDetail();
    }
    for (const i of m.indexes) { S.indexes[i.name] = i; }
    mkSoon(); pfSoon(); if (m.tape && m.tape.length) tapeIn(m.tape);
    for (const r of m.rows) alCheck(r.symbol);
    if (m.indexes.length) { renderIndexes(); if ($("idxDlg").open) $("idxHead").innerHTML = idxHeadHtml(); }
    for (const c of m.candles) if (c.symbol === S.sel && c.res === S.res) pushCandle(c.candle);
  } else if (m.type === "scores") {
    Object.assign(S.scores, m.scores); mkSoon(); for (const k of Object.keys(m.scores)) alCheck(k);
    for (const s of Object.keys(m.scores)) { paintScore(s); paintRow(s, null); }
    if (S.sel && m.scores[S.sel]) { renderDetail(); if (S.res === "1D" && lcOf(S.sel) && !S.chartHas) loadHistory(); }
    if (S.sel && m.scores[S.sel] && Date.now() - S.anaAt > 10000) askAnalyze();
  } else if (m.type === "mlprogress") {
    S.mlProg[m.symbol] = m;
    if (m.symbol === S.sel) { const el = $("mlProg"); if (el) el.outerHTML = mlProgHtml(m); }
  } else if (m.type === "analysis") {
    if (m.symbol === S.sel) {
      if (!m.plan && S.ana && S.ana.symbol === m.symbol) for (const k of ["plan", "bt", "patterns", "council", "sector", "risk", "trade", "reco"]) if (m[k] === undefined) m[k] = S.ana[k];   // tin nhắn ML không kèm kế hoạch
      if (!m.mlBusy) delete S.mlProg[m.symbol];
      S.ana = m; S.anaAt = Date.now(); renderAna();
    }
  } else if (m.type === "adjust_new") {
    for (const sy of m.syms) { delete (S.adj || {})[sy]; delete S.adjAsk?.[sy]; }
    if (m.syms.includes(S.sel)) { askAdj(); }
    if (m.auto && m.auto.length) { toast("Đã tự điều chỉnh giá cho " + m.auto.join(", ") + " theo tin tức (xem tab Điều chỉnh giá)", "info"); for (const sy of m.auto) { delete S.daily[sy]; if (sy === S.sel) { S.ctx = null; send({action: "history", symbol: S.sel, res: S.res}); if (S.res !== "1D") send({action: "history", symbol: S.sel, res: "1D"}); askAnalyze(); } } }
    else if (m.added) toast("Có sự kiện cổ tức/thưởng/chia tách mới cho " + m.syms.join(", ") + " (tab Điều chỉnh giá)", "info");
  } else if (m.type === "adjust") {
    S.adj[m.symbol] = m;
    if (m.changed) { delete S.daily[m.symbol]; S.ctx = null; if (m.symbol === S.sel) { send({action: "history", symbol: S.sel, res: S.res}); if (S.res !== "1D") send({action: "history", symbol: S.sel, res: "1D"}); askAnalyze(); } }
    if (m.symbol === S.sel && S.tab === "adj" && S.ana) { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); renderAna(true); }
  } else if (m.type === "tapehist") {
    const cur = S.tape[m.symbol] || []; S.tape[m.symbol] = m.rows.concat(cur.filter(e => !m.rows.length || e.t > m.rows[m.rows.length - 1].t)).slice(-250);
    if (m.symbol === S.sel && S.tab === "tape") tapeRender();
  } else if (m.type === "fhist") {
    S.fhist[m.symbol] = m; if (m.symbol === S.sel && S.tab === "flow" && S.ana) renderAna();
  } else if (m.type === "newsview") {
    S.news[m.symbol || ""] = m; if (m.symbol === S.sel && S.ana) { if (["news", "ov", "entry"].includes(S.tab)) renderAna(); else renderTabs(); }
  } else if (m.type === "news_new") {
    newsToast(m.items, m.mine || m.total); if (S.sel) askNews(true);
  } else if (m.type === "news_status") {
    S.newsStatus = m;
  } else if (m.type === "indexhist") {
    if (m.name === IX.name) { IX.data = m; $("idxHead").innerHTML = idxHeadHtml(); idxDraw(); }
  } else if (m.type === "compare") {
    if (m.symbol === S.sel) { S.cmp = m; drawCompare(); }
  } else if (m.type === "candles") {
    if (m.res === "1D") { S.daily[m.symbol] = m.data; S.dailyAt[m.symbol] = Date.now(); if (m.symbol === S.sel && (S.tab === "ind" || S.tab === "pos" || S.tab === "ov") && S.ana) renderAna(); }
    if (m.symbol === S.sel && m.res === S.res) setCandles(m.data);
  } else if (m.type === "notice") {
    toast(m.msg, m.level);
    if (m.level === "error") D.initiated = false;
  } else if (m.type === "error") {
    toast(m.msg); renderAna();
  }
}

const sendQ = [];   // yêu cầu gửi trước khi kết nối xong (vd mở thẳng trang Thị trường): giữ lại, gửi khi đã kết nối
function send(o) {
  const t = JSON.stringify(o);
  if (ws && ws.readyState === 1) ws.send(t); else if (!sendQ.includes(t) && sendQ.length < 20) sendQ.push(t);
}

/* ---------------- trạng thái ---------------- */
const LABELS = {live:"● Trực tiếp", demo:"● DEMO (giả lập)", connecting:"Đang kết nối…", reconnecting:"Đang nối lại…",
                error:"Lỗi kết nối", off:"Mất kết nối", starting:"Đang khởi động…", setup:"Chưa kết nối", idle:"Đã ngắt"};
const CLICKABLE = ["setup", "error", "idle"];

function setStatus(st) {
  S.status = st;
  const p = $("status"); p.className = "pill btn " + st.state; p.textContent = LABELS[st.state] || st.state;
  const b = $("banner"), clk = CLICKABLE.includes(st.state);
  if (st.msg && st.state !== "live") {
    b.style.display = "block";
    b.className = (st.state === "error" || st.state === "off" ? "err " : "") + (clk ? "clk" : "");
    b.textContent = st.msg + (clk ? "  (bấm để mở màn hình kết nối)" : "");
  } else b.style.display = "none";
  if ($("dlg").open) renderConn();
  // lần đầu chưa có key: tự mở màn hình kết nối
  if (st.state === "setup" && !D.autoShown && ws && ws.readyState === 1) { D.autoShown = true; openConn(); }
  // kết nối thành công sau khi người dùng bấm: tự đóng hộp thoại
  if (st.state === "live" && D.initiated) { D.initiated = false; setTimeout(() => { if ($("dlg").open) $("dlg").close(); }, 1500); }
  if (st.state === "error") D.initiated = false;
}

function toast(t, level) {
  const el = $("toast"); el.textContent = t; el.className = level === "info" ? "info" : ""; el.style.display = "block";
  clearTimeout(toast.t); toast.t = setTimeout(() => el.style.display = "none", 3500);
}

/* ---------------- chỉ số ---------------- */
function renderIndexes() {
  const names = Object.keys(S.indexes);
  if (!names.length) {   // chưa có giá chỉ số trực tiếp (ngoài giờ/chưa đăng ký): vẫn cho mở biểu đồ từ lịch sử
    const mi = S.cfg.marketIndex || "VNINDEX";
    $("indexes").innerHTML = `<button type="button" class="idx" data-n="${esc(mi)}"><span class="n">${esc(mi)}</span><b class="v">Xem biểu đồ</b><span class="c">Chưa có giá trực tiếp</span></button>`;
    return;
  }
  const box = $("indexes"), cur = [...box.children].map(x => x.dataset.n).join();
  if (cur !== names.map(n => S.indexes[n].name).join()) box.innerHTML = names.map(n => `<button type="button" class="idx" data-n="${esc(S.indexes[n].name)}"></button>`).join("");
  names.forEach((n, j) => {   // giữ nguyên nút, chỉ thay ruột: không mất tiêu điểm bàn phím và cú bấm khi giá nhảy
    const i = S.indexes[n], c = i.change || 0, k = c > 0 ? "up" : c < 0 ? "down" : "ref", u = i.up || 0, d = i.down || 0, f = i.flat || 0, all = u + d + f;
    const num = x => x == null ? "–" : Number(x).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
    box.children[j].title = `Bấm để xem biểu đồ và trạng thái · khối lượng ${fv(i.vol)}`;
    box.children[j].innerHTML = `<span class="n">${esc(i.name)}</span>
      <b class="v">${num(i.value)}</b><span class="c ${k}">${c > 0 ? "▲" : c < 0 ? "▼" : "■"} ${num(Math.abs(c))} (${sgn(i.pct)}${num(i.pct)}%)</span>
      ${all ? `<span class="breadth"><i style="flex:${u};background:var(--up)"></i><i style="flex:${f};background:var(--ref-fill)"></i><i style="flex:${d};background:var(--down)"></i></span><span class="b"><span class="up">${u} tăng</span><span>${f} đứng</span><span class="down">${d} giảm</span></span>` : ""}`;
  });
}

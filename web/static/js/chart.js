"use strict";
/* Biểu đồ nến, so sánh ngành, lớp phủ và dự báo xu hướng. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- biểu đồ ---------------- */
function initChart() {
  const el = $("chart");
  if (!window.LightweightCharts) { $("chartMsg").textContent = "Không tải được thư viện biểu đồ (static/vendor)."; return; }
  chart = LightweightCharts.createChart(el, {
    ...chartTheme(), crosshair: {mode: 0},
    width: el.clientWidth, height: el.clientHeight,
  });
  chart.applyOptions({timeScale: {timeVisible: true, secondsVisible: false}});
  cSeries = chart.addCandlestickSeries({upColor: "#22c55e", downColor: "#ef4444", borderVisible: false,
                                        wickUpColor: "#22c55e", wickDownColor: "#ef4444"});
  vSeries = chart.addHistogramSeries({priceFormat: {type: "volume"}, priceScaleId: ""});
  vSeries.priceScale().applyOptions({scaleMargins: {top: 0.82, bottom: 0}});
  new ResizeObserver(() => chart.applyOptions({width: el.clientWidth, height: el.clientHeight})).observe(el);
}

function conv(c) {
  const d = S.cfg.priceDiv, t = c.time + TZ_OFF;
  return [{time: t, open: c.open / d, high: c.high / d, low: c.low / d, close: c.close / d},
          {time: t, value: c.volume || 0, color: c.close >= c.open ? "rgba(34,197,94,.35)" : "rgba(239,68,68,.35)"}];
}

/* Nến ngày: mở ở khoảng 7 tháng gần nhất cho dễ nhìn (kéo sang trái để xem cũ hơn). Khung khác: hiện hết. */
function fitChart() {
  const n = (S.bars || []).length, ts = chart.timeScale();
  if (S.res === "1D" && n > 180) ts.setVisibleLogicalRange({from: n - 150, to: n + 14}); else ts.fitContent();
}
function setCandles(list) {
  if (!cSeries) return;
  const seen = new Map(); for (const c of list) seen.set(c.time, c);
  const arr = [...seen.values()].sort((a, b) => a.time - b.time).map(conv);
  S.bars = arr.map(x => Object.assign({}, x[0], {volume: x[1].value}));
  S.chartHas = arr.length > 0;
  if (S.mode === "cmp") return;   // đang so sánh: giữ nến ẩn rỗng để không kéo giãn trục thời gian/giá
  cSeries.setData(arr.map(x => x[0])); vSeries.setData(arr.map(x => x[1]));
  if (!arr.length && S.res !== "1D" && !S.userRes && lcOf(S.sel)) {   // ngoài giờ giao dịch: tự chuyển sang nến ngày
    S.res = "1D"; buildResBar(); loadHistory(); return;
  }
  $("chartMsg").textContent = arr.length ? "" : (S.res !== "1D" && lcOf(S.sel)
    ? "Chưa có nến trong ngày (thị trường đóng cửa). Chọn khung \"Ngày\" để xem nến ngày."
    : "Chưa có dữ liệu nến cho mã/khung này.");
  if (arr.length) fitChart();
  applyOverlay(); scheduleInd();
}

function pushCandle(c) {
  if (!cSeries || S.mode === "cmp") return;
  S.chartHas = true; const [a, v] = conv(c); cSeries.update(a); vSeries.update(v); $("chartMsg").textContent = "";
  const bs = S.bars || (S.bars = []), nb = Object.assign({}, a, {volume: v.value});
  if (bs.length && bs[bs.length - 1].time === a.time) bs[bs.length - 1] = nb; else if (!bs.length || a.time > bs[bs.length - 1].time) bs.push(nb);
  scheduleInd();
}

function loadHistory() {
  S.chartHas = false;
  if (cSeries) { cSeries.setData([]); vSeries.setData([]); }
  S.refit = true;
  if (S.mode === "cmp") { askCompare(); return; }
  $("chartMsg").textContent = S.sel ? "Đang chờ dữ liệu nến…" : "";
  if (S.sel) send({action: "history", symbol: S.sel, res: S.res});
}

function buildResBar() {
  const cmp = S.mode === "cmp", on = c => c ? "on" : "";
  let x = `<span class="seg"><button data-m="candle" class="${on(!cmp)}" title="Biểu đồ nến của mã">Nến</button><button data-m="cmp" class="${on(cmp)}" title="So sánh hiệu suất với các mã cùng ngành và VN-Index">So sánh ngành</button></span><span class="gap"></span>`;
  if (!cmp) {
    x += S.cfg.resolutions.map(r => `<button data-r="${esc(r)}" class="${on(r === S.res)}">${esc(RES_LABEL[r] || r)}</button>`).join("")
      + `<span class="gap"></span><button data-ov="fib" class="${on(S.ov.fib)}" title="Vẽ các mức Fibonacci trên khung Ngày">Fib</button>`
      + `<button data-ov="wy" class="${on(S.ov.wy)}" title="Vẽ vùng đi ngang và sự kiện Wyckoff trên khung Ngày">Wyckoff</button>`
      + `<button data-ov="plan" class="${on(S.ov.plan)}" title="Vẽ vùng mua, cắt lỗ và mục tiêu của kế hoạch lên biểu đồ">Kế hoạch</button>`
      + `<button data-ov="fc" class="${on(S.ov.fc)}" title="Vẽ đường xu hướng ngoại suy và dải bất định cho các phiên tới (khung Ngày)">Dự báo</button>${S.ov.fc ? `<button data-fch="1" title="Đổi số phiên dự báo">${S.fch || 10} phiên</button>` : ""}`
      + `<button data-act="ind" class="${on(Object.values(S.ind).some(Boolean))}" title="Chọn chỉ báo vẽ lên biểu đồ">Chỉ báo ▾</button>`;
  } else {
    x += [[63, "3 tháng"], [125, "6 tháng"], [250, "1 năm"], [500, "2 năm"]].map(([n, t]) => `<button data-rg="${n}" class="${on(S.rg === n)}">${t}</button>`).join("");
  }
  x += `<span style="flex:1"></span><span class="seg" title="Chiều cao biểu đồ">${["s", "m", "l"].map(k => `<button data-h="${k}" class="${on(S.size === k)}">${{s: "Nhỏ", m: "Vừa", l: "Lớn"}[k]}</button>`).join("")}</span>`
    + `<button data-act="ana" title="Bật/tắt phần phân tích bên phải">${$("work").classList.contains("noana") ? "Hiện phân tích ▤" : "Tắt phân tích ✕"}</button>`
    + `<button data-act="full" title="Phóng to toàn màn hình (Esc để thoát)">${$("work").classList.contains("full") ? "Thu nhỏ ⤡" : "Phóng to ⤢"}</button>`;
  $("resBar").innerHTML = x;
}
function applySize() { const np = ["rsi", "macd", "cmf"].filter(k => S.ind[k]).length; $("chartBox").style.setProperty("--ch", (SIZES[S.size] + np * 110) + "px"); }   // mỗi ngăn chỉ báo thêm 110px để nến không bị ép nhỏ
function toggleAna(force) {
  const w = $("work"), off = force == null ? !w.classList.contains("noana") : force;
  w.classList.toggle("noana", off); try { localStorage.setItem("dnseNoAna", off ? "1" : "0"); } catch (e) {}
  buildResBar(); setTimeout(() => { if (chart) chart.applyOptions({width: $("chart").clientWidth, height: $("chart").clientHeight}); if (S.mode === "cmp") drawCompare(); }, 30);
}
try { if (localStorage.getItem("dnseNoAna") === "1") $("work").classList.add("noana"); } catch (e) {}
function toggleFull(force) {
  const w = $("work"), on = force == null ? !w.classList.contains("full") : force;
  w.classList.toggle("full", on); document.body.classList.toggle("nofull", on); buildResBar();
  if (chart) setTimeout(() => chart.applyOptions({width: $("chart").clientWidth, height: $("chart").clientHeight}), 30);
}
$("anaClose").addEventListener("click", () => toggleAna(true));
document.addEventListener("keydown", e => { if (e.key === "Escape" && $("work").classList.contains("full") && !$("dlg").open) toggleFull(false); });
$("resBar").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const d = b.dataset;
  if (d.act === "full") { toggleFull(); return; }
  if (d.act === "ana") { toggleAna(); return; }
  if (d.act === "ind") { toggleIndMenu(); return; }
  if (d.h) { S.size = d.h; applySize(); uiSave(); buildResBar(); return; }
  if (d.m) { setMode(d.m); return; }
  if (d.rg) { S.rg = +d.rg; uiSave(); buildResBar(); drawCompare(); return; }
  if (d.fch) { const i = FC_H.indexOf(S.fch || 10); S.fch = FC_H[(i + 1) % FC_H.length]; buildResBar(); drawFc(); return; }
  if (d.ov) { S.ov[d.ov] = !S.ov[d.ov]; buildResBar(); applyOverlay(); drawFc(); return; }
  if (d.r) { S.res = d.r; S.userRes = true; buildResBar(); loadHistory(); }
});
function toggleIndMenu(force) {
  const m = $("indMenu"), open = force == null ? m.hidden : force;
  if (!open) { m.hidden = true; return; }
  m.innerHTML = indMenuHtml(); m.hidden = false;
  const btn = document.querySelector("#resBar [data-act=ind]"), col = $("chartCol").getBoundingClientRect();
  if (btn) { const r = btn.getBoundingClientRect(); m.style.top = (r.bottom - col.top + 4) + "px"; m.style.right = "auto"; m.style.left = Math.max(4, Math.min(r.left - col.left, col.width - 230)) + "px"; }
}
$("indMenu").addEventListener("click", e => {
  const a = e.target.dataset && e.target.dataset.ia; if (!a) return;
  if (a === "close") { toggleIndMenu(false); return; }
  for (const k of Object.keys(S.ind)) S.ind[k] = false;
  $("indMenu").querySelectorAll("input").forEach(i => { i.checked = false; }); S.refit = true; uiSave(); buildResBar(); drawInd();
});
$("indMenu").addEventListener("change", e => {
  const k = e.target.dataset.i; if (!k) return; S.ind[k] = e.target.checked; if (k === "ichi") S.refit = true; uiSave(); buildResBar(); drawInd();
});
document.addEventListener("click", e => { const m = $("indMenu"); if (!m.hidden && !e.target.closest("#indMenu") && !e.target.closest("[data-act=ind]")) m.hidden = true; });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("indMenu").hidden) { $("indMenu").hidden = true; e.stopPropagation(); } }, true);

/* ---- so sánh với đối thủ cùng ngành (đường lợi suất quy về 100) ---- */
function setMode(m) {
  if (S.mode === m) return;
  S.mode = m; buildResBar();
  if (m === "cmp") {
    cSeries.applyOptions({visible: false}); vSeries.applyOptions({visible: false}); clearInd(); cSeries.setData([]); vSeries.setData([]); drawInd();
    $("cmpBox").hidden = false; $("chartMsg").textContent = "Đang tải dữ liệu so sánh…"; askCompare();
  } else {
    clearCmp(); cSeries.applyOptions({visible: true}); vSeries.applyOptions({visible: true}); S.refit = true;
    $("cmpBox").hidden = true; $("cmpBox").innerHTML = ""; S.cmp = null; clearTimeout(cmpTimer);
    $("chartMsg").textContent = ""; loadHistory();
  }
}
function askCompare() { clearTimeout(cmpTimer); if (S.sel) send({action: "compare", symbol: S.sel}); }
function clearCmp() { for (const s of cmpLines) { try { chart.removeSeries(s); } catch (e) { /* đã xoá */ } } cmpLines = []; }
const CMP_COL = ["#38bdf8", "#a78bfa", "#f472b6", "#34d399", "#fbbf24", "#fb923c", "#22d3ee", "#c084fc", "#86efac", "#f87171"];
const med = a => { const s = a.filter(x => x != null).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const retN = (ser, n) => ser.length > n ? ser[ser.length - 1][1] / ser[ser.length - 1 - n][1] - 1 : null;
function drawCompare() {
  const c = S.cmp, box = $("cmpBox");
  if (S.mode !== "cmp" || !c || c.symbol !== S.sel) return;
  clearCmp();
  const own = c.series[c.symbol];
  if (!own || own.length < 30) { $("chartMsg").textContent = "Chưa có lịch sử ngày của mã này để so sánh."; box.innerHTML = ""; return; }
  const n = Math.min(S.rg, own.length - 1), start = own[own.length - 1 - n][0];
  const peers = Object.keys(c.series).filter(k => k !== c.symbol && k !== c.index);
  const reb = {};
  for (const k of Object.keys(c.series)) {
    const pts = c.series[k].filter(d => d[0] >= start); if (pts.length < 5) continue;
    reb[k] = pts.map(d => [d[0], d[1] / pts[0][1] * 100]);
  }
  const m = {};   // trung vị ngành theo ngày
  const byDate = {}; for (const k of peers) if (reb[k]) for (const [d, v] of reb[k]) (byDate[d] = byDate[d] || []).push(v);
  const medPts = (reb[c.symbol] || []).map(([d]) => [d, med(byDate[d] || [])]).filter(x => x[1] != null && (byDate[x[0]] || []).length >= Math.min(2, peers.length));
  const add = (name, pts, color, w, style) => {
    const s = chart.addLineSeries({color, lineWidth: w, lineStyle: style || 0, priceLineVisible: false, lastValueVisible: true, title: name, priceFormat: {type: "custom", minMove: 0.01, formatter: v => v.toFixed(1)}});
    s.setData(pts.map(([d, v]) => ({time: dayTime(d), value: v}))); cmpLines.push(s); return s;
  };
  const colOf = {}; let ci = 0;
  for (const k of peers) { colOf[k] = CMP_COL[ci++ % CMP_COL.length]; if (reb[k] && !S.cmpHide[k]) add(k, reb[k], colOf[k], 1); }
  if (c.index && reb[c.index] && !S.cmpHide[c.index]) add(c.index, reb[c.index], "#8b96a5", 1, 2);
  if (medPts.length && !S.cmpHide.__med) add("TB ngành", medPts, "#f59e0b", 3);
  const ownS = add(c.symbol, reb[c.symbol], cssVar("--text"), 3);
  ownS.createPriceLine({price: 100, color: "#4b5563", lineWidth: 1, lineStyle: 1, axisLabelVisible: false, title: ""});
  chart.priceScale("right").applyOptions({autoScale: true}); chart.timeScale().fitContent();
  $("chartMsg").textContent = "";
  // bảng + kết luận
  const rows = Object.keys(c.series).map(k => ({k, w: reb[k] ? reb[k][reb[k].length - 1][1] / 100 - 1 : null, r21: retN(c.series[k], 21), r63: retN(c.series[k], 63), r125: retN(c.series[k], 125), r250: retN(c.series[k], 250)}));
  const stocks = rows.filter(r => r.k !== c.index && r.w != null).sort((a, b) => b.w - a.w);
  const rank = stocks.findIndex(r => r.k === c.symbol) + 1, ownW = (rows.find(r => r.k === c.symbol) || {}).w;
  const sectorW = medPts.length ? medPts[medPts.length - 1][1] / 100 - 1 : null, idxW = c.index && reb[c.index] ? reb[c.index][reb[c.index].length - 1][1] / 100 - 1 : null;
  const rg = {63: "3 tháng", 125: "6 tháng", 250: "1 năm", 500: "2 năm"}[S.rg] || n + " phiên";
  let v = `<b>${esc(c.symbol)}</b> ${sp(ownW, 1)} trong ${rg}`;
  if (sectorW != null) v += `, ${ownW >= sectorW ? "<span class='up'>vượt</span>" : "<span class='down'>kém</span>"} trung vị ngành (${sp(sectorW, 1)}) <b>${sp(ownW - sectorW, 1)}</b> điểm %`;
  if (idxW != null) v += `, ${ownW >= idxW ? "<span class='up'>vượt</span>" : "<span class='down'>kém</span>"} ${esc(c.index)} (${sp(idxW, 1)})`;
  if (rank) v += `. Xếp hạng <b>${rank}/${stocks.length}</b> mã cùng ngành đang so sánh`;
  v += ". Đây là hiệu suất giá quá khứ (chưa gồm cổ tức), không phải dự báo.";
  const chip = (k, col, label) => `<span class="chip ${S.cmpHide[k] ? "off" : ""}" data-k="${esc(k)}" title="${esc((c.names && c.names[k]) || label)} — bấm để ẩn/hiện"><i style="background:${col}"></i>${esc(label)}</span>`;
  let chips = chip(c.symbol, "var(--text)", c.symbol + " (mã này)") + (medPts.length ? chip("__med", "#f59e0b", "Trung vị ngành") : "")
    + (c.index ? chip(c.index, "#8b96a5", c.index) : "") + peers.filter(k => reb[k]).map(k => chip(k, colOf[k], k)).join("");
  const pr = x => x == null ? "–" : `<span class="${zc(x)}">${sp(x, 1)}</span>`;
  const tbl = `<table class="mt"><thead><tr><th>Mã</th><th>1 tháng</th><th>3 tháng</th><th>6 tháng</th><th>1 năm</th></tr></thead><tbody>${rows.filter(r => r.w != null).sort((a, b) => b.w - a.w).map(r =>
    `<tr${r.k === c.symbol ? ' style="background:var(--accent-soft)"' : ""}><td><b>${esc(r.k)}</b></td><td>${pr(r.r21)}</td><td>${pr(r.r63)}</td><td>${pr(r.r125)}</td><td>${pr(r.r250)}</td></tr>`).join("")}</tbody></table>`;
  box.innerHTML = `<div class="verdict">${v}</div><div class="chips">${chips}</div>${tbl}`
    + (c.pending ? `<div style="color:var(--mute);font-size:12px;margin-top:4px">Đang tải nền thêm ${c.pending} mã cùng ngành, bảng sẽ tự cập nhật. Danh sách đối thủ lấy từ symbols.csv (tối đa 8 mã/ngành).</div>` : "")
    + (!peers.some(k => reb[k]) ? `<div class="warn">Chưa có mã cùng ngành nào được tải lịch sử. Cần đã kết nối DNSE (hoặc có cache) để so sánh.</div>` : "");
  clearTimeout(cmpTimer); if (c.pending) cmpTimer = setTimeout(askCompare, 8000);
}
$("cmpBox").addEventListener("click", e => {
  const ch = e.target.closest(".chip"); if (!ch) return;
  const k = ch.dataset.k; if (k === (S.cmp || {}).symbol) return;
  S.cmpHide[k] = !S.cmpHide[k]; drawCompare();
});

/* ---- lớp phủ Fibonacci / Wyckoff trên khung Ngày ---- */
let ovLines = [];
const dayTime = d => { const [y, m, dd] = d.split("-").map(Number); return Date.UTC(y, m - 1, dd) / 1000 - 7 * 3600 + TZ_OFF; };
/* ---------------- dự báo xu hướng (ngoại suy thống kê) ---------------- */
const FC_H = [5, 10, 20];
function fcAt(lc, t, W = 40, V = 60) {   // hồi quy log-giá W phiên + độ lệch chuẩn lợi suất V phiên, kết thúc tại t
  if (t < Math.max(W, V)) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < W; i++) { const y = lc[t - W + 1 + i]; sx += i; sy += y; sxx += i * i; sxy += i * y; }
  const den = W * sxx - sx * sx, m = (W * sxy - sx * sy) / den, b = (sy - m * sx) / W; let ss = 0, st = 0; const my = sy / W;
  for (let i = 0; i < W; i++) { const y = lc[t - W + 1 + i], f = b + m * i; ss += (y - f) ** 2; st += (y - my) ** 2; }
  let mr = 0; for (let i = t - V + 1; i <= t; i++) mr += lc[i] - lc[i - 1]; mr /= V; let vr = 0; for (let i = t - V + 1; i <= t; i++) vr += (lc[i] - lc[i - 1] - mr) ** 2;
  const sig = Math.sqrt(vr / (V - 1)), cap = 0.6 * sig, mu = Math.max(-cap, Math.min(cap, 0.5 * m));   // xu hướng giảm một nửa và chặn trần để không ngoại suy quá đà
  return {mu, sig, slope: m, r2: st > 0 ? 1 - ss / st : 0};
}
function fcCompute(B, H) {
  if (!B || B.length < 100) return null;
  const lc = B.map(b => Math.log(b.close)), n = lc.length, t = n - 1, f = fcAt(lc, t); if (!f) return null;
  const c = B[t].close, path = [];
  for (let k = 1; k <= H; k++) { const mid = f.mu * k, w = f.sig * Math.sqrt(k); path.push({k, c: c * Math.exp(mid), u1: c * Math.exp(mid + w), l1: c * Math.exp(mid - w), u2: c * Math.exp(mid + 2 * w), l2: c * Math.exp(mid - 2 * w)}); }
  const dir = Math.abs(f.mu) < 0.1 * f.sig ? 0 : f.mu > 0 ? 1 : -1;
  let calls = 0, hit = 0, inb = 0, tot = 0, up = 0;      // kiểm chứng lại chính phương pháp này trên lịch sử của mã
  for (let i = Math.max(60, n - 1 - 320); i + H < n; i++) {
    const g = fcAt(lc, i); if (!g) continue; const r = lc[i + H] - lc[i]; tot++; if (r > 0) up++;
    if (Math.abs(r - g.mu * H) <= g.sig * Math.sqrt(H)) inb++;
    if (Math.abs(g.mu) >= 0.1 * g.sig) { calls++; if ((g.mu > 0) === (r > 0)) hit++; }
  }
  return {H, c, mu: f.mu, sig: f.sig, r2: f.r2, dir, path, end: path[path.length - 1], bt: {n: tot, calls, hit: calls ? hit / calls : null, cover: tot ? inb / tot : null, base: tot ? up / tot : null}};
}
let fcSeries = [];
function clearFc() { for (const x of fcSeries) { try { chart.removeSeries(x); } catch (e) { /* đã xoá */ } } fcSeries = []; const t = $("fcTag"); if (t) t.hidden = true; }
function nextTradeTimes(t0, n) {
  const out = []; let t = t0;
  while (out.length < n) { t += 86400; const dow = new Date((t - TZ_OFF + 7 * 3600) * 1000).getUTCDay(); if (dow !== 0 && dow !== 6) out.push(t); }
  return out;
}
function drawFc() {
  clearFc();
  if (!chart || !S.ov.fc || S.res !== "1D" || S.mode === "cmp") return;
  const B = (S.bars || []).map(b => ({time: b.time, close: b.close}));
  const F = fcCompute(B, S.fch || 10); if (!F) return;
  const T = nextTradeTimes(B[B.length - 1].time, F.H), t0 = B[B.length - 1].time, col = F.dir > 0 ? "#22c55e" : F.dir < 0 ? "#ef4444" : "#8b96a5";
  const add = (key, color, w, style, title) => {
    const sr = chart.addLineSeries({color, lineWidth: w, lineStyle: style, priceLineVisible: false, lastValueVisible: !!title, title: title || "", crosshairMarkerVisible: false});
    sr.setData([{time: t0, value: F.c}, ...F.path.map((p, i) => ({time: T[i], value: p[key]}))]); fcSeries.push(sr);
  };
  add("u2", "rgba(139,150,165,.45)", 1, 1); add("l2", "rgba(139,150,165,.45)", 1, 1); add("u1", col, 1, 2, "+1σ"); add("l1", col, 1, 2, "−1σ"); add("c", col, 2, 0, "Dự báo");
  const e = F.end, tag = $("fcTag"), pc = x => (x / F.c - 1) * 100, sg = x => (x >= 0 ? "+" : "") + x.toFixed(1) + "%", b = F.bt;
  tag.hidden = false;
  tag.innerHTML = `<b>Dự báo ${F.H} phiên: ${F.dir > 0 ? "nghiêng tăng" : F.dir < 0 ? "nghiêng giảm" : "đi ngang"}</b> · kịch bản giữa ${e.c.toFixed(2)} (${sg(pc(e.c))}) · dải ±1σ ${e.l1.toFixed(2)}–${e.u1.toFixed(2)}`
    + `<br><span>Kiểm chứng trên lịch sử mã này (${b.n} mốc): đoán đúng hướng ${b.hit != null ? (b.hit * 100).toFixed(0) + "% (" + b.calls + " lần)" : "–"}, tỷ lệ tăng nền ${b.base != null ? (b.base * 100).toFixed(0) + "%" : "–"}; giá rơi trong dải ±1σ ${b.cover != null ? (b.cover * 100).toFixed(0) + "%" : "–"}. Ngoại suy thống kê, không phải dự đoán chắc chắn.</span>`;
}
function applyOverlay() {
  if (!cSeries) return;
  for (const l of ovLines) { try { cSeries.removePriceLine(l); } catch (e) { /* đã xoá */ } }
  ovLines = []; wyMk = []; composeMarkers();
  if (S.mode === "cmp") return;
  { const ps = posGet(S.sel); if (ps) ovLines.push(cSeries.createPriceLine({price: ps.cost, color: "#f59e0b", lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: "Giá vốn"})); }
  const pl = S.ana && S.ana.symbol === S.sel ? S.ana.plan : null;
  if (S.ov.plan && pl && pl.ok) {
    const d = S.cfg.priceDiv, L = (v, col, t, st) => { if (v != null) ovLines.push(cSeries.createPriceLine({price: v / d, color: col, lineWidth: 1, lineStyle: st, axisLabelVisible: true, title: t})); };
    L(pl.zone[0], "#22c55e", "Vùng mua", 2); L(pl.zone[1], "#22c55e", "Vùng mua", 2); L(pl.stop, "#ef4444", "Cắt lỗ", 0);
    L(pl.target1, "#38bdf8", "Mục tiêu 1", 0); L(pl.target2, "#38bdf8", "Mục tiêu 2", 2);
  }
  const p = S.ana && S.ana.symbol === S.sel ? S.ana.patterns : null;
  if (S.res !== "1D" || !p || !p.ok) return;
  const line = (price, color, title, style, label = true) => ovLines.push(cSeries.createPriceLine({price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: label, title: label ? title : ""}));
  if (S.ov.fib && p.fib && p.fib.ok) {
    for (const l of p.fib.levels) { const key = l.r === 0.382 || l.r === 0.5 || l.r === 0.618; line(l.price, key ? "#a78bfa" : "#6d5fb3", "Fib " + (l.r * 100).toFixed(1) + "%", 2, key); }
    for (const l of p.fib.ext) line(l.price, "#38bdf8", "Fib " + (l.r * 100).toFixed(1) + "%", 3, false);
    line(p.fib.from.price, "#8b96a5", "", 1, false); line(p.fib.to.price, "#8b96a5", "", 1, false);
  }
  if (S.ov.wy && p.wyckoff && p.wyckoff.ok) {
    const w = p.wyckoff;
    if (w.range) { line(w.range.resistance, "#f59e0b", "Wyckoff kháng cự", 0); line(w.range.support, "#f59e0b", "Wyckoff hỗ trợ", 0); }
    const mk = {spring: ["belowBar", "arrowUp", "#22c55e", "Spring"], sos: ["belowBar", "arrowUp", "#22c55e", "SOS"],
                upthrust: ["aboveBar", "arrowDown", "#ef4444", "UT"], sow: ["aboveBar", "arrowDown", "#ef4444", "SOW"]};
    const markers = (w.events || []).map(e => ({time: dayTime(e.date), position: mk[e.type][0], shape: mk[e.type][1], color: mk[e.type][2], text: mk[e.type][3]}))
      .sort((a, b) => a.time - b.time);
    wyMk = markers; composeMarkers();
  }
}

setInterval(() => {   // Tổng quan / Chỉ báo / Giá vốn tính trên nến ngày + giá trực tiếp: tính lại khi giá đổi (tối đa 8 giây một lần)
  const r = S.rows[S.sel]; if (document.hidden || !S.sel || !S.ana || !r || r.price == null || !["ind", "ov", "pos", "sf"].includes(S.tab)) return;
  const k = S.sel + "|" + r.price; if (S.liveKey === k) return; S.liveKey = k; if (S.tab === "sf") askSf(true); else renderAna(true);
}, 8000);

"use strict";
/* Chỉ báo kỹ thuật tính trên trình duyệt và phần "có nên vào lệnh". Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- chỉ báo kỹ thuật & tín hiệu (tính ngay trên trình duyệt từ nến đang xem) ---------------- */
const NA = null;
const fillA = n => Array(n).fill(NA);
function smaA(x, n) { const o = fillA(x.length); let s = 0; for (let i = 0; i < x.length; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) o[i] = s / n; } return o; }
function emaA(x, n) {
  const o = fillA(x.length), k = 2 / (n + 1); let p = NA, cnt = 0, s = 0;
  for (let i = 0; i < x.length; i++) {
    if (x[i] == null) continue;
    if (p == null) { s += x[i]; if (++cnt === n) { p = s / n; o[i] = p; } } else { p = x[i] * k + p * (1 - k); o[i] = p; }
  }
  return o;
}
function stdA(x, n) { const m = smaA(x, n), o = fillA(x.length); for (let i = n - 1; i < x.length; i++) { let v = 0; for (let j = i - n + 1; j <= i; j++) v += (x[j] - m[i]) ** 2; o[i] = Math.sqrt(v / n); } return o; }
function rsiA(c, n = 14) {
  const o = fillA(c.length); let g = 0, l = 0;
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
    else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  }
  return o;
}
function atrA(h, l, c, n = 14) {
  const o = fillA(c.length); let a = NA;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    if (i < n) { a = (a || 0) + tr; } else if (i === n) { a = ((a || 0) + tr) / n; o[i] = a; } else { a = (a * (n - 1) + tr) / n; o[i] = a; }
  }
  return o;
}
function rollHL(h, l, n) {
  const hh = fillA(h.length), ll = fillA(h.length);
  for (let i = n - 1; i < h.length; i++) { let a = -Infinity, b = Infinity; for (let j = i - n + 1; j <= i; j++) { if (h[j] > a) a = h[j]; if (l[j] < b) b = l[j]; } hh[i] = a; ll[i] = b; }
  return {hh, ll};
}
function superT(h, l, c, n = 10, m = 3) {
  const atr = atrA(h, l, c, n), N = c.length, dir = fillA(N), line = fillA(N); let fu = NA, fl = NA, d = 1;
  for (let i = 0; i < N; i++) {
    if (atr[i] == null) continue;
    const mid = (h[i] + l[i]) / 2, bu = mid + m * atr[i], bl = mid - m * atr[i];
    if (fu == null) { fu = bu; fl = bl; d = c[i] >= mid ? 1 : -1; }
    else { const pc = c[i - 1]; fu = (bu < fu || pc > fu) ? bu : fu; fl = (bl > fl || pc < fl) ? bl : fl; if (d === 1 && c[i] < fl) d = -1; else if (d === -1 && c[i] > fu) d = 1; }
    dir[i] = d; line[i] = d === 1 ? fl : fu;
  }
  return {dir, line};
}
function calcInd(B) {
  const N = B.length, c = B.map(b => b.close), h = B.map(b => b.high), l = B.map(b => b.low), v = B.map(b => b.volume || 0), I = {c, h, l, v, N};
  I.sma20 = smaA(c, 20); I.sma50 = smaA(c, 50); I.sma200 = smaA(c, 200);
  const m20 = I.sma20, sd = stdA(c, 20);
  I.bbU = m20.map((m, i) => m == null ? NA : m + 2 * sd[i]); I.bbL = m20.map((m, i) => m == null ? NA : m - 2 * sd[i]);
  I.bw = m20.map((m, i) => m == null ? NA : 4 * sd[i] / m);
  I.rsi = rsiA(c, 14);
  const e12 = emaA(c, 12), e26 = emaA(c, 26);
  I.macd = c.map((_, i) => e12[i] == null || e26[i] == null ? NA : e12[i] - e26[i]);
  I.sig = emaA(I.macd, 9); I.hist = I.macd.map((m, i) => m == null || I.sig[i] == null ? NA : m - I.sig[i]);
  I.atr = atrA(h, l, c, 14);
  I.st = superT(h, l, c, 10, 3);
  const r9 = rollHL(h, l, 9), r26 = rollHL(h, l, 26), r52 = rollHL(h, l, 52);
  I.ten = r9.hh.map((x, i) => x == null ? NA : (x + r9.ll[i]) / 2); I.kij = r26.hh.map((x, i) => x == null ? NA : (x + r26.ll[i]) / 2);
  I.saR = I.ten.map((t, i) => t == null || I.kij[i] == null ? NA : (t + I.kij[i]) / 2);          // chưa dịch
  I.sbR = r52.hh.map((x, i) => x == null ? NA : (x + r52.ll[i]) / 2);
  I.sa = c.map((_, i) => i >= 26 ? I.saR[i - 26] : NA); I.sb = c.map((_, i) => i >= 26 ? I.sbR[i - 26] : NA);   // mây tại phiên i
  I.cTop = I.sa.map((a, i) => a == null || I.sb[i] == null ? NA : Math.max(a, I.sb[i])); I.cBot = I.sa.map((a, i) => a == null || I.sb[i] == null ? NA : Math.min(a, I.sb[i]));
  return calcFlow(I);
}
const vv = x => x != null;
const SIGS = [
  {k: "ichi", s: "ICH", n: "Ichimoku: giá vượt lên trên mây", f: (i, I) => vv(I.cTop[i]) && vv(I.cTop[i - 1]) && I.c[i] > I.cTop[i] && I.c[i - 1] <= I.cTop[i - 1]},
  {k: "tk", s: "TK", n: "Ichimoku: Tenkan cắt lên Kijun", f: (i, I) => vv(I.ten[i]) && vv(I.kij[i]) && vv(I.ten[i - 1]) && vv(I.kij[i - 1]) && I.ten[i - 1] <= I.kij[i - 1] && I.ten[i] > I.kij[i]},
  {k: "macd", s: "MACD", n: "MACD cắt lên đường tín hiệu (khi còn dưới 0)", f: (i, I) => vv(I.sig[i]) && vv(I.sig[i - 1]) && I.macd[i - 1] <= I.sig[i - 1] && I.macd[i] > I.sig[i] && I.macd[i] < 0},
  {k: "rsi", s: "RSI", n: "RSI thoát vùng quá bán (cắt lên 30)", f: (i, I) => vv(I.rsi[i]) && vv(I.rsi[i - 1]) && I.rsi[i - 1] < 30 && I.rsi[i] >= 30},
  {k: "bb", s: "BB", n: "Bollinger: bứt phá dải trên sau giai đoạn thu hẹp", f: (i, I) => {
    if (!vv(I.bbU[i]) || !vv(I.bbU[i - 1]) || i < 130) return false;
    const past = I.bw.slice(i - 120, i).filter(vv).sort((a, b) => a - b); if (past.length < 60) return false;
    const q = past[Math.floor(past.length * 0.25)], recent = Math.min(...I.bw.slice(i - 5, i).filter(vv));
    return I.c[i] > I.bbU[i] && I.c[i - 1] <= I.bbU[i - 1] && recent <= q;
  }},
  {k: "st", s: "ST", n: "Supertrend đổi sang xu hướng tăng", f: (i, I) => vv(I.st.dir[i]) && vv(I.st.dir[i - 1]) && I.st.dir[i - 1] === -1 && I.st.dir[i] === 1},
  {k: "ma", s: "MA", n: "SMA20 cắt lên SMA50", f: (i, I) => vv(I.sma50[i]) && vv(I.sma50[i - 1]) && I.sma20[i - 1] <= I.sma50[i - 1] && I.sma20[i] > I.sma50[i]},
  {k: "cmf", s: "CMF", n: "Dòng tiền CMF(20) cắt lên +0,1 (tiền vào mạnh)", f: (i, I) => vv(I.cmf[i]) && vv(I.cmf[i - 1]) && I.cmf[i - 1] <= 0.1 && I.cmf[i] > 0.1},
  {k: "obv", s: "OBV", n: "OBV vượt đỉnh 60 phiên khi giá trên SMA20", f: (i, I) => { if (i < 61 || !vv(I.sma20[i]) || !I.obv) return false; let m = -Infinity; for (let j = i - 60; j < i; j++) m = Math.max(m, I.obv[j]); return I.obv[i] > m && I.obv[i - 1] <= m && I.c[i] > I.sma20[i]; }},
  {k: "brk", s: "BRK", n: "Đột phá đỉnh 20 phiên kèm khối lượng ≥ 1,5× trung bình", f: (i, I) => {
    if (i < 21) return false; let mx = -Infinity, vs = 0; for (let j = i - 20; j < i; j++) { mx = Math.max(mx, I.h[j]); vs += I.v[j]; }
    return I.c[i] > mx && vs > 0 && I.v[i] >= 1.5 * vs / 20;
  }},
];
const COST = 0.005, HOLD = 10, FWD = 20;   // phí+thuế+trượt giá khứ hồi giả định 0,5%; giữ 10 phiên; quan sát lợi nhuận tối đa trong 20 phiên
const qtl = (a, p) => { if (!a.length) return NA; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
function wilsonLo(k, n) { if (!n) return 0; const z = 1.96, p = k / n; return (p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n); }
function outcome(B, i) {   // vào ở giá mở cửa phiên sau tín hiệu
  const e = B[i + 1] && B[i + 1].open; if (!e || i + HOLD > B.length - 1) return null;
  const ex = B[i + HOLD].close, net = ex / e - 1 - COST; let mx = -Infinity, mn = Infinity;
  for (let j = i + 1; j <= Math.min(B.length - 1, i + FWD); j++) { mx = Math.max(mx, B[j].high); mn = Math.min(mn, B[j].low); }
  return {net, mfe: mx / e - 1, mae: mn / e - 1};
}
function sigStats(B, I) {
  const N = B.length, base = []; for (let i = 60; i <= N - 1 - HOLD; i++) { const o = outcome(B, i); if (o) base.push(o.net); }
  const bw = base.length ? base.filter(x => x > 0).length / base.length : NA, ba = base.length ? base.reduce((a, b) => a + b, 0) / base.length : NA;
  const out = [];
  for (const g of SIGS) {
    const ev = []; let last = -99;
    for (let i = 60; i < N; i++) if (g.f(i, I) && i - last >= 5) { ev.push(i); last = i; }
    const os = ev.map(i => outcome(B, i)).filter(Boolean), n = os.length, k = os.filter(o => o.net > 0).length;
    const r = {sig: g, ev, n, win: n ? k / n : NA, lo: wilsonLo(k, n), avg: n ? os.reduce((a, o) => a + o.net, 0) / n : NA, med: qtl(os.map(o => o.net), .5),
      mfe: qtl(os.map(o => o.mfe), .5), mfe75: qtl(os.map(o => o.mfe), .75), mae: qtl(os.map(o => o.mae), .5), baseWin: bw, baseAvg: ba,
      active: ev.filter(i => i >= N - 3).length > 0, lastAt: ev.length ? ev[ev.length - 1] : -1};
    r.verdict = n < 12 ? "Mẫu quá ít" : (r.lo > 0.5 && r.avg > 0 && r.win > (bw || 0) + 0.05) ? "Có dấu hiệu" : "Chưa đủ bằng chứng";
    r.vcls = r.verdict === "Có dấu hiệu" ? "up" : r.verdict === "Mẫu quá ít" ? "" : "down";
    out.push(r);
  }
  return out;
}
function curState(B, I) {
  const L = I.N - 1, c = I.c[L], rows = [], add = (n, txt, tone) => rows.push({n, txt, tone});
  if (vv(I.cTop[L])) add("Ichimoku · giá so với mây", c > I.cTop[L] ? "Trên mây" : c < I.cBot[L] ? "Dưới mây" : "Trong mây", c > I.cTop[L] ? 1 : c < I.cBot[L] ? -1 : 0);
  if (vv(I.kij[L])) add("Ichimoku · Tenkan so với Kijun", I.ten[L] > I.kij[L] ? "Tenkan trên Kijun" : "Tenkan dưới Kijun", I.ten[L] > I.kij[L] ? 1 : -1);
  if (L >= 26) add("Ichimoku · Chikou (giá hiện tại so với 26 phiên trước)", c > I.c[L - 26] ? "Chikou trên giá cũ" : "Chikou dưới giá cũ", c > I.c[L - 26] ? 1 : -1);
  if (vv(I.saR[L]) && vv(I.sbR[L])) add("Ichimoku · màu mây tương lai", I.saR[L] > I.sbR[L] ? "Mây tăng (Senkou A trên B)" : "Mây giảm (Senkou A dưới B)", I.saR[L] > I.sbR[L] ? 1 : -1);
  if (vv(I.rsi[L])) { const r = I.rsi[L]; add("RSI(14)", r.toFixed(0) + (r >= 70 ? " · quá mua, dễ điều chỉnh" : r < 30 ? " · quá bán, có thể hồi" : r >= 50 ? " · phe mua nhỉnh hơn" : " · phe bán nhỉnh hơn"), r >= 70 || r < 30 ? 0 : r >= 50 ? 1 : -1); }
  if (vv(I.hist[L])) add("MACD(12,26,9)", I.hist[L] > 0 ? "Histogram dương" : "Histogram âm", I.hist[L] > 0 ? 1 : -1);
  if (vv(I.bbU[L])) { const pb = (c - I.bbL[L]) / (I.bbU[L] - I.bbL[L]); add("Bollinger(20,2) · %B", pb.toFixed(2) + (pb > 1 ? " · vượt dải trên" : pb < 0 ? " · thủng dải dưới" : pb > 0.5 ? " · nửa trên" : " · nửa dưới"), pb > 1 || pb < 0 ? 0 : pb > 0.5 ? 1 : -1); }
  if (vv(I.cmf[L])) add("Dòng tiền CMF(20)", I.cmf[L].toFixed(2) + (I.cmf[L] > 0.03 ? " · tiền vào" : I.cmf[L] < -0.03 ? " · tiền ra" : " · cân bằng"), I.cmf[L] > 0.03 ? 1 : I.cmf[L] < -0.03 ? -1 : 0);
  if (vv(I.st.dir[L])) add("Supertrend(10,3)", I.st.dir[L] === 1 ? "Xu hướng tăng" : "Xu hướng giảm", I.st.dir[L]);
  if (vv(I.sma50[L])) add("Giá so với SMA50", c > I.sma50[L] ? "Trên SMA50" : "Dưới SMA50", c > I.sma50[L] ? 1 : -1);
  if (vv(I.sma200[L]) && vv(I.sma50[L])) add("SMA50 so với SMA200", I.sma50[L] > I.sma200[L] ? "SMA50 trên SMA200" : "SMA50 dưới SMA200", I.sma50[L] > I.sma200[L] ? 1 : -1);
  return rows;
}
S.ind = {sma20: false, sma50: true, bb: false, ichi: false, st: false, sr: true, tl: true, rsi: false, macd: false, cmf: false, sig: true};
S.daily = {}; S.dailyAt = {}; S.indCache = null;
let indSeries = [], wyMk = [], sigMk = [], indTimer = null;
const IND_LABEL = {sma20: "SMA 20", sma50: "SMA 50 + 200", bb: "Bollinger (20,2)", ichi: "Ichimoku", st: "Supertrend", sr: "Hỗ trợ / kháng cự (tự dò)", tl: "Đường xu hướng (trendline)", rsi: "RSI (14)", macd: "MACD", cmf: "Dòng tiền CMF (20)", sig: "Đánh dấu tín hiệu vào lệnh"};
function indMenuHtml() { return `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:2px"><button type="button" data-ia="off" style="padding:2px 8px;font-size:12px">Tắt hết</button><button type="button" data-ia="close" style="padding:2px 8px;font-size:12px">Đóng ✕</button></div>` + Object.keys(IND_LABEL).map(k => `<label><input type="checkbox" data-i="${k}" ${S.ind[k] ? "checked" : ""}> ${IND_LABEL[k]}</label>`).join(""); }
function composeMarkers() {
  if (!cSeries) return;
  try { cSeries.setMarkers([...wyMk, ...sigMk].sort((a, b) => a.time - b.time)); } catch (e) { /* mốc thời gian không khớp nến */ }
}
function futTimes(B, k) {
  const last = B[B.length - 1].time, out = []; let t = last;
  if (S.res === "1D") { for (let i = 0; i < k; i++) { do { t += 86400; } while ([0, 6].includes(new Date(t * 1000).getUTCDay())); out.push(t); } }
  else { const st = B.length > 1 ? B[B.length - 1].time - B[B.length - 2].time : 60; for (let i = 0; i < k; i++) { t += st; out.push(t); } }
  return out;
}
function clearInd() {
  for (const s of indSeries) { try { chart.removeSeries(s); } catch (e) { /* đã xoá */ } }
  indSeries = []; sigMk = []; composeMarkers();
}
function scheduleInd() { clearTimeout(indTimer); indTimer = setTimeout(drawInd, 250); }
function drawInd() {
  if (!chart || !cSeries) return;
  applySize();
  drawIndOn({chart, c: cSeries, v: vSeries, on: S.ind, bars: S.bars || [], res: S.res, skip: S.mode === "cmp", clear: clearInd,
    push: s => indSeries.push(s), setSig: m => { sigMk = m; }, compose: composeMarkers});
  drawFc();
  if (S.refit && S.mode !== "cmp" && (S.bars || []).length) { chart.priceScale("right").applyOptions({autoScale: true}); fitChart(); S.refit = false; }
}
function drawIndOn(C) {
  const chart = C.chart, cSeries = C.c, vSeries = C.v, B = C.bars, on = C.on, panes = ["rsi", "macd", "cmf"].filter(k => on[k]), np = panes.length;
  const R = [0, .26, .36, .44][np], mainBot = np ? R + .04 : .1;
  C.clear();
  if (C.skip) { cSeries.priceScale().applyOptions({scaleMargins: {top: .1, bottom: .1}}); return; }   // chế độ so sánh: không để lề của ngăn chỉ báo làm lệch
  cSeries.priceScale().applyOptions({scaleMargins: {top: np ? .1 : .2, bottom: mainBot}});
  vSeries.priceScale().applyOptions({scaleMargins: np ? {top: 1 - mainBot - .14, bottom: mainBot} : {top: .82, bottom: 0}});
  if (B.length < 30) return;
  const I = calcInd(B), T = B.map(b => b.time);
  const line = (vals, color, w = 1, style = 0, o = {}) => {
    const s = chart.addLineSeries(Object.assign({color, lineWidth: w, lineStyle: style, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false}, o));
    s.setData(vals.map((v, i) => v == null ? null : ({time: T[i], value: v})).filter(Boolean)); C.push(s); return s;
  };
  const paneMargins = k => { const i = panes.indexOf(k); return {top: 1 - R + i * R / np + .01, bottom: Math.max(.01, R - (i + 1) * R / np + .01)}; };
  if (on.sma20) line(I.sma20, "#facc15", 1);
  if (on.sma50) { line(I.sma50, "#38bdf8", 1); line(I.sma200, "#f472b6", 1); }
  if (on.bb) { line(I.bbU, "#60a5fa", 1, 2); line(I.bbL, "#60a5fa", 1, 2); line(I.sma20, "#60a5fa", 1, 1); }
  if (on.st) {
    const s = chart.addLineSeries({lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false});
    s.setData(I.st.line.map((v, i) => v == null ? null : ({time: T[i], value: v, color: I.st.dir[i] === 1 ? "#22c55e" : "#ef4444"})).filter(Boolean)); C.push(s);
  }
  if (on.ichi) {
    const fut = futTimes(B, 26, C.res), TT = T.concat(fut);
    const shifted = raw => raw.map((v, i) => v == null ? null : ({time: TT[i + 26], value: v})).filter(p => p && p.time != null);
    const ser = (data, color, w, style) => { const s = chart.addLineSeries({color, lineWidth: w, lineStyle: style, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false}); s.setData(data); C.push(s); };
    ser(I.ten.map((v, i) => v == null ? null : ({time: T[i], value: v})).filter(Boolean), "#38bdf8", 1, 0);
    ser(I.kij.map((v, i) => v == null ? null : ({time: T[i], value: v})).filter(Boolean), "#ef4444", 1, 0);
    ser(shifted(I.saR), "#22c55e", 1, 0); ser(shifted(I.sbR), "#f97316", 1, 0);
    ser(I.c.map((v, i) => i >= 26 ? ({time: T[i - 26], value: v}) : null).filter(Boolean), "#a78bfa", 1, 2);
  }
  if (on.sr || on.tl) {   // vùng hỗ trợ/kháng cự và đường xu hướng tự dò
    const fut = futTimes(B, 10, C.res), endT = fut[fut.length - 1], ser = (pts, color, w, style, title) => {
      const s = chart.addLineSeries({color, lineWidth: w, lineStyle: style, priceLineVisible: false, lastValueVisible: !!title, title: title || "", crosshairMarkerVisible: false}); s.setData(pts); C.push(s);
    };
    if (on.sr && B.length >= 40) {
      const sr = srLevels(B, I);
      for (const z of sr.above) ser([{time: T[z.first], value: z.mid}, {time: endT, value: z.mid}], "#ef4444", z.n >= 4 ? 2 : 1, 2, "KC×" + z.n);
      for (const z of sr.below) ser([{time: T[z.first], value: z.mid}, {time: endT, value: z.mid}], "#22c55e", z.n >= 4 ? 2 : 1, 2, "HT×" + z.n);
    }
    if (on.tl && B.length >= 40) {
      for (const t of trendLines(B, I)) {
        const N = B.length, yEnd = t.y1 + t.slope * (N - 1 + 10 - t.i1);
        ser([{time: T[t.i1], value: t.y1}, {time: T[N - 1], value: t.yNow}, {time: endT, value: yEnd}], t.kind === "up" ? "#34d399" : "#f87171", 2, t.touches >= 3 ? 0 : 1, t.kind === "up" ? "Xu hướng tăng" : "Xu hướng giảm");
      }
    }
  }
  if (on.rsi) {
    const id = "rsi", s = line(I.rsi, "#c084fc", 1, 0, {priceScaleId: id, lastValueVisible: true});
    chart.priceScale(id).applyOptions({scaleMargins: paneMargins("rsi"), borderVisible: false});
    s.createPriceLine({price: 70, color: "#6b7280", lineWidth: 1, lineStyle: 2, axisLabelVisible: false}); s.createPriceLine({price: 30, color: "#6b7280", lineWidth: 1, lineStyle: 2, axisLabelVisible: false});
  }
  if (on.macd) {
    const id = "macd", hs = chart.addHistogramSeries({priceScaleId: id, priceLineVisible: false, lastValueVisible: false});
    hs.setData(I.hist.map((v, i) => v == null ? null : ({time: T[i], value: v, color: v >= 0 ? "rgba(34,197,94,.6)" : "rgba(239,68,68,.6)"})).filter(Boolean)); C.push(hs);
    line(I.macd, "#38bdf8", 1, 0, {priceScaleId: id}); line(I.sig, "#f59e0b", 1, 0, {priceScaleId: id});
    chart.priceScale(id).applyOptions({scaleMargins: paneMargins("macd"), borderVisible: false});
  }
  if (on.cmf) {
    const id = "cmf", hs = chart.addHistogramSeries({priceScaleId: id, priceLineVisible: false, lastValueVisible: true});
    hs.setData(I.cmf.map((v, i) => v == null ? null : ({time: T[i], value: v, color: v >= 0 ? "rgba(34,197,94,.55)" : "rgba(239,68,68,.55)"})).filter(Boolean)); C.push(hs);
    chart.priceScale(id).applyOptions({scaleMargins: paneMargins("cmf"), borderVisible: false});
  }
  if (on.sig && C.res === "1D" && B.length >= 130) {
    const stt = sigStats(B, I), mk = [];
    for (const r of stt) for (const i of r.ev) if (i >= B.length - 180) mk.push({time: T[i], position: "belowBar", shape: "arrowUp", color: r.verdict === "Có dấu hiệu" ? "#22c55e" : "#94a3b8", text: r.sig.s});
    C.setSig(mk);
  }
  C.compose();
}
function barsFrom(raw, d = S.cfg.priceDiv) {
  const seen = new Map(); for (const c of raw) seen.set(c.time, c);
  return [...seen.values()].sort((a, b) => a.time - b.time).map(c => ({time: c.time + TZ_OFF, open: c.open / d, high: c.high / d, low: c.low / d, close: c.close / d, volume: c.volume || 0}));
}
/* ghép giá trực tiếp vào nến ngày: phiên đang diễn ra có nến tạm (hoặc cập nhật nến hôm nay) để chỉ báo bám theo giá hiện tại */
function barsLive(raw) {
  const B = barsFrom(raw), r = S.rows[S.sel], d = S.cfg.priceDiv || 1;
  if (!B.length || !r || r.price == null || S.cfg.mode === "demo") return B;
  const vn = new Date(Date.now() + 7 * 3600e3), dow = vn.getUTCDay(), mins = vn.getUTCHours() * 60 + vn.getUTCMinutes();
  if (dow === 0 || dow === 6 || mins < 9 * 60) return B;           // cuối tuần / trước giờ mở cửa: giá trên bảng là của phiên trước
  const px = r.price / d, last = B[B.length - 1], tt = dayTime(vn.toISOString().slice(0, 10));
  const hi = Math.max(px, r.high != null ? r.high / d : px), lo = Math.min(px, r.low != null ? r.low / d : px);
  if (last.time >= tt) { B[B.length - 1] = Object.assign({}, last, {close: px, high: Math.max(last.high, hi), low: Math.min(last.low, lo)}); return B; }
  if (Math.abs(px - last.close) < 1e-9 * Math.max(1, px)) return B; // giá bằng đóng cửa phiên trước: chưa có phiên mới (vd ngày lễ)
  B.push({time: tt, open: r.open != null ? r.open / d : px, high: hi, low: lo, close: px, volume: r.vol || 0});
  return B;
}
/* ---------------- "Có nên vào lệnh ngay lúc này?": mỗi nhóm chỉ báo góp phần gì vào quyết định ---------------- */
const GROUPS = [
  {k: "trend", name: "Xu hướng", role: "Cho biết nên đi CÙNG chiều thị trường hay không. Mua ngược xu hướng giảm là rủi ro lớn nhất.", test: n => /Ichimoku|Supertrend|SMA/.test(n)},
  {k: "mom", name: "Động lượng", role: "Cho biết giá còn đà hay đã quá nóng/quá yếu, để tránh mua đúng lúc sắp điều chỉnh.", test: n => /RSI|MACD/.test(n)},
  {k: "band", name: "Vị trí trong dải giá", role: "Cho biết giá đang đắt hay rẻ so với biên độ dao động gần đây (Bollinger).", test: n => /Bollinger/.test(n)},
  {k: "money", name: "Dòng tiền", role: "Cho biết tiền thật đang vào hay ra. Giá tăng mà tiền ra thường không bền.", test: n => /CMF/.test(n)},
];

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

/* ---------------- tin tức ảnh hưởng thế nào tới điểm vào lệnh ---------------- */
const CAT_FX = {
  "Kết quả kinh doanh": "So với kỳ vọng mới quan trọng: tốt hơn kỳ vọng thường đẩy giá, kém hơn dễ bị bán dù lãi tăng.",
  "Cổ tức & cổ phiếu thưởng": "Giá thường điều chỉnh về ngày giao dịch không hưởng quyền: đừng mua đuổi sát ngày chốt quyền.",
  "Phát hành & huy động vốn": "Phát hành thêm có thể pha loãng, gây áp lực giá ngắn hạn; huy động để đầu tư tốt thì tích cực.",
  "Giao dịch cổ đông lớn/nội bộ": "Nội bộ mua thường tích cực hơn nội bộ bán; lượng bán lớn là áp lực cung.",
  "Pháp lý & vi phạm": "Thường gây áp lực giá mạnh và kéo dài: nên đứng ngoài đến khi rõ mức độ.",
  "M&A, hợp tác, hợp đồng": "Tích cực khi hợp đồng lớn so với doanh thu và chưa bị lộ trước.",
  "Vĩ mô & chính sách": "Tác động lên cả ngành hơn là một mã: nhìn thêm các mã cùng ngành.",
  "Thị trường chung": "Chi phối tâm lý chung: mã beta cao biến động mạnh hơn.",
  "Hàng hóa & quốc tế": "Ảnh hưởng ngành nhạy với giá hàng hóa, xuất khẩu.",
};
function newsImpact(items, nowMs) {
  const now = (nowMs || Date.now()) / 1000, rec = (items || []).filter(x => x && x.ts && now - x.ts <= 72 * 3600 && now - x.ts >= -3600);
  if (!rec.length) return {n: 0, net: 0, hard: false, items: []};
  let sw = 0, sv = 0; for (const x of rec) { const w = Math.pow(0.5, Math.max(0, now - x.ts) / 3600 / 24); sw += w; sv += w * (x.sent || 0); }
  const net = sv / sw, hard = net <= -0.5 || rec.some(x => (x.cats || []).includes("Pháp lý & vi phạm") && (x.sent || 0) < 0);
  const top = rec.slice().sort((a, b) => Math.abs(b.sent || 0) - Math.abs(a.sent || 0) || b.ts - a.ts).slice(0, 4);
  return {n: rec.length, net, hard, items: top};
}
function newsAdvice(N, vz, dayPct) {
  const L = [];
  if (!N.n) { L.push("Chưa có tin riêng về mã trong 3 ngày qua: quyết định theo kỹ thuật."); return {lines: L, factor: 1}; }
  const near = vz && vz.dSup != null && vz.dSup <= 3;
  if (N.net >= 0.25) {
    if (near) L.push("Tin tích cực và giá còn sát hỗ trợ: có thể vào theo kế hoạch, nên chia 2 lần mua.");
    else L.push(`Tin tích cực nhưng giá đã cách hỗ trợ${vz && vz.sup ? " " + vz.sup.toFixed(2) : ""}: đừng mua đuổi, đặt mua chờ ở vùng hỗ trợ.`);
    if (dayPct != null && dayPct >= 0.04) L.push(`Giá đã tăng ${(dayPct * 100).toFixed(1)}% trong ngày: tin có thể đã được phản ánh vào giá.`);
    return {lines: L, factor: 1};
  }
  if (N.net <= -0.25 || N.hard) {
    L.push(`Tin tiêu cực${N.hard ? " nghiêm trọng" : ""}: chưa nên vào. Chờ ít nhất 2 phiên giá giữ được hỗ trợ${vz && vz.sup ? " " + vz.sup.toFixed(2) : ""} và tin lắng xuống.`);
    L.push("Nếu vẫn muốn vào, giảm một nửa số cổ so với kế hoạch.");
    return {lines: L, factor: 0.5};
  }
  L.push("Tin trung tính: không làm thay đổi kết luận kỹ thuật."); return {lines: L, factor: 1};
}
function entryVerdict(rows, vz, extra) {
  extra = extra || {};
  const groups = GROUPS.map(g => { const rs = rows.filter(r => g.test(r.n)), net = rs.length ? rs.reduce((a, r) => a + r.tone, 0) / rs.length : null; return Object.assign({}, g, {rows: rs, net}); });
  const G = k => groups.find(g => g.k === k), chk = [];
  const add = (ok, name, why) => chk.push({ok, name, why});
  const tr = G("trend").net, mo = G("mom").net, mn = G("money").net;
  if (tr != null) add(tr > -0.34, "Xu hướng không giảm", tr > -0.34 ? "phần lớn chỉ báo xu hướng không báo giảm" : "đa số chỉ báo xu hướng báo giảm: dễ bắt dao rơi");
  if (vz) {
    add(vz.rsi < 65, "RSI chưa quá nóng (dưới 65)", `RSI hiện ${vz.rsi}`);
    add(vz.dSup != null && vz.dSup <= 3, "Giá sát hỗ trợ (trong 3%)", vz.dSup != null ? `giá cao hơn hỗ trợ ${vz.sup.toFixed(2)} khoảng ${vz.dSup}%` : "không có hỗ trợ rõ phía dưới");
    add(vz.rr != null && vz.rr >= 2, "Lời/lỗ tối thiểu 1 : 2", vz.rr != null ? "lời/lỗ 1 : " + vz.rr.toFixed(1) + " tới kháng cự gần" : "chưa xác định kháng cự");
  }
  if (mn != null) add(mn >= 0, "Dòng tiền không âm", mn >= 0 ? "tiền vào hoặc cân bằng" : "tiền đang ra");
  if (mo != null) add(mo >= 0, "Động lượng không âm (MACD, RSI)", mo >= 0 ? "đà giá ủng hộ" : "đà giá đang yếu");
  const N = extra.news, M = extra.ml;
  if (N && N.n) add(N.net > -0.25 && !N.hard, "Tin tức 3 ngày không tiêu cực", N.hard ? "có tin nghiêm trọng (pháp lý hoặc tiêu cực mạnh)" : N.net > -0.25 ? `${N.n} tin, cảm xúc ${N.net >= 0.25 ? "tích cực" : "trung tính"}` : "tin gần đây nghiêng tiêu cực");
  if (M && M.edge && M.probUp != null) add(M.probUp >= 0.5, "Học máy (đã kiểm chứng) không nghiêng giảm", `xác suất tăng ${(M.probUp * 100).toFixed(0)}%`);
  const pass = chk.filter(c => c.ok).length, n = chk.length, hardNo = tr != null && tr <= -0.34 ? "Xu hướng giảm" : vz && vz.rsi >= 70 ? "RSI quá mua" : N && N.hard ? "Tin tức tiêu cực nghiêm trọng" : null;
  let verdict = "wait", label = "CHỜ THÊM";
  if (!n) { verdict = "na"; label = "CHƯA ĐỦ DỮ LIỆU"; }
  else if (hardNo) { verdict = "avoid"; label = "CHƯA NÊN VÀO"; }
  else if (pass === n) { verdict = "go"; label = "CÓ THỂ VÀO NGAY"; }
  else if (pass >= n - 1 && vz && vz.dSup != null && vz.dSup <= 3) { verdict = "go"; label = "CÓ THỂ VÀO (chia lệnh, thận trọng)"; }
  return {groups, checks: chk, pass, n, verdict, label, hardNo};
}
function askPrompt(sym, E, vz, pos, live, extra) {
  extra = extra || {};
  const L = [`Phân tích cổ phiếu ${sym} cho tôi. Dữ liệu từ app của tôi (theo quy tắc kỹ thuật, ngày ${new Date().toLocaleDateString("vi-VN")}):`];
  if (vz) L.push(`- Giá ${(live || vz.px).toFixed(2)} (nghìn đồng); điểm ${vz.sc}/100 (${vz.tag}); xu hướng ${vz.trend}; RSI ${vz.rsi}; hỗ trợ ${vz.sup == null ? "?" : vz.sup.toFixed(2)}; kháng cự ${vz.res == null ? "?" : vz.res.toFixed(2)}; cắt lỗ gợi ý ${vz.stop.toFixed(2)}; lời/lỗ ${vz.rr == null ? "?" : "1:" + vz.rr}.`);
  L.push(`- App kết luận: ${E.label} (đạt ${E.pass}/${E.n} điều kiện). ` + E.checks.map(c => (c.ok ? "ĐẠT: " : "CHƯA: ") + c.name).join("; ") + ".");
  if (extra.news && extra.news.n) L.push(`- Tin tức 3 ngày: ${extra.news.n} tin, cảm xúc trung bình ${extra.news.net >= 0 ? "+" : ""}${extra.news.net.toFixed(2)}; tiêu đề chính: ` + extra.news.items.slice(0, 3).map(x => x.title).join(" | "));
  if (pos && pos.cost > 0) L.push(`- Tôi đang giữ ${pos.qty || "?"} cp, giá vốn ${(+pos.cost).toFixed(2)}${pos.stop > 0 ? ", cắt lỗ " + pos.stop : ""}.`);
  L.push("Hãy dùng dữ liệu DNSE (báo cáo tài chính, tin tức, dòng tiền, ngành) để: 1) nhận xét điểm yếu/mạnh của kết luận trên, 2) nêu rủi ro cơ bản hoặc tin tức tôi có thể bỏ sót, 3) nói rõ điều kiện nào thì nên vào lệnh hay chờ. Trả lời ngắn gọn bằng tiếng Việt, nêu rõ chỗ nào chỉ là suy đoán.");
  return L.join("\n");
}
function entryNowBox() {
  const sym = S.sel, cx = dailyCtx(); if (!cx) return '<div class="warn">Cần tối thiểu khoảng 80 nến ngày để đánh giá. Đang tải nến ngày…</div>';
  const vz = S.scores[sym] && S.scores[sym].vz, rows = curState(cx.B, cx.I), live = pfRows()[sym], px = live && live.price != null ? live.price : null;
  const nv = S.news[sym]; if (!nv) askNews(false);
  const N = newsImpact(nv && nv.items), ML = S.ana && S.ana.symbol === sym ? S.ana.ml : null, E = entryVerdict(rows, vz, {news: nv ? N : null, ml: ML && ML.ok !== false ? ML : null});
  const dayPct = live && live.ref ? live.price / live.ref - 1 : null, NA = newsAdvice(N, vz, dayPct);
  const pos = posGet(sym), c = capLoad(), bp = vz ? buyPlan(Object.assign({}, vz, px ? {px} : {}), c.cap, c.risk * NA.factor, 1000) : null;
  const col = E.verdict === "go" ? "lo" : E.verdict === "avoid" ? "hi" : "mid";
  let h = `<div class="mlbox"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="tag ${col}" style="font-size:15px;padding:4px 10px">${esc(E.label)}</span><span style="font-size:12px;color:var(--mute)">Đạt ${E.pass}/${E.n} điều kiện${E.hardNo ? " · chặn bởi: " + esc(E.hardNo) : ""}</span>
    <button type="button" id="askAi" style="margin-left:auto;font-size:12px">Hỏi AI về mã này</button></div>`;
  h += `<table class="mt" style="margin-top:8px"><thead><tr><th></th><th>Điều kiện vào lệnh</th><th>Hiện tại</th></tr></thead><tbody>${E.checks.map(k => `<tr><td class="${k.ok ? "up" : "down"}">${k.ok ? "✓" : "✗"}</td><td>${esc(k.name)}</td><td style="color:var(--mute)">${esc(k.why)}</td></tr>`).join("")}</tbody></table>`;
  h += `<div class="sub">Từng nhóm chỉ báo góp phần gì</div>` + E.groups.filter(g => g.rows.length).map(g => {
    const w = Math.round(Math.abs(g.net) * 50), cls = g.net > 0.2 ? "up" : g.net < -0.2 ? "down" : "";
    return `<div style="margin:6px 0"><div style="display:flex;gap:8px;align-items:center"><b>${g.name}</b><span class="${cls}" style="font-size:12px">${g.net > 0.2 ? "ủng hộ vào lệnh" : g.net < -0.2 ? "phản đối vào lệnh" : "trung lập"}</span>
      <span class="tr" style="flex:1;max-width:140px;position:relative;height:6px;background:var(--panel2);border-radius:3px"><span style="position:absolute;top:0;height:6px;border-radius:3px;${g.net >= 0 ? "left:50%;background:var(--up)" : "right:50%;background:var(--down)"};width:${w}%"></span></span></div>
      <div style="font-size:12px;color:var(--mute)">${esc(g.role)}</div><div style="font-size:12px">${g.rows.map(r => `<span class="${r.tone > 0 ? "up" : r.tone < 0 ? "down" : ""}">${r.tone > 0 ? "▲" : r.tone < 0 ? "▼" : "●"}</span> ${esc(r.n)}: ${esc(r.txt)}`).join("<br>")}</div></div>`; }).join("");
  h += `<div class="sub">Tin tức ảnh hưởng thế nào tới điểm vào</div>` + (nv ? `<div style="font-size:12px;line-height:1.5">${NA.lines.map(x => "• " + esc(x)).join("<br>")}</div>`
    + N.items.map(x => `<div style="margin-top:6px;font-size:12px"><span class="tag ${x.sent >= 0.25 ? "lo" : x.sent <= -0.25 ? "hi" : ""}">${esc(x.label || "")}</span> ${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>` : esc(x.title)}<span style="color:var(--mute)"> · ${esc(x.source || "")} · ${ago(x.ts)}</span>${(x.cats || []).length ? `<div style="color:var(--mute);font-size:12px">${esc(x.cats[0])}: ${esc(CAT_FX[x.cats[0]] || "")}</div>` : ""}</div>`).join("") : '<div style="color:var(--mute);font-size:12px">Đang tải tin tức…</div>');
  h += `<div class="sub">Học máy</div><div style="font-size:12px">${ML && ML.ok !== false ? (ML.edge ? `Đã vượt kiểm định: xác suất tăng sau vài phiên <b>${(ML.probUp * 100).toFixed(0)}%</b>, đã tính vào điều kiện trên.` : "Chưa chứng minh được lợi thế nên <b>không</b> dùng để quyết định mã này.") : S.ana && S.ana.mlBusy ? "Đang tự chạy…" : "Chưa có kết quả (tự chạy khi mở phân tích, nếu bật trong Cá nhân hóa)."}</div>`;
  if (vz && bp) h += `<div class="sub">Nếu vào lệnh bây giờ</div><div class="kv"><span>Giá vào</span><span><b>${(px || vz.px).toFixed(2)}</b></span><span>Cắt lỗ</span><span class="down">${vz.stop.toFixed(2)} (−${vz.dn.toFixed(2)}%)</span><span>Chốt lời / kháng cự</span><span>${vz.res == null ? "–" : vz.res.toFixed(2)}</span><span>Số cổ theo vốn và rủi ro${NA.factor < 1 ? " (đã giảm 50% vì tin xấu)" : ""}</span><span><b>${bp.qty.toLocaleString("vi-VN")}</b>${bp.qty ? " · " + vndFull(bp.cost) + " · lỗ tối đa " + vndFull(bp.maxLoss) : ""}</span></div>`;
  h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">Kết luận chỉ dựa trên giá và chỉ báo, chưa xét tin tức, cơ bản doanh nghiệp hay khẩu vị của bạn. "Có thể vào" là điều kiện kỹ thuật đang thuận lợi, không phải lời hứa sinh lời.</div><div id="askOut"></div></div>`;
  return h;
}
document.addEventListener("click", e => {
  if (e.target.id !== "askAi") return;
  const sym = S.sel, cx = dailyCtx(); if (!cx) return;
  const vz = S.scores[sym] && S.scores[sym].vz, nv = S.news[sym], N = newsImpact(nv && nv.items), ML = S.ana && S.ana.symbol === sym ? S.ana.ml : null, ex = {news: nv ? N : null, ml: ML && ML.ok !== false ? ML : null}, E = entryVerdict(curState(cx.B, cx.I), vz, ex), live = pfRows()[sym], txt = askPrompt(sym, E, vz, posGet(sym), live && live.price, ex);
  const out = $("askOut"); out.innerHTML = `<div class="sub">Câu hỏi đã soạn sẵn. Dán vào Claude (đã kết nối DNSE MCP)</div><textarea id="askTxt" readonly style="width:100%;min-height:150px;font-size:12px;background:var(--panel2);color:inherit;border:1px solid var(--line);border-radius:6px;padding:6px"></textarea>`;
  $("askTxt").value = txt; $("askTxt").select();
  try { navigator.clipboard.writeText(txt).then(() => toast("Đã sao chép. Dán vào Claude."), () => toast("Bấm Ctrl+C để sao chép.")); } catch (x) { toast("Bấm Ctrl+C để sao chép."); }
});
function dailyCtx() {
  const raw = S.daily[S.sel]; if (!raw) return null;
  const B = barsLive(raw); if (B.length < 80) return null;
  const key = S.sel + "|" + B.length + "|" + B[B.length - 1].close;
  if (!S.ctx || S.ctx.key !== key) S.ctx = {key, B, I: calcInd(B)};
  return S.ctx;
}
function indBox() {
  const raw = S.daily[S.sel];
  if (!raw) return '<div class="mlbox"><div class="warn">Đang tải nến ngày…</div></div>';
  return indBoxFrom(barsLive(raw), S.sel);
}
function indBoxFrom(B, key0) {
  if (B.length < 80) return `<div class="mlbox"><div class="warn">Mới có ${B.length} nến ngày; cần tối thiểu khoảng 80 phiên để tính Ichimoku và kiểm chứng tín hiệu.</div></div>`;
  const key = key0 + "|" + B.length + "|" + B[B.length - 1].close;
  if (!S.indCache || S.indCache.key !== key) { const I = calcInd(B); S.indCache = {key, I, st: sigStats(B, I), state: curState(B, I)}; }
  const {I, st, state} = S.indCache, L = I.N - 1, c = I.c[L], p2 = x => x.toFixed(2);
  const bull = state.filter(r => r.tone > 0).length, tot = state.length, bias = bull / tot >= 0.7 ? ["Nghiêng tăng", "up"] : bull / tot <= 0.3 ? ["Nghiêng giảm", "down"] : ["Lẫn lộn", ""];
  let h = `<div class="mlbox"><div style="font-size:13px"><b>Hợp lưu chỉ báo: ${bull}/${tot} nghiêng tăng</b> <span class="${bias[1]} b">· ${bias[0]}</span></div>
    <div class="tr" style="height:6px;background:var(--line);border-radius:3px;margin:6px 0;overflow:hidden"><span style="display:block;height:100%;width:${(bull / tot * 100).toFixed(0)}%;background:var(--up)"></span></div>
    <table class="mt fx s4"><thead><tr><th>Chỉ báo</th><th>Trạng thái</th><th></th></tr></thead><tbody>${state.map(r =>
      `<tr><td>${esc(r.n)}</td><td>${esc(r.txt)}</td><td class="${r.tone > 0 ? "up" : r.tone < 0 ? "down" : ""}"><b>${r.tone > 0 ? "▲" : r.tone < 0 ? "▼" : "●"}</b></td></tr>`).join("")}</tbody></table>
    <div style="color:var(--mute);font-size:12px;margin-top:4px">▲ nghiêng tăng · ▼ nghiêng giảm · ● trung tính/cảnh báo. Tính trên nến ngày đến ${esc(new Date(B[L].time * 1000).toISOString().slice(0, 10))}.</div></div>`;
  const act = st.filter(r => r.active);
  h += "<h4>Điểm vào đang xuất hiện (3 phiên gần nhất)</h4><div class='mlbox'>";
  if (!act.length) h += `<div style="font-size:12px">Chưa có tín hiệu vào lệnh mới trong 3 phiên gần nhất. Theo dõi các tín hiệu ở bảng bên dưới.</div>`;
  else {
    const atr = I.atr[L], stop = atr ? c - 2 * atr : NA, mf = qtl(act.map(r => r.mfe).filter(vv), .5), mf75 = qtl(act.map(r => r.mfe75).filter(vv), .5), md = qtl(act.map(r => r.mae).filter(vv), .5);
    h += act.map(r => `<div style="font-size:12px;margin:3px 0"><b>${esc(r.sig.n)}</b> · <span class="${r.vcls}">${r.verdict}</span>${r.n ? ` · lịch sử ${r.n} lần, thắng ${pct(r.win, 0)} (so với ${pct(r.baseWin, 0)} nếu vào ngẫu nhiên)` : ""}</div>`).join("");
    h += `<div class="kv"><span>Giá tham chiếu (đóng cửa gần nhất)</span><span><b>${p2(c)}</b></span>`
      + (stop != null ? `<span>Cắt lỗ tham khảo (−2×ATR14)</span><span class="down">${p2(stop)} (${sp(stop / c - 1, 1)})</span>` : "")
      + (vv(I.kij[L]) ? `<span>Hỗ trợ theo Ichimoku (Kijun · đáy mây)</span><span>${p2(I.kij[L])} · ${vv(I.cBot[L]) ? p2(I.cBot[L]) : "–"}</span>` : "")
      + (mf != null ? `<span>Lợi nhuận tối đa từng đạt sau tín hiệu (trung vị / P75 trong 20 phiên)</span><span class="up">${p2(c * (1 + mf))} (${sp(mf, 1)}) / ${p2(c * (1 + mf75))} (${sp(mf75, 1)})</span>` : "")
      + (md != null ? `<span>Mức lỗ sâu nhất từng gặp (trung vị)</span><span class="down">${p2(c * (1 + md))} (${sp(md, 1)})</span>` : "") + `</div>
      <div style="color:var(--mute);font-size:12px">Đây là <b>mức cao nhất từng chạm</b> trong 20 phiên sau tín hiệu, không phải mức bạn chắc chắn bán được. Lãi thực tế khi giữ 10 phiên được ghi ở bảng dưới (đã trừ ${(COST * 100).toFixed(1)}% chi phí).</div>`;
  }
  h += "</div><h4>Kiểm chứng từng tín hiệu trên lịch sử của chính mã này</h4><div class='mlbox'>";
  h += `<table class="mt"><thead><tr><th>Tín hiệu</th><th>Số lần</th><th title="Tỷ lệ lệnh có lãi ròng sau 10 phiên">Thắng 10p</th><th title="Lãi ròng trung bình sau 10 phiên, đã trừ chi phí">Lãi TB</th><th title="Trung vị mức cao nhất đạt được trong 20 phiên sau vào lệnh">Cao nhất 20p</th><th title="Trung vị mức thấp nhất trong 20 phiên">Thấp nhất 20p</th><th>Nhận định</th></tr></thead><tbody>`
    + st.map(r => `<tr><td>${esc(r.sig.n)}${r.active ? ' <span class="tag lo">đang có</span>' : ""}</td><td>${r.n}</td><td>${r.n ? pct(r.win, 0) : "–"}</td><td class="${zc(r.avg)}">${r.n ? sp(r.avg, 1) : "–"}</td><td class="up">${r.n ? sp(r.mfe, 1) : "–"}</td><td class="down">${r.n ? sp(r.mae, 1) : "–"}</td><td class="${r.vcls}">${r.verdict}</td></tr>`).join("") + `</tbody></table>
    <div style="color:var(--mute);font-size:12px;margin-top:6px">Vào ở giá mở cửa phiên sau tín hiệu, bán ở giá đóng cửa sau 10 phiên, trừ ${(COST * 100).toFixed(1)}% chi phí. Mỗi tín hiệu cách nhau ít nhất 5 phiên. Tỷ lệ thắng nếu vào ngẫu nhiên cùng kỳ: <b>${pct(st[0].baseWin, 0)}</b>, lãi TB ${sp(st[0].baseAvg, 1)}. "Có dấu hiệu" chỉ khi mẫu ≥ 12 lần, cận dưới khoảng tin cậy 95% của tỷ lệ thắng trên 50%, lãi TB dương và hơn mức ngẫu nhiên ≥ 5 điểm %. Tám tín hiệu được thử cùng lúc nên một vài cái "đạt" vẫn có thể do ngẫu nhiên; mẫu thường rất ít. Quá khứ không đảm bảo tương lai.</div></div>`;
  return h;
}

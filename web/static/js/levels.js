"use strict";
/* Hỗ trợ, kháng cự, đường xu hướng, dòng tiền của một mã. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- hỗ trợ / kháng cự, trendline, dòng tiền ---------------- */
function pivotsOf(B, k = 5, look = 260) {
  const N = B.length, from = Math.max(k, N - look), hi = [], lo = [];
  for (let i = from; i < N - k; i++) {
    let isH = true, isL = true;
    for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (B[j].high > B[i].high) isH = false; if (B[j].low < B[i].low) isL = false; if (!isH && !isL) break; }
    if (isH) hi.push(i);
    if (isL) lo.push(i);
  }
  return {hi, lo};
}
function srLevels(B, I) {
  const N = B.length, c = B[N - 1].close, atr = I.atr[N - 1] || c * 0.02, tol = Math.max(0.6 * atr, 0.006 * c);
  const {hi, lo} = pivotsOf(B, 5);
  const pts = [...hi.map(i => ({i, p: B[i].high})), ...lo.map(i => ({i, p: B[i].low}))].sort((a, b) => a.p - b.p);
  const zones = []; let cur = null;
  for (const q of pts) {
    if (cur && q.p - cur.sum / cur.pts.length <= tol) { cur.pts.push(q); cur.sum += q.p; }
    else { cur = {pts: [q], sum: q.p}; zones.push(cur); }
  }
  const all = zones.map(z => { const ps = z.pts.map(x => x.p); return {lo: Math.min(...ps), hi: Math.max(...ps), mid: z.sum / z.pts.length, n: z.pts.length, first: Math.min(...z.pts.map(x => x.i)), last: Math.max(...z.pts.map(x => x.i))}; }).filter(z => z.n >= 2);
  const above = all.filter(z => z.mid > c * 1.003).sort((a, b) => a.mid - b.mid).slice(0, 3);
  const below = all.filter(z => z.mid < c * 0.997).sort((a, b) => b.mid - a.mid).slice(0, 3);
  const inside = all.find(z => c >= z.lo - tol * 0.3 && c <= z.hi + tol * 0.3) || null;
  return {above, below, inside, tol, atr};
}
function trendLines(B, I) {
  const N = B.length, c = B[N - 1].close, atr = I.atr[N - 1] || c * 0.02, tol = Math.max(0.5 * atr, 0.005 * c), {hi, lo} = pivotsOf(B, 4, 220), out = [];
  const best = (idxs, isLow) => {
    let top = null; const L = idxs.slice(-8);
    for (let a = 0; a < L.length - 1; a++) for (let b = a + 1; b < L.length; b++) {
      const i1 = L[a], i2 = L[b]; if (i2 - i1 < 8) continue;
      const y1 = isLow ? B[i1].low : B[i1].high, y2 = isLow ? B[i2].low : B[i2].high, slope = (y2 - y1) / (i2 - i1);
      if (isLow ? slope <= 0 : slope >= 0) continue;
      let ok = true;
      for (let j = i1; j < N; j++) { const y = y1 + slope * (j - i1), cl = B[j].close; if (isLow ? cl < y - tol : cl > y + tol) { ok = false; break; } }
      if (!ok) continue;
      const t = idxs.filter(i => i >= i1 && Math.abs((isLow ? B[i].low : B[i].high) - (y1 + slope * (i - i1))) <= tol).length, yNow = y1 + slope * (N - 1 - i1);
      const score = t * 10 + (i2 / N) * 5 + Math.min(60, N - 1 - i1) / 10;
      if (!top || score > top.score) top = {score, i1, i2, y1, y2, slope, touches: t, yNow, isLow};
    }
    return top;
  };
  const up = best(lo, true), dn = best(hi, false);
  if (up) out.push(Object.assign({kind: "up"}, up));
  if (dn) out.push(Object.assign({kind: "down"}, dn));
  return out;
}
function movingSum(x, n) { const o = fillA(x.length); let s = 0; for (let i = 0; i < x.length; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) o[i] = s; } return o; }
function calcFlow(I) {
  const N = I.N, c = I.c, h = I.h, l = I.l, v = I.v;
  I.tp = c.map((x, i) => (h[i] + l[i] + x) / 3);
  I.mfv = c.map((x, i) => { const r = h[i] - l[i]; return r > 0 ? (((x - l[i]) - (h[i] - x)) / r) * v[i] : 0; });
  const sm = movingSum(I.mfv, 20), sv = movingSum(v, 20);
  I.cmf = sm.map((s, i) => s == null || !sv[i] ? NA : s / sv[i]);
  I.obv = fillA(N); let o = 0; for (let i = 0; i < N; i++) { if (i > 0) o += c[i] > c[i - 1] ? v[i] : c[i] < c[i - 1] ? -v[i] : 0; I.obv[i] = o; }
  I.ad = fillA(N); let a = 0; for (let i = 0; i < N; i++) { a += I.mfv[i]; I.ad[i] = a; }
  const pos = fillA(N), neg = fillA(N);
  for (let i = 1; i < N; i++) { const rf = I.tp[i] * v[i]; pos[i] = I.tp[i] > I.tp[i - 1] ? rf : 0; neg[i] = I.tp[i] < I.tp[i - 1] ? rf : 0; }
  pos[0] = 0; neg[0] = 0;
  const ps = movingSum(pos, 14), ns = movingSum(neg, 14);
  I.mfi = ps.map((p, i) => p == null ? NA : ns[i] === 0 ? 100 : 100 - 100 / (1 + p / ns[i]));
  I.vsma = smaA(v, 20);
  return I;
}
const slopeN = (x, n) => { const s = x.slice(-n).filter(vv), m = s.length; if (m < 5) return NA; const xm = (m - 1) / 2, ym = s.reduce((a, b) => a + b, 0) / m; let nu = 0, de = 0; s.forEach((y, i) => { nu += (i - xm) * (y - ym); de += (i - xm) ** 2; }); return nu / de; };
function spark(vals, w = 260, h = 46, color = "var(--accent)") {
  const s = vals.filter(vv); if (s.length < 3) return "";
  const mn = Math.min(...s), mx = Math.max(...s), rg = mx - mn || 1;
  const pts = s.map((y, i) => `${(i / (s.length - 1) * w).toFixed(1)},${(h - 3 - (y - mn) / rg * (h - 6)).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" style="display:block"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6"/></svg>`;
}
function levelsBox(B, I) {
  const N = B.length, c = B[N - 1].close, sr = srLevels(B, I), tl = trendLines(B, I), f = x => x.toFixed(2), d = z => (z / c - 1);
  const row = (z, k) => `<tr><td class="${k === "KC" ? "down" : "up"}"><b>${k === "KC" ? "Kháng cự" : "Hỗ trợ"}</b></td><td>${f(z.lo)} – ${f(z.hi)}</td><td>${z.n} lần chạm</td><td class="${d(z.mid) >= 0 ? "up" : "down"}">${sp(d(z.mid), 1)}</td></tr>`;
  let h = `<div class="mlbox"><table class="mt fx s4"><thead><tr><th>Loại</th><th>Vùng giá</th><th>Độ mạnh</th><th>Cách giá hiện tại</th></tr></thead><tbody>`
    + [...sr.above.slice().reverse().map(z => row(z, "KC")), ...sr.below.map(z => row(z, "HT"))].join("") + `</tbody></table>`;
  if (!sr.above.length && !sr.below.length) h = `<div class="mlbox"><div class="warn">Chưa dò được vùng hỗ trợ/kháng cự có từ 2 lần chạm trở lên trong dữ liệu hiện có.</div>`;
  if (sr.inside) h += `<div style="font-size:12px;margin-top:4px">Giá đang <b>nằm trong vùng ${f(sr.inside.lo)} – ${f(sr.inside.hi)}</b> (${sr.inside.n} lần chạm): vùng này đang đóng vai trò hỗ trợ hoặc kháng cự tùy hướng thoát ra.</div>`;
  const nu = sr.above[0], nd = sr.below[0];
  if (nu && nd) h += `<div style="font-size:12px;margin-top:4px">Biên độ gần nhất: hỗ trợ <b>${f(nd.mid)}</b> (${sp(d(nd.mid), 1)}) ↔ kháng cự <b>${f(nu.mid)}</b> (${sp(d(nu.mid), 1)}). Tỷ lệ lời/lỗ nếu mua ở giá hiện tại, cắt lỗ dưới hỗ trợ và chốt lời ở kháng cự: <b>${((nu.mid - c) / Math.max(1e-9, c - nd.lo)).toFixed(2)}</b>.</div>`;
  if (tl.length) {
    h += `<table class="mt fx s4" style="margin-top:8px"><thead><tr><th>Đường xu hướng</th><th>Giá trị hôm nay</th><th>Độ dốc/phiên</th><th>Số điểm chạm</th></tr></thead><tbody>`
      + tl.map(t => `<tr><td class="${t.kind === "up" ? "up" : "down"}"><b>${t.kind === "up" ? "Xu hướng tăng (nối đáy)" : "Xu hướng giảm (nối đỉnh)"}</b></td><td>${f(t.yNow)} (${sp(t.yNow / c - 1, 1)})</td><td>${sp(t.slope / c, 2)}</td><td>${t.touches}${t.touches < 3 ? " · chưa xác nhận" : ""}</td></tr>`).join("") + `</tbody></table>`;
  } else h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">Chưa có đường xu hướng nào thỏa điều kiện (không bị phá vỡ bởi giá đóng cửa).</div>`;
  return h + `<div style="color:var(--mute);font-size:12px;margin-top:6px">Dò tự động từ các đỉnh/đáy cục bộ (cửa sổ 5 phiên); vùng gom theo biên độ khoảng 0,6×ATR. Đây là công cụ vẽ giúp quan sát, độ tin cậy thấp khi chỉ có 2 lần chạm. Giá thủng hỗ trợ/vượt kháng cự cần xác nhận bằng khối lượng.</div></div>`;
}
function flowBox(B, I) {
  const N = I.N, L = N - 1, c = I.c, f1 = x => x.toFixed(2);
  const cmf = I.cmf[L], cmf5 = I.cmf.slice(-6, -1).filter(vv), mfi = I.mfi[L], rel = I.vsma[L] ? I.v[L] / I.vsma[L] : NA;
  const ps = slopeN(c, 20) / c[L], os = slopeN(I.obv, 20), as_ = slopeN(I.ad, 20), osn = os / Math.max(1, I.vsma[L] || 1), asn = as_ / Math.max(1, I.vsma[L] || 1);
  let upV = 0, dnV = 0, spikeUp = 0, spikeDn = 0, inV = 0, outV = 0;
  for (let i = N - 20; i < N; i++) {
    const up = c[i] >= (B[i].open || c[i]);
    if (up) upV += I.v[i]; else dnV += I.v[i];
    if (I.vsma[i] && I.v[i] >= 2 * I.vsma[i]) { if (up) spikeUp++; else spikeDn++; }
    const rf = I.tp[i] * I.v[i] * 1000 / 1e9;
    if (i > 0 && I.tp[i] > I.tp[i - 1]) inV += rf; else if (i > 0 && I.tp[i] < I.tp[i - 1]) outV += rf;
  }
  let pv = 0, vv_ = 0; for (let i = N - 20; i < N; i++) { pv += I.tp[i] * I.v[i]; vv_ += I.v[i]; }
  const vwap = vv_ ? pv / vv_ : NA, ratio = dnV ? upV / dnV : NA;
  const rows = [];
  const add = (n, txt, tone) => rows.push({n, txt, tone});
  if (vv(cmf)) add("CMF(20) – áp lực mua/bán theo vị trí giá đóng trong biên độ", f1(cmf) + (cmf > 0.1 ? " · tiền vào mạnh" : cmf > 0.03 ? " · tiền vào nhẹ" : cmf < -0.1 ? " · tiền ra mạnh" : cmf < -0.03 ? " · tiền ra nhẹ" : " · cân bằng"), cmf > 0.03 ? 1 : cmf < -0.03 ? -1 : 0);
  if (cmf5.length) { const m5 = cmf5.reduce((a, b) => a + b, 0) / cmf5.length; add("Xu hướng CMF (so với trung bình 5 phiên trước)", cmf > m5 ? "Đang cải thiện" : "Đang suy yếu", cmf > m5 ? 1 : -1); }
  if (vv(mfi)) add("MFI(14) – RSI có trọng số khối lượng", mfi.toFixed(0) + (mfi >= 80 ? " · quá mua" : mfi <= 20 ? " · quá bán" : mfi >= 50 ? " · nghiêng mua" : " · nghiêng bán"), mfi >= 80 || mfi <= 20 ? 0 : mfi >= 50 ? 1 : -1);
  add("OBV 20 phiên so với giá", ps > 0 && osn > 0 ? "Giá tăng, OBV tăng · xác nhận" : ps > 0 && osn <= 0 ? "Giá tăng nhưng OBV giảm · phân kỳ âm (cảnh báo)" : ps <= 0 && osn > 0 ? "Giá giảm nhưng OBV tăng · phân kỳ dương (có thể tích lũy)" : "Giá giảm, OBV giảm · xác nhận yếu", ps > 0 && osn > 0 ? 1 : ps <= 0 && osn > 0 ? 1 : -1);
  add("A/D (tích lũy/phân phối) 20 phiên", asn > 0 ? "Đang tích lũy" : "Đang phân phối", asn > 0 ? 1 : -1);
  if (vv(ratio)) add("Khối lượng phiên tăng ÷ phiên giảm (20 phiên)", ratio.toFixed(2) + (ratio > 1.2 ? " · phe mua chi phối" : ratio < 0.8 ? " · phe bán chi phối" : " · cân bằng"), ratio > 1.2 ? 1 : ratio < 0.8 ? -1 : 0);
  if (vv(vwap)) add("Giá so với VWAP 20 phiên", `${f1(c[L])} vs ${f1(vwap)} (${sp(c[L] / vwap - 1, 1)})`, c[L] > vwap ? 1 : -1);
  const bull = rows.filter(r => r.tone > 0).length, bear = rows.filter(r => r.tone < 0).length, net = inV - outV;
  const verdict = bull - bear >= 3 ? ["Dòng tiền đang vào", "up"] : bear - bull >= 3 ? ["Dòng tiền đang rút ra", "down"] : ["Dòng tiền chưa rõ hướng", ""];
  let h = `<div class="mlbox"><div style="font-size:13px"><b>${verdict[0]}</b> <span class="${verdict[1]} b">· ${bull} tín hiệu tích cực, ${bear} tiêu cực</span></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0"><div><div style="font-size:12px;color:var(--mute)">CMF(20) · 60 phiên</div>${spark(I.cmf.slice(-60), 260, 44, "#38bdf8")}</div><div><div style="font-size:12px;color:var(--mute)">OBV · 60 phiên</div>${spark(I.obv.slice(-60), 260, 44, "#a78bfa")}</div></div>
    <table class="mt fx s4"><thead><tr><th>Chỉ số</th><th>Trạng thái</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.n)}</td><td>${esc(r.txt)}</td><td class="${r.tone > 0 ? "up" : r.tone < 0 ? "down" : ""}"><b>${r.tone > 0 ? "▲" : r.tone < 0 ? "▼" : "●"}</b></td></tr>`).join("")}</tbody></table></div>`;
  h += `<h4>Giá trị giao dịch 20 phiên gần nhất (ước tính)</h4><div class="mlbox"><div class="kv"><span>Tiền vào ước tính (phiên giá tăng)</span><span class="up">${inV.toFixed(1)} tỷ</span><span>Tiền ra ước tính (phiên giá giảm)</span><span class="down">${outV.toFixed(1)} tỷ</span><span>Ròng</span><span class="${zc(net)}"><b>${net >= 0 ? "+" : ""}${net.toFixed(1)} tỷ</b></span>
    <span>Phiên khối lượng đột biến (≥ 2× TB 20 phiên)</span><span>${spikeUp} phiên tăng · ${spikeDn} phiên giảm</span><span>Khối lượng hôm nay so với TB 20 phiên</span><span>${vv(rel) ? rel.toFixed(2) + "×" : "–"}</span></div>
    <div style="color:var(--mute);font-size:12px;margin-top:4px">Ước tính theo (giá điển hình × khối lượng) và chiều biến động giá, <b>không phải</b> dòng tiền thực của tổ chức, khối ngoại hay tự doanh (DNSE chưa cung cấp phần này trong dữ liệu đang dùng).</div></div>`;
  h += `<h4>10 phiên gần nhất</h4><div class="mlbox"><table class="mt fx s4"><thead><tr><th>Ngày</th><th>Đóng cửa</th><th>% ngày</th><th>KL ÷ TB20</th><th>Giá trị</th></tr></thead><tbody>`;
  for (let i = N - 1; i >= Math.max(1, N - 10); i--) {
    const ch = c[i] / c[i - 1] - 1, rl = I.vsma[i] ? I.v[i] / I.vsma[i] : NA;
    h += `<tr><td>${esc(new Date(B[i].time * 1000).toISOString().slice(5, 10))}</td><td>${f1(c[i])}</td><td class="${zc(ch)}">${sp(ch, 1)}</td><td${vv(rl) && rl >= 2 ? ' class="b"' : ""}>${vv(rl) ? rl.toFixed(2) + "×" : "–"}</td><td>${(I.tp[i] * I.v[i] * 1000 / 1e9).toFixed(1)} tỷ</td></tr>`;
  }
  return h + `</tbody></table></div>`;
}

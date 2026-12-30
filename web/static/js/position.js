"use strict";
/* Kiểm thử chiến lược, giá vốn, đánh giá vị thế, dòng điểm, kế hoạch bán. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- kiểm tra chiến lược (backtest) ---------------- */
const memo = (I, key, fn) => { I._m = I._m || {}; return I._m[key] || (I._m[key] = fn()); };
const crossUp = (a, b, i) => vv(a[i]) && vv(b[i]) && vv(a[i - 1]) && vv(b[i - 1]) && a[i - 1] <= b[i - 1] && a[i] > b[i];
const crossDn = (a, b, i) => vv(a[i]) && vv(b[i]) && vv(a[i - 1]) && vv(b[i - 1]) && a[i - 1] >= b[i - 1] && a[i] < b[i];
function bullCount(I, i) {
  let n = 0, t = 0; const chk = (ok, avail = true) => { if (avail) { t++; if (ok) n++; } };
  chk(I.c[i] > I.cTop[i], vv(I.cTop[i])); chk(I.ten[i] > I.kij[i], vv(I.kij[i])); chk(I.c[i] > I.c[i - 26], i >= 26); chk(I.saR[i] > I.sbR[i], vv(I.saR[i]) && vv(I.sbR[i]));
  chk(I.rsi[i] >= 50 && I.rsi[i] < 70, vv(I.rsi[i])); chk(I.hist[i] > 0, vv(I.hist[i])); chk(I.st.dir[i] === 1, vv(I.st.dir[i]));
  chk(I.c[i] > I.sma50[i], vv(I.sma50[i])); chk(I.sma50[i] > I.sma200[i], vv(I.sma200[i])); chk(I.cmf[i] > 0.03, vv(I.cmf[i]));
  return {n, t};
}
/* ---------------- giá vốn của người dùng: đánh giá rủi ro tại vùng giá đó ---------------- */
function posLoad() { try { return JSON.parse(localStorage.getItem("dnsePos") || "{}") || {}; } catch (e) { return {}; } }
function posSave(m) { pstore("dnsePos", JSON.stringify(m)); if (typeof pfSoon === "function") pfSoon(); }
function posGet(sym) { const p = lotsFix(posLoad()[sym]); return p && p.cost > 0 ? p : null; }
function lotsFix(p) { if (!p || !Array.isArray(p.lots) || !p.lots.length) return p; let q = 0, v = 0; for (const l of p.lots) { q += l.q; v += l.q * l.p; } return Object.assign({}, p, {qty: q, cost: q > 0 ? r2(v / q) : 0}); }
function holdCalc(pm, rows, scores, unit, buy, sell) {
  unit = unit || 1000; buy = buy == null ? 0.0025 : buy; sell = sell == null ? 0.0035 : sell;
  const out = [], miss = []; let tot = 0;
  for (const sym of Object.keys(pm || {})) {
    const p = lotsFix(pm[sym]); if (!p || !(p.cost > 0)) continue;
    const r = rows[sym], px = r && r.price != null ? r.price : null, q = p.qty > 0 ? p.qty : 0;
    if (!q) { miss.push([sym, "chưa nhập số lượng"]); continue; }
    if (px == null) { miss.push([sym, "chưa có giá"]); continue; }
    const cost2 = r2(p.cost), val = Math.round(q * px * unit), costV = Math.round(q * cost2 * unit), pnl = Math.round(q * (px * (1 - sell) - cost2 * (1 + buy)) * unit);
    const vz = scores && scores[sym] && scores[sym].vz;
    let stop = null, src = "";
    if (p.stop > 0) { stop = p.stop; src = "của bạn"; } else if (vz && vz.stop > 0 && vz.stop < px) { stop = vz.stop; src = "kỹ thuật"; } else { stop = px * 0.93; src = "−7%"; }
    const risk = stop < px ? q * (px - stop) * unit : 0;
    const live = !(r && r.off), ref = r.ref > 0 && live ? r.ref : null, dayPnl = ref ? Math.round(q * (px - ref) * unit) : null;   // chưa có giá trực tiếp: không tính "hôm nay" (giá đóng cửa phiên trước so với tham chiếu cũ là biến động của phiên trước)
    out.push({sym, ref, dayPnl, dayPct: ref ? px / ref - 1 : null, off: !!(r && r.off), offDate: r && r.offDate, qty: q, cost: cost2, px, val, costV, pnl, pnlPct: costV ? r2(pnl / costV * 100) / 100 : 0, stop, src, risk, sector: (r && r.sector) || "Khác", lots: p.lots ? p.lots.length : 0});
    tot += val;
  }
  for (const o of out) o.w = tot ? o.val / tot : 0;
  out.sort((x, y) => y.val - x.val);
  const sec = {}; for (const o of out) sec[o.sector] = (sec[o.sector] || 0) + o.val;
  const secs = Object.entries(sec).map(([k, v]) => ({sector: k, val: v, w: tot ? v / tot : 0})).sort((x, y) => y.val - x.val);
  const warns = [];
  for (const o of out) if (out.length > 1 && o.w > 0.30) warns.push(`${o.sym} chiếm ${(o.w * 100).toFixed(0)}% giá trị, vượt ngưỡng 30%`);
  for (const k of secs) if (secs.length > 1 && k.w > 0.40) warns.push(`Ngành ${k.sector} chiếm ${(k.w * 100).toFixed(0)}%, vượt ngưỡng 40%`);
  if (out.length === 1) warns.push("Chỉ có một mã: toàn bộ rủi ro tập trung vào một doanh nghiệp");
  const sum = k => out.reduce((a, o) => a + o[k], 0), costT = sum("costV"), pnlT = sum("pnl");
  const dayT = out.reduce((a, o) => a + (o.dayPnl || 0), 0), dayBase = out.reduce((a, o) => a + (o.dayPnl != null ? o.val : 0), 0);
  return {rows: out, secs, warns, miss, tot, dayT, dayPct: dayBase - dayT ? dayT / (dayBase - dayT) : 0, costT, pnlT, pnlPct: costT ? pnlT / costT : 0, riskT: sum("risk"), riskPct: tot ? sum("risk") / tot : 0};
}
function holdBox() {
  const sym = S.sel, unit = (S.ana && S.ana.trade && S.ana.trade.unit) || 1000, rows = pfRows(), pm = posLoad(), cls = x => zc(x);
  const one = {}; if (pm[sym]) one[sym] = pm[sym];
  const H = holdCalc(one, rows, S.scores, unit, POS_BUY, POS_SELL), A = holdCalc(pm, rows, S.scores, unit, POS_BUY, POS_SELL);
  if (!H.rows.length) return `<div class="warn" id="holdBox">${H.miss.length ? esc(sym) + ": " + esc(H.miss[0][1]) + ". Nhập số cổ phiếu và đảm bảo mã có giá để tính." : "Bạn chưa nhập khoản nào cho " + esc(sym) + ". Nhập giá vốn ở phần bên dưới."} Toàn bộ danh mục xem ở panel "Danh mục của tôi".</div>`;
  const o = H.rows[0], w = A.tot ? o.val / A.tot : 0;
  return `<div class="mlbox" id="holdBox"><div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:8px">
    <div><div style="color:var(--mute);font-size:12px">Giá trị ${esc(sym)}</div><b style="font-size:18px">${vndFull(o.val)}</b></div>
    <div><div style="color:var(--mute);font-size:12px">Lãi/lỗ (như app DNSE)</div><b class="${cls(o.pnl)}" style="font-size:18px">${o.pnl >= 0 ? "+" : "−"}${vndFull(Math.abs(o.pnl))} (${sp(o.pnlPct, 2)})</b></div>
    <div><div style="color:var(--mute);font-size:12px">Mất nếu chạm cắt lỗ ${o.stop.toFixed(2)} (${esc(o.src)})</div><b class="down" style="font-size:18px">−${vndFull(o.risk)} (${(o.val ? o.risk / o.val * 100 : 0).toFixed(2)}%)</b></div></div>
    <div style="font-size:12px;color:var(--mute)">${o.qty.toLocaleString("vi-VN")} cp · giá vốn ${o.cost.toFixed(2)} · giá ${o.px.toFixed(2)}${o.lots ? " · " + o.lots + " lần mua" : ""} · chiếm <b>${(w * 100).toFixed(0)}%</b> giá trị toàn danh mục${A.rows.length < 2 ? " (đây là mã duy nhất)" : ""}. Toàn bộ danh mục xem ở panel "Danh mục của tôi".</div></div>`;
}
// Lãi/lỗ tính như màn Sở hữu của DNSE: (giá − giá hòa vốn) × số lượng. Giá vốn nhập vào chính là "Giá hòa vốn" trong app (đã gồm phí mua); không trừ thêm phí/thuế bán.
const POS_BUY = 0, POS_SELL = 0;
function posLbl() { return "như app DNSE: giá − giá hòa vốn, chưa trừ phí và thuế bán"; }
function posEvents(B, I, cost, tol) {   // những lần giá đóng cửa chạm vùng giá vốn trong lịch sử, và 10 phiên sau đó ra sao
  const N = B.length, ev = []; let last = -99;
  for (let i = 30; i < N - 1; i++) {
    if (Math.abs(B[i].close / cost - 1) > tol || i - last < 5) continue;
    last = i; const j = Math.min(i + 10, N - 1); if (j - i < 10) continue;
    let mn = Infinity; for (let k = i + 1; k <= j; k++) mn = Math.min(mn, B[k].low);
    ev.push({i, date: B[i].time, ret: B[j].close / B[i].close - 1, dd: mn / B[i].close - 1});
  }
  return ev;
}
function posAssess(B, I, sym, p) {
  const N = B.length, c = B[N - 1].close, L = N - 1, cost = p.cost, atr = I.atr[L] || c * 0.02, sr = srLevels(B, I);
  const ret = c / cost - 1, net = c * (1 - POS_SELL) / (cost * (1 + POS_BUY)) - 1, be = cost * (1 + POS_BUY) / (1 - POS_SELL);
  const st = curState(B, I), bull = st.filter(r => r.tone > 0).length, bear = st.filter(r => r.tone < 0).length, tot = bull + bear || 1;
  const tone = (bull - bear) / tot;   // -1..1
  const sup = sr.below[0] || null, sup2 = sr.below[1] || null, res = sr.above[0] || null, res2 = sr.above[1] || null;
  const tol = Math.max(0.6 * atr, 0.006 * cost), inZone = [...sr.above, ...sr.below, ...(sr.inside ? [sr.inside] : [])].find(z => cost >= z.lo - tol * 0.5 && cost <= z.hi + tol * 0.5) || null;
  const stopAtr = c - 2 * atr, stop = sup ? Math.max(sup.lo - 0.3 * atr, stopAtr) : stopAtr;   // cắt lỗ kỹ thuật: dưới hỗ trợ gần nhất nhưng không xa hơn 2 ATR
  const riskPct = (c - stop) / c, atrPct = atr / c;
  const ev = posEvents(B, I, cost, Math.max(tol / cost, 0.01)), n = ev.length, win = ev.filter(e => e.ret > 0).length;
  const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
  const rsi = vv(I.rsi[L]) ? I.rsi[L] : null;
  // mức rủi ro 0..100
  let rk = 40 + (riskPct - 0.05) * 300 + (tone < -0.2 ? 15 : tone > 0.3 ? -10 : 0) + (ret < -0.1 ? 10 : 0) + (rsi != null && rsi > 75 ? 8 : 0);
  rk = Math.max(5, Math.min(95, rk));
  const level = rk >= 62 ? "Cao" : rk >= 38 ? "Trung bình" : "Thấp";
  // khuyến nghị theo quy tắc (không phải lời khuyên đầu tư)
  let act, why = [];
  const nearRes = res && (res.lo / c - 1) < 1.2 * atrPct;
  const belowSup = sup == null ? false : c < sup.lo;
  if (net > 0.03) {
    if (tone < -0.2) { act = "Cân nhắc chốt lời một phần / siết cắt lỗ"; why.push("đang lãi " + sp(net, 1) + " ròng nhưng tín hiệu kỹ thuật nghiêng giảm (" + bull + " tăng / " + bear + " giảm)"); }
    else if (nearRes || (rsi != null && rsi >= 72)) { act = "Giữ, cân nhắc chốt một phần gần kháng cự"; why.push(nearRes ? "giá sát vùng kháng cự " + res.lo.toFixed(2) + "–" + res.hi.toFixed(2) : "RSI " + rsi.toFixed(0) + " quá mua, dễ điều chỉnh"); }
    else { act = "Giữ, nâng dần mức cắt lỗ theo hỗ trợ"; why.push("đang lãi " + sp(net, 1) + " ròng, xu hướng chưa xấu (" + bull + " tăng / " + bear + " giảm)"); }
  } else if (net >= -0.03) {
    if (tone < -0.2) { act = "Rủi ro tăng: cân nhắc thoát gần hòa vốn nếu mất hỗ trợ"; why.push("quanh giá vốn nhưng tín hiệu nghiêng giảm"); }
    else { act = "Giữ theo dõi; hòa vốn thực tế là " + be.toFixed(2); why.push("đang quanh giá vốn, chưa có lợi thế rõ"); }
  } else {
    if (belowSup || (tone < -0.2 && riskPct > 0.07)) { act = "Rủi ro cao: cần kế hoạch thoát, không bình quân giá xuống khi xu hướng còn giảm"; why.push(belowSup ? "giá đã thủng hỗ trợ " + sup.lo.toFixed(2) : "xu hướng giảm và mức cắt lỗ kỹ thuật cách " + (riskPct * 100).toFixed(1) + "%"); }
    else if (tone > 0.2) { act = "Giữ chờ hồi; cân nhắc thoát khi chạm vùng hòa vốn"; why.push("đang lỗ " + sp(net, 1) + " ròng nhưng tín hiệu nghiêng tăng, hỗ trợ " + (sup ? sup.mid.toFixed(2) : "chưa rõ") + " còn giữ"); }
    else { act = "Thận trọng: đặt mức cắt lỗ rõ ràng, chưa nên mua thêm"; why.push("đang lỗ " + sp(net, 1) + " ròng, tín hiệu trung tính"); }
  }
  if (inZone && inZone.mid > c) why.push("giá vốn nằm trong vùng kháng cự " + inZone.lo.toFixed(2) + "–" + inZone.hi.toFixed(2) + " (" + inZone.n + " lần chạm): khi hồi về đây thường gặp lực bán của người mắc kẹt");
  else if (inZone && inZone.mid <= c) why.push("giá vốn nằm trong vùng hỗ trợ " + inZone.lo.toFixed(2) + "–" + inZone.hi.toFixed(2) + " (" + inZone.n + " lần chạm): vùng này từng được giữ");
  return {c, cost, ret, net, be, atr, atrPct, sup, sup2, res, res2, stop, stopAtr, riskPct, bull, bear, tone, rk, level, act, why, ev, n, win, medRet: med(ev.map(e => e.ret)), medDd: med(ev.map(e => e.dd)), rsi, inZone, tol};
}
/* ---------------- đánh giá vị thế hiện tại ---------------- */
/* ---------------- dòng điểm: điểm kỹ thuật và thành phần theo từng phiên ---------------- */
const SF = [["score", "Điểm", "#38bdf8"], ["trend", "Xu hướng", "#a78bfa"], ["momentum", "Động lượng", "#f59e0b"], ["flow", "Dòng tiền", "#2dd4bf"], ["position", "Vị trí giá", "#f472b6"]];
const SF_TIPS = {score: "Điểm kỹ thuật tổng hợp -100..+100 (không gồm cung cầu trong phiên)", trend: "Giá so với SMA20/50/200, giao cắt, độ dốc SMA50", momentum: "RSI, MACD, tăng giảm 10 phiên",
  flow: "Khối lượng so với trung bình và OBV", position: "Vị trí trong biên độ 60 phiên và dải Bollinger"};
S.sf = {}; S.sfAt = {}; S.sfN = 20; S.sfOn = {score: true, trend: true, momentum: true, flow: false, position: false}; S.sfRows = {score: 1, trend: 1, momentum: 1, flow: 1, position: 0, dscore: 1, dtrend: 1, dmomentum: 0, dflow: 0};
function askSf(force) {
  const s = S.sel; if (!s) return;
  if (!force && S.sfAt[s] && Date.now() - S.sfAt[s] < 30000) return;
  S.sfAt[s] = Date.now(); send({action: "score_flow", symbol: s});
}
const sfDelta = (a, k = 1) => a.map((v, i) => v != null && i >= k && a[i - k] != null ? Math.round((v - a[i - k]) * 10) / 10 : null);
function sfCell(v, scale) {
  if (v == null) return '<td class="sfNa">–</td>';
  const a = Math.min(Math.abs(v) / scale, 1) * 0.6, bg = v > 0 ? `rgba(34,197,94,${a.toFixed(2)})` : v < 0 ? `rgba(239,68,68,${a.toFixed(2)})` : "transparent";
  return `<td style="background:${bg}">${v > 0 ? "+" : ""}${v.toFixed(1)}</td>`;
}
function sfChart(d, n) {
  const W = 640, H = 250, L = 34, R = 8, T = 10, B = 22, k = d.dates.length, i0 = Math.max(0, k - n), xs = i => L + (W - L - R) * (i - i0) / Math.max(1, k - 1 - i0);
  const on = SF.filter(x => S.sfOn[x[0]]); let lo = 0, hi = 0;
  for (const [key] of on) for (let i = i0; i < k; i++) { const v = d[key][i]; if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  const stp = hi - lo > 120 ? 40 : 20; lo = Math.floor((lo - 5) / stp) * stp; hi = Math.ceil((hi + 5) / stp) * stp; if (hi - lo < 2 * stp) { hi += stp; lo -= stp; }
  const ys = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  let g = ""; for (let v = lo; v <= hi; v += stp) g += `<line x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}" stroke="var(--line)" ${v === 0 ? "" : 'stroke-dasharray="2 4"'}/><text x="${L - 4}" y="${ys(v) + 3}" text-anchor="end" fill="var(--mute)" font-size="10">${v}</text>`;
  g += `<line x1="${L}" x2="${W - R}" y1="${ys(0)}" y2="${ys(0)}" stroke="var(--mute)" stroke-width="1"/>`;
  for (let j = 0; j < 5; j++) { const i = i0 + Math.round((k - 1 - i0) * j / 4); g += `<text x="${xs(i)}" y="${H - 6}" text-anchor="${j === 0 ? "start" : j === 4 ? "end" : "middle"}" fill="var(--mute)" font-size="10">${d.dates[i].slice(8, 10)}/${d.dates[i].slice(5, 7)}</text>`; }
  for (const [key, , col] of on) {
    let path = "", pen = false; for (let i = i0; i < k; i++) { const v = d[key][i]; if (v == null) { pen = false; continue; } path += `${pen ? "L" : "M"}${xs(i).toFixed(1)} ${ys(v).toFixed(1)}`; pen = true; }
    g += `<path d="${path}" fill="none" stroke="${col}" stroke-width="${key === "score" ? 2.4 : 1.5}" stroke-linejoin="round"/>`;
  }
  return `<div class="sfWrap"><svg id="sfSvg" viewBox="0 0 ${W} ${H}" data-i0="${i0}" data-k="${k}" data-l="${L}" data-r="${R}" data-w="${W}" style="width:100%;height:auto;display:block">${g}<line id="sfCur" y1="${T}" y2="${H - B}" stroke="var(--mute)" stroke-dasharray="3 3" hidden/></svg><div id="sfTip" hidden></div></div>`;
}
function sfBox() {
  const sym = S.sel, d = S.sf[sym]; askSf();
  if (!d) return '<div class="mlbox"><div class="warn">Đang tính dòng điểm…</div></div>';
  if (!d.ok) return `<div class="mlbox"><div class="warn">${esc(d.message || "Chưa đủ dữ liệu.")}</div></div>`;
  const k = d.dates.length, last = i => d.score[k - 1 - i], ds1 = last(0) != null && last(1) != null ? last(0) - last(1) : null, ds5 = last(0) != null && last(5) != null ? last(0) - last(5) : null, N = S.sfN;
  const sg = x => x == null ? "–" : (x > 0 ? "+" : "") + x.toFixed(1), cl = x => zc(x);
  const dl = {}; for (const [key] of SF) dl[key] = sfDelta(d[key]);
  let h = `<div class="mlbox"><div class="sfTop"><div class="sfChips">${SF.map(([key, nm, col]) => `<button type="button" class="sfChip ${S.sfOn[key] ? "on" : ""}" data-sfs="${key}" title="${esc(SF_TIPS[key])}. Bấm để ẩn/hiện" style="--c:${col}"><i></i>${nm} <b>${d[key][k - 1] == null ? "–" : sg(d[key][k - 1])}</b></button>`).join("")}</div>
    <div class="sfDelta"><span>Δ 1 phiên <b class="${cl(ds1)}">${sg(ds1)}</b></span><span>Δ 5 phiên <b class="${cl(ds5)}">${sg(ds5)}</b></span></div></div>`;
  h += sfChart(d, 60);
  const v = last(0), z = zoneOf(v), t = d.trend[k - 1], m = d.momentum[k - 1], f = d.flow[k - 1], pt = (x, a, b) => x == null ? null : x > a ? "tốt" : x < b ? "yếu" : "trung tính";
  h += `<div class="sfRead">${v == null ? "" : `Điểm <b>${sg(v)}</b> (${z}), ${ds5 == null ? "" : ds5 > 3 ? "đang cải thiện" : ds5 < -3 ? "đang suy yếu" : "đi ngang"} so với 5 phiên trước. Xu hướng ${pt(t, 15, -15) || "–"}, động lượng ${pt(m, 15, -15) || "–"}, dòng tiền ${pt(f, 15, -15) || "chưa có dữ liệu"}.`}</div>`;
  h += `<div class="sfHead"><span>Bảng nhiệt ${N} phiên gần nhất · phiên T0 mới nhất ở bên phải</span><span class="seg">${[10, 20, 30].map(n => `<button type="button" data-sfn="${n}" class="${N === n ? "on" : ""}">${n}D</button>`).join("")}</span></div>`;
  const rows = [...SF.map(([key, nm, col]) => [key, nm, col, d[key], 60]), ...SF.filter(x => x[0] !== "position").map(([key, nm, col]) => ["d" + key, "Δ " + nm, col, dl[key], 15])];
  h += `<details class="sfRowsSel" ${S.sfDet ? "open" : ""}><summary>Chỉ số hiển thị ${rows.filter(r => S.sfRows[r[0]]).length}/${rows.length}</summary>${rows.map(r => `<label><input type="checkbox" data-sfr="${r[0]}" ${S.sfRows[r[0]] ? "checked" : ""}> ${esc(r[1])}</label>`).join("")}</details>`;
  const cols = Math.min(N, k), i0 = k - cols;
  h += `<div class="sfScroll" id="sfScroll"><table class="sfT"><thead><tr><th>Chỉ số</th>${Array.from({length: cols}, (_, j) => { const age = cols - 1 - j; return `<th title="${d.dates[i0 + j]}">${age === 0 ? "T0" : "T-" + age}</th>`; }).join("")}</tr></thead><tbody>`
    + rows.filter(r => S.sfRows[r[0]]).map(r => `<tr><td class="sfName"><i style="background:${r[2]}"></i>${esc(r[1])}</td>${r[3].slice(i0).map(x => sfCell(x, r[4])).join("")}</tr>`).join("") + `</tbody></table></div>`;
  setTimeout(() => { const sc = $("sfScroll"); if (sc) sc.scrollLeft = S.sfSL != null ? S.sfSL : sc.scrollWidth; }, 0);
  h += `<div class="sfLeg"><span class="sfGr">Âm</span><span class="sfRd"></span> 0 <span class="sfGn"></span><span class="sfGr">Dương</span> · "–" là chưa đủ dữ liệu · rê chuột vào T để xem ngày</div>`;
  h += `<div class="disc">Đây là điểm kỹ thuật của chính app này (xu hướng 30%, động lượng 25%, dòng tiền 15%, vị trí giá 10%), tính lại cho từng phiên trong quá khứ trên giá đã điều chỉnh; không phải điểm của phần mềm nào khác. Phiên T0 dùng giá trực tiếp nên đổi theo giá khi đang giao dịch. Dòng điểm cho thấy xu hướng cải thiện hay suy yếu, không dự đoán giá và không phải lời khuyên đầu tư.</div></div>`;
  return h;
}
document.addEventListener("click", e => {
  const t = e.target; let b;
  if ((b = t.closest && t.closest("[data-sfs]"))) { S.sfOn[b.dataset.sfs] = !S.sfOn[b.dataset.sfs]; renderAna(true); return; }
  if ((b = t.closest && t.closest("[data-sfn]"))) { S.sfN = +b.dataset.sfn; S.sfSL = null; renderAna(true); }
});
document.addEventListener("scroll", e => { if (e.target && e.target.id === "sfScroll") S.sfSL = e.target.scrollLeft >= e.target.scrollWidth - e.target.clientWidth - 4 ? null : e.target.scrollLeft; }, true);
document.addEventListener("toggle", e => { if (e.target && e.target.classList && e.target.classList.contains("sfRowsSel")) S.sfDet = e.target.open; }, true);
document.addEventListener("change", e => { const r = e.target.dataset && e.target.dataset.sfr; if (!r) return; S.sfRows[r] = e.target.checked ? 1 : 0; S.sfDet = true; renderAna(true); });
document.addEventListener("mousemove", e => {
  const svg = e.target.closest && e.target.closest("#sfSvg"); if (!svg) return;
  const d = S.sf[S.sel]; if (!d || !d.ok) return;
  const rc = svg.getBoundingClientRect(), W = +svg.dataset.w, L = +svg.dataset.l, R = +svg.dataset.r, i0 = +svg.dataset.i0, k = +svg.dataset.k, x = (e.clientX - rc.left) / rc.width * W;
  const i = Math.max(i0, Math.min(k - 1, Math.round(i0 + (x - L) / (W - L - R) * (k - 1 - i0)))), px = L + (W - L - R) * (i - i0) / Math.max(1, k - 1 - i0);
  const cur = $("sfCur"); cur.setAttribute("x1", px); cur.setAttribute("x2", px); cur.hidden = false;
  const tip = $("sfTip"); tip.hidden = false; tip.style.left = Math.min(px / W * 100, 70) + "%";
  tip.innerHTML = `<b>${d.dates[i].slice(8, 10)}/${d.dates[i].slice(5, 7)}/${d.dates[i].slice(0, 4)}</b>` + SF.filter(x => S.sfOn[x[0]]).map(([key, nm, col]) => `<div><i style="background:${col}"></i>${nm} <b>${d[key][i] == null ? "–" : (d[key][i] > 0 ? "+" : "") + d[key][i].toFixed(1)}</b></div>`).join("");
});
document.addEventListener("mouseout", e => { if (e.target.id === "sfSvg") { const c = $("sfCur"), t = $("sfTip"); if (c) c.hidden = true; if (t) t.hidden = true; } });
function vitheBox() {
  const cx = dailyCtx();
  if (!cx) return '<div class="mlbox"><div class="warn">Cần tối thiểu khoảng 80 nến ngày để đánh giá vị thế. Đang tải nến ngày…</div></div>';
  const {B, I} = cx, N = B.length, L = N - 1, c = B[L].close, f = x => x == null ? "–" : x.toFixed(2);
  const sma = n => N >= n ? B.slice(N - n).reduce((t, b) => t + b.close, 0) / n : null;
  const m20 = sma(20), m50 = sma(50), m200 = sma(200);
  const yr = B.slice(Math.max(0, N - 250)), hi = Math.max(...yr.map(b => b.high)), lo = Math.min(...yr.map(b => b.low));
  const pos = hi > lo ? (c - lo) / (hi - lo) : 0.5, atr = I.atr[L] || c * 0.02, atrPct = atr / c;
  const sr = srLevels(B, I), sup = sr.below[0] || null, res = sr.above[0] || null;
  const st = curState(B, I), bull = st.filter(r => r.tone > 0).length, bear = st.filter(r => r.tone < 0).length, tone = (bull - bear) / (bull + bear || 1);
  const rsi = vv(I.rsi[L]) ? I.rsi[L] : null;
  const ab = [m20, m50, m200].filter(x => x != null), above = ab.filter(x => c > x).length;
  let trend, tcol;
  if (m200 != null && c > m200 && m50 != null && c > m50 && m20 != null && c > m20) [trend, tcol] = ["Xu hướng tăng", "up"];
  else if (m200 != null && c < m200 && m50 != null && c < m50) [trend, tcol] = ["Xu hướng giảm", "down"];
  else [trend, tcol] = [above >= 2 ? "Tăng nhưng chưa chắc" : "Đi ngang / yếu", ""];
  const stop = sup ? Math.max(sup.lo - 0.3 * atr, c - 2 * atr) : c - 2 * atr, risk = c - stop, rew = res ? res.lo - c : null, rr = rew != null && risk > 0 ? rew / risk : null;
  const where = pos >= 0.8 ? "gần đỉnh 1 năm" : pos <= 0.2 ? "gần đáy 1 năm" : pos >= 0.5 ? "nửa trên biên độ 1 năm" : "nửa dưới biên độ 1 năm";
  let verdict, vc;
  if (trend === "Xu hướng giảm" && tone < 0) [verdict, vc] = ["Yếu: chưa phải vị thế đẹp để mua mới, ưu tiên đứng ngoài hoặc phòng thủ", "down"];
  else if (trend === "Xu hướng tăng" && tone > 0.2 && (rr == null || rr >= 1.5) && (rsi == null || rsi < 72)) [verdict, vc] = ["Thuận lợi: xu hướng và tín hiệu cùng chiều, tỷ lệ lời/lỗ còn chấp nhận được", "up"];
  else if (rsi != null && rsi >= 72 || (rr != null && rr < 1)) [verdict, vc] = ["Giá đã chạy xa hoặc sát kháng cự: không đuổi mua, chờ nhịp lùi về hỗ trợ", ""];
  else [verdict, vc] = ["Trung tính: chưa có lợi thế rõ, theo dõi thêm", ""];
  const cell = (k, v, sub, cls) => `<div class="vtCell"><div class="vtK">${k}</div><div class="vtV ${cls || ""}">${v}</div><div class="vtS">${sub || ""}</div></div>`;
  const dm = (x) => x == null ? "–" : sp(c / x - 1, 1);
  let h = `<div class="mlbox"><div class="vtHead ${vc}"><b>${esc(verdict)}</b></div><div class="vtGrid">`
    + cell("Xu hướng", trend, `SMA20 ${dm(m20)} · SMA50 ${dm(m50)} · SMA200 ${dm(m200)}`, tcol)
    + cell("Vị trí trong 1 năm", (pos * 100).toFixed(0) + "%", `${where} · đỉnh ${f(hi)} (${sp(c / hi - 1, 0)}) · đáy ${f(lo)} (${sp(c / lo - 1, 0)})`)
    + cell("Tín hiệu chỉ báo", `${bull} tăng / ${bear} giảm`, rsi != null ? `RSI ${rsi.toFixed(0)}${rsi >= 70 ? " (quá mua)" : rsi <= 30 ? " (quá bán)" : ""}` : "", tone > 0.2 ? "up" : tone < -0.2 ? "down" : "")
    + cell("Hỗ trợ gần", sup ? f(sup.mid) : "–", sup ? `cách ${sp(sup.mid / c - 1, 1)} · ${sup.n} lần chạm` : "chưa rõ")
    + cell("Kháng cự gần", res ? f(res.mid) : "–", res ? `cách ${sp(res.mid / c - 1, 1)} · ${res.n} lần chạm` : "chưa rõ")
    + (() => { const F = fcCompute(B.map(b => ({close: b.close, time: b.time})), 10); if (!F) return ""; const e = F.end, bt = F.bt;
        return cell("Ngoại suy 10 phiên", `${F.dir > 0 ? "Nghiêng tăng" : F.dir < 0 ? "Nghiêng giảm" : "Đi ngang"} ${sp(e.c / c - 1, 1)}`, `dải ±1σ ${f(e.l1)}–${f(e.u1)} · kiểm chứng: đúng hướng ${bt.hit != null ? (bt.hit * 100).toFixed(0) + "%" : "–"} (${bt.calls} lần), tỷ lệ tăng nền ${bt.base != null ? (bt.base * 100).toFixed(0) + "%" : "–"}`, F.dir > 0 ? "up" : F.dir < 0 ? "down" : ""); })()
    + cell("Lời / lỗ tiềm năng", rr != null ? "1 : " + rr.toFixed(1) : "–", `cắt lỗ gợi ý ${f(stop)} (−${(risk / c * 100).toFixed(1)}%), dao động ngày ~${(atrPct * 100).toFixed(1)}%`, rr != null ? (rr >= 1.5 ? "up" : rr < 1 ? "down" : "") : "")
    + `</div>`;
  const pp = posGet(S.sel);
  if (pp && pp.cost) {
    const r = posAssess(B, I, S.sel, pp), cls = zc(r.net);
    h += `<div class="vtOwn"><b>Vị thế của bạn</b> (giá vốn ${f(pp.cost)}): <b class="${cls}">${sp(r.net, 1)}</b> (${posLbl()}) · rủi ro ${esc(r.level)} (${r.rk.toFixed(0)}/100)<br><span style="font-size:12px">${esc(r.act)}.</span> <a href="#" class="vtGo">Xem chi tiết ở tab Giá vốn</a></div>`;
  } else h += `<div class="vtOwn" style="color:var(--mute)">Chưa nhập giá vốn: vào tab Giá vốn để thêm đánh giá lãi/lỗ và khuyến nghị cho vị thế của bạn.</div>`;
  return h + `<div style="color:var(--mute);font-size:12px;margin-top:6px">Đánh giá theo quy tắc từ nến ngày đến ${esc(new Date(B[L].time * 1000).toISOString().slice(0, 10))}, chỉ dựa trên giá và chỉ báo; không xét tin tức hay cơ bản doanh nghiệp, không phải lời khuyên đầu tư.</div></div>`;
}
document.addEventListener("click", e => { const g = e.target.closest && e.target.closest(".vtGo"); if (g) { e.preventDefault(); S.tab = "pos"; renderTabs(); renderAna(true); } });
function posBox() {
  const sym = S.sel, raw = posLoad()[sym] || {}, p = posGet(sym) || {}, unit = (S.ana && S.ana.trade && S.ana.trade.unit) || 1000, lots = raw.lots || [], ro = "";
  const form = `<div class="capin"><label>Giá vốn = "Giá hòa vốn" trong app DNSE (cùng đơn vị bảng giá; chỉ mục này bắt buộc) <input id="posCost" type="text" inputmode="decimal" value="${p.cost ? p.cost.toFixed(2) : ""}" placeholder="vd 73.60"${ro}></label>
    <label>Số cổ phiếu (không bắt buộc) <input id="posQty" type="text" inputmode="numeric" value="${p.qty ? p.qty.toLocaleString("vi-VN") : ""}" placeholder="vd 1.000"${ro}></label>
    <label>Ngày mua (không bắt buộc) <input id="posDate" type="date" value="${raw.d || ""}"${ro}></label>
    <label>Cắt lỗ của bạn (không bắt buộc) <input id="posStop" type="text" inputmode="decimal" value="${raw.stop > 0 ? raw.stop : ""}" placeholder="vd 68"></label>
    <button type="button" id="posClr" style="font-size:12px">Xóa mã này</button></div>
    <details style="margin-top:6px"${lots.length ? " open" : ""}><summary style="cursor:pointer;font-size:12px;color:var(--mute)">Mua nhiều lần ở các giá khác nhau? (không bắt buộc)</summary>
    <div class="capin" style="margin-top:6px"><label>Ngày (không bắt buộc) <input id="lotD" type="date"></label><label>Số lượng <input id="lotQ" type="text" inputmode="numeric" placeholder="500"></label><label>Giá <input id="lotP" type="text" inputmode="decimal" placeholder="72.5"></label><button type="button" id="lotAdd" style="font-size:12px">Thêm lần mua</button></div>`
    + (lots.length ? `<table class="mt fx s4" style="margin-top:6px"><thead><tr><th>Ngày</th><th>SL</th><th>Giá</th><th></th></tr></thead><tbody>${lots.map((l, i) => `<tr><td>${esc(l.d || "–")}</td><td>${l.q.toLocaleString("vi-VN")}</td><td>${(+l.p).toFixed(2)}</td><td><button type="button" class="lotRm" data-i="${i}" style="font-size:12px">Xóa</button></td></tr>`).join("")}</tbody></table><div style="color:var(--mute);font-size:12px">Giá vốn và số lượng ở trên được tính từ các lần mua (bình quân gia quyền). Sửa tay hai ô đó sẽ thay các lần mua bằng số bạn nhập.</div>` : `<div style="color:var(--mute);font-size:12px;margin-top:4px">Mỗi lần mua cần số lượng để tính giá vốn trung bình; thêm lần mua đầu sẽ lấy giá vốn hiện tại làm lần mua đầu tiên (nếu đã nhập số lượng).</div>`) + `</details>`;
  return `<div class="mlbox">${form}<div style="color:var(--mute);font-size:12px;margin:4px 0 6px">Dữ liệu lưu theo tài khoản trên máy chủ của bạn (xem nút Dữ liệu). Có vẽ một đường giá vốn trên biểu đồ.</div><div id="posOut">${posOutHtml(sym, p, unit)}</div></div>`;
}
/* ---------------- "Nếu đang cầm thì bán giá nào?": bậc chốt lời và cắt lỗ cụ thể ---------------- */
function sellPlan(pos, px, a, sym) {
  BAND_CTX = sym ? bandOf(sym) : "HOSE";
  if (!pos || !(pos.cost > 0) || !(pos.qty > 0) || !(px > 0) || !a) return null;
  const cost = pos.cost, q = pos.qty, unit = 1000, net = p => (p * (1 - SELL_FEE - SELL_TAX) - cost) * unit;
  const stopRaw = pos.stop > 0 ? pos.stop : a.stop, stop = roundTick(stopRaw, "down"), src = pos.stop > 0 ? "mức bạn tự đặt" : "mức kỹ thuật dưới hỗ trợ";
  const risk = Math.max(cost - stop, cost * 0.02);
  let t1 = a.res && a.res > px ? a.res : px * 1.05, t2 = a.res2 && a.res2 > t1 * 1.01 ? a.res2 : Math.max(cost + 3 * risk, t1 * 1.05);
  const lim = sym ? limOf(sym) : null; let limNote = "";
  if (lim && t1 > lim[1]) { t1 = lim[1]; limNote = "Mục tiêu vượt giá trần hôm nay nên đã đưa về giá trần " + lim[1].toFixed(2) + "; đặt được nhưng cần giá chạm tới mức đó."; }
  t1 = roundTick(t1, "down"); t2 = roundTick(t2, "down");
  const half = Math.max(100, Math.floor(q / 2 / 100) * 100), q1 = Math.min(half, q), q2 = q - q1;
  const rows = [];
  rows.push({k: "stop", name: "Cắt lỗ (thoát toàn bộ)", price: stop, qty: q, when: `Giá chạm hoặc thủng ${stop.toFixed(2)} (${src}). Bán ngay, không chờ hồi.`});
  rows.push({k: "t1", name: "Chốt lời lần 1", price: t1, qty: q1, when: `${a.res && a.res > px ? "Gần kháng cự " + a.res.toFixed(2) : "Mục tiêu +5% so với giá hiện tại"}: bán một nửa để khóa lãi, rồi dời cắt lỗ lên ${roundTick(Math.max(cost, a.be || cost), "up").toFixed(2)} (hòa vốn).`});
  if (q2 > 0) rows.push({k: "t2", name: "Chốt lời lần 2", price: t2, qty: q2, when: `${a.res2 && a.res2 > t1 * 1.01 ? "Kháng cự tiếp theo " + a.res2.toFixed(2) : "Mục tiêu lời gấp 3 lần mức rủi ro"}: bán phần còn lại, hoặc giữ tiếp nếu giá vượt kháng cự với thanh khoản tốt.`});
  for (const r of rows) { r.pct = r.price / cost - 1; r.pnl = Math.round(r.qty * net(r.price)); }
  return {rows, stop, t1, t2, be: a.be, limNote, t2info: pos.qty ? t2Info(pos) : null, band: BAND_CTX};
}
function sellPlanHtml(sym, p, r, unit) {
  const live = pfRows()[sym], px = live && live.price != null ? live.price : r.c;
  const pl = sellPlan(p, px, {res: r.res && r.res.mid, res2: r.res2 && r.res2.mid, stop: r.stop, be: r.be}, sym);
  if (!pl) return `<div class="warn">Nhập cả giá vốn và số cổ phiếu để xem kế hoạch bán cụ thể.</div>`;
  const cls = x => zc(x);
  return `<div class="tw"><table class="mt dtbl"><thead><tr><th>Bước</th><th>Giá bán</th><th>So với giá vốn</th><th>Số cổ</th><th>Lãi/lỗ ròng</th></tr></thead><tbody>`
    + pl.rows.map(x => `<tr><td style="white-space:normal;min-width:200px"><span class="bdg ${x.k === "stop" ? "sell" : "take"}">${x.name}</span><span class="sub2" style="line-height:1.4">${esc(x.when)}</span></td><td><b>${x.price.toFixed(2)}</b></td><td class="${cls(x.pct)}">${sp(x.pct, 2)}</td><td>${x.qty.toLocaleString("vi-VN")}</td><td class="${cls(x.pnl)}">${x.pnl >= 0 ? "+" : "−"}${vndFull(Math.abs(x.pnl))}</td></tr>`).join("")
    + `</tbody></table></div><div style="color:var(--mute);font-size:12px;margin-top:4px">Giá hiện tại ${px.toFixed(2)}. Lãi/lỗ ròng đã trừ phí bán và thuế bán theo cài đặt cá nhân; giá vốn là giá bạn nhập.</div>`
    + `<div style="color:var(--mute);font-size:12px;margin-top:2px">Sàn ${pl.band}: bước giá ${pl.band === "HOSE" ? "0,01 / 0,05 / 0,1 nghìn đồng theo vùng giá" : "0,1 nghìn đồng"}.${pl.limNote ? " " + esc(pl.limNote) : ""}</div>`
    + (p.qty % 100 !== 0 ? `<div class="warn" style="margin-top:6px">Bạn có ${(p.qty % 100).toLocaleString("vi-VN")} cổ lẻ (dưới 100): các lệnh trên chỉ khớp ở sổ lô chẵn. Phần cổ lẻ đặt riêng ở sổ lô lẻ, giá lô lẻ do thị trường lô lẻ quyết định và app chưa có dữ liệu này.</div>` : "")
    + (pl.t2info && pl.t2info.lock > 0 ? `<div class="warn" style="margin-top:6px">T+2: ${pl.t2info.lock.toLocaleString("vi-VN")} cổ mua gần đây chưa bán được, sớm nhất từ chiều ${pl.t2info.next}; hiện bán được ${pl.t2info.ok.toLocaleString("vi-VN")} cổ. Ngày lễ cố định (1/1, 30/4, 1/5, 2/9) và các ngày nghỉ bạn đã ghi trong app được trừ; Tết Âm lịch và nghỉ bù chỉ được trừ nếu đã ghi, nên hãy đối chiếu số cổ "có thể bán" trên app của công ty chứng khoán.</div>` : "");
}
/* ---------------- Trước khi bán: nếu giá hồi phục thì sao? đánh giá từ lịch sử của chính mã ---------------- */
const medOf = a => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const quant = (a, q) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y), k = (b.length - 1) * q, f = Math.floor(k); return b[f] + (b[Math.min(f + 1, b.length - 1)] - b[f]) * (k - f); };
function evStats(B, idx, hs, need) {
  const N = B.length, out = {n: idx.length, h: {}};
  for (const h of hs) {
    const R = [], RB = [], DD = []; let rec = 0, recN = 0;
    for (const i of idx) { if (i + h >= N) continue; const c0 = B[i].close; let mx = -Infinity, mn = Infinity; for (let k = i + 1; k <= i + h; k++) { mx = Math.max(mx, B[k].high); mn = Math.min(mn, B[k].low); }
      R.push(B[i + h].close / c0 - 1); RB.push(mx / c0 - 1); DD.push(mn / c0 - 1); if (need != null) { recN++; if (mx / c0 - 1 >= need) rec++; } }
    out.h[h] = {n: R.length, up: R.length ? R.filter(x => x > 0).length / R.length : null, medRet: medOf(R), p25: quant(R, 0.25), p75: quant(R, 0.75), medReb: medOf(RB), medDd: medOf(DD), p25Dd: quant(DD, 0.25), recover: recN ? rec / recN : null};
  }
  return out;
}
function reboundStudy(B, I, px, cost) {
  const N = B.length, L = N - 1, atrP = (I.atr[L] || px * 0.02) / px, tol = Math.max(0.6 * atrP, 0.015), hs = [5, 10, 20];
  const need = cost > px ? cost / px - 1 : null, zone = [], sit = [], all = [];
  let lz = -99, ls = -99;
  for (let i = 30; i < N - 21; i++) {
    all.push(i);
    if (Math.abs(B[i].close / px - 1) <= tol && i - lz >= 5) { zone.push(i); lz = i; }
    const bear = vv(I.sma200[i]) && vv(I.sma50[i]) && B[i].close < I.sma50[i] && B[i].close < I.sma200[i] && vv(I.rsi[i]) && I.rsi[i] < 45;
    if (bear && i - ls >= 5) { sit.push(i); ls = i; }
  }
  const allStep = all.filter((_, k) => k % 5 === 0);
  return {tol, need, zone: evStats(B, zone, hs, need), sit: evStats(B, sit, hs, need), base: evStats(B, allStep, hs, need), bars: N};
}
function sellAuditHtml(sym, p, cx, ana, nv) {
  const B = cx.B, I = cx.I, live = pfRows()[sym], px = live && live.price != null ? live.price : B[B.length - 1].close, held = p && p.cost > 0;
  const cost = held ? p.cost : px, S0 = reboundStudy(B, I, px, held ? cost : px), pc = x => x == null ? "–" : sp(x, 1), f2 = x => x == null ? "–" : x.toFixed(2);
  const H = 10, z = S0.zone.h[H], t = S0.sit.h[H], b = S0.base.h[H], z20 = S0.zone.h[20], t20 = S0.sit.h[20];
  const OK = 8, enoughZ = z.n >= OK, enoughT = t.n >= OK;
  const row = (nm, e, k) => `<tr><td>${nm}<span class="sub2">${e.n} lần</span></td><td>${e.h[k].n >= OK ? pct(e.h[k].up, 0) : "–"}</td><td class="${zc(e.h[k].medRet)}">${e.h[k].n >= OK ? pc(e.h[k].medRet) + `<span class="sub2">${pc(e.h[k].p25)} … ${pc(e.h[k].p75)}</span>` : "–"}</td><td class="up">${e.h[k].n >= OK ? pc(e.h[k].medReb) : "–"}</td><td class="down">${e.h[k].n >= OK ? pc(e.h[k].medDd) : "–"}</td></tr>`;
  let h = `<div class="mlbox"><div style="font-size:12px;color:var(--mute);margin-bottom:4px">Sau ${H} phiên, những lần giống hôm nay trong lịch sử của mã đã diễn ra thế nào (TV = trung vị):</div><div class="tw"><table class="mt dtbl"><thead><tr><th>Lịch sử ${esc(sym)}</th><th title="Tỷ lệ lần giá cao hơn sau ${H} phiên">% tăng</th><th title="Lợi suất trung vị sau ${H} phiên, kèm khoảng 25%–75% các lần">Lợi suất TV</th><th title="Trung vị mức hồi cao nhất trong ${H} phiên">Hồi max</th><th title="Trung vị mức sụt sâu nhất trong ${H} phiên">Sụt max</th></tr></thead><tbody>`
    + row(`Quanh vùng giá này (±${(S0.tol * 100).toFixed(1)}%)`, S0.zone, H) + row("Xu hướng giảm + RSI &lt; 45", S0.sit, H) + row("Mọi phiên (mức nền)", S0.base, H) + `</tbody></table></div>`;
  const lines = [];
  if (held && S0.need != null) {
    const r = S0.zone.h[20], r2 = S0.sit.h[20];
    lines.push(`Để về giá vốn ${f2(cost)} cần hồi <b>${pc(S0.need)}</b>. Trong lịch sử của mã: ${r.n >= OK ? `tại vùng giá này, <b>${pct(r.recover, 0)}</b> trường hợp có lúc chạm mức hồi đó trong 20 phiên (${r.n} lần)` : "tại vùng giá này chưa đủ mẫu"}${r2.n >= OK ? `; trong tình huống giống hiện tại <b>${pct(r2.recover, 0)}</b> (${r2.n} lần)` : ""}. "Có lúc chạm" khác với "đóng cửa trên đó": thực tế bán được ở đỉnh hồi là hiếm.`);
  }
  if (enoughZ || enoughT) {
    const ref = enoughT ? t : z, nm = enoughT ? "tình huống giống hiện tại" : "vùng giá này";
    const dUp = (ref.up || 0) - (b.up || 0), upTxt = `sau ${H} phiên giá tăng ${pct(ref.up, 0)} số lần (mức nền ${pct(b.up, 0)}), lợi suất trung vị ${pc(ref.medRet)}`;
    let v;
    if (ref.up >= 0.55 && ref.medRet > 0 && dUp >= 0.05) v = `Ở ${nm}, ${upTxt}: lịch sử nghiêng về <b>hồi phục</b>. Bán toàn bộ ngay có thể bỏ lỡ nhịp hồi (trung vị hồi tối đa ${pc(ref.medReb)}); cân nhắc <b>bán một phần</b> hoặc đặt bán ở vùng hồi lên kháng cự thay vì bán hết ngay.`;
    else if (ref.up <= 0.45 && ref.medRet < 0) v = `Ở ${nm}, ${upTxt}: lịch sử nghiêng về <b>tiếp tục yếu</b>. Trung vị còn sụt thêm ${pc(ref.medDd)} trong ${H} phiên, nên giữ kỷ luật cắt lỗ có cơ sở hơn là chờ hồi.`;
    else v = `Ở ${nm}, ${upTxt}: <b>không khác nhiều so với mức nền</b>, tức lịch sử không cho thấy lợi thế rõ để chờ hồi hay để bán gấp. Quyết định nên theo mức lỗ bạn chấp nhận được, không theo kỳ vọng hồi.`;
    lines.push(v);
  } else lines.push(`Mã mới có ${B.length} phiên dữ liệu: chỉ có ${z.n} lần giá ở quanh vùng này và ${t.n} lần ở tình huống giống hiện tại. <b>Quá ít để kết luận</b> hồi hay không (cần từ ${OK} lần); đừng dựa vào thống kê này.`);
  // cấu trúc giá
  const pt = ana && ana.patterns && ana.patterns.ok ? ana.patterns : null, st = [];
  if (pt && pt.wyckoff && pt.wyckoff.ok) st.push(`Wyckoff: ${esc(pt.wyckoff.name)}${pt.wyckoff.range ? `, vùng đi ngang ${f2(pt.wyckoff.range.support)} – ${f2(pt.wyckoff.range.resistance)}` : ""} (độ tin cậy ${esc(pt.wyckoff.confidence)})`);
  if (pt && pt.fib && pt.fib.ok) st.push(`Fibonacci: ${pt.fib.direction === "up" ? "đang hồi lùi sau sóng tăng" : "đang hồi lên sau sóng giảm"}, đã hồi ${pct(pt.fib.depth, 0)} của sóng${pt.fib.weak ? " (sóng nhỏ, ít ý nghĩa)" : ""}`);
  const sup = I.sma200[B.length - 1], sm = I.sma50[B.length - 1];
  if (vv(sm) && vv(sup)) st.push(`Giá ${px < sm ? "dưới" : "trên"} SMA50 (${f2(sm)}) và ${px < sup ? "dưới" : "trên"} SMA200 (${f2(sup)})`);
  h += `<div class="sub">Mô hình cấu trúc hiện tại</div><div style="font-size:12px;line-height:1.55">${st.length ? st.map(x => "• " + x).join("<br>") : "Chưa có dữ liệu mô hình."}<br><span style="color:var(--mute)">Các mô hình này là quy tắc quan sát đơn giản, chưa được kiểm chứng thống kê; chỉ dùng để tham khảo cùng bảng lịch sử ở trên.</span></div>`;
  // tin tức
  const N = newsImpact(nv && nv.items);
  h += `<div class="sub">Tin tức 3 ngày gần đây</div><div style="font-size:12px;line-height:1.55">` + (nv ? (N.n ? `${N.n} tin, cảm xúc trung bình <b class="${N.net >= 0.25 ? "up" : N.net <= -0.25 ? "down" : ""}">${N.net >= 0 ? "+" : ""}${N.net.toFixed(2)}</b>${N.hard ? ' · <span class="down">có tin nghiêm trọng</span>' : ""}. ${N.net <= -0.25 || N.hard ? "Tin xấu có thể còn đè giá thêm vài phiên: đây là lý do cần thận trọng với kỳ vọng hồi nhanh." : N.net >= 0.25 ? "Tin tốt làm kịch bản hồi dễ xảy ra hơn nhưng chưa đảm bảo." : "Tin không nghiêng rõ về hướng nào."}` + N.items.slice(0, 3).map(x => `<div style="color:var(--mute)">• ${esc(x.label || "")} · ${esc(x.title)}</div>`).join("") : "Không có tin riêng về mã trong 3 ngày: không có tin tức nào ủng hộ hay phản đối kịch bản hồi.") : "Đang tải tin tức…") + `</div>`;
  h += `<div class="sub">Kết luận khách quan</div><div class="warn" style="border-color:var(--accent)">${lines.join("<br><br>")}</div>`;
  h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">TV = trung vị. Thống kê lấy từ lịch sử giá của chính mã này (${B.length} phiên), mỗi lần cách nhau ít nhất 5 phiên, chưa trừ phí và thuế. Các lần xảy ra thường nằm cùng một vài giai đoạn thị trường nên độ tin cậy thấp hơn con số thể hiện. Quá khứ không đảm bảo tương lai; số lần dưới ${OK} bị bỏ qua.</div></div>`;
  return h;
}
function posOutHtml(sym, p, unit) {
  if (!p || !p.cost) return '<div class="warn">Nhập giá vốn để xem rủi ro tại vùng giá đó và khuyến nghị theo quy tắc.</div>';
  const cx = dailyCtx(); if (!cx) return '<div class="warn">Cần tối thiểu khoảng 80 nến ngày để đánh giá. Đang tải nến ngày…</div>';
  const r = posAssess(cx.B, cx.I, sym, p), f = x => x == null ? "–" : x.toFixed(2), q = p.qty > 0 ? p.qty : 0, v = x => q ? " · " + vndFull(q * x * unit) : "";
  const cls = x => zc(x), lv = r.level === "Cao" ? "hi" : r.level === "Thấp" ? "lo" : "mid";
  let h = `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px"><span class="tag ${lv}">Rủi ro ${r.level} (${r.rk.toFixed(0)}/100)</span>
    <span class="big ${cls(r.net)}" style="font-size:20px;font-weight:700">${sp(r.net, 2)}</span><span style="color:var(--mute);font-size:12px">lãi/lỗ (${posLbl()}; so giá thô: ${sp(r.ret, 2)}) · giá ${f(r.c)} so với vốn ${f(r.cost)}${q ? " · " + vndFull(q * (r.c * (1 - POS_SELL) - r.cost * (1 + POS_BUY)) * unit) : ""}</span></div>`;
  if (q) h += `<h4 style="margin-top:10px">Nếu đang cầm: nên bán giá nào?</h4>` + sellPlanHtml(sym, p, r, unit);
  h += `<h4 style="margin-top:10px">Trước khi bán: nếu giá hồi phục thì sao? (đánh giá khách quan)</h4>` + sellAuditHtml(sym, p, cx, S.ana && S.ana.symbol === sym ? S.ana : null, S.news[sym]);
  h += `<div class="warn" style="border-color:var(--accent)"><b>Khuyến nghị theo quy tắc:</b> ${esc(r.act)}.<br><span style="font-size:12px">${r.why.map(esc).join("; ")}.</span></div>`;
  const rows = [];
  if (r.res2) rows.push(["Kháng cự 2", r.res2.mid, "res"]);
  if (r.res) rows.push(["Kháng cự gần", r.res.mid, "res"]);
  rows.push(["Giá hiện tại", r.c, "now"], ["Hòa vốn thực tế (đã tính phí/thuế)", r.be, "be"], ["Giá vốn", r.cost, "cost"]);
  if (r.sup) rows.push(["Hỗ trợ gần", r.sup.mid, "sup"]);
  rows.push(["Cắt lỗ kỹ thuật gợi ý", r.stop, "stop"]);
  if (r.sup2) rows.push(["Hỗ trợ 2", r.sup2.mid, "sup"]);
  rows.sort((a, b) => b[1] - a[1]);
  h += `<table class="mt fx s4" style="margin-top:8px"><thead><tr><th>Mốc</th><th>Giá</th><th>So với giá vốn (ròng)</th><th>So với giá hiện tại</th></tr></thead><tbody>`
    + rows.map(([n, x, k]) => { const pn = x * (1 - POS_SELL) / (r.cost * (1 + POS_BUY)) - 1; return `<tr${k === "now" || k === "cost" ? ' style="font-weight:700"' : ""}><td>${n}</td><td>${f(x)}</td><td class="${cls(pn)}">${sp(pn, 2)}${q ? v(x * (1 - POS_SELL) - r.cost * (1 + POS_BUY)) : ""}</td><td>${k === "now" ? "–" : sp(x / r.c - 1, 1)}</td></tr>`; }).join("") + `</tbody></table>`;
  h += `<div style="font-size:12px;margin-top:6px">Từ giá hiện tại, cắt lỗ ở <b>${f(r.stop)}</b> là rủi ro thêm <b>${(r.riskPct * 100).toFixed(1)}%</b> (ATR14 = ${(r.atrPct * 100).toFixed(1)}% giá, tức mức dao động bình thường mỗi phiên).${q ? " Tương ứng khoảng " + vndFull(q * (r.c - r.stop) * unit) + "." : ""}</div>`;
  h += `<h4 style="margin-top:10px">Giá từng làm gì quanh vùng ${f(r.cost * (1 - r.tol / r.cost))} – ${f(r.cost * (1 + r.tol / r.cost))} trong lịch sử?</h4>`;
  if (r.n < 6) h += `<div class="warn">Chỉ có ${r.n} lần giá đóng cửa quanh vùng này (cách nhau ≥5 phiên). Quá ít để nói điều gì; đừng suy ra xác suất.</div>`;
  else h += `<div style="font-size:12px">${r.n} lần giá đóng cửa quanh vùng này: sau 10 phiên tăng <b>${r.win}/${r.n}</b> lần (${(r.win / r.n * 100).toFixed(0)}%), lợi suất trung vị <b class="${cls(r.medRet)}">${sp(r.medRet, 1)}</b>, mức sụt sâu nhất trong 10 phiên (trung vị) <b class="down">${sp(r.medDd, 1)}</b>. Đây là thống kê mô tả của riêng mã này, không dự báo.</div>`;
  h += `<div style="color:var(--mute);font-size:12px;margin-top:8px">Tín hiệu kỹ thuật hiện tại: ${r.bull} tăng / ${r.bear} giảm. Khuyến nghị chỉ dựa trên giá và chỉ báo, không xét tin tức, cơ bản doanh nghiệp, mục tiêu hay khẩu vị rủi ro của bạn. Không phải lời khuyên đầu tư; quyết định và trách nhiệm là của bạn.</div>`;
  return h;
}
function posEdit(fn) { const m = posLoad(), cur = m[S.sel] || {}; const n = fn(Object.assign({}, cur)); if (n && (n.cost > 0 || (n.lots && n.lots.length))) m[S.sel] = n; else delete m[S.sel]; posSave(m); renderAna(true); applyOverlay(); }
document.addEventListener("change", e => {
  if (e.target.id !== "posCost" && e.target.id !== "posQty" && e.target.id !== "posStop" && e.target.id !== "posDate") return;
  const cost = r2(parseNum($("posCost").value)), qty = parseInt(($("posQty").value || "").replace(/[^0-9]/g, ""), 10) || 0, stop = r2(parseNum($("posStop").value)) || 0, d = $("posDate").value || undefined;
  posEdit(c => { const L = lotsFix(c), same = c.lots && c.lots.length && Math.abs(cost - L.cost) < 0.006 && qty === L.qty; if (same) { c.stop = stop > 0 ? stop : undefined; return c; } return {cost, qty, d, stop: stop > 0 ? stop : undefined}; });   // sửa tay giá vốn/số lượng thì thay các lần mua bằng số vừa nhập
});
document.addEventListener("click", e => {
  const t = e.target;
  if (t.id === "posClr") { const m = posLoad(); delete m[S.sel]; posSave(m); renderAna(true); applyOverlay(); }
  else if (t.id === "lotAdd") {
    const q = parseInt(($("lotQ").value || "").replace(/[^0-9]/g, ""), 10) || 0, pr = r2(parseNum($("lotP").value)), d = $("lotD").value || "";
    if (!(q > 0) || !(pr > 0)) { toast("Nhập số lượng và giá của lần mua."); return; }
    posEdit(c => { const lots = (c.lots || (c.cost > 0 && c.qty > 0 ? [{d: "", q: c.qty, p: c.cost}] : [])).concat([{d, q, p: pr}]); lots.sort((a, b) => (a.d || "").localeCompare(b.d || "")); return Object.assign(c, {lots}, lotsFix({lots})); });
  } else if (t.classList && t.classList.contains("lotRm")) {
    const i = +t.dataset.i; posEdit(c => { const lots = (c.lots || []).filter((_, j) => j !== i); return lots.length ? Object.assign(c, {lots}, lotsFix({lots})) : null; });
  }
});

"use strict";
/* Chỉ số cơ bản. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- chỉ số cơ bản (nhập tay; DNSE không cung cấp báo cáo tài chính) ---------------- */
function fdLoad() { try { return JSON.parse(localStorage.getItem("dnseFund") || "{}") || {}; } catch (e) { return {}; } }
function fdSave(m) { pstore("dnseFund", JSON.stringify(m)); }
const fdNum = v => { const x = parseFloat(String(v == null ? "" : v).replace(/\./g, "").replace(",", ".")); return isFinite(x) ? x : null; };
function fdPrice(sym) { const r = S.rows[sym], d = S.cfg.priceDiv || 1; if (r && r.price != null) return r.price / d; const lc = lcOf(sym); return lc ? lc.px : null; }
function fdCalc(sym, f) {
  const P = fdPrice(sym); if (P == null || !f) return null;
  const px = P * 1000, o = {P};
  if (f.eps > 0) { o.pe = px / f.eps; o.ey = f.eps / px; }
  if (f.bvps > 0) o.pb = px / f.bvps;
  if (f.div >= 0 && f.div != null) o.dy = f.div / px;
  if (f.eps > 0 && f.bvps > 0) { o.roeCalc = f.eps / f.bvps; o.graham = Math.sqrt(22.5 * f.eps * f.bvps) / 1000; }
  if (o.pe && f.growth > 0) o.peg = o.pe / f.growth;
  return o;
}
/* ---------------- Cơ bản: lấy số liệu từ nguồn bên ngoài rồi điền một lần ---------------- */
function fdPrompt(sym) {
  return `Dùng dữ liệu DNSE (báo cáo tài chính, chỉ số tài chính) để lấy số liệu cơ bản mới nhất của cổ phiếu ${sym}. Trả lời DUY NHẤT một khối JSON, không giải thích thêm, đúng khuôn sau (số thuần, không dấu chấm phân cách nghìn, null nếu không có):
{"symbol":"${sym}","eps":<EPS 4 quý gần nhất, đồng/cp>,"bvps":<giá trị sổ sách mỗi cổ phiếu, đồng/cp>,"roe":<ROE %, vd 18.5>,"div":<cổ tức tiền mặt cả năm, đồng/cp>,"growth":<tăng trưởng lợi nhuận %/năm, nếu không chắc để null>,"date":"<kỳ số liệu, vd Q3/2026>"}`;
}
function fdParse(sym, text) {
  const a = String(text || "").indexOf("{"), b = String(text || "").lastIndexOf("}");
  if (a < 0 || b <= a) return {err: "Không thấy khối JSON. Hãy dán nguyên câu trả lời của Claude."};
  let o; try { o = JSON.parse(text.slice(a, b + 1)); } catch (e) { return {err: "Khối JSON bị lỗi cú pháp, nhờ Claude gửi lại."}; }
  if (o.symbol && String(o.symbol).toUpperCase() !== sym) return {err: `Số liệu này của mã ${String(o.symbol).toUpperCase()}, không phải ${sym}.`};
  const rng = {eps: [0, 1e6], bvps: [0, 1e7], roe: [-100, 200], div: [0, 1e5], growth: [-100, 500]}, f = {}, bad = [];
  for (const k of Object.keys(rng)) { const v = o[k]; if (v == null || v === "") continue; const x = typeof v === "number" ? v : parseNum(v); if (!isFinite(x) || x < rng[k][0] || x > rng[k][1]) bad.push(k); else f[k] = x; }
  if (bad.length) return {err: "Giá trị bất thường ở: " + bad.join(", ") + ". Kiểm tra lại với báo cáo tài chính."};
  if (f.eps == null && f.bvps == null && f.div == null) return {err: "Không có EPS, BVPS hoặc cổ tức trong khối JSON."};
  f.date = String(o.date || "").slice(0, 12); return {f};
}
document.addEventListener("click", e => {
  if (e.target.id === "fdAsk") {
    const t = fdPrompt(S.sel);
    try { navigator.clipboard.writeText(t).then(() => toast("Đã sao chép câu hỏi. Dán vào Claude có DNSE MCP."), () => toast("Không sao chép được.")); } catch (x) { toast("Không sao chép được."); }
  } else if (e.target.id === "fdImp") {
    const r = fdParse(S.sel, $("fdPaste").value), msg = $("fdMsg");
    if (r.err) { msg.className = "down"; msg.textContent = r.err; return; }
    const m = fdLoad(); m[S.sel] = Object.assign({}, m[S.sel] || {}, r.f); fdSave(m); toast("Đã điền số liệu Cơ bản cho " + S.sel + "."); renderAna(true);
  }
});
function fundBox() {
  const sym = S.sel, f = fdLoad()[sym] || {}, o = fdCalc(sym, f), all = fdLoad();
  const inp = (id, lab, v, ph) => `<label>${lab} <input id="${id}" type="text" inputmode="decimal" value="${v != null && v !== "" ? v : ""}" placeholder="${ph}" style="width:110px"></label>`;
  let h = `<div class="mlbox"><div class="sub" style="margin-top:0">Lấy số liệu tự động rồi điền một lần</div>
    <div style="font-size:12px;color:var(--mute);line-height:1.5">DNSE chỉ cấp dữ liệu giá cho app này, nên số liệu cơ bản lấy từ nguồn ngoài. Cách nhanh nhất: <b>1)</b> bấm "Sao chép câu hỏi", <b>2)</b> dán vào Claude đã kết nối DNSE MCP, <b>3)</b> dán nguyên câu trả lời vào ô dưới rồi bấm "Điền vào các ô". App kiểm tra mã và khoảng giá trị trước khi điền. Cũng có thể tra thủ công: <a href="https://www.google.com/search?q=${encodeURIComponent(sym + " EPS BVPS ROE chỉ số tài chính")}" target="_blank" rel="noopener noreferrer">tìm ${esc(sym)} trên Google</a>.</div>
    <div style="display:flex;gap:8px;margin:8px 0"><button type="button" id="fdAsk" class="pri">Sao chép câu hỏi</button></div>
    <textarea id="fdPaste" placeholder='Dán câu trả lời của Claude (khối JSON) vào đây' style="width:100%;min-height:70px;font-size:12px"></textarea>
    <div style="display:flex;gap:10px;align-items:center;margin-top:6px"><button type="button" id="fdImp">Điền vào các ô</button><span id="fdMsg" style="font-size:12px"></span></div></div>
    <div class="mlbox"><div class="capin" style="flex-wrap:wrap;align-items:flex-end">${inp("fdEps", "EPS 4 quý gần nhất (đồng/cp)", f.eps, "vd 4.200")}${inp("fdBv", "Giá trị sổ sách BVPS (đồng/cp)", f.bvps, "vd 22.000")}${inp("fdRoe", "ROE (%)", f.roe, "vd 18,5")}${inp("fdDiv", "Cổ tức tiền mặt cả năm (đồng/cp)", f.div, "vd 1.000")}${inp("fdGr", "Tăng trưởng lợi nhuận kỳ vọng (%/năm)", f.growth, "vd 12")}${inp("fdDate", "Số liệu đến kỳ", f.date, "vd Q3/2026")}<button type="button" id="fdClr" style="font-size:12px">Xóa</button></div>
    <div style="color:var(--mute);font-size:12px;margin:4px 0 8px">App không có báo cáo tài chính: DNSE chỉ cấp dữ liệu giá. Bạn nhập số liệu từ báo cáo tài chính hoặc trang cung cấp số liệu mà bạn tin cậy; mọi chỉ số dưới đây tính từ số bạn nhập và giá hiện tại. Số liệu chỉ lưu trong trình duyệt.</div><div id="fdOut">${fundOut(sym, f, o)}</div></div>`;
  return h;
}
function fundOut(sym, f, o) {
  if (!f || (!f.eps && !f.bvps && !f.div)) return '<div class="warn">Nhập EPS, BVPS và cổ tức để tính P/E, P/B, tỷ suất cổ tức.</div>';
  if (!o) return '<div class="warn">Chưa có giá để tính.</div>';
  const cell = (k, v, sub) => `<div style="border:1px solid var(--line);border-radius:8px;padding:6px 8px"><span style="color:var(--mute);font-size:12px;display:block">${k}</span><b style="font-size:16px">${v}</b>${sub ? `<small style="color:var(--mute);display:block;font-size:12px">${sub}</small>` : ""}</div>`;
  let h = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px">`
    + cell("Giá hiện tại", o.P.toFixed(2), f.date ? "Số liệu đến " + esc(f.date) : "")
    + (o.pe ? cell("P/E", o.pe.toFixed(1) + "x", "Lợi suất lợi nhuận " + (o.ey * 100).toFixed(1) + "%") : "")
    + (o.pb ? cell("P/B", o.pb.toFixed(2) + "x") : "")
    + (o.dy != null ? cell("Tỷ suất cổ tức", (o.dy * 100).toFixed(2) + "%", "So với lãi tiền gửi để thấy chênh lệch") : "")
    + (f.roe != null ? cell("ROE nhập", f.roe.toFixed(1) + "%", o.roeCalc ? "EPS/BVPS = " + (o.roeCalc * 100).toFixed(1) + "% (tính nhanh)" : "") : "")
    + (o.peg ? cell("PEG", o.peg.toFixed(2), "P/E ÷ tăng trưởng; dưới 1 thường được coi là rẻ so với tăng trưởng") : "") + `</div>`;
  if (f.eps > 0) {
    h += `<h4 style="margin-top:12px">Giá ứng với từng mức P/E (EPS ${fv(f.eps)} đ)</h4><table class="mt fx s4"><thead><tr><th>P/E</th>${[8, 10, 12, 15, 20].map(x => `<th>${x}x</th>`).join("")}</tr></thead><tbody><tr><td>Giá</td>${[8, 10, 12, 15, 20].map(x => { const p = f.eps * x / 1000; return `<td class="${p > o.P ? "up" : "down"}">${p.toFixed(2)}<small style="display:block;color:var(--mute)">${sp(p / o.P - 1, 0)}</small></td>`; }).join("")}</tr></tbody></table>`;
  }
  if (o.graham) h += `<div style="font-size:12px;margin-top:8px">Mức tham chiếu Graham √(22,5 × EPS × BVPS) ≈ <b>${o.graham.toFixed(2)}</b> (${sp(o.graham / o.P - 1, 0)} so với giá). Công thức thô cho doanh nghiệp ổn định, không hợp với ngân hàng, bất động sản, doanh nghiệp tăng trưởng nhanh hay lợi nhuận đột biến.</div>`;
  // so với các mã cùng ngành trong danh mục mà bạn đã nhập
  const sec = (S.rows[sym] || {}).sector, all = fdLoad(), peers = S.symbols.filter(s => s !== sym && (S.rows[s] || {}).sector === sec && all[s]).map(s => ({s, o: fdCalc(s, all[s])})).filter(x => x.o && x.o.pe);
  if (o.pe && peers.length) {
    const med = a => { const b = a.slice().sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
    h += `<div style="font-size:12px;margin-top:8px">So với ${peers.length} mã cùng ngành bạn đã nhập (${peers.map(x => x.s).join(", ")}): P/E trung vị ${med(peers.map(x => x.o.pe)).toFixed(1)}x${peers.some(x => x.o.pb) ? ", P/B trung vị " + med(peers.filter(x => x.o.pb).map(x => x.o.pb)).toFixed(2) + "x" : ""}. Mã này P/E ${o.pe.toFixed(1)}x.</div>`;
  }
  h += `<div class="disc">Chỉ số rẻ/đắt phụ thuộc ngành, chu kỳ lợi nhuận và chất lượng lợi nhuận (lợi nhuận bất thường làm P/E méo). Đây là phép tính từ số liệu bạn nhập, không phải định giá hay khuyến nghị đầu tư.</div>`;
  return h;
}
document.addEventListener("change", e => {
  if (!/^fd(Eps|Bv|Roe|Div|Gr|Date)$/.test(e.target.id || "")) return;
  const m = fdLoad(), f = {eps: fdNum($("fdEps").value), bvps: fdNum($("fdBv").value), roe: fdNum($("fdRoe").value), div: fdNum($("fdDiv").value), growth: fdNum($("fdGr").value), date: $("fdDate").value.trim().slice(0, 12)};
  if (f.eps == null && f.bvps == null && f.div == null && f.roe == null && !f.date) delete m[S.sel]; else m[S.sel] = f;
  fdSave(m); $("fdOut").innerHTML = fundOut(S.sel, m[S.sel], fdCalc(S.sel, m[S.sel]));
});
document.addEventListener("click", e => { if (e.target.id !== "fdClr") return; const m = fdLoad(); delete m[S.sel]; fdSave(m); renderAna(true); });
const STRATS = [
  {k: "ichi", n: "Ichimoku: giá trên mây + Tenkan > Kijun", grid: {thoat: ["Kijun", "đáy mây"]}, def: {thoat: "Kijun"},
    build: (I, p) => ({entry: i => vv(I.cTop[i]) && vv(I.kij[i]) && I.c[i] > I.cTop[i] && I.ten[i] > I.kij[i], exit: i => p.thoat === "Kijun" ? vv(I.kij[i]) && I.c[i] < I.kij[i] : vv(I.cBot[i]) && I.c[i] < I.cBot[i]})},
  {k: "sma", n: "Cắt SMA nhanh/chậm", grid: {nhanh: [10, 20], cham: [50, 100]}, def: {nhanh: 20, cham: 50},
    build: (I, p) => { const f = memo(I, "sma" + p.nhanh, () => smaA(I.c, p.nhanh)), s = memo(I, "sma" + p.cham, () => smaA(I.c, p.cham)); return {entry: i => crossUp(f, s, i), exit: i => crossDn(f, s, i)}; }},
  {k: "rsi", n: "RSI hồi từ quá bán", grid: {vao: [25, 30, 35], ra: [55, 65]}, def: {vao: 30, ra: 55},
    build: (I, p) => ({entry: i => vv(I.rsi[i]) && vv(I.rsi[i - 1]) && I.rsi[i - 1] < p.vao && I.rsi[i] >= p.vao, exit: i => vv(I.rsi[i]) && I.rsi[i] >= p.ra})},
  {k: "macd", n: "MACD cắt lên/xuống đường tín hiệu", grid: {}, def: {}, build: I => ({entry: i => crossUp(I.macd, I.sig, i), exit: i => crossDn(I.macd, I.sig, i)})},
  {k: "bb", n: "Bollinger: bứt phá dải trên", grid: {k: [2, 2.5]}, def: {k: 2},
    build: (I, p) => { const sd = memo(I, "sd20", () => stdA(I.c, 20)); return {entry: i => vv(I.sma20[i]) && I.c[i] > I.sma20[i] + p.k * sd[i], exit: i => vv(I.sma20[i]) && I.c[i] < I.sma20[i]}; }},
  {k: "don", n: "Đột phá kênh Donchian", grid: {vao: [20, 40, 55], ra: [10, 20]}, def: {vao: 20, ra: 10},
    build: (I, p) => ({entry: i => { if (i < p.vao + 1) return false; let m = -Infinity; for (let j = i - p.vao; j < i; j++) m = Math.max(m, I.h[j]); return I.c[i] > m; },
      exit: i => { if (i < p.ra + 1) return false; let m = Infinity; for (let j = i - p.ra; j < i; j++) m = Math.min(m, I.l[j]); return I.c[i] < m; }})},
  {k: "st", n: "Supertrend đổi chiều", grid: {n: [10, 14], m: [2, 3]}, def: {n: 10, m: 3},
    build: (I, p) => { const s = memo(I, `st${p.n}_${p.m}`, () => superT(I.h, I.l, I.c, p.n, p.m)); return {entry: i => vv(s.dir[i]) && vv(s.dir[i - 1]) && s.dir[i - 1] === -1 && s.dir[i] === 1, exit: i => vv(s.dir[i]) && s.dir[i] === -1}; }},
  {k: "cmf", n: "Dòng tiền: CMF dương + giá trên SMA50", grid: {nguong: [0.05, 0.1, 0.15]}, def: {nguong: 0.1},
    build: (I, p) => ({entry: i => vv(I.cmf[i]) && vv(I.sma50[i]) && I.cmf[i] > p.nguong && I.c[i] > I.sma50[i], exit: i => (vv(I.cmf[i]) && I.cmf[i] < 0) || (vv(I.sma50[i]) && I.c[i] < I.sma50[i])})},
  {k: "conf", n: "Hợp lưu nhiều chỉ báo cùng nghiêng tăng", grid: {vao: [6, 7, 8]}, def: {vao: 7},
    build: (I, p) => ({entry: i => { const b = bullCount(I, i); return b.t >= 8 && b.n >= p.vao; }, exit: i => { const b = bullCount(I, i); return b.t >= 8 && b.n <= 4; }})},
];
const STRAT_BY = Object.fromEntries(STRATS.map(s => [s.k, s]));
function combos(grid) { const ks = Object.keys(grid); let out = [{}]; for (const k of ks) out = out.flatMap(o => grid[k].map(v => Object.assign({}, o, {[k]: v}))); return out; }
function simulate(B, sig, cfg, a, b) {
  const cIn = cfg.cost / 100, cOut = cfg.cost / 100 + cfg.tax / 100; let cash = 1, sh = 0, pos = null, pendE = false, pendX = false;
  const eq = [], inpos = [], trades = [];
  for (let j = a; j <= b; j++) {
    const bar = B[j];
    if (pos) {
      let px = null, why = null; const can = j >= pos.i + 2, slp = pos.entry * (1 - cfg.sl / 100), tpp = pos.entry * (1 + cfg.tp / 100);
      if (can) {
        if (cfg.sl > 0 && bar.low <= slp) { px = Math.min(bar.open, slp); why = "Cắt lỗ"; }
        else if (cfg.tp > 0 && bar.high >= tpp) { px = Math.max(bar.open, tpp); why = "Chốt lời"; }
        else if (pendX) { px = bar.open; why = "Tín hiệu thoát"; }
        else if (cfg.hold > 0 && j - pos.i >= cfg.hold) { px = bar.close; why = "Hết thời gian giữ"; }
      }
      if (px != null) { const net = px * (1 - cOut); cash = sh * net; trades.push({i: pos.i, j, entry: pos.entry, exit: px, ret: net / pos.eff - 1, bars: j - pos.i, why}); sh = 0; pos = null; pendX = false; pendE = false; }
    } else if (pendE) { const eff = bar.open * (1 + cIn); sh = cash / eff; cash = 0; pos = {i: j, entry: bar.open, eff}; pendE = false; }
    eq.push(cash + sh * bar.close); inpos.push(pos ? 1 : 0);
    if (j < b) { if (pos) pendX = pendX || sig.exit(j); else pendE = sig.entry(j); }
  }
  return {eq, inpos, trades, open: pos ? {i: pos.i, entry: pos.entry, now: B[b].close, ret: B[b].close * (1 - cOut) / pos.eff - 1} : null};
}
function metrics(r, n) {
  const eq = r.eq, tot = eq[eq.length - 1] - 1; let peak = 1, mdd = 0;
  for (const e of eq) { peak = Math.max(peak, e); mdd = Math.max(mdd, 1 - e / peak); }
  const rets = eq.map((e, i) => i ? e / eq[i - 1] - 1 : 0).slice(1), m = rets.reduce((x, y) => x + y, 0) / (rets.length || 1);
  const sd = Math.sqrt(rets.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, rets.length - 1));
  const tr = r.trades, w = tr.filter(t => t.ret > 0), ls = tr.filter(t => t.ret <= 0), gp = w.reduce((x, t) => x + t.ret, 0), gl = -ls.reduce((x, t) => x + t.ret, 0);
  return {tot, mdd, cagr: Math.pow(Math.max(1e-9, 1 + tot), 252 / Math.max(1, eq.length)) - 1, sharpe: sd > 0 ? m / sd * Math.sqrt(252) : NA, n: tr.length, win: tr.length ? w.length / tr.length : NA,
    lo: wilsonLo(w.length, tr.length), avg: tr.length ? tr.reduce((x, t) => x + t.ret, 0) / tr.length : NA, pf: gl > 0 ? gp / gl : (gp > 0 ? Infinity : NA),
    hold: tr.length ? tr.reduce((x, t) => x + t.bars, 0) / tr.length : NA, expo: r.inpos.reduce((x, y) => x + y, 0) / Math.max(1, r.inpos.length), open: r.open};
}
function buyHold(B, cfg, a, b) {
  const cIn = cfg.cost / 100, cOut = cfg.cost / 100 + cfg.tax / 100, eff = B[a].open * (1 + cIn);
  const eq = []; for (let j = a; j <= b; j++) eq.push(B[j].close / eff * (j === b ? 1 - cOut : 1));
  return {eq, inpos: eq.map(() => 1), trades: [], open: null};
}
function stratRun(B, I, st, p, cfg) {
  const N = B.length, a = Math.min(80, Math.floor(N * 0.3)), split = a + Math.floor(0.7 * (N - a)), sig = st.build(I, p);
  return {a, split, sig, full: simulate(B, sig, cfg, a, N - 1), isr: simulate(B, sig, cfg, a, split - 1), oos: simulate(B, sig, cfg, split, N - 1),
    bh: buyHold(B, cfg, a, N - 1), bhIs: buyHold(B, cfg, a, split - 1), bhOos: buyHold(B, cfg, split, N - 1)};
}
function sweepStrat(B, I, st, cfg) {
  const N = B.length, a = Math.min(80, Math.floor(N * 0.3)), split = a + Math.floor(0.7 * (N - a)), rows = [];
  for (const p of combos(st.grid)) {
    const sig = st.build(I, p), ri = simulate(B, sig, cfg, a, split - 1), ro = simulate(B, sig, cfg, split, N - 1), mi = metrics(ri), mo = metrics(ro);
    rows.push({p, mi, mo, score: mi.n >= 5 ? mi.tot / Math.max(0.05, mi.mdd) : -Infinity});
  }
  const best = rows.slice().sort((x, y) => y.score - x.score)[0], oosAll = rows.map(r => r.mo.tot).sort((x, y) => x - y);
  return {rows, best, medOos: oosAll[Math.floor(oosAll.length / 2)], posOos: rows.filter(r => r.mo.tot > 0).length / rows.length};
}
const ptxt = p => Object.keys(p).length ? Object.entries(p).map(([k, v]) => `${k}=${v}`).join(", ") : "không có tham số";
S.strat = {k: "ichi", p: {}, sl: 8, tp: 0, hold: 40, cost: 0.2, tax: 0.1};
function stratCfg() { const s = S.strat; return {sl: +s.sl || 0, tp: +s.tp || 0, hold: +s.hold || 0, cost: +s.cost || 0, tax: +s.tax || 0}; }
function equitySvg(r, a, split, N) {
  const W = 600, H = 190, pad = 6, all = [...r.full.eq, ...r.bh.eq], mn = Math.min(...all), mx = Math.max(...all), rg = mx - mn || 1, n = r.full.eq.length;
  const line = (eq, col, w) => `<polyline fill="none" stroke="${col}" stroke-width="${w}" points="${eq.map((e, i) => `${(i / (n - 1) * (W - 2 * pad) + pad).toFixed(1)},${(H - pad - (e - mn) / rg * (H - 2 * pad)).toFixed(1)}`).join(" ")}"/>`;
  const sx = ((split - a) / (n - 1)) * (W - 2 * pad) + pad, y1 = H - pad - (1 - mn) / rg * (H - 2 * pad);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none" style="display:block;background:var(--panel2);border-radius:8px">
    <line x1="${pad}" x2="${W - pad}" y1="${y1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="var(--mute)" stroke-dasharray="3 3"/><line x1="${sx.toFixed(1)}" x2="${sx.toFixed(1)}" y1="0" y2="${H}" stroke="var(--warn)" stroke-dasharray="4 3"/>
    ${line(r.bh.eq, "#8b96a5", 1.5)}${line(r.full.eq, "#22c55e", 2)}<text x="${(sx + 4).toFixed(1)}" y="12" fill="var(--warn)" font-size="10">ngoài mẫu →</text></svg>
    <div style="font-size:12px;color:var(--mute);margin-top:3px"><span style="color:var(--up)">━</span> Chiến lược · <span style="color:var(--mute)">━</span> Mua và giữ · đường cam: điểm chia 70% trong mẫu / 30% ngoài mẫu</div>`;
}
const GRID_LBL = {thoat: "Thoát khi", nhanh: "Đường nhanh (phiên)", cham: "Đường chậm (phiên)", vao: "Ngưỡng vào", ra: "Ngưỡng ra", k: "Hệ số K", n: "Chu kỳ", m: "Hệ số nhân", nguong: "Ngưỡng"};
function stratBox() {
  const raw = S.daily[S.sel]; if (!raw) return '<div class="mlbox"><div class="warn">Đang tải nến ngày…</div></div>';
  const B = barsFrom(raw); if (B.length < 150) return `<div class="mlbox"><div class="warn">Mới có ${B.length} nến ngày; cần ít nhất khoảng 150 phiên để kiểm tra chiến lược.</div></div>`;
  const I = calcInd(B), s = S.strat, st = STRAT_BY[s.k] || STRATS[0], cfg = stratCfg(), p = Object.assign({}, st.def, s.p[st.k] || {}), pc = x => x == null || !isFinite(x) ? "–" : sp(x, 1), num = x => x == null || !isFinite(x) ? "–" : x.toFixed(2);
  const R = stratRun(B, I, st, p, cfg), M = {full: metrics(R.full), isr: metrics(R.isr), oos: metrics(R.oos)}, BH = {full: metrics(R.bh), isr: metrics(R.bhIs), oos: metrics(R.bhOos)};
  const sw = sweepStrat(B, I, st, cfg);
  let h = `<div class="mlbox"><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 10px;font-size:12px">
    <label style="grid-column:1/3">Chiến lược<select data-st="k" style="width:100%">${STRATS.map(x => `<option value="${x.k}" ${x.k === st.k ? "selected" : ""}>${esc(x.n)}</option>`).join("")}</select></label>`
    + Object.keys(st.grid).map(g => `<label>${esc(GRID_LBL[g] || g)}<select data-st-p="${g}" style="width:100%">${st.grid[g].map(v => `<option value="${v}" ${String(v) === String(p[g]) ? "selected" : ""}>${v}</option>`).join("")}</select></label>`).join("")
    + `<label>Cắt lỗ % (0 = không)<input type="number" step="0.5" min="0" data-st="sl" value="${esc(s.sl)}"></label><label>Chốt lời % (0 = không)<input type="number" step="1" min="0" data-st="tp" value="${esc(s.tp)}"></label>
    <label>Giữ tối đa (phiên, 0 = không)<input type="number" step="5" min="0" data-st="hold" value="${esc(s.hold)}"></label><label>Chi phí mỗi chiều % (phí + trượt giá)<input type="number" step="0.05" min="0" data-st="cost" value="${esc(s.cost)}"></label></div>
    <div style="color:var(--mute);font-size:12px;margin-top:4px">Mua ở giá mở cửa phiên sau tín hiệu, bán theo tín hiệu/cắt lỗ/chốt lời/hết hạn; T+2 (mua ngày T, bán được từ T+2); thuế bán ${s.tax}%; toàn bộ vốn mỗi lệnh, không dùng margin.</div></div>`;
  h += `<h4>Kết quả (${B.length - R.a} phiên, đã trừ chi phí)</h4><div class="mlbox">${equitySvg(R, R.a, R.split, B.length)}
    <table class="mt fx s4" style="margin-top:8px"><thead><tr><th></th><th>Toàn kỳ</th><th>Trong mẫu (70%)</th><th>Ngoài mẫu (30%)</th></tr></thead><tbody>
    <tr><td><b>Lợi nhuận chiến lược</b></td>${["full", "isr", "oos"].map(k => `<td class="${zc(M[k].tot)}">${pc(M[k].tot)}</td>`).join("")}</tr>
    <tr><td>Mua và giữ cùng kỳ</td>${["full", "isr", "oos"].map(k => `<td class="${zc(BH[k].tot)}">${pc(BH[k].tot)}</td>`).join("")}</tr>
    <tr><td>Sụt giảm tối đa (chiến lược / giữ)</td>${["full", "isr", "oos"].map(k => `<td>${pc(-M[k].mdd)} / ${pc(-BH[k].mdd)}</td>`).join("")}</tr>
    <tr><td>Số lệnh · tỷ lệ thắng</td>${["full", "isr", "oos"].map(k => `<td>${M[k].n} · ${M[k].n ? pct(M[k].win, 0) : "–"}</td>`).join("")}</tr>
    <tr><td>Kỳ vọng mỗi lệnh · Profit factor</td>${["full", "isr", "oos"].map(k => `<td>${pc(M[k].avg)} · ${M[k].pf === Infinity ? "∞" : num(M[k].pf)}</td>`).join("")}</tr>
    <tr><td>Sharpe năm hóa · thời gian nắm giữ</td>${["full", "isr", "oos"].map(k => `<td>${num(M[k].sharpe)} · ${M[k].expo ? (M[k].expo * 100).toFixed(0) + "%" : "0%"}</td>`).join("")}</tr></tbody></table>`;
  const m = M.full; const beat = M.oos.tot > BH.oos.tot;
  h += `<div style="font-size:12px;margin-top:6px">${M.oos.n < 8 ? `<span class="down">Ngoài mẫu chỉ có ${M.oos.n} lệnh: quá ít để kết luận.</span> ` : ""}Ngoài mẫu chiến lược ${beat ? "<b class='up'>cao hơn</b>" : "<b class='down'>thấp hơn</b>"} mua và giữ (${pc(M.oos.tot)} so với ${pc(BH.oos.tot)}). ${m.n >= 8 ? `Tỷ lệ thắng toàn kỳ ${pct(m.win, 0)}, cận dưới khoảng tin cậy 95% là ${pct(m.lo, 0)}.` : ""}${m.open ? ` Đang có lệnh mở từ phiên ${esc(new Date(B[m.open.i].time * 1000).toISOString().slice(0, 10))} (${pc(m.open.ret)}).` : ""}</div></div>`;
  h += `<h4>Kiểm tra quá khớp tham số</h4><div class="mlbox"><div style="font-size:12px">Thử ${sw.rows.length} bộ tham số, chọn bộ tốt nhất <b>trong mẫu</b>: <b>${esc(ptxt(sw.best.p))}</b> (trong mẫu ${pc(sw.best.mi.tot)}) → <b>ngoài mẫu ${pc(sw.best.mo.tot)}</b>. Trung vị ngoài mẫu của mọi bộ tham số: ${pc(sw.medOos)}; ${(sw.posOos * 100).toFixed(0)}% bộ có lãi ngoài mẫu.</div>
    <div style="color:var(--mute);font-size:12px;margin-top:4px">${sw.best.mo.tot < sw.best.mi.tot / 2 || sw.best.mo.tot <= 0 ? "Hiệu quả ngoài mẫu tụt rõ so với trong mẫu: dấu hiệu quá khớp hoặc chế độ thị trường đã đổi. " : ""}Bộ tham số tốt nhất trong quá khứ thường kém hơn ở tương lai; hãy tin vào vùng tham số cho kết quả ổn định hơn là một con số đẹp.</div></div>`;
  const tr = R.full.trades.slice(-12).reverse();
  h += `<h4>Các lệnh gần nhất</h4><div class="mlbox">${tr.length ? `<table class="mt fx s4"><thead><tr><th>Vào</th><th>Ra</th><th>Giá vào → ra</th><th>Lãi ròng</th><th>Lý do thoát</th></tr></thead><tbody>${tr.map(t => `<tr><td>${esc(new Date(B[t.i].time * 1000).toISOString().slice(5, 10))}</td><td>${esc(new Date(B[t.j].time * 1000).toISOString().slice(5, 10))}</td><td>${t.entry.toFixed(2)} → ${t.exit.toFixed(2)}</td><td class="${zc(t.ret)}">${sp(t.ret, 1)}</td><td>${esc(t.why)}</td></tr>`).join("")}</tbody></table>` : '<div class="warn">Chiến lược này chưa phát sinh lệnh nào trong dữ liệu.</div>'}</div>`;
  h += `<h4>Quét tất cả chiến lược (chọn tham số trong mẫu, đánh giá ngoài mẫu)</h4><div class="mlbox"><table class="mt fx s4"><thead><tr><th>Chiến lược</th><th>Tham số chọn</th><th>Trong mẫu</th><th>Ngoài mẫu</th><th>Giữ ngoài mẫu</th><th>Lệnh</th></tr></thead><tbody>`
    + STRATS.map(x => { const w = sweepStrat(B, I, x, cfg), bo = metrics(R.bhOos).tot; return `<tr><td>${esc(x.n)}</td><td>${esc(ptxt(w.best.p))}</td><td class="${zc(w.best.mi.tot)}">${pc(w.best.mi.tot)}</td><td class="${w.best.mo.tot >= bo ? "up" : "down"}"><b>${pc(w.best.mo.tot)}</b></td><td>${pc(bo)}</td><td>${w.best.mo.n}</td></tr>`; }).join("")
    + `</tbody></table><div style="color:var(--mute);font-size:12px;margin-top:6px">Quét ${STRATS.length} chiến lược nên một vài cái "thắng" mua và giữ ngoài mẫu vẫn có thể chỉ do may rủi (so sánh nhiều lần). Chỉ nên quan tâm chiến lược <b>ổn định ở nhiều mã và nhiều giai đoạn</b>, có nhiều lệnh, và vẫn thắng sau chi phí. Kết quả quá khứ không đảm bảo tương lai; chưa mô phỏng giới hạn thanh khoản, giá trần/sàn, cổ tức/quyền.</div></div>`;
  return h;
}
$("ana").addEventListener("change", e => {
  const t = e.target, d = t.dataset; if (!d) return;
  if (d.st) { S.strat[d.st] = t.type === "number" ? +t.value : t.value; stratSave(); renderAna(); return; }
  if (d.stP) { const k = S.strat.k; (S.strat.p[k] = S.strat.p[k] || {})[d.stP] = isNaN(+t.value) ? t.value : +t.value; stratSave(); renderAna(); }
});
function stratSave() { pstore("dnseStrat", JSON.stringify(S.strat)); }
function stratLoad() { try { const u = JSON.parse(localStorage.getItem("dnseStrat") || "null"); if (u && STRAT_BY[u.k]) Object.assign(S.strat, u); } catch (e) { /* bỏ qua */ } if (!S.strat.p || typeof S.strat.p !== "object") S.strat.p = {}; }
stratLoad();

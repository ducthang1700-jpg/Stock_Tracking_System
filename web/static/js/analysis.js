"use strict";
/* Cột phân tích: điểm, khuyến nghị, kịch bản vào lệnh. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- điểm + phân tích ---------------- */
function scClass(v) { return v == null ? "" : v >= 40 ? "pos2" : v >= 15 ? "pos1" : v <= -40 ? "neg2" : v <= -15 ? "neg1" : ""; }
function paintScore(sym) {
  const tr = $("r-" + sym); if (!tr) return;
  const td = tr.querySelector('[data-k="score"]'); if (!td) return;
  const c = S.scores[sym];
  if (!c || c.s == null) {
    const pending = !c || c.h === "loading";
    td.innerHTML = `<span class="sc" title="${pending ? "Đang tải lịch sử…" : "Chưa đủ dữ liệu"}">${pending ? "…" : "–"}</span>`; return;
  }
  td.innerHTML = `<span class="sc ${scClass(c.s)}${c.ml ? " mlmark" : ""}" title="${esc(c.l || "")}${c.r ? " · rủi ro " + esc(c.r) : ""}">${c.s > 0 ? "+" : ""}${Math.round(c.s)}</span>`;
}
setInterval(() => { if (!document.hidden && S.sel && Date.now() - S.anaAt > 30000) askAnalyze(); }, 10000);   // giữ kế hoạch theo giá hiện tại
function askAnalyze() {
  if (!S.sel) return;
  S.anaAt = Date.now(); send({action: "analyze", symbol: S.sel});
  askNews();
  if (S.res !== "1D" && Date.now() - (S.dailyAt[S.sel] || 0) > 120000) send({action: "history", symbol: S.sel, res: "1D"});   // nến ngày cho tab Chỉ báo
}
const pct = (x, d = 1) => x == null ? "–" : (x * 100).toFixed(d) + "%";
const TABS = [["ov", "Tổng quan"], ["entry", "Vào lệnh"], ["zone", "Vùng giá"], ["pos", "Giá vốn"], ["fund", "Cơ bản"], ["adj", "Điều chỉnh giá"], ["ind", "Chỉ báo"], ["sf", "Dòng điểm"], ["flow", "Dòng tiền"], ["tape", "Khớp lệnh"], ["strat", "Chiến lược"], ["news", "Tin tức"], ["sec", "Ngành"], ["risk", "Rủi ro"], ["model", "Mô hình"], ["ml", "Học máy"]];
function renderTabs() {
  const nn = S.news[S.sel] ? (S.news[S.sel].items || []).length : 0, na = S.adj && S.adj[S.sel] ? S.adj[S.sel].props.filter(p => p.status === "pending").length : 0;
  const g = TAB_GROUPS.find(x => x[1].includes(S.tab)) || TAB_GROUPS[0], name = Object.fromEntries(TABS), dot = n => n ? `<i class="cnt">${n}</i>` : "", cnt = k => k === "adj" ? na : k === "news" ? nn : 0;
  $("tabs").innerHTML = `<div class="tabG">${TAB_GROUPS.map(([t, ks]) => `<button type="button" data-g="${ks[0]}" class="${t === g[0] ? "on" : ""}">${t}${t !== g[0] ? dot(ks.reduce((q, k) => q + cnt(k), 0)) : ""}</button>`).join("")}</div>
    <div class="tabS" role="tablist">${g[1].map(k => `<button type="button" role="tab" data-t="${k}" aria-selected="${S.tab === k}" class="${S.tab === k ? "on" : ""}">${name[k]}${dot(cnt(k))}</button>`).join("")}</div>`;
}
const TAB_GROUPS = [["Quyết định", ["ov", "entry", "zone", "pos", "risk"]], ["Kỹ thuật", ["ind", "sf", "flow", "tape"]], ["Doanh nghiệp", ["fund", "news", "sec", "adj"]], ["Mô hình", ["strat", "model", "ml"]]];
$("tabs").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.g && b.classList.contains("on")) return;
  S.tab = b.dataset.t || b.dataset.g; S.fAsk = {}; uiSave(); renderTabs(); renderAna(true);
});
function lagHtml(h) {
  if (!h || !h.lag) return "";
  const f = d => d.slice(8, 10) + "/" + d.slice(5, 7), rest = h.source === "rest" && Date.now() / 1000 - (h.ts || 0) < 3600, today = h.lag.exp === new Date().toLocaleDateString("en-CA");
  const why = today ? "Phiên hôm nay vừa đóng cửa; máy chủ lịch sử của DNSE thường cập nhật nến ngày chậm hơn giá trực tiếp. App tự thử lại mỗi 15 phút, hoặc bạn bấm tải lại sau ít phút."
    : rest ? "Vừa tải lại từ DNSE mà vẫn chưa có nến này: có thể DNSE chưa cập nhật, hoặc hôm đó là ngày nghỉ (app chưa biết lịch nghỉ lễ)." : "Dữ liệu đang lấy từ cache cũ hoặc chưa tải lại kịp.";
  return `<div class="warn" id="lagBox" style="margin-top:6px;font-size:12px">Nến mới nhất là <b>${f(h.lag.last)}</b> nhưng phiên đã đóng gần nhất là <b>${f(h.lag.exp)}</b>. ${why} <button type="button" id="histRefresh" style="font-size:12px">Tải lại lịch sử từ DNSE</button>${today ? "" : ` <button type="button" id="holAdd" data-d="${h.lag.exp}" style="font-size:12px">${f(h.lag.exp)} là ngày nghỉ</button>`}</div>`;
}
function renderAna(keepTop) {
  const ae = document.activeElement;   // đang gõ vào ô nhập của tab Giá vốn/Điều chỉnh/Cơ bản thì không vẽ lại, tránh mất chữ đang gõ
  if (ae && ae.closest && ae.closest("#ana") && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName) && (["adj", "pos", "fund"].includes(S.tab) || ae.id === "askTxt")) return;
  const el = $("ana"), a = S.ana, scroll = el.scrollTop, top = $("anaTop");
  renderTabs();
  if (!S.sel) { top.innerHTML = ""; el.innerHTML = '<div class="warn">Chọn một mã để xem phân tích.</div>'; return; }
  if (!a) { top.innerHTML = ""; el.innerHTML = '<div class="warn">Đang phân tích…</div>'; return; }
  const f = a.final, r = a.rule, h = a.history || {};
  const risk = r.risk ? `<span class="tag ${r.risk.level === "Cao" ? "hi" : r.risk.level === "Thấp" ? "lo" : "mid"}" title="ATR14 = ${r.risk.atrPct.toFixed(1)}% giá; xếp hạng ${r.risk.percentile.toFixed(0)}% so với 1 năm gần nhất">Rủi ro biến động: ${esc(r.risk.level)}</span>` : "";
  const rc = a.reco && a.reco.ok ? a.reco : null;
  top.innerHTML = `<div id="anaHead" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="big ${f.score == null ? "" : f.score >= 15 ? "up" : f.score <= -15 ? "down" : ""}" style="font-size:26px;font-weight:800;font-variant-numeric:tabular-nums">${f.score == null ? "–" : (f.score > 0 ? "+" : "") + f.score.toFixed(0)}</span>
    <span class="tag">${esc(f.label || "Chưa đủ dữ liệu")}</span>${risk}
    <span class="tag" title="ML chỉ được tính vào điểm khi đã vượt kiểm định ngoài mẫu">${f.mlUsed ? "Có dùng ML" : "Chỉ quy tắc"}</span></div>
    <div style="margin-top:3px;color:var(--mute);font-size:12px">${esc(h.msg || "")}${r.asOf ? " · nến đến " + esc(r.asOf) : ""}${r.usedLive ? " + giá hiện tại" : ""}</div>${lagHtml(h)}`;
  let html = "";
  const T = S.tab;
  if (T === "ov") {
    for (const w of r.warnings || []) html += `<div class="warn">⚠ ${esc(w)}</div>`;
    html += "<h4>Có nên vào lệnh ngay lúc này?</h4>" + entryNowBox();
    html += "<h4>Vị thế hiện tại của mã</h4>" + vitheBox();
    html += "<h4>Khuyến nghị tổng hợp (xếp hạng ưu tiên theo quy tắc)</h4>" + recoBox(a);
    const nv = S.news[S.sel];
    if (nv && (nv.items || []).length) html += "<h4>Tin mới nhất về mã</h4><div class='mlbox'>" + nv.items.slice(0, 3).map(x => `<div style="font-size:12px;margin:4px 0"><span class="tag ${x.label === "Tích cực" ? "lo" : x.label === "Tiêu cực" ? "hi" : "mid"}">${esc(x.label)}</span> <a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer" style="color:var(--text)">${esc(x.title)}</a> <span style="color:var(--mute)">· ${esc(ago(x.ts))}</span></div>`).join("") + "<div style='font-size:12px;color:var(--mute)'>Xem chi tiết và phản ứng giá ở tab Tin tức.</div></div>";
    html += "<h4>Chấm điểm theo quy tắc</h4>";
    for (const c of r.components) {
      const v = c.score, w = v == null ? 0 : Math.min(Math.abs(v), 100) / 2;
      const col = v == null ? "" : v >= 0 ? "background:var(--up);left:50%;width:" + w + "%" : "background:var(--down);right:50%;width:" + w + "%";
      html += `<div class="cmp ${c.available ? "" : "na"}"><span class="nm">${esc(c.name)}${c.available ? ` <span style="color:var(--mute)">${Math.round(c.weight * 100)}%</span>` : ""}</span>
        <span class="tr"><span class="fl" style="${col}"></span></span><span class="vl">${v == null ? "–" : (v > 0 ? "+" : "") + v.toFixed(0)}</span>
        <span class="dt">${esc(c.detail)}</span></div>`;
    }
  } else if (T === "entry") {
    html += "<h4>Có nên vào lệnh ngay lúc này?</h4>" + entryNowBox();
    html += "<h4>Kế hoạch vào lệnh (tham khảo) · vẽ trên biểu đồ</h4>" + planBox(a);
    html += "<h4>Các kịch bản vào lệnh chi tiết và khối lượng</h4>" + tradeBox(a);
    html += "<h4>Lợi nhuận tối đa và lỗ tối đa theo thống kê lịch sử</h4>" + maxBox(a);
  } else if (T === "zone") {
    html += "<h4>Vùng giá chi tiết: hỗ trợ, kháng cự, khối lượng trong vùng</h4>" + zoneBox();
  } else if (T === "fund") {
    html += "<h4>Chỉ số cơ bản: P/E, P/B, ROE, cổ tức</h4>" + fundBox();
  } else if (T === "adj") {
    html += "<h4>Giá điều chỉnh: cổ tức, thưởng cổ phiếu, chia tách</h4>" + adjBox();
  } else if (T === "pos") {
    html += "<h4>Khoản đang nắm của mã này</h4>" + holdBox() + "<h4>Giá vốn của bạn · rủi ro tại vùng giá đó · khuyến nghị theo quy tắc</h4>" + posBox();
  } else if (T === "ind") {
    html += "<h4>Chỉ báo kỹ thuật theo biểu đồ ngày · điểm vào · lợi nhuận tiềm năng</h4>" + indBox();
    const cx = dailyCtx(); if (cx) html += "<h4>Hỗ trợ · kháng cự · đường xu hướng (tự dò, vẽ trên chart)</h4>" + levelsBox(cx.B, cx.I);
  } else if (T === "sf") {
    html += "<h4>Dòng điểm kỹ thuật theo phiên · bảng nhiệt thành phần</h4>" + sfBox();
  } else if (T === "tape") {
    html += "<h4>Sổ khớp lệnh (time &amp; sales) · khối lượng mua/bán chủ động</h4>" + tapeBox();
  } else if (T === "flow") {
    html += "<h4>Giá giảm kèm khối lượng: gom hàng hay wash out</h4>" + vsBox();
    html += "<h4>Khối ngoại (dữ liệu DNSE)</h4>" + foreignBox();
    const cx = dailyCtx(); html += "<h4>Phân tích dòng tiền (Money flow) · nến ngày</h4>" + (cx ? flowBox(cx.B, cx.I) : '<div class="mlbox"><div class="warn">Cần tối thiểu khoảng 80 nến ngày để phân tích dòng tiền.</div></div>');
  } else if (T === "strat") {
    html += "<h4>Kiểm tra chiến lược (backtest) · có tách trong mẫu / ngoài mẫu</h4>" + stratBox();
  } else if (T === "news") {
    html += newsBox();
  } else if (T === "sec") {
    html += `<div style="margin:10px 0 0"><button type="button" data-go="cmp" style="font-size:12px;background:var(--accent);border-color:var(--accent);color:#fff">Xem so sánh với đối thủ ngay trên biểu đồ ↖</button></div>`;
    html += "<h4>So sánh với trung bình ngành</h4>" + sectorBox(a);
  } else if (T === "risk") {
    html += "<h4>Rủi ro</h4>" + riskBox(a);
    html += "<h4>Bối cảnh thị trường chung</h4>" + marketBox(a);
  } else if (T === "model") {
    html += "<h4>Hội đồng mô hình (9 góc nhìn)</h4>" + councilBox(a);
    html += "<h4>Mô hình giá: Fibonacci · Wyckoff (công cụ quan sát)</h4>" + patBox(a);
    html += "<h4>Kiểm chứng lịch sử của tín hiệu (tỉ lệ thắng, lợi suất, hòa vốn)</h4>" + btBox(a);
  } else {
    html += "<h4>Mô hình học máy (kiểm định ngoài mẫu)</h4>" + mlBox(a);
  }
  html += `<div class="disc">Điểm mô tả <b>trạng thái kỹ thuật hiện tại</b>, không phải dự báo chắc chắn và không phải khuyến nghị mua/bán. Chưa trừ phí, thuế, trượt giá, thanh khoản hay tin tức/cơ bản của doanh nghiệp. Quá khứ không đảm bảo tương lai.</div>`;
  el.innerHTML = html;
  el.scrollTop = keepTop === true ? 0 : scroll;
  applyOverlay();
}
/* Làm tròn tiền/giá chuẩn "half up" đến 2 chữ số thập phân, tránh lỗi số thực (vd 1.005 → 1.01). */
const r2 = x => { if (!isFinite(x)) return 0; const a = Math.abs(x); return Math.sign(x) * Math.round(a * 100 + 1e-7) / 100; };
/* Đọc số người dùng gõ: chấp nhận 73.6, 73,6, 1.234,56 và 1,234.56. */
function parseNum(t) {
  t = String(t == null ? "" : t).replace(/[\s\u00a0đ]/g, ""); if (!t) return NaN;
  const dot = t.lastIndexOf("."), com = t.lastIndexOf(",");
  if (dot >= 0 && com >= 0) t = dot > com ? t.replace(/,/g, "") : t.replace(/\./g, "").replace(",", ".");
  else if (com >= 0) t = (t.match(/,/g) || []).length > 1 ? t.replace(/,/g, "") : t.replace(",", ".");
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, "");
  return /^-?\d*\.?\d+$/.test(t) ? parseFloat(t) : NaN;
}
const vndFull = x => x == null ? "–" : Math.round(x).toLocaleString("vi-VN") + " đ";   // đủ từng đồng, không rút gọn triệu/tỷ
/* màu theo dấu: dương xanh, âm đỏ, bằng 0 (hoặc làm tròn về 0) vàng */
const zc = x => x == null || isNaN(x) ? "" : Math.abs(x) < 5e-5 ? "ref" : x > 0 ? "up" : "down";
const sp = (v, d = 1) => v == null ? "–" : (v > 0 ? "+" : "") + (v * 100).toFixed(d) + "%";
/* ---------------- khuyến nghị / hội đồng / ngành / rủi ro ---------------- */
const RATING_CLS = ["bad2", "bad1", "mid", "good1", "good2"];
function recoBox(a) {
  const r = a.reco;
  if (!r) return '<div class="mlbox"><div class="warn">Chưa có dữ liệu để xếp hạng.</div></div>';
  if (!r.ok) return `<div class="mlbox"><div class="warn">${esc(r.message || "Chưa đủ dữ liệu để xếp hạng.")}</div></div>`;
  const li = (arr, cls) => arr.length ? `<ul class="${cls}">${arr.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : '<div style="color:var(--mute);font-size:12px">(không có)</div>';
  const sz = r.sizing, ev = r.evidence;
  return `<div class="mlbox reco ${RATING_CLS[r.level]}">
    <div class="rtop"><span class="rating">${esc(r.rating)}</span><span class="tag" title="${esc(r.priority.formula)}">Điểm ưu tiên ${r.priority.score > 0 ? "+" : ""}${r.priority.score.toFixed(0)}</span>
    <span class="tag ${ev.level === "Thấp" ? "hi" : ev.level === "Khá" ? "lo" : "mid"}" title="${esc(ev.items.join("\n"))}">Bằng chứng thống kê: ${esc(ev.level)}</span></div>
    <div class="ract">${esc(r.action)}</div>
    <div class="cols2"><div><div class="sub up">Ủng hộ</div>${li(r.pros, "pro")}</div><div><div class="sub down">Thận trọng</div>${li(r.cons, "con")}</div></div>
    <div style="font-size:12px;margin-top:6px"><b>Khối lượng gợi ý:</b> ${(sz.factor * 100).toFixed(0)}% mức tối đa theo quản trị rủi ro${sz.reasons.length ? " (giảm vì " + esc(sz.reasons.join(", ")) + ")" : ""}.</div>
    <details style="margin-top:6px"><summary style="cursor:pointer;font-size:12px;color:var(--mute)">Căn cứ về bằng chứng thống kê</summary><ul style="font-size:12px;margin:4px 0 0 16px">${ev.items.map(x => `<li>${esc(x)}</li>`).join("")}</ul></details>
    <div style="color:var(--mute);font-size:12px;margin-top:6px">${esc(r.disclaimer)}</div></div>`;
}
function scoreBar(v) {
  const w = v == null ? 0 : Math.min(Math.abs(v), 100) / 2;
  const col = v == null ? "" : v >= 0 ? "background:var(--up);left:50%;width:" + w + "%" : "background:var(--down);right:50%;width:" + w + "%";
  return `<span class="tr"><span class="fl" style="${col}"></span></span>`;
}
function evTag(e) {
  if (!e) return '<span style="color:var(--mute)">–</span>';
  const t = e.level === "good" ? '<span class="tag lo">Có dấu hiệu</span>' : e.level === "weak" ? '<span class="tag mid">Yếu</span>' : '<span class="tag">Chưa rõ</span>';
  const tip = e.n < 15 ? `Chỉ ${e.n} lần nghiêng mua: quá ít để kết luận` :
    `${e.n} lần nghiêng mua: lãi TB 10 phiên sau ${pct(e.meanFwd, 2)} (nền ${pct(e.baseFwd, 2)}), tăng ${pct(e.hit, 0)}; t hiệu chỉnh ${e.tAdj}`;
  return `<span title="${esc(tip)}">${t}</span>`;
}
function councilBox(a) {
  const c = a.council;
  if (!c) return '<div class="mlbox"><div class="warn">Chưa có dữ liệu.</div></div>';
  if (!c.ok) return `<div class="mlbox"><div class="warn">${esc(c.message || "Chưa chạy được bộ mô hình.")}</div></div>`;
  const v = c.votes;
  let h = `<div class="mlbox"><div style="font-size:12px;margin-bottom:6px"><b>${v.up}</b>/${v.total} nghiêng mua · <b>${v.neutral}</b> trung lập · <b>${v.down}</b> nghiêng bán · điểm trung bình <b class="${c.mean >= 15 ? "up" : c.mean <= -15 ? "down" : ""}">${c.mean > 0 ? "+" : ""}${c.mean}</b>, độ phân tán ${c.dispersion}</div>
    <div><table class="mt fx c4"><thead><tr><th>Mô hình</th><th></th><th>Điểm</th><th>Bằng chứng</th></tr></thead><tbody>`;
  for (const m of c.models) {
    h += `<tr title="${esc(m.detail)}"><td>${esc(m.name)}<div class="dt2">${esc(m.detail)}</div></td><td>${scoreBar(m.score)}</td>
      <td class="${m.score == null ? "" : m.score >= 25 ? "up" : m.score <= -25 ? "down" : ""}">${m.score == null ? "–" : (m.score > 0 ? "+" : "") + m.score.toFixed(0)}<div class="dt2">${esc(m.stance)}</div></td><td>${evTag(m.evidence)}</td></tr>`;
  }
  if (c.ml) h += `<tr><td>Học máy (3 mô hình)<div class="dt2">Xác suất tăng sau 5 phiên ${pct(c.ml.probUp, 0)}${c.ml.edge ? "" : " (chưa kiểm chứng, không tính vào điểm)"}</div></td><td>${scoreBar(c.ml.edge ? c.ml.score : null)}</td><td>${c.ml.edge ? (c.ml.score > 0 ? "+" : "") + c.ml.score.toFixed(0) : "–"}</td><td>${c.ml.edge ? '<span class="tag lo">Đạt kiểm định</span>' : '<span class="tag">Chưa đạt</span>'}</td></tr>`;
  h += `</tbody></table></div><div style="color:var(--mute);font-size:12px;margin-top:6px">${esc(c.note)}</div></div>`;
  return h;
}
function sectorBox(a) {
  const s = a.sector;
  if (!s) return '<div class="mlbox"><div class="warn">Chưa có dữ liệu.</div></div>';
  const info = s.symbolInfo ? `<div style="font-size:12px;margin-bottom:6px"><b>${esc(s.symbolInfo.name)}</b> · ngành <b>${esc(s.sector)}</b>${s.symbolInfo.vn30 ? " · VN30" : ""}</div>` : "";
  if (!s.ok) return `<div class="mlbox">${info}<div class="warn">${esc(s.message || "Chưa so sánh được với ngành.")}</div>${s.pending ? `<div style="color:var(--mute);font-size:12px">Đang tải nền ${s.pending} mã cùng ngành…</div>` : ""}</div>`;
  const fm = (r, x) => r.fmt === "pct" ? pct(x, 1) : (x > 0 ? "+" : "") + x.toFixed(0);
  let h = `<div class="mlbox">${info}<div><table class="mt fx s4"><thead><tr><th>Chỉ số</th><th>Mã này</th><th>Trung vị ngành</th><th title="Tỷ lệ mã cùng ngành mà mã này tốt hơn (cao = tốt)">Tốt hơn</th></tr></thead><tbody>`;
  for (const r of s.rows) {
    const good = r.pctBetter >= 0.6, bad = r.pctBetter <= 0.4;
    h += `<tr><td>${esc(r.label)}${r.higherBetter ? "" : ' <span class="dt2" style="display:inline">(thấp là tốt)</span>'}</td><td><b>${fm(r, r.own)}</b></td><td>${fm(r, r.median)}</td>
      <td><span class="${good ? "up" : bad ? "down" : ""}">${(r.pctBetter * 100).toFixed(0)}%</span></td></tr>`;
  }
  h += `</tbody></table></div>`;
  if (s.peers && s.peers.length) h += `<details style="margin-top:6px"><summary style="cursor:pointer;font-size:12px;color:var(--mute)">${s.peers.length} mã cùng ngành dùng để so sánh</summary><table class="mt"><thead><tr><th>Mã</th><th>Điểm KT</th><th>60 phiên</th><th>Biến động</th></tr></thead><tbody>${s.peers.map(p =>
    `<tr><td><b>${esc(p.symbol)}</b></td><td>${p.tech > 0 ? "+" : ""}${p.tech}</td><td>${p.ret60 == null ? "–" : pct(p.ret60, 1)}</td><td>${p.vol == null ? "–" : pct(p.vol, 0)}</td></tr>`).join("")}</tbody></table></details>`;
  h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">${esc(s.note)}${s.pending ? ` Đang tải thêm ${s.pending} mã.` : ""} Danh sách mã/ngành lấy từ file symbols.csv (có thể chỉnh).</div></div>`;
  return h;
}
function riskBox(a) {
  const r = a.risk;
  if (!r) return '<div class="mlbox"><div class="warn">Chưa có dữ liệu.</div></div>';
  if (!r.ok) return `<div class="mlbox"><div class="warn">${esc(r.message || "Chưa tính được rủi ro.")}</div></div>`;
  const rs = (a.sector && a.sector.ok) ? a.sector.rows.find(x => x.key === "riskScore") : null;
  const lvc = r.level === "Cao" ? "hi" : r.level === "Thấp" ? "lo" : "mid";
  let h = `<div class="mlbox"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="big2">${r.score.toFixed(0)}<small>/100</small></span><span class="tag ${lvc}">Rủi ro ${esc(r.level)}</span>${rs ? `<span class="tag" title="Điểm rủi ro của mã so với trung vị ngành ${rs.median.toFixed(0)}">${rs.own <= rs.median ? "Thấp hơn" : "Cao hơn"} trung vị ngành (${rs.median.toFixed(0)}) · ít rủi ro hơn ${(rs.pctBetter * 100).toFixed(0)}% mã</span>` : ""}</div>`;
  h += r.components.map(c => `<div class="imp"><span class="nm">${esc(c.name)}</span><span class="tr"><span class="fl" style="width:${c.risk == null ? 0 : c.risk}%;background:${c.risk >= 66 ? "var(--down)" : c.risk >= 33 ? "#d9a441" : "var(--up)"}"></span></span><span class="vl" style="width:auto">${esc(c.text)}</span></div>`).join("");
  const n = (x, d = 1) => x == null ? "–" : x.toFixed(d);
  h += `<div class="kv"><span>Biến động phía giảm (downside)/năm</span><span>${pct(r.downDev, 0)}</span>
    <span>Sụt giảm tối đa 1 năm / 3 năm</span><span>-${pct(r.maxDD1y, 0)} / ${r.maxDD3y == null ? "–" : "-" + pct(r.maxDD3y, 0)}</span>
    <span>Hiện cách đỉnh 1 năm</span><span>-${pct(r.curDD, 1)}</span>
    <span>Lỗ 1 phiên ở mức xấu (VaR95 / CVaR95)</span><span>-${pct(r.var95, 1)} / -${pct(r.cvar95, 1)}</span>
    <span>Phiên tệ nhất / tốt nhất trong 1 năm</span><span><span class="down">${pct(r.worst1d, 1)}</span> / <span class="up">${pct(r.best1d, 1)}</span></span>
    <span>Khoảng nhảy giá (gap) lớn nhất 1 năm / số lần &gt; 3%</span><span>${r.gapMax == null ? "–" : pct(r.gapMax, 1)} / ${r.gaps3}</span>
    <span>Beta / tương quan với VN-Index</span><span>${n(r.beta, 2)} / ${n(r.corr, 2)}</span>
    <span>Sharpe / Sortino (lãi suất phi rủi ro = 0)</span><span>${n(r.sharpe, 2)} / ${n(r.sortino, 2)}</span>
    <span>Lợi suất 1 năm / biên độ ATR14</span><span>${pct(r.ret1y, 0)} / ${pct(r.atrPct, 1)}</span></div>
    <div style="color:var(--mute);font-size:12px">${esc(r.note)}</div></div>`;
  return h;
}

/* ---------------- kịch bản vào lệnh + khối lượng + lợi nhuận tối đa ---------------- */
function capLoad() {
  try { const c = JSON.parse(localStorage.getItem("dnseCap") || "{}"); return {cap: +c.cap || 100000000, risk: +c.risk || 1, tot: +c.tot || 5, set: +c.cap > 0, rz: Number.isFinite(c.rz) ? c.rz : null, adj: Number.isFinite(c.adj) ? c.adj : 0, sells: Array.isArray(c.sells) ? c.sells : null}; } catch (e) { return {cap: 100000000, risk: 1, tot: 5, set: false, rz: null, adj: 0, sells: null}; }
}
function capSave(c) { let o = {}; try { o = JSON.parse(localStorage.getItem("dnseCap") || "{}") || {}; } catch (e) {} pstore("dnseCap", JSON.stringify(Object.assign({}, o, c))); }   // gộp, để đổi vốn/rủi ro không làm mất phần tiền mặt
const vnd = x => x == null ? "–" : Math.abs(x) >= 1e9 ? (x / 1e9).toFixed(2) + " tỷ" : Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(1) + " triệu" : Math.round(x).toLocaleString("vi-VN") + " đ";
function sizeHtml(a) {
  const t = a.trade; if (!t || !t.ok) return "";
  const c = capLoad(), f = a.reco && a.reco.ok ? a.reco.sizing.factor : 1, d = S.cfg.priceDiv, unit = t.unit, lot = t.lot;
  let h = `<table class="mt"><thead><tr><th>Kịch bản</th><th>Số CP</th><th>Vốn dùng</th><th>Lỗ nếu cắt lỗ</th><th>Lãi ròng T1 / T2 / T3</th></tr></thead><tbody>`;
  for (const s of t.scenarios) {
    const entry = s.avgEntry / d * unit, stop = s.stop / d * unit, perShare = entry - stop;
    const sh = perShare > 0 ? Math.floor(c.cap * c.risk / 100 * f / perShare / lot) * lot : 0;
    const cost = sh * entry, loss = sh * perShare;
    const prof = s.targets.map(x => sh * (x.price / d * unit * (1 - 0.0015 - 0.001 - 0.001) - entry * (1 + 0.0015 + 0.001)));
    h += `<tr><td>${esc(s.name)}</td><td><b>${sh.toLocaleString("vi-VN")}</b></td><td>${vnd(cost)} (${(cost / c.cap * 100).toFixed(0)}%)</td><td class="down">-${vnd(loss)}</td><td class="up">${prof.map(vnd).join(" / ")}</td></tr>`;
  }
  return h + `</tbody></table>`;
}
function tradeBox(a) {
  const t = a.trade;
  if (!t) return '<div class="mlbox"><div class="warn">Chưa có dữ liệu.</div></div>';
  if (!t.ok) return `<div class="mlbox"><div class="warn">${esc(t.message || "Chưa lập được kịch bản.")}</div></div>`;
  const d = S.cfg.priceDiv, p2 = x => (x / d).toFixed(2), c = capLoad();
  let h = `<div class="mlbox"><div style="font-size:12px;color:var(--mute);margin-bottom:6px">Xác suất lấy từ ${esc(t.basis)} của chính mã (vào ở giá mở cửa phiên sau, đã trừ phí/thuế/trượt giá, không bán trong 2 phiên đầu, tối đa 20 phiên).</div>`;
  for (const s of t.scenarios) {
    h += `<div class="scen"><div class="shead"><b>${esc(s.name)}</b>${s.active ? '<span class="tag lo">Đang đủ điều kiện</span>' : '<span class="tag">Chờ điều kiện</span>'}</div>
      <div style="font-size:12px;color:var(--mute)">${esc(s.when)}</div>
      <div class="kv"><span>${s.key === "scale" ? "Vùng mua (3 lần)" : s.key === "breakout" ? "Giá kích hoạt" : "Vùng vào"}</span><span><b>${s.entry[0] === s.entry[1] ? p2(s.entry[0]) : p2(s.entry[0]) + " – " + p2(s.entry[1])}</b></span>
      ${s.tranches ? `<span>Chia lệnh</span><span>${s.tranches.map(x => Math.round(x.weight * 100) + "% @ " + p2(x.price)).join(" · ")}</span><span>Giá vốn trung bình</span><span>${p2(s.avgEntry)}</span>` : ""}
      <span>Cắt lỗ</span><span class="down">${p2(s.stop)} (-${(s.riskPct * 100).toFixed(1)}%, ròng ${(s.stopNet * 100).toFixed(1)}%)</span>
      <span>Giá hòa vốn</span><span>${p2(s.breakEven)}</span>
      ${s.confluence && s.confluence.length ? `<span>Hợp lưu hỗ trợ</span><span>${s.confluence.map(esc).join(", ")}</span>` : ""}</div>
      <table class="mt"><thead><tr><th>Mục tiêu</th><th>Giá</th><th>Lãi ròng</th><th>R</th><th title="Tần suất quá khứ: chạm mục tiêu / chạm cắt lỗ / hết 20 phiên chưa chạm">Lịch sử: mục tiêu / cắt lỗ / hết hạn</th><th title="Lãi ròng trung bình mỗi lệnh trong mô phỏng">Kỳ vọng</th></tr></thead><tbody>
      ${s.targets.map(x => `<tr><td>${esc(x.label)}</td><td><b>${p2(x.price)}</b></td><td class="up">${sp(x.net, 1)}</td><td>${x.rr == null ? "–" : x.rr.toFixed(1)}</td>
        <td>${x.sim && x.sim.n >= 10 ? `<span class="up">${pct(x.sim.win, 0)}</span> / <span class="down">${pct(x.sim.stop, 0)}</span> / ${pct(x.sim.timeout, 0)}` : "–"}</td>
        <td class="${x.sim ? zc(x.sim.expectancy) : ""}">${x.sim && x.sim.n >= 10 ? sp(x.sim.expectancy, 2) : "–"}</td></tr>`).join("")}</tbody></table></div>`;
  }
  h += `<div class="sub">Khối lượng theo vốn và rủi ro mỗi lệnh</div>
    <div class="capin"><label>Vốn (đồng) <input id="capIn" type="text" inputmode="numeric" value="${c.cap.toLocaleString("vi-VN")}"></label><label>Rủi ro mỗi lệnh (%) <input id="riskIn" type="number" step="0.25" min="0.1" max="10" value="${c.risk}"></label></div>
    <div id="sizeOut">${sizeHtml(a)}</div>
    <div style="color:var(--mute);font-size:12px;margin-top:4px">Số cổ phiếu = (vốn × rủi ro% × hệ số khuyến nghị) ÷ (giá vào − cắt lỗ), làm tròn lô 100. Hệ số khuyến nghị hiện là ${(a.reco && a.reco.ok ? a.reco.sizing.factor * 100 : 100).toFixed(0)}%. Giá cắt lỗ không đảm bảo khớp: có thể nhảy cách hoặc giảm sàn.</div>
    <div style="color:var(--mute);font-size:12px;margin-top:6px">${esc(t.note)}</div></div>`;
  return h;
}
function maxBox(a) {
  const t = a.trade;
  if (!t || !t.ok) return '<div class="mlbox"><div class="warn">Chưa có dữ liệu.</div></div>';
  const e = t.excursion || {}, d = S.cfg.priceDiv, hs = Object.keys(e);
  let h = `<div class="mlbox"><div style="font-size:12px;color:var(--mute);margin-bottom:4px">Sau khi vào lệnh (giá mở cửa phiên sau), giá ĐÃ từng đi xa nhất bao nhiêu trong H phiên? Dựa trên ${esc(t.basis)} của chính mã.</div>`;
  if (hs.length) {
    h += `<table class="mt"><thead><tr><th>Trong</th><th>Lãi tối đa trung vị</th><th>Tốt (P75)</th><th>Rất tốt (P90)</th><th>Hiếm (P95)</th><th>Lỗ tối đa trung vị</th><th>Xấu (P90)</th></tr></thead><tbody>`;
    for (const k of hs) { const x = e[k]; h += `<tr><td>${k} phiên</td><td class="up">${pct(x.mfe[50], 1)}</td><td class="up">${pct(x.mfe[75], 1)}</td><td class="up">${pct(x.mfe[90], 1)}</td><td class="up">${pct(x.mfe[95], 1)}</td><td class="down">-${pct(x.mae[50], 1)}</td><td class="down">-${pct(x.mae[90], 1)}</td></tr>`; }
    h += `</tbody></table>`;
    const x20 = e["20"] || e[hs[hs.length - 1]];
    h += `<div class="sub">Xác suất (quá khứ) giá chạm mức lãi tối đa tối thiểu trong ${hs.includes("20") ? 20 : hs[hs.length - 1]} phiên</div><div class="kv">${Object.keys(x20.reach).map(k => `<span>≥ +${k}%</span><span>${pct(x20.reach[k], 0)}</span>`).join("")}</div>`;
  } else h += '<div class="warn">Chưa đủ tín hiệu lịch sử để thống kê.</div>';
  h += `<div class="kv"><span>Nhịp tăng 20 phiên tốt nhất / tệ nhất trong 1 năm</span><span><span class="up">${t.bestRun20 == null ? "–" : sp(t.bestRun20, 0)}</span> / <span class="down">${t.worstRun20 == null ? "–" : sp(t.worstRun20, 0)}</span></span></div>`;
  if (t.ceilings && t.ceilings.length) h += `<div class="sub">Các mốc "trần" tham chiếu phía trên giá</div><div class="kv">${t.ceilings.map(c => `<span>${esc(c.name)}</span><span>${(c.price / d).toFixed(2)} (${sp(c.pct, 1)})</span>`).join("")}</div>`;
  h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">Đây là mức giá đã TỪNG xảy ra, không phải kỳ vọng hay mức bảo đảm: chốt đúng đỉnh gần như không làm được. Biên độ giá mỗi phiên: HOSE ±7%, HNX ±10%, UPCoM ±15%. Lãi/lỗ tối đa thực tế còn phụ thuộc kỷ luật cắt lỗ và thanh khoản.</div></div>`;
  return h;
}

function patBox(a) {
  const p = a.patterns;
  if (!p) return '<div class="mlbox"><div class="warn">Chưa có dữ liệu mô hình giá.</div></div>';
  if (!p.ok) return `<div class="mlbox"><div class="warn">${esc(p.message || "Không vẽ được mô hình giá.")}</div></div>`;
  const f = p.fib, w = p.wyckoff, h2 = x => x == null ? "–" : x.toFixed(2);
  let h = '<div class="mlbox">';
  if (f && f.ok) {
    const dirTxt = f.direction === "up" ? "sóng tăng, giá đang hồi lùi" : "sóng giảm, giá đang hồi lên";
    h += `<div style="font-size:12px"><b>Fibonacci</b>: ${dirTxt} từ ${esc(f.from.date)} (${h2(f.from.price)}) tới ${esc(f.to.date)} (${h2(f.to.price)}), biên độ ${pct(f.legPct, 1)}.
      Giá đã hồi <b>${pct(f.depth, 0)}</b> của sóng; gần nhất mức <b>${(f.nearest.r * 100).toFixed(1)}%</b> (${h2(f.nearest.price)}).</div><div class="kv">`;
    for (const l of f.levels) h += `<span>Thoái lui ${(l.r * 100).toFixed(1)}%</span><span>${h2(l.price)}</span>`;
    for (const l of f.ext) h += `<span>Mở rộng ${(l.r * 100).toFixed(1)}%</span><span>${h2(l.price)}</span>`;
    h += "</div>";
    if (f.weak) h += '<div class="warn">⚠ Sóng nhỏ (&lt; 6% giá): các mức Fibonacci ít ý nghĩa.</div>';
  } else h += `<div class="warn">${esc((f && f.message) || "Chưa có Fibonacci.")}</div>`;
  if (w && w.ok) {
    h += `<div style="font-size:12px;margin-top:8px"><b>Wyckoff</b>: <span class="tag">${esc(w.name)}</span> <span style="color:var(--mute)">độ tin cậy ${esc(w.confidence)}</span></div>
      <div style="font-size:12px;color:var(--mute);margin-top:3px">${esc(w.desc)}</div>`;
    if (w.range) h += `<div class="kv"><span>Hỗ trợ vùng đi ngang</span><span>${h2(w.range.support)}</span><span>Kháng cự vùng đi ngang</span><span>${h2(w.range.resistance)}</span><span>Số phiên của vùng</span><span>${w.range.bars}</span></div>`;
    for (const n of w.notes || []) h += `<div style="font-size:12px;color:var(--mute)">• ${esc(n)}</div>`;
    for (const e of w.events || []) h += `<div style="font-size:12px">• ${esc(e.date)}: ${esc(e.text)}</div>`;
  } else h += `<div class="warn" style="margin-top:6px">${esc((w && w.message) || "Chưa nhận diện được Wyckoff.")}</div>`;
  h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">${esc(p.note || "")} Các đường được vẽ trên biểu đồ khung "Ngày"; bật/tắt bằng nút Fibonacci / Wyckoff phía trên biểu đồ.</div></div>`;
  return h;
}
function marketBox(a) {
  const mk = a.market || {}, c = mk.ctx, i = mk.info || {}, nm = esc(mk.name || "VN-Index");
  if (!c) return `<div class="mlbox"><div class="warn">${esc(i.msg || "Chưa có lịch sử " + nm)}</div><div style="color:var(--mute);font-size:12px">Chưa có dữ liệu thị trường chung nên điểm chưa tính thành phần này.</div></div>`;
  const rg = c.regime, rs = c.rs;
  const tone = rg ? (rg.level === "up" ? "lo" : rg.level === "down" ? "hi" : "mid") : "";
  let h = `<div class="mlbox"><span class="tag ${tone}">${rg ? esc(rg.label) : "–"}</span>
    <span style="color:var(--mute);font-size:12px"> ${nm}${i.source ? " · nguồn " + esc(i.source) : ""} · đến ${esc(c.asOf)}</span><div class="kv">`;
  if (rg) h += `<span>${nm} so với SMA50 / SMA200</span><span>${sp(rg.dist50)} / ${sp(rg.dist200)}</span>
    <span>${nm} 20 phiên · cách đỉnh 1 năm</span><span>${sp(rg.ret20)} · ${sp(rg.ddFromHigh)}</span>`;
  if (rs) h += `<span>Mã so với ${nm}: 20 phiên / 60 phiên (điểm %)</span><span><b class="${zc(rs.rs20)}">${sp(rs.rs20)}</b> / <b class="${zc(rs.rs60)}">${sp(rs.rs60)}</b></span>
    <span>Tỷ giá mã/${nm} so với trung bình 50 phiên</span><span>${sp(rs.ratioDist)}</span>`;
  if (rs && rs.beta != null) h += `<span>Beta / tương quan 60 phiên (tham khảo)</span><span>${rs.beta.toFixed(2)} / ${rs.corr.toFixed(2)}</span>`;
  h += `<span>Điểm thành phần "thị trường &amp; sức mạnh tương đối"</span><span><b>${c.score > 0 ? "+" : ""}${c.score.toFixed(0)}</b></span></div>`;
  if (i.msg && i.state !== "ok") h += `<div class="warn">⚠ ${esc(i.msg)}</div>`;
  if (i.source === "cache" && /lỗi/.test(i.msg || "")) h += `<div class="warn">⚠ ${esc(i.msg)}</div>`;
  h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">Thị trường chung chiếm 15% điểm (trọng số tự chia lại nếu thiếu dữ liệu). Đây là bối cảnh để tham khảo, không phải dự báo.</div></div>`;
  return h;
}
function planBox(a) {
  const p = a.plan, hp = x => x == null ? "–" : fp(x), STOPN = ((a.bt || {}).params || {}).stopAtr || 2, TGTN = ((a.bt || {}).params || {}).targetAtr || 3;
  if (!p) return '<div class="mlbox"><div class="warn">Chưa có lịch sử để lập kế hoạch.</div></div>';
  if (!p.ok) return `<div class="mlbox"><div class="warn">${esc(p.message || "Không lập được kế hoạch.")}</div></div>`;
  const lab = {buy_zone: ["Đủ điều kiện", "lo"], wait_pullback: ["Chờ nhịp lùi", "mid"], wait: ["Chưa có tín hiệu", ""], avoid: ["Chưa nên mua mới", "hi"]}[p.state] || [p.state, ""];
  let h = `<div class="mlbox plan ${p.active ? "" : "off"}"><span class="tag ${lab[1]}">${lab[0]}</span> <span style="color:var(--mute);font-size:12px">${esc(p.note)}</span>
    <div class="kv">
    <span>${p.active ? "Vùng mua hợp lý" : "Vùng quan sát (hỗ trợ)"}</span><span><b>${hp(p.zone[0])} – ${hp(p.zone[1])}</b></span>
    <span>Giá vào tham chiếu</span><span>${hp(p.entry)}</span>
    <span>Cắt lỗ (−${STOPN}×ATR)</span><span class="down">${hp(p.stop)} (${sp(-p.riskPct)})</span>
    <span>Mục tiêu 1 (+${TGTN}×ATR)</span><span class="up">${hp(p.target1)} (${sp(p.rewardPct)})</span>
    <span>Mục tiêu 2</span><span class="up">${hp(p.target2)}</span>
    <span>Tỷ lệ lời/lỗ</span><span>${p.rr == null ? "–" : p.rr.toFixed(2)}</span>
    <span>Điểm hòa vốn (giá bán để lãi ròng = 0)</span><span><b>${hp(p.breakEvenPrice)}</b> (${sp(p.breakEvenMovePct, 2)})</span>
    <span>Tỷ lệ thắng tối thiểu để hòa vốn (với RR này, sau phí)</span><span><b>${p.breakEvenWinRate == null ? "–" : pct(p.breakEvenWinRate, 0)}</b></span>
    <span>Hỗ trợ gần nhất</span><span>${hp(p.support.price)} (${esc(p.support.name)})</span>
    <span>Kháng cự gần nhất</span><span>${p.resistance ? hp(p.resistance.price) + " (" + esc(p.resistance.name) + ")" : "–"}</span>
    <span>Biên độ ATR14</span><span>${pct(p.atrPct, 1)} giá</span></div>`;
  if (p.marketWarn) h += `<div class="warn">⚠ ${esc(p.marketWarn)}</div>`;
  if (p.wideRisk) h += `<div class="warn">⚠ Khoảng cắt lỗ rộng (> 10% giá vào): cân nhắc giảm khối lượng.</div>`;
  if (p.histWinRate != null) {
    const b = a.bt || {}, ci = b.winRateCI || [], good = b.verdictLevel === "good", weak = b.verdictLevel === "weak";
    h += `<div style="font-size:12px;margin-top:6px">Tỷ lệ thắng lịch sử của tín hiệu <b>${pct(p.histWinRate, 0)}</b> (khoảng tin cậy ${pct(ci[0], 0)}–${pct(ci[1], 0)}), mức hòa vốn <b>${pct(p.breakEvenWinRate, 0)}</b>. `
      + (good ? "Có dấu hiệu vượt mức hòa vốn, nhưng vẫn chỉ là quá khứ." :
         weak ? "Dấu hiệu vượt hòa vốn còn yếu." :
         "<b>Chưa đủ bằng chứng thống kê</b> rằng tín hiệu hơn vào lệnh ngẫu nhiên, đừng đọc chênh lệch này là lợi thế.") + "</div>";
  }
  h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">Giá làm tròn theo bước giá. Vùng mua dựa trên hỗ trợ (SMA20/50, đáy gần đây); cắt lỗ/mục tiêu theo ATR. Không rủi ro quá 1–2% vốn cho mỗi lệnh; cổ phiếu mua T chỉ bán được từ T+2 nên cắt lỗ không đảm bảo khớp đúng giá.</div></div>`;
  return h;
}
const mkRow = g => !g || !g.n ? "0 lệnh" : `${g.n} · ${pct(g.winRate, 0)} · ${sp(g.expectancy, 2)}`;
function btBox(a) {
  const b = a.bt, pr = (b && b.params) || {};
  if (!b) return '<div class="mlbox"><div class="warn">Chưa có lịch sử để kiểm chứng.</div></div>';
  if (!b.ok) return `<div class="mlbox"><div class="warn">${esc(b.message || "Không kiểm chứng được.")}</div></div>`;
  const cls = {good: "good", weak: "mid", none: ""}[b.verdictLevel] || "";
  let h = `<div class="mlbox ${b.verdictLevel === "good" ? "edge" : "noedge"}"><span class="tag ${cls}">${esc(b.verdict || "")}</span>`;
  if (b.message) h += `<div class="warn">${esc(b.message)}</div>`;
  if (b.winRate != null) {
    const ci = b.winRateCI || [], ei = b.expectancyCI || [];
    h += `<div class="kv">
      <span>Số lệnh / giai đoạn</span><span>${b.trades} · ${esc(b.period.from)} → ${esc(b.period.to)}</span>
      <span>Tỷ lệ thắng [KTC 95%]</span><span><b>${pct(b.winRate, 0)}</b> [${pct(ci[0], 0)}; ${pct(ci[1], 0)}]</span>
      <span>Tỷ lệ thắng cần để hòa vốn (theo lời/lỗ thực tế)</span><span>${pct(b.breakevenWinRate, 0)}</span>
      <span>Lời TB / Lỗ TB (ròng, sau phí) · tỷ lệ</span><span>${pct(b.avgWin, 1)} / ${pct(b.avgLoss, 1)} · ${b.payoff == null ? "–" : b.payoff.toFixed(2)}</span>
      <span>Lợi suất TB mỗi lệnh [KTC 95%]</span><span><b class="${zc(b.expectancy)}">${sp(b.expectancy, 2)}</b> [${sp(ei[0], 2)}; ${sp(ei[1], 2)}]</span>
      <span>Profit factor</span><span>${b.profitFactor == null ? "–" : b.profitFactor.toFixed(2)}</span>
      <span>Tổng lợi suất cộng dồn vs. mua &amp; giữ</span><span>${sp(b.totalReturn, 0)} vs ${sp(b.buyHold, 0)}</span>
      <span>Sụt giảm tối đa (chuỗi lệnh)</span><span>${sp(b.maxDrawdown, 0)}</span>
      <span>Giữ TB · thoát chốt lời/cắt lỗ/hết giờ</span><span>${b.avgHold.toFixed(1)} phiên · ${b.exits.target}/${b.exits.stop}/${b.exits.time}</span>
      <span>Vào lệnh NGẪU NHIÊN, cùng cách thoát: thắng / lợi suất TB</span><span>${pct(b.baseline.winRate, 0)} / ${sp(b.baseline.expectancy, 2)}</span>
      <span>p-value (tín hiệu tốt hơn vào ngẫu nhiên)</span><span>${b.pValue.toFixed(3)}</span>
      ${b.byMarket ? `<span>Khi ${esc(b.byMarket.name)} thuận (trên SMA50): số lệnh · thắng · lợi suất TB</span><span>${mkRow(b.byMarket.up)}</span>
      <span>Khi ${esc(b.byMarket.name)} nghịch (dưới SMA50): số lệnh · thắng · lợi suất TB</span><span>${mkRow(b.byMarket.down)}</span>` : ""}
      <span>Nửa đầu → nửa sau (thắng · lợi suất)</span><span>${(b.halves || []).map(x => pct(x.winRate, 0) + " · " + sp(x.expectancy, 1)).join(" → ")}</span></div>`;
  }
  h += `${b.byMarket ? '<div style="color:var(--mute);font-size:12px;margin-top:4px">Hai dòng tách theo thị trường chia rất ít lệnh, chỉ để xem có khác biệt rõ hay không; không dùng để kết luận.</div>' : ""}<div style="color:var(--mute);font-size:12px;margin-top:6px">Quy tắc cố định từ trước, không tối ưu theo mã: điểm kỹ thuật cắt lên +${pr.tBuy} → vào mở cửa phiên sau; cắt lỗ ${pr.stopAtr}×ATR, chốt lời ${pr.targetAtr}×ATR, tối đa ${pr.maxHold} phiên, chỉ bán được từ T+${pr.lockout}; đã trừ phí mua ${(pr.feeBuy * 100).toFixed(2)}%, phí bán ${(pr.feeSell * 100).toFixed(2)}%, thuế bán ${(pr.taxSell * 100).toFixed(2)}%, trượt giá ${(pr.slippage * 100).toFixed(2)}%/chiều (chỉnh theo biểu phí thật của bạn bằng FEE_BUY, FEE_SELL, TAX_SELL, SLIPPAGE). Chưa mô phỏng giá trần/sàn, thanh khoản, lệnh không khớp, cổ tức. Số lệnh ít thì kết quả rất dao động; kết quả quá khứ không đảm bảo tương lai.</div></div>`;
  return h;
}
const STAGES = [["data", "Chuẩn bị dữ liệu"], ["wf", "Kiểm tra ngoài mẫu"], ["perm", "Kiểm định hoán vị"], ["boot", "Khoảng tin cậy"], ["final", "Mô hình cuối"]];
function mlProgHtml(pg) {
  pg = pg || {stage: "data", done: 0, total: 1, msg: "Đang khởi động…"};
  const si = Math.max(0, STAGES.findIndex(x => x[0] === pg.stage));
  const frac = pg.stage === "wf" && pg.total ? pg.done / pg.total : pg.stage === "done" ? 1 : 0;
  const overall = Math.min(1, (si + frac) / STAGES.length);
  return `<div class="mlprog" id="mlProg"><div style="font-size:12px;margin-bottom:4px">${esc(pg.msg || "")}</div>
    <div class="pbar"><span style="width:${(overall * 100).toFixed(0)}%"></span></div>
    <div class="pstages">${STAGES.map((x, k) => `<span class="${k < si ? "dn" : k === si ? "cur" : ""}">${k < si ? "✓ " : ""}${esc(x[1])}</span>`).join("")}</div></div>`;
}
function sparkFolds(m) {
  const v = m.foldAuc || [], W = 14, H = 34;
  if (!v.length) return "";
  const bars = v.map((a, k) => {
    const x = k * (W + 2), val = a == null ? 0.5 : a, h = Math.max(2, Math.abs(val - 0.5) / 0.25 * (H / 2)), up = val >= 0.5;
    const dt = (m.foldDates || [])[k]; const tip = `AUC ${a == null ? "–" : a.toFixed(2)}${dt ? " · " + dt[0] + " → " + dt[1] : ""}`;
    return `<rect x="${x}" y="${up ? H / 2 - h : H / 2}" width="${W}" height="${h}" rx="2" fill="${up ? "var(--up)" : "var(--down)"}" opacity=".85"><title>${esc(tip)}</title></rect>`;
  }).join("");
  return `<svg width="${v.length * (W + 2)}" height="${H}" viewBox="0 0 ${v.length * (W + 2)} ${H}" role="img" aria-label="AUC từng lượt kiểm tra"><line x1="0" x2="${v.length * (W + 2)}" y1="${H / 2}" y2="${H / 2}" stroke="var(--line)"/>${bars}</svg>`;
}
function mlBox(a) {
  const p = a.params || {}, hz = p.horizon || 5;
  return `<div class="warn" style="border-color:var(--accent);margin-bottom:8px"><b>Học máy dùng để làm gì?</b> Chỉ để TRẢ LỜI một câu hỏi: <i>lịch sử của mã này có đủ quy luật để dự báo được xác suất giá tăng sau ${hz} phiên hay không?</i><br>
    <span style="font-size:12px">• Nó <b>không tự tạo lệnh mua/bán</b>. Lệnh MUA/BÁN và giá đặt nằm ở bảng "Lệnh hôm nay" (tính theo hỗ trợ, kháng cự, xu hướng, RSI).<br>• Nếu ghi <b>"Đã vượt kiểm định"</b>: xác suất tăng của mô hình đáng để tham khảo thêm và được cộng ${Math.round((p.blendWeight || 0.3) * 100)}% vào điểm. Dùng như tín hiệu XÁC NHẬN: đồng ý với lệnh mua thì tự tin hơn, ngược lại thì giảm số cổ hoặc chờ.<br>• Nếu ghi <b>"Chưa chứng minh được lợi thế"</b> (thường gặp): bỏ qua tab này, không dựa vào xác suất nó đưa ra.</span></div>` + mlBoxInner(a);
}
function mlBoxInner(a) {
  const m = a.ml, p = a.params || {}, hz = p.horizon || 5;
  const btn = `<button type="button" id="mlGo" ${a.mlBusy ? "disabled" : ""}>${a.mlBusy ? "Đang huấn luyện…" : m ? "Chạy lại phân tích ML" : "Chạy phân tích ML"}</button>`;
  const prog = a.mlBusy ? mlProgHtml(S.mlProg[a.symbol] || a.mlProg) : "";
  if (!m) return `<div class="mlbox"><div style="color:var(--mute);font-size:12px;line-height:1.5">Huấn luyện <b>3 mô hình</b> (hồi quy logistic, rừng ngẫu nhiên, tăng cường gradient) trên lịch sử của mã này để dự báo xác suất giá tăng sau ${hz} phiên. Mô hình được thử ngoài mẫu theo kiểu walk-forward (luôn dự đoán những phiên chưa từng thấy), kiểm định hoán vị, rồi mới quyết định có cho ML góp vào điểm hay không. Mất vài giây tới vài chục giây.</div>${prog}${btn}</div>`;
  if (!m.ok) return `<div class="mlbox noedge"><div class="warn">${esc(m.message || "Không chạy được ML.")}</div>${prog}${btn}</div>`;
  const cls = m.edge ? "edge" : "noedge";
  let h = `<div class="mlbox ${cls}"><b>${m.edge ? "Đã vượt kiểm định ngoài mẫu → ML được tính vào điểm (" + Math.round((p.blendWeight || 0.3) * 100) + "%)" : "Chưa chứng minh được lợi thế → KHÔNG tính vào điểm"}</b>`;
  h += `<div style="font-size:12px;margin:6px 0;line-height:1.5">${m.edge
    ? `Trên ${m.oosCount} dự đoán ngoài mẫu, mô hình phân biệt phiên tăng/giảm tốt hơn đoán mò (AUC ${m.auc.toFixed(3)}, p = ${m.pValue.toFixed(3)}). Vẫn có khả năng nhỏ là do may rủi, và điều này không đảm bảo tương lai.`
    : `Mô hình chưa vượt được các ngưỡng bên dưới, nên kết quả dự báo chỉ để tham khảo và <b>không</b> đi vào điểm tổng hợp. Đây là kết quả bình thường: dự báo giá ngắn hạn rất khó.`}</div>`;
  h += prog;
  // 1) cổng kiểm định
  h += `<div class="sub">1. Cổng kiểm định (phải đạt cả 4)</div><table class="mt"><tbody>${(m.gateChecks || []).map(c =>
    `<tr><td class="${c.pass ? "up" : "down"}">${c.pass ? "✓" : "✗"}</td><td>${esc(c.name)}</td><td>${esc(c.value)}</td><td style="color:var(--mute)">cần ${esc(c.need)}</td></tr>`).join("")}</tbody></table>`;
  // 2) từng mô hình
  h += `<div class="sub">2. Từng mô hình (ngoài mẫu)</div><table class="mt"><thead><tr><th></th><th>AUC</th><th>IC</th><th>Đúng hướng</th></tr></thead><tbody>${(m.models || []).map(x =>
    `<tr><td>${esc(x.name)}</td><td class="${x.auc > 0.52 ? "up" : ""}">${x.auc.toFixed(3)}</td><td>${x.ic.toFixed(3)}</td><td>${pct(x.acc)}</td></tr>`).join("")}
    <tr><td><b>Trung bình 3 mô hình</b></td><td><b>${m.auc.toFixed(3)}</b></td><td><b>${m.ic.toFixed(3)}</b></td><td><b>${pct(m.accuracy)}</b></td></tr></tbody></table>
    <div style="color:var(--mute);font-size:12px">AUC 0,5 = đoán mò. Luôn đoán số đông cũng đúng ${pct(m.baseRate)}. IC (tương quan hạng) [KTC 95%]: ${m.ic.toFixed(3)} [${m.icCI[0] == null ? "–" : m.icCI[0].toFixed(2)}; ${m.icCI[1] == null ? "–" : m.icCI[1].toFixed(2)}].</div>`;
  // 3) độ ổn định theo thời gian
  h += `<div class="sub">3. Độ ổn định theo thời gian (AUC từng lượt, ${m.folds} lượt)</div><div style="overflow-x:auto">${sparkFolds(m)}</div>
    <div style="color:var(--mute);font-size:12px">Cột xanh = lượt có AUC &gt; 0,5; đỏ = dưới. Giai đoạn kiểm tra ${esc(m.oosFrom)} → ${esc(m.oosTo)}. Mô hình tốt cần xanh áp đảo, không chỉ vài lượt đẹp.</div>`;
  // 4) hiệu chuẩn
  if (m.calibration) {
    h += `<div class="sub">4. Khi mô hình nói xác suất X, thực tế ra sao? (ngoài mẫu)</div><table class="mt"><thead><tr><th>Xác suất mô hình</th><th>Số lần</th><th>Thực tế tăng</th><th>Lãi TB ${hz} phiên</th></tr></thead><tbody>${m.calibration.map(c =>
      `<tr><td>${esc(c.bin)}</td><td>${c.n}</td><td>${c.upRate == null ? "–" : pct(c.upRate, 0)}</td><td class="${zc(c.meanRet)}">${c.meanRet == null ? "–" : pct(c.meanRet, 2)}</td></tr>`).join("")}</tbody></table>
      <div style="color:var(--mute);font-size:12px">Mô hình đáng tin khi nhóm xác suất cao có tỷ lệ tăng thực tế cao hơn nhóm thấp. Chưa trừ phí/thuế/trượt giá; nhóm có ít lần thì số liệu rất nhiễu.</div>`;
  }
  // 5) yếu tố ảnh hưởng
  if (m.importance && m.importance.length) {
    const mx = Math.max(...m.importance.map(x => x.importance), 0.01);
    h += `<div class="sub">5. Yếu tố ảnh hưởng nhiều nhất tới dự báo</div>${m.importance.map(x =>
      `<div class="imp"><span class="nm">${esc(x.name)}</span><span class="tr"><span class="fl" style="width:${(x.importance / mx * 100).toFixed(0)}%"></span></span><span class="vl" title="Dấu hệ số logistic: giá trị cao làm xác suất tăng ${x.direction === "up" ? "lên" : "xuống"}">${pct(x.importance, 0)} ${x.direction === "up" ? "↑" : "↓"}</span></div>`).join("")}
      <div style="color:var(--mute);font-size:12px">Độ ảnh hưởng theo rừng ngẫu nhiên (tổng 100%); mũi tên cho biết giá trị đặc trưng càng cao thì xác suất tăng nghiêng lên (↑) hay xuống (↓) theo mô hình tuyến tính. Đây là tương quan trong quá khứ, không phải quan hệ nhân quả.</div>`;
  }
  // 6) dự báo hiện tại
  if (m.probUp != null) {
    const mp = m.modelProbs || {};
    h += `<div class="sub">6. Dự báo cho phiên mới nhất ${m.edge ? "" : "(CHƯA kiểm chứng, chỉ tham khảo)"}</div>
      <div class="kv ${m.edge ? "" : "dim"}"><span>Xác suất tăng sau ${hz} phiên (trung bình 3 mô hình)</span><span><b>${pct(m.probUp, 0)}</b></span>
      ${Object.keys(mp).map(k => `<span>· ${esc(((m.models || []).find(x => x.key === k) || {}).name || k)}</span><span>${pct(mp[k], 0)}</span>`).join("")}</div>
      ${m.edge ? "" : '<div class="warn">⚠ Mô hình chưa vượt kiểm định nên đừng coi con số này là tín hiệu. Mức 50% ± 5% gần như là đoán mò.</div>'}`;
  }
  // 7) dữ liệu
  const d = m.dataset;
  if (d) h += `<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;color:var(--mute)">7. Dữ liệu và cách kiểm định</summary><div style="font-size:12px;line-height:1.55;margin-top:6px">
    <div>Nhãn: ${esc(d.label)}. Tỷ lệ phiên tăng trong dữ liệu ${pct(d.upShare)}; ${d.samples} mẫu có nhãn, từ ${esc(d.trainFrom)} đến ${esc(m.asOf)}.</div>
    <div>${d.nFeatures} đặc trưng${m.usesMarket ? " (gồm sức mạnh tương đối và bối cảnh VN-Index)" : ""}: ${d.features.map(esc).join(", ")}.</div>
    <div>Kiểm định walk-forward: huấn luyện tối thiểu ${d.minTrain} phiên đầu, mỗi lượt kiểm tra ${d.foldSize} phiên kế tiếp, bỏ ${d.embargo} phiên đệm giữa huấn luyện và kiểm tra để nhãn không rò rỉ; cửa sổ huấn luyện mở rộng dần.</div></div></details>`;
  h += `<div style="color:var(--mute);font-size:12px;margin-top:8px">Kết quả này chỉ nói mô hình có hơn đoán mò trong quá khứ hay không; ngưỡng p &lt; ${p.pMax} nghĩa là khi quét nhiều mã vẫn có thể có mã “đạt” do ngẫu nhiên. Không phải lời hứa về độ chính xác.</div>${btn}</div>`;
  return h;
}
$("ana").addEventListener("click", e => {
  const pk = e.target.dataset && e.target.dataset.pick; if (pk) { if (S.symbols.includes(pk)) select(pk); else toast(pk + " chưa có trong danh mục theo dõi; hãy thêm mã để xem chi tiết."); return; }
  if (e.target.dataset && e.target.dataset.go === "cmp") { setMode("cmp"); return; }
  if (e.target.id === "mlGo" && S.sel) { e.target.disabled = true; e.target.textContent = "Đang huấn luyện…"; send({action: "ml_train", symbol: S.sel}); }
});
$("ana").addEventListener("input", e => {
  if (e.target.id !== "capIn" && e.target.id !== "riskIn") return;
  const cap = parseInt(($("capIn").value || "").replace(/[^0-9]/g, ""), 10), risk = parseFloat($("riskIn").value);
  if (cap > 0 && risk > 0) { capSave({cap, risk: Math.min(risk, 10)}); if (S.ana) $("sizeOut").innerHTML = sizeHtml(S.ana); }
});

function renderDetail() {
  const r = S.rows[S.sel];
  if (!r) { $("dSym").textContent = "–"; $("dPrice").textContent = "–"; $("dMeta").textContent = ""; $("bids").innerHTML = $("offers").innerHTML = ""; return; }
  const pc = pcls(r, r.price), d = S.cfg.priceDiv;
  const chg = (r.price != null && r.ref != null) ? r.price - r.ref : null;
  $("dSym").textContent = r.symbol;
  const lc = lcOf(S.sel);
  if (lc) {
    const cl = lcCls(lc), ch = lc.prev == null ? null : lc.px - lc.prev;
    $("dPrice").className = "p " + cl;
    $("dPrice").innerHTML = esc(lc.px.toFixed(2)) + (ch == null ? "" :
      ` <span class="chg">${sgn(ch)}${ch.toFixed(2)} (${sgn(ch)}${(ch / lc.prev * 100).toFixed(2)}%)</span>`);
    $("dMeta").textContent = `Đóng cửa phiên ${lc.date} (chưa có giá trực tiếp) · Mở ${lc.o.toFixed(2)} · Cao ${lc.h.toFixed(2)} · Thấp ${lc.l.toFixed(2)} · KL ${fv(lc.v)}`;
    $("bids").innerHTML = $("offers").innerHTML = "";
    return;
  }
  $("dPrice").className = "p " + pc;
  $("dPrice").innerHTML = esc(fp(r.price)) + (chg == null ? "" :
    ` <span class="chg">${sgn(chg)}${(chg / d).toFixed(2)} (${sgn(chg)}${(chg / r.ref * 100).toFixed(2)}%)</span>`);
  $("dMeta").textContent = `Mở ${fp(r.open)} · Cao ${fp(r.high)} · Thấp ${fp(r.low)} · TC ${fp(r.ref)} · KL ${fv(r.vol)}`;
  const lv = (arr, side) => [0, 1, 2].map(i => {
    const l = arr[i]; return `<div class="l"><span class="${l ? pcls(r, l[0]) : ""}">${l ? fp(l[0]) : "–"}</span><span>${l ? fv(l[1]) : "–"}</span></div>`;
  }).join("");
  $("bids").innerHTML = lv(r.bid); $("offers").innerHTML = lv(r.offer);
}

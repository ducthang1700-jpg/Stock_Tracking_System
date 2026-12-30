"use strict";
/* Trang Thị trường: xếp hạng, vùng giá, nhóm Vingroup, dòng tiền toàn thị trường. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- bảng thị trường: top tăng/giảm, khối lượng, khối ngoại, bản đồ nhiệt ngành ---------------- */
let PAGE = "act";
const MK = {tab: "act", actAll: false, open: true, vzTag: "all", vzNoDown: true, vzRr: 0, vzRsi: 0, vzUp: 0, vzSort: "sc", scMin: 0, scMax: 100, vsig: ""};
try { Object.assign(MK, JSON.parse(localStorage.getItem("dnseMk") || "{}")); } catch (e) { /* bỏ qua */ }
const MK_GROUP = {act: ["act", "vz", "flow"], mkt: ["mflow", "vin", "up", "down", "vol", "val", "fnet", "sig", "heat"]};
const MK_ALL_TABS = [["act", "Lệnh hôm nay"], ["mflow", "Dòng tiền thị trường"], ["vin", "VN-Index và nhóm Vin"], ["up", "Tăng mạnh"], ["down", "Giảm mạnh"], ["vol", "Khối lượng"], ["val", "Giá trị"], ["fnet", "Khối ngoại ròng"], ["vz", "Mã nên mua"], ["flow", "Dòng tiền / gom hàng"], ["sig", "Nhật ký tín hiệu"], ["heat", "Bản đồ nhiệt ngành"]];
/* Giá "cũ": trong giờ giao dịch mà lệnh khớp cuối cùng của mã còn thuộc phiên trước (app chưa nhận được lệnh khớp hôm nay của mã này). Trả về ngày dd/mm của lệnh khớp cuối, hoặc null. */
function staleDay(r) {
  try {
    if (!r || r.price == null) return null;
    if (r.rx == null && (r.time == null || r.time === "")) return null;
    const t = r.rx != null ? r.rx * 1000 : r.time, ms = typeof t === "number" || /^\d+$/.test(String(t)) ? (+t > 1e12 ? +t : +t * 1000) : Date.parse(t);
    if (!(ms > 0)) return null;
    const vn = new Date(Date.now() + 7 * 3600e3), wd = vn.getUTCDay(), hr = vn.getUTCHours() + vn.getUTCMinutes() / 60;
    if (wd === 0 || wd === 6 || hr < 9.5 || hr >= 15) return null;
    const d = new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);
    return d < vn.toISOString().slice(0, 10) ? d.slice(8, 10) + "/" + d.slice(5, 7) : null;
  } catch (e) { return null; }
}
/* ================= Vùng giá chi tiết (máy chủ tính ở zones.py) ================= */
const n2 = x => x == null ? "–" : (+x).toLocaleString("vi-VN", {minimumFractionDigits: 2, maximumFractionDigits: 2});
function zoneRead(z) {
  const s = z.sup[0], r = z.res[0], a = [];
  if (z.in.length) a.push(`Giá đang nằm trong vùng ${n2(z.in[0].lo)} – ${n2(z.in[0].hi)} (đã chạm ${z.in[0].n} lần).`);
  if (z.lowSince) a.push(z.fromLo <= 1 ? `Đây là vùng thấp nhất một năm; lần gần nhất đóng cửa thấp hơn mức này là ${dmy(z.lowSince)}.` : "");
  else a.push("Chưa từng đóng cửa thấp hơn mức này trong lịch sử app có.");
  if (s) a.push(`Hỗ trợ gần nhất cách ${Math.abs(s.d).toFixed(1)}%.`); else a.push("Không còn vùng hỗ trợ nào bên dưới trong lịch sử đang xét.");
  if (r) a.push(`Kháng cự gần nhất cách ${r.d.toFixed(1)}%.`); else a.push("Không còn vùng kháng cự nào phía trên.");
  if (s && r) { const q = r.d / Math.max(0.1, Math.abs(s.d)); a.push(q >= 2 ? "Khoảng cách lên kháng cự rộng hơn nhiều so với xuống hỗ trợ." : q <= 0.5 ? "Giá sát kháng cự hơn hỗ trợ: dư địa tăng gần hẹp." : ""); }
  return a.filter(Boolean).join(" ");
}
function zoneHtml(z, o) {
  if (!z) return '<div class="vzNote">Chưa đủ 80 phiên lịch sử để tính vùng giá.</div>'; o = o || {};
  const row = (t, x, cl) => `<tr><td class="${cl}"><b>${t}</b></td><td><b>${n2(x.lo)} – ${n2(x.hi)}</b></td><td class="${cl}">${x.d === 0 ? "đang ở trong" : (x.d > 0 ? "+" : "−") + Math.abs(x.d).toFixed(1) + "%"}</td><td>${x.n}</td><td>${dmy(x.last)}</td>${o.vol === false ? "" : `<td>${x.vol == null ? "–" : (x.vol * 100).toFixed(1) + "%"}</td>`}</tr>`;
  const ma = Object.entries(z.ma || {}).map(([k, v]) => `TB${k}: <b class="${z.px >= v ? "up" : "down"}">${n2(v)}</b>`).join(" · ");
  return `<div style="font-size:12px;margin:4px 0 6px">${esc(zoneRead(z))}</div><div class="tw"><table class="mt dtbl"><thead><tr><th>Vùng</th><th>Khoảng giá</th><th>Cách giá hiện tại</th><th>Số lần chạm</th><th>Chạm gần nhất</th>${o.vol === false ? "" : '<th title="Phần khối lượng một năm qua khớp quanh vùng này. Càng nhiều thì càng nhiều người có giá vốn ở đây.">Khối lượng 1 năm</th>'}</tr></thead><tbody>`
    + z.res.slice().reverse().map((x, i) => row("Kháng cự " + (z.res.length - i), x, "down")).join("") + z.in.map(x => row("Đang ở đây", x, "ref")).join("") + `<tr><td colspan="${o.vol === false ? 5 : 6}" style="text-align:center;background:var(--panel2)"><b>Hiện tại ${n2(z.px)}</b> · xu hướng ${esc(z.trend)}${z.rsi != null ? " · RSI " + z.rsi : ""}</td></tr>`
    + z.sup.map((x, i) => row("Hỗ trợ " + (i + 1), x, "up")).join("") + `</tbody></table></div><div style="color:var(--mute);font-size:12px;margin-top:4px">${ma}${ma ? " · " : ""}Một năm: thấp ${n2(z.lo1)}, cao ${n2(z.hi1)}; giá cách đỉnh ${Math.abs(z.fromHi).toFixed(1)}%, cách đáy ${z.fromLo.toFixed(1)}%. Biên độ một phiên trung bình ${z.atr == null ? "–" : z.atr.toFixed(1) + "%"}.</div>`;
}
S.zones = {}; S.zonesAt = {};
function zoneBox() {
  const s = S.sel; if (!S.zonesAt[s] || Date.now() - S.zonesAt[s] > 30000) { const first = !S.zonesAt[s]; S.zonesAt[s] = Date.now(); send({action: "zones_get", symbol: s}); if (first) setTimeout(() => { if (!(s in S.zones) && S.sel === s && S.tab === "zone") renderAna(true); }, 10500); S.zonesF = S.zonesF || {}; S.zonesF[s] = S.zonesF[s] || Date.now(); }
  if (!(s in S.zones)) return `<div class="mlbox"><div class="warn">${Date.now() - S.zonesF[s] > 10000 ? "Máy chủ chưa trả lời. Mục này cần phiên bản máy chủ mới: hãy tắt app và mở lại." : "Đang tính vùng giá…"}</div></div>`;
  return `<div class="mlbox">${zoneHtml(S.zones[s])}<div style="color:var(--mute);font-size:12px;margin-top:4px">Vùng = nơi giá từng tạo đỉnh hoặc đáy (cao/thấp nhất trong 5 phiên trước và sau), gộp các mức gần nhau, xét 500 phiên. Vùng từng giữ được giá không chắc sẽ giữ lần nữa.</div></div>`;
}
/* ================= Nhóm Vingroup và VN-Index (máy chủ tính ở vingrp.py) ================= */
const MV = {d: null, ask: 0, first: 0, base: "ytd", open: {VIC: true}};
document.addEventListener("toggle", e => { const t = e.target; if (t.classList && t.classList.contains("mvDet")) MV.open[t.dataset.s] = t.open; }, true);   // bảng vẽ lại theo giá: nhớ mục đang mở
function mvAsk() { const now = Date.now(); if (now - MV.ask < (MV.d && MV.d.ok && !MV.d.miss.length ? 60000 : 15000)) return; MV.ask = now; if (!MV.first) { MV.first = now; setTimeout(() => { if (!MV.d && MK.tab === "vin") renderMarket(); }, 10500); } send({action: "mvin_get"}); }
function mvChart(b) {
  const A = b.chart, W = 900, H = 230, n = A.length; if (n < 2) return ""; const v = A.flatMap(x => [x[1], x[2]]), lo = Math.min(...v), hi = Math.max(...v), X = i => 52 + i * (W - 62) / (n - 1), Y = q => 10 + (H - 32) * (1 - (q - lo) / (hi - lo || 1));
  const ln = (k, c) => `<polyline fill="none" stroke="${c}" stroke-width="2" points="${A.map((x, i) => X(i).toFixed(1) + "," + Y(x[k]).toFixed(1)).join(" ")}"/>`, g = [lo, (lo + hi) / 2, hi].map(q => `<line x1="52" x2="${W - 10}" y1="${Y(q).toFixed(1)}" y2="${Y(q).toFixed(1)}" stroke="#334155" stroke-dasharray="3 4"/><text x="4" y="${(Y(q) + 4).toFixed(1)}" fill="var(--mute)" font-size="11">${Math.round(q).toLocaleString("vi-VN")}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:280px;background:var(--panel2);border:1px solid var(--line);border-radius:8px">${g}${ln(1, "var(--mute)")}${ln(2, "var(--accent)")}<text x="54" y="${H - 5}" fill="var(--mute)" font-size="11">${dmy(A[0][0])}</text><text x="${W - 10}" y="${H - 5}" text-anchor="end" fill="var(--mute)" font-size="11">${dmy(A[n - 1][0])}</text></svg><div style="font-size:12px;margin-top:4px"><span style="color:var(--mute)">━</span> VN-Index &nbsp; <span style="color:var(--accent)">━</span> VN-Index bỏ nhóm Vin</div>`;
}
function mvHtml() {
  mvAsk(); const D = MV.d, mute = t => `<div style="color:var(--mute);font-size:12px;padding:10px">${t}</div>`;
  if (!D) return mute(Date.now() - MV.first > 10000 ? "Máy chủ chưa trả lời. Mục này cần phiên bản máy chủ mới: hãy tắt app và mở lại." : "Đang tính tác động của nhóm Vin…");
  if (!D.ok) return mute(esc(D.msg || "Chưa tính được."));
  if (!D.bases[MV.base]) MV.base = Object.keys(D.bases)[0];
  const b = D.bases[MV.base], pt = x => x == null ? "–" : (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(2), pc = x => sp(x, 2), cl = x => x == null ? "" : zc(x), k = MV.base, sum = q => D.rows.reduce((a, r) => a + (r[q] || 0), 0), names = D.rows.map(r => r.s).join(", ");
  const tile = (n, lab, c) => `<div class="tile"><b class="${c || ""}">${n}</b><span>${lab}</span></div>`;
  let h = `<div class="seg" style="margin:2px 0 8px">${Object.entries(D.bases).map(([q, x]) => `<button type="button" class="mvBase ${q === k ? "on" : ""}" data-b="${q}">So từ ${dmy(x.d)}</button>`).join("")}</div>`;
  if (D.miss.length) h += `<div class="warn" style="margin-bottom:8px">Chưa có lịch sử của ${D.miss.join(", ")} nên kết quả mới bỏ ${names}. App đang tải thêm.</div>`;
  h += `<div class="tiles">${tile(n2(D.idx), `VN-Index phiên ${dmy(D.date)} (<span class="${cl(b.idxRet)}">${pc(b.idxRet)}</span> từ ${dmy(b.d)})`)}${tile(n2(b.ex), `VN-Index bỏ nhóm Vin (<span class="${cl(b.exRet)}">${pc(b.exRet)}</span> cùng kỳ)`, cl(b.exRet))}${tile((D.w * 100).toFixed(1) + "%", "Tỉ trọng nhóm Vin trong VN-Index (ước tính)")}${tile(pt(b.con), "Điểm nhóm Vin đóng góp từ " + dmy(b.d), cl(b.con))}</div>`;
  const gap = (b.idxRet - b.exRet) * 100;
  h += `<div style="margin:8px 0">${gap > 1 ? `Từ ${dmy(b.d)}, nhóm Vin đỡ chỉ số: phần còn lại của thị trường yếu hơn VN-Index <b>${gap.toFixed(1)} điểm phần trăm</b>.` : gap < -1 ? `Từ ${dmy(b.d)}, nhóm Vin kéo chỉ số xuống: phần còn lại của thị trường khỏe hơn VN-Index <b>${Math.abs(gap).toFixed(1)} điểm phần trăm</b>.` : `Từ ${dmy(b.d)}, nhóm Vin không làm lệch chỉ số đáng kể.`} Phiên gần nhất VN-Index ${pc(D.r1)}, bỏ nhóm Vin ${pc(D.e1)}. 20 phiên: VN-Index ${pc(D.r20)}, bỏ nhóm Vin ${pc(D.e20)}.</div>`;
  h += mvChart(b);
  h += `<div class="sub" style="margin-top:12px">Vùng giá của VN-Index</div>${zoneHtml(D.zi)}`;
  h += `<div class="sub" style="margin-top:12px">Vùng giá của VN-Index khi bỏ nhóm Vin (quy về mốc ${n2(b.idx0)} ngày ${dmy(b.d)})</div>${zoneHtml(b.z, {vol: false})}<div style="color:var(--mute);font-size:12px;margin-top:4px">Chuỗi này chỉ có giá đóng cửa. Số điểm tuyệt đối đổi theo mốc bạn chọn ở trên, còn xu hướng, % khoảng cách và lần chạm thì không đổi.</div>`;
  h += `<div class="sub" style="margin-top:12px">Từng mã kéo hoặc đẩy bao nhiêu điểm</div><div class="tw"><table class="mt dtbl"><thead><tr><th>Mã</th><th>Giá</th><th>Tỉ trọng</th><th>Phiên này</th><th>5 phiên</th><th>20 phiên</th><th>Từ ${dmy(b.d)}</th><th>Giá mã cùng kỳ</th><th>Nếu mã tăng/giảm 1%</th></tr></thead><tbody>`
    + D.rows.map(r => `<tr${S.symbols.includes(r.s) ? ` data-go="${r.s}" style="cursor:pointer"` : ""}><td><b>${r.s}</b></td><td>${n2(r.px)}</td><td>${(r.w * 100).toFixed(1)}%</td>${["c1", "c5", "c20", "c_" + k].map(q => `<td class="${cl(r[q])}">${pt(r[q])}</td>`).join("")}<td class="${cl(r["r_" + k])}">${r["r_" + k] == null ? "–" : pc(r["r_" + k])}</td><td>±${r.p1.toFixed(2)} điểm</td></tr>`).join("")
    + `<tr><td><b>Cả nhóm</b></td><td></td><td><b>${(D.w * 100).toFixed(1)}%</b></td>${["c1", "c5", "c20", "c_" + k].map(q => `<td class="${cl(sum(q))}"><b>${pt(sum(q))}</b></td>`).join("")}<td></td><td>±${sum("p1").toFixed(2)} điểm</td></tr><tr><td>VN-Index</td><td></td><td></td><td class="${cl(D.d1)}">${pt(D.d1)}</td><td class="${cl(D.d5)}">${pt(D.d5)}</td><td class="${cl(D.d20)}">${pt(D.d20)}</td><td class="${cl(D.idx - b.idx0)}">${pt(D.idx - b.idx0)}</td><td></td><td></td></tr></tbody></table></div>`;
  h += `<div class="sub" style="margin-top:12px">Vùng giá từng mã nhóm Vin</div>` + D.rows.map(r => `<details class="mvDet" data-s="${r.s}" style="margin:4px 0"${MV.open[r.s] ? " open" : ""}><summary style="cursor:pointer"><b>${r.s}</b> ${n2(r.px)}${r.z ? ` · xu hướng ${esc(r.z.trend)} · ${r.z.sup[0] ? "hỗ trợ " + n2(r.z.sup[0].lo) + "–" + n2(r.z.sup[0].hi) : "không có hỗ trợ gần"} · ${r.z.res[0] ? "kháng cự " + n2(r.z.res[0].lo) + "–" + n2(r.z.res[0].hi) : "không có kháng cự gần"}` : ""}</summary>${zoneHtml(r.z)}</details>`).join("");
  h += `<div class="vzNote" style="margin-top:12px"><b>Hai cách tính "bỏ Vin":</b> số chính ở trên tính lại tỉ trọng như thể nhóm Vin chưa từng nằm trong chỉ số. Một số công ty chứng khoán chỉ lấy VN-Index trừ số điểm nhóm Vin đã đóng góp; theo cách đó, từ ${dmy(b.d)} chỉ số là <b>${n2(b.sub)}</b>.</div>
    <div style="color:var(--mute);font-size:12px;margin-top:6px">Ước tính, không phải chỉ số chính thức. Tỉ trọng = giá × số cổ phiếu niêm yết (${esc(D.sharesDate)}) ÷ vốn hóa HOSE suy từ số HOSE công bố đến ${dmy(D.anchor)}. Nếu một mã phát hành thêm hoặc thưởng cổ phiếu sau đó, tỉ trọng sẽ lệch cho tới khi cập nhật số cổ phiếu trong <code>vingrp.py</code>. Vùng giá mô tả quá khứ, không phải tín hiệu mua bán.</div>`;
  return h;
}
document.addEventListener("click", e => { const t = e.target; if (t && t.classList && t.classList.contains("mvBase")) { MV.base = t.dataset.b; renderMarket(); } });
/* ================= Dòng tiền toàn thị trường (máy chủ tính ở flowmkt.py) ================= */
const MF = {d: null, ask: 0, first: 0};
function mfAsk(force) { const now = Date.now(); if (!force && now - MF.ask < 60000) return; MF.ask = now; if (!MF.first) { MF.first = now; setTimeout(() => { if (!MF.d && MK.tab === "mflow") renderMarket(); }, 10500); } send({action: "mflow_get"}); }
function mfChart(H) {
  const W = 900, Hh = 170, n = H.length, mx = Math.max(1, ...H.map(x => Math.abs(x.mf || 0))), w = (W - 60) / n, mid = Hh / 2 - 6, k = (mid - 6) / mx;
  return `<svg viewBox="0 0 ${W} ${Hh}" style="width:100%;max-height:220px;background:var(--panel2);border:1px solid var(--line);border-radius:8px"><line x1="52" x2="${W - 6}" y1="${mid}" y2="${mid}" stroke="var(--mute)"/>
    <text x="4" y="16" fill="var(--mute)" font-size="11">+${Math.round(mx).toLocaleString("vi-VN")}</text><text x="4" y="${2 * mid - 4}" fill="var(--mute)" font-size="11">−${Math.round(mx).toLocaleString("vi-VN")}</text>
    ${H.map((x, i) => { const v = x.mf || 0, h = Math.max(1, Math.abs(v) * k); return `<rect x="${(54 + i * w).toFixed(1)}" y="${(v >= 0 ? mid - h : mid).toFixed(1)}" width="${Math.max(1, w - 2).toFixed(1)}" height="${h.toFixed(1)}" fill="var(${v >= 0 ? "--up" : "--down"})"><title>${esc(x.d.split("-").reverse().join("/"))}: ${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v)).toLocaleString("vi-VN")} tỷ, điểm ${x.score}, VN-Index ${x.idx == null ? "–" : x.idx}</title></rect>`; }).join("")}
    <text x="54" y="${Hh - 3}" fill="var(--mute)" font-size="11">${esc(H[0].d.split("-").reverse().join("/"))}</text><text x="${W - 8}" y="${Hh - 3}" text-anchor="end" fill="var(--mute)" font-size="11">${esc(H[n - 1].d.split("-").reverse().join("/"))}</text></svg>`;
}
function mfHtml() {
  mfAsk(); const D = MF.d, mute = t => `<div style="color:var(--mute);font-size:12px;padding:10px">${t}</div>`;
  if (!D) return mute(Date.now() - MF.first > 10000 ? "Máy chủ chưa trả lời. Mục này cần phiên bản máy chủ mới: hãy tắt app và mở lại." : "Đang tính dòng tiền thị trường…");
  if (!D.ok) return mute(esc(D.msg || "Chưa đánh giá được dòng tiền."));
  const N = D.now, ty = x => x == null ? "–" : (x >= 0 ? "+" : "−") + Math.abs(Math.round(x)).toLocaleString("vi-VN") + " tỷ", p0 = x => x == null ? "–" : (x * 100).toFixed(0) + "%", c2 = x => x == null ? "–" : (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x).toFixed(2), day = D.date.split("-").reverse().join("/");
  const V = {in: ["TIỀN ĐANG VÀO", "up"], out: ["TIỀN ĐANG RA", "down"], mid: ["CHƯA RÕ HƯỚNG", "ref"]}[D.verdict];
  const hp = new Date(Date.now() + 7 * 3600e3), run = D.date === vnToday() && hp.getUTCHours() < 15, volUp = N.vr != null && N.vr >= 1.1, volDn = N.vr != null && N.vr <= 0.9;
  const read = N.iret == null || N.vr == null ? "" : N.iret < -0.002 ? (volUp ? "Chỉ số giảm kèm khối lượng cao hơn bình thường: áp lực bán mạnh." : volDn ? "Chỉ số giảm nhưng khối lượng thấp: người mua đứng ngoài, bên bán chưa ồ ạt." : "Chỉ số giảm với khối lượng bình thường.")
    : N.iret > 0.002 ? (volUp ? "Chỉ số tăng kèm khối lượng cao hơn bình thường: lực mua có tiền thật đi kèm." : volDn ? "Chỉ số tăng nhưng khối lượng thấp: nhịp tăng thiếu tiền xác nhận." : "Chỉ số tăng với khối lượng bình thường.") : "Chỉ số gần như đi ngang.";
  const row = (n, v, cls, why) => `<tr><td>${n}</td><td class="${cls}"><b>${v}</b></td><td class="vzW">${why}</td></tr>`, sg = (x, m, d) => x == null ? "" : x > m + d ? "up" : x < m - d ? "down" : "ref";
  let h = `<div style="display:flex;gap:18px;flex-wrap:wrap;align-items:center;margin:4px 0 8px"><b class="${V[1]}" style="font-size:24px">${V[0]}</b><span style="font-size:14px">Điểm dòng tiền <b class="${V[1]}">${N.score > 0 ? "+" : N.score < 0 ? "−" : ""}${Math.abs(N.score).toFixed(0)}</b> (từ −100 đến +100)</span><span style="color:var(--mute);font-size:12px">${run ? "tạm tính, phiên " + day + " chưa đóng cửa" : "tính đến hết phiên " + day} · ${D.n}/${D.of} mã có nến</span></div>`;
  h += `<div style="margin-bottom:8px">${esc(read)} Trong 5 phiên gần nhất, ${p0(N.upsh5)} giá trị giao dịch nằm ở các mã tăng giá.</div>`;
  const live = S.indexes && S.indexes[S.cfg.marketIndex || "VNINDEX"];
  if (live && live.up != null && live.down != null) h += `<div class="vzNote" style="margin-bottom:8px">Trực tiếp ${esc(live.name)}: <span class="up">${live.up} mã tăng</span>, <span class="down">${live.down} mã giảm</span>, ${live.flat || 0} đứng giá${live.val ? `, giá trị khớp ${Math.round(live.val / 1e9).toLocaleString("vi-VN")} tỷ` : ""}.</div>`;
  h += `<div class="tw"><table class="mt dtbl"><thead><tr><th>Chỉ báo</th><th>Hiện tại</th><th>Cách đọc</th></tr></thead><tbody>`
    + row("Dòng tiền 5 phiên (CMF5)", c2(N.cmf5), sg(N.cmf5, 0, 0.05), "Dương: giá thường đóng gần đỉnh phiên (bên mua chủ động). Âm: đóng gần đáy (bên bán).")
    + row("Dòng tiền 20 phiên (CMF20)", c2(N.cmf20), sg(N.cmf20, 0, 0.03), "Như trên, cho cả tháng giao dịch.")
    + row("Giá trị ở mã tăng, 5 phiên", p0(N.upsh5), sg(N.upsh5, 0.5, 0.05), `Trên 50%: tiền nghiêng về mã tăng. Riêng phiên này: ${p0(N.upsh1)} (${N.adv} mã tăng, ${N.dec} mã giảm).`)
    + row("Số mã trên trung bình 20 phiên", p0(N.br20), sg(N.br20, 0.5, 0.1), `Độ rộng: tiền lan tỏa hay chỉ dồn vào vài mã. Trên trung bình 50 phiên: ${p0(N.br50)}.`)
    + row("Khối lượng VN-Index so với TB20", N.vr == null ? "–" : N.vr.toFixed(2) + "x", "", "Đo độ sôi động, không cho biết mua hay bán. Không tính vào điểm.")
    + row("Phiên phân phối trong 25 phiên", N.dist == null ? "–" : N.dist.toFixed(0), N.dist >= 5 ? "down" : "", "Phiên chỉ số giảm từ 0,2% với khối lượng cao hơn hôm trước. Từ 5 trở lên thường được coi là dấu hiệu bán ra. Không tính vào điểm.")
    + `</tbody></table></div>`;
  h += `<div class="sub" style="margin-top:12px">Dòng tiền ước tính mỗi phiên, 60 phiên (tỷ đồng)</div>${mfChart(D.hist)}`;
  h += `<div class="sub" style="margin-top:12px">Dòng tiền theo ngành (xếp từ vào nhiều đến ra nhiều)</div><div class="tw"><table class="mt dtbl"><thead><tr><th>Ngành</th><th>Dòng tiền 5 phiên</th><th>CMF20</th><th>Tỷ trọng giao dịch 5 phiên (20 phiên trước)</th><th>Giá 5 phiên</th></tr></thead><tbody>`
    + D.sectors.map(x => `<tr><td><b>${esc(x.sector)}</b> <span style="color:var(--mute);font-size:12px">${x.n} mã</span></td><td class="${zc(x.net5)}">${ty(x.net5)}</td><td class="${x.cmf20 == null ? "" : zc(x.cmf20)}">${c2(x.cmf20)}</td><td>${x.sh5 == null ? "–" : (x.sh5 * 100).toFixed(1) + "%"} <span style="color:var(--mute)">(${x.sh20 == null ? "–" : (x.sh20 * 100).toFixed(1) + "%"})</span>${x.sh5 != null && x.sh20 >= 0.01 && x.sh5 / x.sh20 >= 1.2 ? ' <span class="bdg take">sôi động hơn</span>' : ""}</td><td class="${x.ret5 == null ? "" : zc(x.ret5)}">${x.ret5 == null ? "–" : sp(x.ret5, 2)}</td></tr>`).join("") + `</tbody></table></div>`;
  const lst = (t, L, cl) => `<div><div class="${cl}" style="font-size:12px;font-weight:700;margin:2px 0">${t}</div>${L.length ? `<table class="mt"><tbody>${L.map(x => `<tr${S.symbols.includes(x.s) ? ` data-go="${esc(x.s)}" style="cursor:pointer"` : ""}><td><b>${esc(x.s)}</b></td><td class="${cl}">${ty(x.net5)}</td><td class="${x.ret5 == null ? "" : zc(x.ret5)}">giá ${x.ret5 == null ? "–" : sp(x.ret5, 1)}</td></tr>`).join("")}</tbody></table>` : mute("Không có mã nào.")}</div>`;
  h += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:12px">${lst("Tiền vào nhiều nhất, 5 phiên", D.top, "up")}${lst("Tiền ra nhiều nhất, 5 phiên", D.bot, "down")}</div>`;
  const F = D.foreign || [], L = F[F.length - 1];
  h += `<div class="sub" style="margin-top:12px">Khối ngoại</div>` + (L ? `<div class="vzNote">Phiên gần nhất app ghi được là ${esc(L.d.split("-").reverse().join("/"))}: <b class="${zc(L.net)}">${ty(L.net)}</b> trên ${L.n} mã. ${L.d < D.date ? "Số này cũ hơn phiên đang đánh giá. " : ""}App chỉ ghi khối ngoại của các mã đang theo dõi trong lúc mở, nên đây không phải tổng toàn thị trường và không tính vào điểm.</div>` : `<div class="vzNote">Chưa ghi được số liệu khối ngoại. App chỉ ghi trong giờ giao dịch khi đang nối DNSE.</div>`);
  const b = D.bt && D.bt.h && D.bt.h["10"];
  h += `<div class="warn" style="margin-top:12px"><b>Dùng để biết bối cảnh, không phải tín hiệu mua bán.</b> ${b ? `Kiểm tra ${D.bt.days.toLocaleString("vi-VN")} phiên (${esc(D.bt.from.slice(0, 4))}–${esc(D.bt.to.slice(0, 4))}, ${D.bt.syms} mã): 10 phiên sau khi "tiền đang vào", VN-Index trung bình ${sp(b.all_in.avg, 2)} (tăng ${p0(b.all_in.win)} số lần); sau khi "tiền đang ra" là ${sp(b.all_out.avg, 2)} (tăng ${p0(b.all_out.win)} số lần); bất kỳ lúc nào là ${sp(b.all_any.avg, 2)}. Chênh lệch nghiêng đúng hướng nhưng nhỏ và tương quan rất yếu (${b.corr.toFixed(2)}).` : "Chưa có kết quả kiểm tra lịch sử (chạy <code>python -m backend.analysis.flowmkt</code>)."}</div>
    <div style="color:var(--mute);font-size:12px;margin-top:6px">Dòng tiền là ước tính từ vị trí giá đóng cửa trong phiên nhân giá trị giao dịch, vì mỗi lệnh khớp luôn có cả người mua và người bán. Tính trên ${D.of} mã app đang có, chủ yếu là mã lớn, không phải toàn bộ thị trường. Điểm là trung bình của bốn chỉ báo đầu tiên trong bảng. Từ +25 trở lên là tiền vào, từ −25 trở xuống là tiền ra.</div>`;
  return h;
}
function mkRows() {
  const d = S.cfg.priceDiv || 1, out = [];
  for (const s of S.symbols) {
    const r = S.rows[s]; if (!r) continue;
    const lc = lcOf ? lcOf(s) : null;
    let price = r.price != null ? r.price / d : null, ref = r.ref != null ? r.ref / d : null, vol = r.vol, off = false;
    if (price == null && lc) { price = lc.px; ref = lc.prev || ref; vol = lc.v; off = true; }   // chưa có giá trực tiếp: dùng phiên đóng cửa gần nhất
    let offDate = off && lc ? lc.date : null; const sd = !off ? staleDay(r) : null; if (sd) { off = true; offDate = sd; }
    if (price == null || !ref) continue;
    const pct = price / ref - 1, val = vol != null ? vol * price * 1000 / 1e9 : null;
    const fnet = r.fba != null ? (r.fba - (r.fsa || 0)) / 1e9 : null;
    out.push({s, price, ref, pct, vol, val, off, offDate, sector: r.sector || "Khác", fnet, fbv: r.fbv, fsv: r.fsv, abv: r.abv, asv: r.asv});
  }
  return out;
}
function mkList(rows, key, fmt, cls) {
  if (!rows.length) return '<div style="color:var(--mute);font-size:12px;padding:8px">Chưa có dữ liệu.</div>';
  return `<div class="tw"><table class="mt dtbl"><tbody>${rows.map((r, i) => `<tr data-go="${r.s}" style="cursor:pointer"><td style="width:34px;color:var(--mute)">${i + 1}</td><td><b>${r.s}</b> <span style="color:var(--mute);font-size:12px">${esc(r.sector)}</span></td><td>${r.price.toFixed(2)}</td><td class="${zc(r.pct)}">${sp(r.pct, 2)}</td><td class="${cls ? cls(r) : ""}">${fmt(r)}</td></tr>`).join("")}</tbody></table></div>`;
}
/* Kế hoạch mua cho một mã: số cổ theo vốn và % rủi ro bạn chọn, lô 100, tiền cần, lỗ tối đa nếu chạm cắt lỗ, lãi ròng nếu tới kháng cự (đã trừ phí mua 0,15%, phí bán 0,15%, thuế bán 0,1%). */
let BUY_FEE = 0.0015, SELL_FEE = 0.0015, SELL_TAX = 0.001;
function buyPlan(v, cap, riskPct, unit) {
  unit = unit || 1000;
  const px = v.px, stop = v.stop;
  if (!(px > 0) || !(stop > 0) || !(px > stop) || !(cap > 0)) return null;
  const loss1 = (px - stop) * unit + px * unit * BUY_FEE + stop * unit * (SELL_FEE + SELL_TAX);
  const byRisk = Math.floor(cap * riskPct / 100 / loss1 / 100) * 100, byCap = Math.floor(cap / (px * unit * (1 + BUY_FEE)) / 100) * 100;
  const qty = Math.max(0, Math.min(byRisk, byCap)), cost = Math.round(qty * px * unit * (1 + BUY_FEE)), maxLoss = Math.round(qty * loss1);
  const gain = v.res != null && v.res > px ? Math.round(qty * ((v.res * unit * (1 - SELL_FEE - SELL_TAX)) - px * unit * (1 + BUY_FEE))) : null;
  const near = v.dSup != null && v.dSup <= 3;
  const zone = v.sup != null ? (near ? "quanh " + px.toFixed(2) + " (sát hỗ trợ " + v.sup.toFixed(2) + ")" : "chờ về " + v.sup.toFixed(2) + " – " + r2(v.sup * 1.02).toFixed(2)) : "–";
  return {qty, cost, maxLoss, gain, zone, near, cappedByCap: byCap < byRisk};
}

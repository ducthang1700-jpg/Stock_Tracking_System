"use strict";
/* Sổ khớp lệnh, khối ngoại, cảnh báo. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- sổ khớp lệnh và khối ngoại ---------------- */
S.tape = {}; S.fhist = {};
function tapeIn(list) {
  for (const e of list) { const a = S.tape[e.symbol] = S.tape[e.symbol] || []; a.push(e); if (a.length > 250) a.splice(0, a.length - 250); }
  if (S.tab === "tape" && !tapeIn.t) tapeIn.t = setTimeout(() => { tapeIn.t = null; tapeRender(); }, 700);
}
function tapeRender() { const el = $("tapeOut"); if (el) el.innerHTML = tapeHtml(); }
function tapeHtml() {
  const r = S.rows[S.sel] || {}, a = S.tape[S.sel] || [], d = S.cfg.priceDiv || 1, B = r.abv || 0, Sv = r.asv || 0, tot = B + Sv;
  let h = tot ? `<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;margin-bottom:6px"><span>Mua chủ động <b class="up">${fv(B)}</b> cp</span><span>Bán chủ động <b class="down">${fv(Sv)}</b> cp</span><span>Chênh <b class="${B >= Sv ? "up" : "down"}">${B >= Sv ? "+" : ""}${fv(B - Sv)}</b> (${(B / tot * 100).toFixed(0)}% mua)</span></div>
    <div class="tr" style="height:6px;background:var(--down);border-radius:3px;margin-bottom:8px;overflow:hidden"><span style="display:block;height:100%;width:${(B / tot * 100).toFixed(0)}%;background:var(--up)"></span></div>` : "";
  if (!a.length) return h + '<div class="warn">Chưa có lệnh khớp nào kể từ khi bạn mở app. Sổ khớp lệnh chỉ ghi lại các lần khớp nhận được khi app đang chạy trong giờ giao dịch.</div>';
  const rows = a.slice(-60).reverse();
  return h + `<table class="mt fx s4"><thead><tr><th>Giờ</th><th>Giá</th><th>KL</th><th>Chiều</th></tr></thead><tbody>${rows.map(e => {
    const t = e.t ? new Date(e.t) : null, tm = t && !isNaN(t) ? t.toLocaleTimeString("vi-VN") : "–", c = e.s === "B" ? "up" : e.s === "S" ? "down" : "ref";
    return `<tr><td>${tm}</td><td class="${c}">${(e.p / d).toFixed(2)}</td><td>${fv(e.q)}</td><td class="${c}">${e.s === "B" ? "Mua" : e.s === "S" ? "Bán" : "–"}</td></tr>`; }).join("")}</tbody></table>`;
}
function tapeBox() {
  if (!S.tape[S.sel] && !(S.tapeAsk || {})[S.sel]) { (S.tapeAsk = S.tapeAsk || {})[S.sel] = 1; send({action: "tape", symbol: S.sel}); }
  return `<div class="mlbox"><div id="tapeOut">${tapeHtml()}</div><div style="color:var(--mute);font-size:12px;margin-top:6px">Chiều mua/bán là SUY RA từ giá khớp so với giá chào mua/bán tốt nhất ngay lúc đó (khớp bằng hoặc trên giá chào bán = mua chủ động; bằng hoặc dưới giá chào mua = bán chủ động; ở giữa thì xét giá lên/xuống so với lần khớp trước, "–" là không xác định). Đây là ước lượng, không phải dữ liệu bên mua/bên bán của sàn. Khối lượng chủ động chỉ tính từ lúc bạn mở app trong ngày.</div></div>`;
}
function foreignBox() {
  const r = S.rows[S.sel] || {}, d = S.fhist[S.sel];
  if (!d && !(S.fAsk || {})[S.sel]) { (S.fAsk = S.fAsk || {})[S.sel] = 1; send({action: "foreign_hist", symbol: S.sel}); }
  const ty = x => x == null ? "–" : (x >= 0 ? "+" : "") + (x / 1e9).toFixed(2) + " tỷ";
  let h = '<div class="mlbox">';
  if (r.fbv == null && r.fsv == null) h += '<div class="warn">Chưa nhận được dữ liệu khối ngoại của mã này. Kênh khối ngoại chỉ phát khi đang nối DNSE thật và có giao dịch; ngoài giờ có thể trống.</div>';
  else {
    const net = r.fbv - r.fsv, nv = r.fba - r.fsa;
    h += `<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px"><span>Mua <b class="up">${fv(r.fbv)}</b> cp (${(r.fba / 1e9).toFixed(2)} tỷ)</span><span>Bán <b class="down">${fv(r.fsv)}</b> cp (${(r.fsa / 1e9).toFixed(2)} tỷ)</span><span>Ròng <b class="${zc(net)}">${net >= 0 ? "+" : ""}${fv(net)}</b> cp · <b class="${zc(nv)}">${ty(nv)}</b></span>${r.froom != null ? `<span>Còn có thể mua <b>${fv(r.froom)}</b> cp</span>` : ""}</div>`;
  }
  const days = d && d.days ? Object.entries(d.days).sort().slice(-12).reverse() : [];
  if (days.length) h += `<table class="mt fx s4" style="margin-top:8px"><thead><tr><th>Ngày</th><th>Mua (cp)</th><th>Bán (cp)</th><th>Ròng (cp)</th><th>Ròng (giá trị)</th></tr></thead><tbody>${days.map(([k, v]) => `<tr><td>${k}</td><td>${fv(v[0])}</td><td>${fv(v[1])}</td><td class="${v[0] >= v[1] ? "up" : "down"}">${fv(v[0] - v[1])}</td><td class="${v[2] >= v[3] ? "up" : "down"}">${ty(v[2] - v[3])}</td></tr>`).join("")}</tbody></table>`;
  h += `<div style="color:var(--mute);font-size:12px;margin-top:6px">Dữ liệu khối ngoại lấy từ kênh "foreign" của DNSE (số luỹ kế trong ngày). Lịch sử theo ngày tự tích luỹ từ lúc bạn bắt đầu chạy app, nên chưa có số liệu cho những ngày trước đó. <b>Giao dịch tự doanh không có trong nguồn dữ liệu DNSE</b> nên app không hiển thị. Số liệu chưa được đối chiếu với dữ liệu thật; nếu thấy lệch, bật <code>LOG_RAW=1</code> trong .env để xem bản tin gốc.</div></div>`;
  return h;
}
/* ---------------- cảnh báo giá / điểm (có ngày hiệu lực và hết hạn) ---------------- */
const AL_KINDS = {
  price_ge: ["Giá ≥", "đ", v => `giá đạt hoặc vượt ${v}`], price_le: ["Giá ≤", "đ", v => `giá xuống chạm hoặc dưới ${v}`],
  pct_ge: ["Tăng trong ngày ≥", "%", v => `tăng từ ${v}% so với tham chiếu`], pct_le: ["Giảm trong ngày ≥", "%", v => `giảm từ ${v}% so với tham chiếu`],
  score_ge: ["Điểm ≥", "", v => `điểm kỹ thuật đạt từ ${v}`], score_le: ["Điểm ≤", "", v => `điểm kỹ thuật xuống từ ${v}`],
  zone: ["Điểm đổi vùng", null, () => "điểm kỹ thuật đổi vùng"],
  entry: ["Điểm vào hợp lý, lợi nhuận cao", null, () => "xuất hiện điểm vào hợp lý, lợi nhuận cao"],
};
const AL_ZONES = [[-40, "Bán mạnh"], [-15, "Nghiêng bán"], [15, "Trung tính"], [40, "Nghiêng mua"], [1e9, "Mua mạnh"]];
const zoneOf = v => v == null ? null : AL_ZONES.find(z => v < z[0])[1];

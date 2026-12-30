"use strict";
/* Tin tức và tác động. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- tin tức & tác động ---------------- */
S.news = {}; S.newsStatus = null; S.newsAt = {};
function askNews(force) {
  if (!S.sel) return;
  if (!force && Date.now() - (S.newsAt[S.sel] || 0) < 20000) return;
  S.newsAt[S.sel] = Date.now(); send({action: "news", symbol: S.sel});
}
function ago(ts) {
  const m = Math.max(0, (Date.now() / 1000 - ts) / 60);
  return m < 1 ? "vừa xong" : m < 60 ? Math.round(m) + " phút trước" : m < 1440 ? Math.round(m / 60) + " giờ trước" : Math.round(m / 1440) + " ngày trước";
}
function reactChip(r) {
  if (!r) return `<span class="tag" title="Chưa đủ phiên giao dịch sau tin hoặc lịch sử chưa phủ thời điểm tin">chưa có phản ứng giá</span>`;
  const f = (x, nm) => x == null ? "" : `<span class="tag ${x >= 0 ? "lo" : "hi"}" title="${nm}">${nm} ${sp(x, 1)}</span>`;
  const x1 = r.d1x == null ? "" : ` <span style="color:var(--mute);font-size:12px">(so với VN-Index ${sp(r.d1x, 1)})</span>`;
  return f(r.d1, "1 phiên") + x1 + (r.n >= 3 ? " " + f(r.d3, "3 phiên") : "") + (r.n > 1 ? " " + f(r.now, `đến nay (${r.n} phiên)`) : "");
}
function newsItem(it, showSym) {
  const cls = it.label === "Tích cực" ? "lo" : it.label === "Tiêu cực" ? "hi" : "mid";
  const mac = (it.macro || []).map(m => `<div style="font-size:12px;margin-top:3px;color:${m.hit ? "var(--text)" : "var(--mute)"}">${m.hit ? "⚠ " : ""}<b>${esc(m.topic)}</b> → ${m.dir > 0 ? "thường thuận lợi" : "thường bất lợi"} cho ${m.sectors.map(esc).join(", ")}${m.hit ? " <b>(gồm ngành của mã này)</b>" : ""}. ${esc(m.note)}</div>`).join("");
  const note = (it.cats || []).map(c => (NEWS_NOTE[c] ? `<div style="font-size:12px;color:var(--mute);margin-top:3px">${esc(c)}: ${esc(NEWS_NOTE[c])}</div>` : "")).join("");
  return `<div class="newsit"><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px;color:var(--mute)"><span class="tag ${cls}">${esc(it.label)} ${it.sent > 0 ? "+" : ""}${(it.sent * 100).toFixed(0)}</span><span>${esc(ago(it.ts))} · ${esc(it.source)}</span>${(it.cats || []).map(c => `<span class="tag">${esc(c)}</span>`).join("")}${showSym ? (it.syms || []).map(s => `<span class="tag" data-pick="${esc(s)}" style="cursor:pointer">${esc(s)}</span>`).join("") : ""}</div>
    <a href="${esc(it.link)}" target="_blank" rel="noopener noreferrer" style="color:var(--text);font-weight:600;text-decoration:none;display:block;margin:3px 0">${esc(it.title)}</a>
    ${it.summary ? `<div style="font-size:12px;color:var(--mute)">${esc(it.summary.slice(0, 180))}${it.summary.length > 180 ? "…" : ""}</div>` : ""}
    <div style="margin-top:4px">${reactChip(it.reaction)}</div>${it.hits && it.hits.length ? `<div style="font-size:12px;color:var(--mute);margin-top:2px">Từ khóa: ${it.hits.map(esc).join(", ")}</div>` : ""}${mac}${note ? `<details style="margin-top:3px"><summary style="font-size:12px;color:var(--mute);cursor:pointer">Loại tin này thường tác động thế nào?</summary>${note}</details>` : ""}</div>`;
}
const NEWS_NOTE = {
  "Kết quả kinh doanh": "Thường phản ứng rõ nhất, nhưng điều quan trọng là so với KỲ VỌNG của thị trường, không chỉ tăng hay giảm.",
  "Cổ tức & cổ phiếu thưởng": "Giá thường điều chỉnh về ngày giao dịch không hưởng quyền; tin có thể đã được phản ánh từ trước.",
  "Phát hành & huy động vốn": "Phát hành thêm có thể pha loãng cổ phiếu; huy động để đầu tư hiệu quả có thể là tích cực. Cần xem mục đích và giá phát hành.",
  "Giao dịch cổ đông lớn/nội bộ": "Người nội bộ mua thường được xem là tín hiệu tốt hơn người nội bộ bán, nhưng bán có thể vì lý do cá nhân.",
  "Pháp lý & vi phạm": "Thường gây áp lực giá mạnh và kéo dài do rủi ro niềm tin; mức ảnh hưởng tùy quy mô vi phạm.",
  "M&A, hợp tác, hợp đồng": "Ảnh hưởng tùy quy mô hợp đồng so với doanh thu doanh nghiệp và việc tin đã lộ trước hay chưa.",
  "Vĩ mô & chính sách": "Tác động lên cả ngành (lãi suất, tỷ giá, tín dụng) hơn là một mã riêng lẻ.",
  "Thị trường chung": "Tác động lên tâm lý chung; các mã beta cao biến động mạnh hơn.",
  "Hàng hóa & quốc tế": "Tác động lên các ngành nhạy với giá hàng hóa/xuất khẩu.",
};
function newsBox() {
  const nv = S.news[S.sel];
  if (!nv) { askNews(true); return '<div class="mlbox"><div class="warn">Đang tải tin tức…</div></div>'; }
  const ok = (nv.feeds || []).filter(f => f.ok).length, bad = (nv.feeds || []).filter(f => !f.ok);
  let h = `<div class="mlbox" style="font-size:12px">Nguồn tin: <b>${ok}/${(nv.feeds || []).length}</b> hoạt động · ${nv.total} tin đã lưu${nv.enabled === false ? ' · <span class="down">tính năng tin tức đang tắt (NEWS=0)</span>' : ""}
    ${bad.length ? `<details><summary style="cursor:pointer;color:var(--mute)">${bad.length} nguồn lỗi</summary>${bad.map(f => `<div style="font-size:12px;color:var(--mute)"><b>${esc(f.name)}</b>: ${esc(f.err || "")}</div>`).join("")}<div style="font-size:12px;color:var(--mute);margin-top:3px">Nếu nguồn đổi địa chỉ, đặt NEWS_FEEDS="Tên|URL,Tên|URL" trong file .env rồi chạy lại.</div></details>` : ""}
    ${!(nv.feeds || []).length ? '<div style="color:var(--mute)">Máy chủ chưa đọc xong lần đầu, tự cập nhật sau ít phút.</div>' : ""}</div>`;
  const its = nv.items || [];
  const sc = its.length ? its.reduce((a, x) => a + x.sent, 0) / its.length : null, rs = its.filter(x => x.reaction && x.reaction.d1x != null);
  h += `<h4>Tin về ${esc(S.sel)}</h4>`;
  if (!its.length) h += '<div class="mlbox"><div class="warn">Chưa có tin nào nhắc tới mã này trong các nguồn đang đọc.</div></div>';
  else {
    h += `<div class="mlbox" style="font-size:12px">${its.length} tin · ${its.filter(x => x.label === "Tích cực").length} tích cực, ${its.filter(x => x.label === "Tiêu cực").length} tiêu cực · cảm xúc trung bình <b class="${zc(sc)}">${sc > 0 ? "+" : ""}${(sc * 100).toFixed(0)}</b>${rs.length ? ` · phản ứng 1 phiên trung bình so với VN-Index <b class="${rs.reduce((a, x) => a + x.reaction.d1x, 0) >= 0 ? "up" : "down"}">${sp(rs.reduce((a, x) => a + x.reaction.d1x, 0) / rs.length, 1)}</b> (${rs.length} tin)` : ""}</div>`;
    h += its.slice(0, 12).map(x => newsItem(x, false)).join("");
  }
  if ((nv.sectorItems || []).length) h += `<h4>Tin ngành ${esc(nv.sector || "")}</h4>` + nv.sectorItems.map(x => newsItem(x, true)).join("");
  if ((nv.marketItems || []).length) h += `<h4>Tin thị trường & vĩ mô (không nêu mã cụ thể)</h4>` + nv.marketItems.slice(0, 8).map(x => newsItem(x, true)).join("");
  const st = nv.stats || [];
  h += `<h4>Phản ứng giá thực tế theo loại tin (mọi mã đã lưu)</h4><div class="mlbox"><table class="mt fx s4"><thead><tr><th>Loại tin</th><th>Số tin</th><th>Vượt VN-Index 1 phiên (TB)</th><th>Tỷ lệ phản ứng dương</th></tr></thead><tbody>${st.map(r => `<tr><td>${esc(r.label)}</td><td>${r.n}</td><td class="${r.n && zc(r.mean)}">${r.n ? sp(r.mean, 2) : "–"}</td><td>${r.n ? pct(r.pos, 0) : "–"}</td></tr>`).join("")}</tbody></table>
    <div style="color:var(--mute);font-size:12px;margin-top:6px">Tổng hợp từ các tin app đã lưu và lịch sử giá thật. Số tin còn ít (tích lũy dần mỗi ngày app chạy) nên chỉ coi là tham khảo khi mỗi nhóm có từ khoảng 30 tin. Cảm xúc chấm bằng từ khóa tiếng Việt/Anh, không hiểu ngữ cảnh; tin thường đã được thị trường phản ánh trước khi lên báo; phản ứng giá còn chịu tác động của nhiều yếu tố khác nên <b>không thể kết luận nhân quả</b> và không phải khuyến nghị mua bán.</div></div>`;
  return h;
}
function newsToast(items, mine) {
  const first = items[0]; if (!first) return;
  const lab = first.label === "Tích cực" ? "▲" : first.label === "Tiêu cực" ? "▼" : "•";
  toast(`${lab} ${first.syms.length ? first.syms.slice(0, 2).join(", ") + ": " : ""}${first.title.slice(0, 110)}${mine > 1 ? ` (+${mine - 1} tin khác)` : ""}`);
}

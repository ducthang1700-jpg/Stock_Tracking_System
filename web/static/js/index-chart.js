"use strict";
/* Biểu đồ và trạng thái VN-Index. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- biểu đồ & trạng thái VN-Index ---------------- */
const IX = {chart: null, c: null, v: null, series: [], sig: [], name: null, data: null, on: {sma50: true, sma20: false, bb: false, ichi: false, st: false, rsi: false, macd: false, sig: true}, timer: null};
function idxHeadHtml() {
  const i = S.indexes[IX.name];
  if (!i) {   // không có giá trực tiếp: dùng phiên đóng cửa gần nhất từ lịch sử
    const d = IX.data && IX.data.data || [];
    if (d.length < 2) return "";
    const a = d[d.length - 1], b = d[d.length - 2], ch = a.close - b.close, k = ch > 0 ? "up" : ch < 0 ? "down" : "ref", f = x => x.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
    return `<span class="v ${k}">${f(a.close)}</span> <span class="${k} b" style="margin-left:8px">${ch > 0 ? "▲" : ch < 0 ? "▼" : "■"} ${f(Math.abs(ch))} (${sgn(ch)}${(ch / b.close * 100).toFixed(2)}%)</span><div style="color:var(--mute);font-size:12px;margin-top:3px">Đóng cửa phiên gần nhất (chưa có giá chỉ số trực tiếp)</div>`;
  }
  const c = i.change || 0, k = c > 0 ? "up" : c < 0 ? "down" : "ref", num = x => x == null ? "–" : Number(x).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const tot = (i.up || 0) + (i.down || 0) + (i.flat || 0), br = tot ? (i.up || 0) / tot : null;
  return `<span class="v ${k}">${num(i.value)}</span> <span class="${k} b" style="margin-left:8px">${c > 0 ? "▲" : c < 0 ? "▼" : "■"} ${num(Math.abs(c))} (${sgn(i.pct)}${num(i.pct)}%)</span>
    <div style="color:var(--mute);font-size:12px;margin-top:3px">Độ rộng thị trường: <span class="up">↑${i.up ?? "–"}</span> <span class="down">↓${i.down ?? "–"}</span> ■${i.flat ?? "–"}${br == null ? "" : ` · ${(br * 100).toFixed(0)}% số mã tăng`} · KL ${fv(i.vol)}</div>`;
}
function idxBarHtml() { return Object.keys(IND_LABEL).map(k => `<label><input type="checkbox" data-x="${k}" ${IX.on[k] ? "checked" : ""}> ${IND_LABEL[k]}</label>`).join(""); }
function idxEnsureChart() {
  if (IX.chart || !window.LightweightCharts) return;
  const el = $("idxChart");
  IX.chart = LightweightCharts.createChart(el, {...chartTheme(), crosshair: {mode: 0}, width: el.clientWidth, height: el.clientHeight});
  IX.c = IX.chart.addCandlestickSeries({upColor: "#22c55e", downColor: "#ef4444", borderVisible: false, wickUpColor: "#22c55e", wickDownColor: "#ef4444"});
  IX.v = IX.chart.addHistogramSeries({priceFormat: {type: "volume"}, priceScaleId: ""});
  new ResizeObserver(() => IX.chart.applyOptions({width: el.clientWidth, height: el.clientHeight})).observe(el);
}
function idxCompose() { try { IX.c.setMarkers(IX.sig.slice().sort((a, b) => a.time - b.time)); } catch (e) { /* bỏ qua */ } }
function idxClear() { for (const s of IX.series) { try { IX.chart.removeSeries(s); } catch (e) { /* đã xoá */ } } IX.series = []; IX.sig = []; idxCompose(); }
function idxDraw() {
  const m = IX.data; idxEnsureChart();
  if (!IX.chart) { $("idxMsg").textContent = "Không tải được thư viện biểu đồ."; return; }
  if (!m || !m.data || !m.data.length) {
    $("idxMsg").textContent = m && m.msg ? m.msg : "Đang tải lịch sử chỉ số…"; IX.c.setData([]); IX.v.setData([]); idxClear(); $("idxInfo").innerHTML = ""; return;
  }
  $("idxMsg").textContent = "";
  const B = barsFrom(m.data, 1);
  IX.c.setData(B.map(b => ({time: b.time, open: b.open, high: b.high, low: b.low, close: b.close})));
  IX.v.setData(B.map(b => ({time: b.time, value: b.volume, color: b.close >= b.open ? "rgba(34,197,94,.35)" : "rgba(239,68,68,.35)"})));
  drawIndOn({chart: IX.chart, c: IX.c, v: IX.v, on: IX.on, bars: B, res: "1D", skip: false, clear: idxClear, push: s => IX.series.push(s), setSig: mk => { IX.sig = mk; }, compose: idxCompose});
  if (!IX._fit || IX._fit !== IX.name) { IX.chart.timeScale().setVisibleLogicalRange({from: Math.max(0, B.length - 160), to: B.length + 30}); IX._fit = IX.name; }
  const src = m.info && m.info.source ? ` Nguồn lịch sử: ${esc(m.info.source)}.` : "";
  $("idxInfo").innerHTML = "<h4 style='margin:12px 0 4px;font-size:12px;color:var(--mute);text-transform:uppercase'>Trạng thái thị trường theo chỉ báo kỹ thuật (nến ngày)</h4>" + indBoxFrom(B, "IDX:" + IX.name)
    + `<div style="color:var(--mute);font-size:12px;margin-top:6px">${src} Phân tích kỹ thuật của chỉ số chỉ mô tả trạng thái, không dự báo. Số liệu độ rộng (mã tăng/giảm) cập nhật theo thời gian thực từ DNSE.</div>`;
}
function openIndex(name) {
  IX.name = name; IX.data = null; IX._fit = null;
  $("idxTitle").textContent = name; $("idxHead").innerHTML = idxHeadHtml(); $("idxBar").innerHTML = idxBarHtml();
  const d = $("idxDlg"); if (!d.open) d.showModal();
  idxDraw(); send({action: "index_history", name});
  clearInterval(IX.timer); IX.timer = setInterval(() => { if ($("idxDlg").open) send({action: "index_history", name: IX.name}); }, 60000);
}
$("indexes").addEventListener("click", e => { const c = e.target.closest(".idx"); if (c && c.dataset.n) openIndex(c.dataset.n); });
$("idxClose").onclick = () => $("idxDlg").close();
$("idxDlg").addEventListener("close", () => clearInterval(IX.timer));
$("idxDlg").addEventListener("click", e => { if (e.target === $("idxDlg")) $("idxDlg").close(); });
$("idxBar").addEventListener("change", e => { const k = e.target.dataset.x; if (!k) return; IX.on[k] = e.target.checked; idxDraw(); });

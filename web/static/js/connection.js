"use strict";
/* Hộp thoại kết nối. Các file trong static/js dùng chung phạm vi toàn cục và phải nạp đúng thứ tự ghi trong index.html. */

/* ---------------- hộp thoại kết nối ---------------- */
const ENV_LABEL = {prod: "Production", sandbox: "Sandbox", custom: "Tuỳ chỉnh (.env)"};
const isLocal = () => ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) || location.protocol === "https:";

function openConn() { const d = $("dlg"); if (!d.open) { D.envInit = false; d.showModal(); } renderConn(); }

function renderConn() {
  const a = S.account || {}, st = S.status || {state: "starting", msg: ""};
  const ds = $("dState"); ds.className = "dstate " + st.state;
  ds.textContent = (LABELS[st.state] || st.state) + (st.msg ? " — " + st.msg : "");
  $("dAcc").textContent = a.configured
    ? `Key đang dùng: ${a.keyHint} · ${ENV_LABEL[a.env] || a.env} · ${a.saved ? "đã lưu trong .env" : "chưa lưu vào .env"}`
    : "Chưa có key.";
  const sel = $("cEnv");
  if (S.cfg.customUrl && !sel.querySelector('option[value="custom"]')) {
    const o = document.createElement("option"); o.value = "custom"; o.textContent = "Tuỳ chỉnh (DNSE_WS_URL trong .env)"; sel.appendChild(o);
  }
  // mặc định chọn đúng môi trường đang dùng (chỉ đặt một lần mỗi lần mở, không ghi đè lựa chọn của người dùng)
  if (!D.envInit) { sel.value = [...sel.options].some(o => o.value === a.env) ? a.env : "prod"; D.envInit = true; }
  const local = isLocal();
  $("dWarn").hidden = local;
  for (const id of ["cKey", "cSecret", "cEnv", "cSave", "cGo", "cRe", "cDemo", "cOff", "cForget"]) $(id).disabled = !local;
  if (local) {
    $("cRe").disabled = !a.configured;
    $("cOff").disabled = !["live", "connecting", "reconnecting", "demo", "error"].includes(st.state);
    $("cForget").disabled = !(a.configured || a.saved);
  }
}

$("btnConn").onclick = $("status").onclick = openConn;
$("banner").onclick = () => { if (CLICKABLE.includes(S.status.state)) openConn(); };
$("dClose").onclick = () => $("dlg").close();
$("dlg").addEventListener("click", e => { if (e.target === $("dlg")) $("dlg").close(); });
$("connForm").addEventListener("submit", e => {
  e.preventDefault();
  const key = $("cKey").value.trim(), secret = $("cSecret").value.trim();
  if (!key || !secret) { toast("Cần nhập cả API Key và API Secret"); return; }
  D.initiated = true;
  send({action: "connect", key, secret, env: $("cEnv").value, save: $("cSave").checked});
  $("cKey").value = ""; $("cSecret").value = "";   // xoá ô nhập ngay
});
$("cRe").onclick = () => { D.initiated = true; send({action: "reconnect"}); };
$("cDemo").onclick = () => { D.initiated = false; send({action: "demo"}); };
$("cOff").onclick = () => send({action: "disconnect"});
$("cForget").onclick = () => {
  if (confirm("Xoá key đã lưu khỏi file .env và ngắt kết nối?")) send({action: "disconnect", forget: true});
};

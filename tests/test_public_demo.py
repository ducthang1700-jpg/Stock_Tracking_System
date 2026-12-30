"""Bản demo công khai (PUBLIC_DEMO=1): chỉ dữ liệu giả lập, không nhận key, không ghi dữ liệu người xem."""
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = r'''
import json, sys, time
from fastapi.testclient import TestClient
from backend import app
out = {}
with TestClient(app.app) as c:
    page = c.get("/").text
    import re
    out["assets"] = {u: c.get(u).status_code for u in re.findall(r'(?:src|href)="(/static/[^"]+)"', page)}
    out["cache"] = c.get("/static/js/core.js").headers["cache-control"]
    out["mode"] = c.get("/api/health").json()["mode"]
    def ask(*msgs, stop):
        got = []
        with c.websocket_connect("/ws") as w:
            for m in msgs: w.send_text(json.dumps(m))
            t = time.time()
            while time.time() - t < 20:
                d = json.loads(w.receive_text()); got.append(d)
                if stop(got): break
        return got
    n = lambda g, k: [d for d in g if d["type"] == k]
    g = ask({"action": "connect", "key": "k", "secret": "s"}, {"action": "add", "symbol": "AAA"}, {"action": "remove", "symbol": "SSI"}, {"action": "ml_train", "symbol": "SSI"},
            {"action": "store_export"}, stop=lambda g: len(n(g, "notice")) >= 5)
    out["role"] = n(g, "me")[0]["role"]; out["demo"] = n(g, "snapshot")[0]["config"]["publicDemo"]
    out["denied"] = [d["level"] for d in n(g, "notice")]
    g = ask({"action": "store_set", "key": "pos", "value": "{\"SSI\": 1}", "ts": 1}, {"action": "store_get"}, stop=lambda g: n(g, "store"))
    out["ack"] = len(n(g, "store_ack")); out["stored"] = n(g, "store")[0]["data"]
print("RESULT" + json.dumps(out))
'''


def test_public_demo_is_locked(tmp_path):
    env = {**os.environ, "PUBLIC_DEMO": "1", "MODE": "live", "DNSE_DATA_DIR": str(tmp_path), "DNSE_ENV_FILE": str(tmp_path / ".env"), "SYMBOLS": "SSI,HPG", "PYTHONPATH": str(ROOT)}
    p = subprocess.run([sys.executable, "-c", SCRIPT], cwd=ROOT, env=env, capture_output=True, text=True, timeout=90)
    line = next((x for x in p.stdout.splitlines() if x.startswith("RESULT")), None)
    assert line, p.stderr[-2000:]
    r = json.loads(line[6:])
    assert r["mode"] == "demo" and r["demo"] is True and r["role"] == "viewer"      # MODE=live cũng không mở được dữ liệu thật
    assert r["denied"] == ["error"] * 5
    assert r["ack"] == 1 and r["stored"] == {}
    assert not (tmp_path / ".env").exists() and not (tmp_path / "user").exists()
    assert len(r["assets"]) > 20 and set(r["assets"].values()) == {200}
    assert r["cache"] == "no-cache"

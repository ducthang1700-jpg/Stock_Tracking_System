"""Đăng nhập tùy chọn cho Thắng's Platform.

- Tắt mặc định: chỉ bật khi `data/users.json` có ít nhất một tài khoản (tạo bằng `python -m tools.adduser`). Khi tắt, app chạy như cũ.
- Mật khẩu chỉ lưu dạng băm PBKDF2-SHA256 có muối; phiên đăng nhập lưu trong bộ nhớ (khởi động lại app là phải đăng nhập lại).
- Hai vai trò: admin (toàn quyền) và viewer (chỉ xem: không đổi key, danh mục, điều chỉnh giá, huấn luyện mô hình).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import time
from pathlib import Path

from backend.paths import ROOT, WEB

BASE = ROOT
USERS_FILE = Path(os.getenv("DNSE_DATA_DIR", str(BASE / "data"))) / "users.json"
SESSION_TTL = 12 * 3600
ITER = 200_000
MIN_LEN = 10
VIEWER_ACTIONS = {"history", "analyze", "tape", "foreign_hist", "compare", "index_history", "news", "adjust_get", "score_flow", "store_get", "store_set", "store_export", "store_import", "sig_get", "zones_get", "mflow_get", "mvin_get", "perf_get", "fwd_get"}

_cache: tuple[float, dict] = (-1.0, {})
_sessions: dict[str, dict] = {}
_fails: dict[str, list[float]] = {}


def _load() -> dict:
    global _cache
    try:
        mt = USERS_FILE.stat().st_mtime
    except OSError:
        _cache = (-1.0, {})
        return {}
    if _cache[0] != mt:
        try:
            raw = json.loads(USERS_FILE.read_text(encoding="utf-8"))
            _cache = (mt, raw if isinstance(raw, dict) else {})
        except (OSError, ValueError):
            _cache = (mt, {})
    return _cache[1]


def enabled() -> bool:
    return bool(_load())


def hash_pw(pw: str, salt: bytes | None = None, it: int = ITER) -> dict:
    salt = salt or secrets.token_bytes(16)
    return {"salt": salt.hex(), "iter": it, "hash": hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt, it).hex()}


def save_users(users: dict) -> None:
    USERS_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = USERS_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(users, ensure_ascii=False, indent=1), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, USERS_FILE)


def verify(name: str, pw: str) -> dict | None:
    """Trả về {name, role} nếu đúng; luôn tốn thời gian băm như nhau để không lộ tài khoản nào tồn tại."""
    u = _load().get((name or "").strip().lower())
    rec = u or {"salt": "00" * 16, "iter": ITER, "hash": "", "role": "viewer"}
    h = hash_pw(pw or "", bytes.fromhex(rec["salt"]), int(rec.get("iter", ITER)))["hash"]
    if u and hmac.compare_digest(h, rec["hash"]):
        return {"name": (name or "").strip().lower(), "role": u.get("role", "viewer")}
    return None


def locked(ip: str) -> bool:
    now = time.time(); fl = [t for t in _fails.get(ip, []) if now - t < 300]; _fails[ip] = fl
    return len(fl) >= 5


def fail(ip: str) -> None:
    _fails.setdefault(ip, []).append(time.time())


def new_session(user: dict) -> str:
    now = time.time()
    for k in [k for k, v in _sessions.items() if v["exp"] < now]:
        _sessions.pop(k, None)
    tok = secrets.token_urlsafe(32)
    _sessions[tok] = {"name": user["name"], "role": user["role"], "exp": now + SESSION_TTL}
    return tok


def session(tok: str | None) -> dict | None:
    s = _sessions.get(tok or "")
    if not s or s["exp"] < time.time():
        _sessions.pop(tok or "", None)
        return None
    if s["name"] not in _load():          # tài khoản đã bị xoá: huỷ phiên ngay
        _sessions.pop(tok, None)
        return None
    return s


def drop(tok: str | None) -> None:
    _sessions.pop(tok or "", None)


def login_page(err: str = "") -> str:
    """Trang đăng nhập nằm ở web/login.html (giữ phần giao diện ngoài mã Python)."""
    msg = f'<p class="e">{err}</p>' if err else ""
    return (WEB / "login.html").read_text(encoding="utf-8").replace("<!--ERR-->", msg)

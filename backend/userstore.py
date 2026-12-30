"""Kho dữ liệu cá nhân phía server: cảnh báo, giá vốn và các lô mua, chỉ số cơ bản, cài đặt chiến lược.

Mỗi tài khoản đăng nhập có một tệp riêng `data/user/<tên>.json` (khi không bật đăng nhập dùng `_local.json`), nên đổi máy hoặc
xoá dữ liệu trình duyệt không làm mất dữ liệu. Ghi nguyên tử, giữ tối đa 7 bản sao lưu theo ngày trong `data/user/_bak/`.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import time
from datetime import datetime
from pathlib import Path

from backend.paths import ROOT

DIR = Path(os.getenv("DNSE_DATA_DIR", str(ROOT / "data"))) / "user"
KEYS = {"pos", "fund", "alerts", "alertLog", "cap", "strat", "journal", "paper"}     # khoá được phép lưu
MAX_KEY = 1_000_000                                              # tối đa 1 MB mỗi khoá
MAX_ALL = 4_000_000
_NAME = re.compile(r"^[a-z0-9_.-]{1,40}$")


def _path(user: str) -> Path:
    u = (user or "_local").lower()
    if not _NAME.match(u):
        raise ValueError("tên tài khoản không hợp lệ")
    return DIR / f"{u}.json"


def load(user: str) -> dict:
    """{khoá: {"v": giá trị, "ts": mili giây}}"""
    try:
        raw = json.loads(_path(user).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {k: v for k, v in raw.items() if k in KEYS and isinstance(v, dict) and "v" in v} if isinstance(raw, dict) else {}


def _write(user: str, data: dict) -> None:
    p = _path(user)
    p.parent.mkdir(parents=True, exist_ok=True)
    if p.exists():
        day = datetime.now().strftime("%Y%m%d")
        bak = DIR / "_bak" / f"{p.stem}-{day}.json"
        if not bak.exists():
            bak.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, bak)
            olds = sorted(bak.parent.glob(f"{p.stem}-*.json"))
            for o in olds[:-7]:
                o.unlink(missing_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, p)


def set_key(user: str, key: str, value, ts: float | None = None) -> dict:
    """Ghi một khoá. value là đối tượng JSON (dict hoặc list). Trả về bản ghi {v, ts}."""
    if key not in KEYS:
        raise ValueError("khoá không được phép")
    if not isinstance(value, (dict, list)):
        raise ValueError("giá trị phải là đối tượng hoặc danh sách")
    blob = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if len(blob.encode("utf-8")) > MAX_KEY:
        raise ValueError("dữ liệu quá lớn")
    data = load(user)
    data[key] = {"v": value, "ts": int(ts or time.time() * 1000)}
    if sum(len(json.dumps(x, ensure_ascii=False)) for x in data.values()) > MAX_ALL:
        raise ValueError("tổng dữ liệu cá nhân quá lớn")
    _write(user, data)
    return data[key]


def export_all(user: str) -> dict:
    return {"app": "dnse-board", "version": 1, "exported": datetime.now().isoformat(timespec="seconds"), "data": {k: v["v"] for k, v in load(user).items()}}


def import_all(user: str, blob) -> list[str]:
    """Nhập từ tệp xuất ra. Chỉ nhận khoá hợp lệ; trả về danh sách khoá đã nhập."""
    if not isinstance(blob, dict) or not isinstance(blob.get("data"), dict):
        raise ValueError("tệp không đúng định dạng của Thắng's Platform")
    done = []
    for k, v in blob["data"].items():
        if k in KEYS and isinstance(v, (dict, list)):
            set_key(user, k, v)
            done.append(k)
    return done

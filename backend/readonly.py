"""Chốt chặn "chỉ dữ liệu thị trường": mọi đối tượng SDK DNSE đều đi qua lớp bọc chỉ cho gọi các hàm đọc giá.

App này KHÔNG có và KHÔNG được phép có chức năng giao dịch (đặt/sửa/huỷ lệnh, trading token, OTP, tài khoản, chuyển tiền).
Nếu sau này ai đó vô tình gọi một hàm ngoài danh sách cho phép, lớp bọc sẽ chặn ngay bằng PermissionError.
"""
from __future__ import annotations

# REST: chỉ lấy nến lịch sử
ALLOWED_REST = frozenset({"get_ohlc"})
# WebSocket: chỉ nhận dữ liệu thị trường (giá khớp, sổ lệnh giá, thông tin mã, nến, chỉ số, giao dịch khối ngoại)
ALLOWED_WS = frozenset({
    "on", "connect", "disconnect", "unsubscribe",
    "subscribe_trades", "subscribe_quotes", "subscribe_foreign_trading", "subscribe_sec_def", "subscribe_ohlc", "subscribe_market_index",
    "_subscriptions", "_message_handler_task",
})


class _Guard:
    def __init__(self, inner, allowed: frozenset, label: str) -> None:
        object.__setattr__(self, "_inner", inner)
        object.__setattr__(self, "_allowed", allowed)
        object.__setattr__(self, "_label", label)

    def __getattr__(self, name: str):
        if name not in self._allowed:
            raise PermissionError(f"Bị chặn: app chỉ dùng dữ liệu thị trường, không được gọi {self._label}.{name}")
        return getattr(self._inner, name)

    def __setattr__(self, name, value):
        raise PermissionError("Đối tượng chỉ-đọc")


def read_only_rest(client):
    return _Guard(client, ALLOWED_REST, "REST")


def read_only_ws(client):
    return _Guard(client, ALLOWED_WS, "WebSocket")

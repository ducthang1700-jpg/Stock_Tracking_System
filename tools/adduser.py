"""Quản lý tài khoản đăng nhập (chạy trên máy chủ, nhập mật khẩu tại cửa sổ này, không gõ vào chat).

  python -m tools.adduser ten            tạo tài khoản chỉ xem (viewer)
  python -m tools.adduser ten --admin    tạo tài khoản toàn quyền
  python -m tools.adduser ten --delete   xoá tài khoản
  python -m tools.adduser --list         liệt kê tài khoản
Khi có ít nhất một tài khoản, app yêu cầu đăng nhập; xoá hết tài khoản thì app trở lại chạy không đăng nhập.
"""
import getpass
import re
import sys

from backend import auth


def main(argv: list[str]) -> int:
    users = auth._load().copy()
    if "--list" in argv or not [a for a in argv if not a.startswith("--")]:
        print("Chưa có tài khoản (app chạy không cần đăng nhập)." if not users else "\n".join(f"{n}  ({u.get('role')})" for n, u in sorted(users.items())))
        return 0
    name = [a for a in argv if not a.startswith("--")][0].strip().lower()
    if not re.fullmatch(r"[a-z0-9_.-]{3,32}", name):
        print("Tên chỉ gồm chữ thường, số, _ . - và dài 3–32 ký tự."); return 1
    if "--delete" in argv:
        if users.pop(name, None) is None:
            print("Không có tài khoản này."); return 1
        auth.save_users(users); print(f"Đã xoá {name}."); return 0
    pw = getpass.getpass(f"Mật khẩu cho {name} (ít nhất {auth.MIN_LEN} ký tự): ")
    if len(pw) < auth.MIN_LEN:
        print(f"Mật khẩu quá ngắn (cần ít nhất {auth.MIN_LEN} ký tự)."); return 1
    if pw != getpass.getpass("Nhập lại mật khẩu: "):
        print("Hai lần nhập không khớp."); return 1
    users[name] = dict(auth.hash_pw(pw), role="admin" if "--admin" in argv else "viewer")
    auth.save_users(users)
    print(f"Đã lưu {name} ({users[name]['role']}). Khởi động lại app để áp dụng nếu app đang chạy.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

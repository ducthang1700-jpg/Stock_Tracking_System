"""Vị trí các thư mục của dự án."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]   # chứa .env, watchlist.json, data/
WEB = ROOT / "web"                           # giao diện

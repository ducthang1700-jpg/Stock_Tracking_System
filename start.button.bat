@echo off
cd /d "%~dp0"
rem === DOI DIA CHI WEB TAI DAY: chi sua so cong ben duoi (vi du 8080) ===
set PORT=8080
rem === HOST=127.0.0.1: chi may nay vao duoc. Doi thanh 0.0.0.0 de may khac trong mang vao (bat buoc co tai khoan, xem README) ===
set HOST=127.0.0.1
if not "%HOST%"=="127.0.0.1" if not exist data\users.json (
  echo Khong mo ra mang khi chua co tai khoan dang nhap. Chay: python -m tools.adduser ten --admin
  pause
  exit /b 1
)
if not exist .venv (
  echo Chua cai dat. Hay lam theo README.md truoc.
  pause
  exit /b 1
)
call .venv\Scripts\activate
echo Dang kiem tra thu vien (lan dau sau khi cap nhat co the mat vai phut)...
pip install -q -r requirements.txt
if errorlevel 1 echo Canh bao: khong cai duoc thu vien moi (kiem tra mang), app co the loi.
rem mo trinh duyet sau 4 giay de may chu kip khoi dong
start "" cmd /c "ping -n 5 127.0.0.1 >nul & start http://127.0.0.1:%PORT%"
python -m uvicorn backend.app:app --host %HOST% --port %PORT%
pause


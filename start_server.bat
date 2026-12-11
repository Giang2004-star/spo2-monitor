@echo off
chcp 65001 >nul
title SpO2 Monitor - Web server (dong cua so nay = tat web)
cd /d "%~dp0server"

rem --- Server da chay roi thi chi mo trinh duyet ---
netstat -ano | findstr /r /c:":3000 .*LISTENING" >nul
if not errorlevel 1 (
  echo Server dang chay san. Mo trinh duyet...
  start "" http://localhost:3000
  timeout /t 2 >nul
  exit /b 0
)

rem --- Kiem tra Node.js ---
where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] May chua cai Node.js.
  echo Mo cmd va go:  winget install OpenJS.NodeJS.LTS
  echo Cai xong thi khoi dong lai may roi chay lai file nay.
  pause
  exit /b 1
)

rem --- Lan dau: cai thu vien ---
if not exist node_modules (
  echo Dang cai thu vien cho server - chi lan dau...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [LOI] npm install that bai. Kiem tra mang Internet roi chay lai.
    pause
    exit /b 1
  )
)

rem --- Mo trinh duyet sau 2 giay, roi chay server ---
start "" /min powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:3000'"
node server.js
echo.
echo Server da dung.
pause

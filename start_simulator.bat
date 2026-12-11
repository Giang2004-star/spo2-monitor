@echo off
chcp 65001 >nul
title SpO2 Monitor - ESP32 simulator (khong can phan cung)
cd /d "%~dp0server"
where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] May chua cai Node.js.
  pause
  exit /b 1
)
echo Gia lap ESP32 gui du lieu gia toi server. Chay start_server.bat truoc.
echo Luu y: RUT ESP32 that ra truoc khi gia lap. Tat: Ctrl + C
echo.
node simulator.js
pause

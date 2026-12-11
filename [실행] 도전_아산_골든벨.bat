@echo off
chcp 65001 > nul
cd /d "%~dp0"
echo ====================================================
echo   도전 아산 골든벨 - 병원 송년회 실시간 QR 퀴즈 쇼
echo ====================================================
echo.
if not exist "node_modules" (
  echo 처음 실행입니다. 필수 패키지를 설치합니다...
  call npm install
)
echo 서버를 시작합니다. 잠시 후 브라우저가 열립니다...
start "" http://localhost:3000
node server.js
pause

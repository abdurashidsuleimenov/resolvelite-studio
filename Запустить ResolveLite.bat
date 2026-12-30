@echo off
chcp 65001 >nul
title ResolveLite Studio Launcher
cd /d "%~dp0"

if not exist "node_modules" (
  echo [1/3] Первичная установка зависимостей...
  call npm install
)

echo [2/3] Запуск опционального FFmpeg-моста (порт 5174)...
start "ResolveLite FFmpeg Bridge" /min cmd /c "node server/ffmpegBridge.mjs"

echo [3/3] Запуск ResolveLite Studio (http://localhost:5173)...
start "" "http://localhost:5173"
call npm run dev -- --host --port 5173
pause

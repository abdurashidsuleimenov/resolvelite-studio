@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo [1/2] Сборка ResolveLite-Studio.exe (portable Windows)...
call npm run build:exe
if errorlevel 1 goto :err

if not exist "release" mkdir release
copy /y "dist-electron\ResolveLite-Studio.exe" "release\ResolveLite-Studio.exe" >nul

echo.
echo ГОТОВО! Файл сохранён: release\ResolveLite-Studio.exe
pause
exit /b 0

:err
echo.
echo ОШИБКА СБОРКИ EXE! Проверьте вывод выше.
pause
exit /b 1

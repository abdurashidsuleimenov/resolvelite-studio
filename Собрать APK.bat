@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "JAVA_HOME=C:\Users\R-Group\.gemini\antigravity\scratch\android-build-tools\jdk-21"
set "ANDROID_HOME=C:\Users\R-Group\.gemini\antigravity\scratch\android-build-tools\android-sdk"
set "ANDROID_SDK_ROOT=%ANDROID_HOME%"
set "PATH=%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%ANDROID_HOME%\cmdline-tools\latest\bin;%PATH%"

echo [1/3] Сборка веб-интерфейса ResolveLite Studio...
call npm run build
if errorlevel 1 goto :err

echo [2/3] Синхронизация с Android (Capacitor)...
call npx cap sync android
if errorlevel 1 goto :err

echo [3/3] Сборка ResolveLite-Studio.apk...
cd android
call gradlew.bat assembleDebug
if errorlevel 1 goto :err
cd ..

if not exist "release" mkdir release
copy /y "android\app\build\outputs\apk\debug\app-debug.apk" "release\ResolveLite-Studio.apk" >nul

echo.
echo ГОТОВО! Файл сохранён: release\ResolveLite-Studio.apk
pause
exit /b 0

:err
echo.
echo ОШИБКА СБОРКИ! Проверьте вывод выше.
pause
exit /b 1

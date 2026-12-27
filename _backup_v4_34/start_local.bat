@echo off
chcp 65001 >nul
title FixCut Studio v4.0 — Локален сървър
cd /d "%~dp0"

set PORT=8765
set URL=http://127.0.0.1:%PORT%/index.html

echo ============================================================
echo   FixCut Studio v4.0 — Локално стартиране (ES Modules / PWA)
echo ============================================================
echo.
echo   Адрес: %URL%
echo   За да спрете сървъра, просто затворете този прозорец.
echo.

where python >nul 2>&1
if %errorlevel%==0 (
  start "" /b cmd /c "timeout /t 1 /nobreak >nul & start "" "%URL%""
  python -m http.server %PORT% --bind 127.0.0.1
  goto :eof
)

where py >nul 2>&1
if %errorlevel%==0 (
  start "" /b cmd /c "timeout /t 1 /nobreak >nul & start "" "%URL%""
  py -m http.server %PORT% --bind 127.0.0.1
  goto :eof
)

where npx >nul 2>&1
if %errorlevel%==0 (
  start "" /b cmd /c "timeout /t 1 /nobreak >nul & start "" "%URL%""
  npx --yes http-server -a 127.0.0.1 -p %PORT% -c-1
  goto :eof
)

echo [ГРЕШКА] Не е намерен Python или Node.js (npx) за стартиране на локалния сървър.
echo Инсталирайте Python от https://www.python.org/downloads/ и опитайте отново.
pause

@echo off
title MyKind - Stress Test
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js not found. Get it at https://nodejs.org & pause & exit /b)
echo Make sure the app is already running (Start MyKind.bat) in another window.
echo.
node stress-test.js 25 10
echo.
pause

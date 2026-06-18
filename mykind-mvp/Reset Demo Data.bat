@echo off
title MyKind - Reset Demo Data
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js not found. Get it at https://nodejs.org & pause & exit /b)
node server.js --seed-demo
echo.
pause

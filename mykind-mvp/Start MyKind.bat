@echo off
title MyKind MVP
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed.
  echo  Download it from https://nodejs.org  ^(pick the "LTS" version^),
  echo  install it, then double-click this file again.
  echo.
  pause
  exit /b
)
echo.
echo  Starting MyKind...  A browser tab will open at http://localhost:4000
echo  Keep this window open while you use the app. Close it to stop the server.
echo.
start "" http://localhost:4000
node server.js
echo.
echo  Server stopped.
pause

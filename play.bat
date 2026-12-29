@echo off
title Yeti game
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  The game needs Node.js to run on your computer.
  echo  Get it free from https://nodejs.org and open this file again.
  echo.
  pause
  exit /b 1
)
node tools\serve.mjs --open
pause

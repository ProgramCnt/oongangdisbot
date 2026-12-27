@echo off
setlocal
chcp 65001 >nul
title Oongang - Discord + CHZZK Chat + Caddy
pushd "%~dp0" || exit /b 1
node.exe "tools\start-bot.mjs"
set "result=%errorlevel%"
popd
if not "%result%"=="0" pause
exit /b %result%

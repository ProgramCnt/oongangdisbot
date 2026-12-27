@echo off
setlocal
chcp 65001 >nul
title Oongang - CHZZK Chat
pushd "%~dp0" || exit /b 1
node.exe --import tsx "%~dp0src\chzzk\main.ts" %*
set "result=%errorlevel%"
popd
if not "%result%"=="0" pause
exit /b %result%

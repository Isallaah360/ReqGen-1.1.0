@echo off
title ReqGen quick update maker
echo.
echo  ReqGen quick update maker
echo  -------------------------
echo  This packs the new app screens as a quick update. No new APK and no signing key.
echo  Phones with ReqGen 4.3.0 or newer take it by themselves.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0make_update.ps1"
echo.
pause

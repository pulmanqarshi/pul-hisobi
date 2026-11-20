@echo off
chcp 65001 >nul
title Mening 3D dunyom - server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js topilmadi. https://nodejs.org saytidan LTS versiyasini o'rnating, keyin bu faylni qayta oching.
  pause
  exit /b
)
node server.js
pause

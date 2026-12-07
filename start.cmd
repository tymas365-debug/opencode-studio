@echo off
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo Сборки нет, собираю...
  call npm run build
)
node server.mjs

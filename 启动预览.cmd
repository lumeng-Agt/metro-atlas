@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0release\ShenzhenSubwayBuilder\ShenzhenSubwayBuilder.exe" (
  start "" /d "%~dp0" "%~dp0release\ShenzhenSubwayBuilder\ShenzhenSubwayBuilder.exe" --no-sandbox
  exit /b 0
)
if exist "%~dp0node_modules\electron\dist\electron.exe" if exist "%~dp0dist\index.html" (
  start "" /d "%~dp0" "%~dp0node_modules\electron\dist\electron.exe" --no-sandbox "%~dp0"
  exit /b 0
)
echo 本地运行文件不完整。请先在本目录执行 npm install 和 npm run build。
pause

@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0node_modules\electron\dist\electron.exe" (
  echo 正在构建深圳地铁城市沙盘...
  call npm run build
  if errorlevel 1 goto failed
  start "" /d "%~dp0" "%~dp0node_modules\electron\dist\electron.exe" --no-sandbox "%~dp0"
  exit /b 0
)
if exist "%~dp0release-pack\ShenzhenSubwayBuilder\ShenzhenSubwayBuilder.exe" (
  start "" /d "%~dp0" "%~dp0release-pack\ShenzhenSubwayBuilder\ShenzhenSubwayBuilder.exe" --no-sandbox
  exit /b 0
)
echo 请先在本目录运行 npm install，再重新启动预览。
pause
exit /b 1
:failed
echo 构建失败，请查看上方信息。
pause
exit /b 1
